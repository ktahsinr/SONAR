"""Single-worker inference queue — one GPU, one image at a time.

The worker thread loads the model first (so the server answers /api/health
immediately while weights download), re-enqueues work left over from a previous
session, then processes images FIFO. All model calls happen on this thread.
"""

from __future__ import annotations

import queue
import threading
import traceback

from sonar_app import db
from sonar_app.model_service import ModelService

service = ModelService()
_queue: "queue.Queue[str]" = queue.Queue()
_thread: threading.Thread | None = None


def enqueue(image_id: str) -> None:
    _queue.put(image_id)


def queue_length() -> int:
    return _queue.qsize()


def _process(image_id: str) -> None:
    img = db.query_one("SELECT * FROM images WHERE id=?", (image_id,))
    if img is None or img["status"] == "done":
        return
    db.execute("UPDATE images SET status='running', error=NULL WHERE id=?", (image_id,))
    try:
        pred = service.predict(img["path"])
        db.execute(
            """UPDATE images SET status='done',
                 organ=?, organ_raw=?, organ_score=?,
                 finding=?, finding_raw=?, finding_score=?,
                 finding_mode=?, predicted_at=?
               WHERE id=?""",
            (pred["organ"], pred["organ_raw"], pred["organ_score"],
             pred["finding"], pred["finding_raw"], pred["finding_score"],
             pred["finding_mode"], db.now(), image_id),
        )
    except Exception as exc:
        traceback.print_exc()
        db.execute(
            "UPDATE images SET status='failed', error=? WHERE id=?",
            (f"{type(exc).__name__}: {exc}"[:500], image_id),
        )


def _run() -> None:
    try:
        service.load()
    except Exception:
        traceback.print_exc()
        # keep consuming so queued images fail fast with a clear error
    # resume anything a previous session left queued/running
    for row in db.query(
        "SELECT id FROM images WHERE status IN ('queued','running') ORDER BY rowid"
    ):
        _queue.put(row["id"])
    while True:
        image_id = _queue.get()
        if service.status == "failed":
            db.execute(
                "UPDATE images SET status='failed', error=? WHERE id=? AND status != 'done'",
                (f"model failed to load: {service.error}", image_id),
            )
            continue
        _process(image_id)


def start() -> None:
    global _thread
    if _thread is None:
        _thread = threading.Thread(target=_run, name="sonar-worker", daemon=True)
        _thread.start()
