"""S.O.N.A.R. FastAPI app: API + built frontend from one process, one port.

Every /api call requires the access token (Authorization: Bearer <token>, or
?token=... for <img>/<a> URLs). The token is generated at launch and printed.
"""

from __future__ import annotations

import re
import shutil
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from sonar_app import config, db, worker
from sonar_app.model_service import FINDING_CLASSES

PATIENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
IMAGE_EXTS = {".jpg", ".jpeg", ".png"}
REPORT_EXTS = {".pdf", ".txt"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    config.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    worker.start()
    print(f"\n[sonar] access token: {config.TOKEN}\n")
    yield


app = FastAPI(title="S.O.N.A.R.", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)


# --------------------------------------------------------------------- auth

def require_token(request: Request) -> None:
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else request.query_params.get("token", "")
    if token != config.TOKEN:
        raise HTTPException(status_code=401, detail="invalid or missing access token")


# ------------------------------------------------------------------ helpers

def study_json(study: dict, with_images: bool = True) -> dict:
    images = db.query(
        """SELECT i.*, r.organ_agree, r.organ_correction, r.finding_agree,
                  r.finding_correction, r.notes AS review_notes, r.updated_at AS reviewed_at
           FROM images i LEFT JOIN reviews r ON r.image_id = i.id
           WHERE i.study_id=? ORDER BY i.position""",
        (study["id"],),
    )
    statuses = [i["status"] for i in images]
    if any(s in ("queued", "running") for s in statuses):
        status = "processing"
    elif any(s == "failed" for s in statuses):
        status = "attention"
    else:
        status = "complete"
    # anomaly flag: doctor's call wins over the model's
    def is_abnormal(i: dict) -> bool:
        if i["finding_agree"] == 0 and i["finding_correction"]:
            return i["finding_correction"] == "abnormal"
        return i["finding"] == "abnormal"

    out = {
        "id": study["id"],
        "patient_id": study["patient_id"],
        "created_at": study["created_at"],
        "notes": study["notes"],
        "report_name": study["report_name"],
        "status": status,
        "n_images": len(images),
        "n_done": sum(1 for s in statuses if s == "done"),
        "anomaly": any(is_abnormal(i) for i in images if i["status"] == "done"),
    }
    if with_images:
        out["images"] = [
            {k: v for k, v in i.items() if k != "path"} for i in images
        ]
    return out


# --------------------------------------------------------------------- API

@app.get("/api/health", dependencies=[Depends(require_token)])
def health():
    return {
        "model": worker.service.info(),
        "gpu": worker.service.gpu_info(),
        "queue_length": worker.queue_length(),
        "finding_classes": FINDING_CLASSES,
        "n_studies": (db.query_one("SELECT COUNT(*) AS n FROM studies") or {}).get("n", 0),
    }


@app.post("/api/studies", dependencies=[Depends(require_token)])
async def create_study(
    patient_id: str = Form(...),
    images: list[UploadFile] = File(...),
    report: UploadFile | None = File(None),
):
    patient_id = patient_id.strip()
    if not PATIENT_ID_RE.match(patient_id):
        raise HTTPException(400, "patient_id must be 1-32 letters/digits/_/- (e.g. P001)")
    if not images:
        raise HTTPException(400, "at least one image is required")
    for up in images:
        if Path(up.filename or "").suffix.lower() not in IMAGE_EXTS:
            raise HTTPException(400, f"unsupported image type: {up.filename} (JPG/PNG only)")
    if report and Path(report.filename or "").suffix.lower() not in REPORT_EXTS:
        raise HTTPException(400, f"unsupported report type: {report.filename} (PDF/TXT only)")

    study_id = db.new_id()
    study_dir = config.UPLOAD_DIR / study_id
    study_dir.mkdir(parents=True, exist_ok=True)

    report_name = report_path = None
    if report:
        report_name = Path(report.filename).name
        report_path = study_dir / f"report{Path(report_name).suffix.lower()}"
        with report_path.open("wb") as fh:
            shutil.copyfileobj(report.file, fh)

    db.execute(
        "INSERT INTO studies (id, patient_id, created_at, report_name, report_path) "
        "VALUES (?,?,?,?,?)",
        (study_id, patient_id, db.now(), report_name,
         str(report_path) if report_path else None),
    )

    for pos, up in enumerate(images):
        image_id = db.new_id()
        safe_name = Path(up.filename).name
        dest = study_dir / f"{image_id}_{safe_name}"
        with dest.open("wb") as fh:
            shutil.copyfileobj(up.file, fh)
        try:  # reject files that are not actually images
            from PIL import Image

            with Image.open(dest) as im:
                im.verify()
        except Exception:
            dest.unlink(missing_ok=True)
            raise HTTPException(400, f"{safe_name} is not a readable image")
        db.execute(
            "INSERT INTO images (id, study_id, position, filename, path) VALUES (?,?,?,?,?)",
            (image_id, study_id, pos, safe_name, str(dest)),
        )
        worker.enqueue(image_id)

    study = db.query_one("SELECT * FROM studies WHERE id=?", (study_id,))
    return JSONResponse(study_json(study), status_code=201)


@app.get("/api/studies", dependencies=[Depends(require_token)])
def list_studies(q: str = ""):
    rows = db.query("SELECT * FROM studies ORDER BY created_at DESC")
    out = [study_json(s, with_images=False) for s in rows]
    if q:
        ql = q.lower()
        out = [s for s in out if ql in s["patient_id"].lower() or ql in s["id"]]
    return out


@app.get("/api/studies/{study_id}", dependencies=[Depends(require_token)])
def get_study(study_id: str):
    study = db.query_one("SELECT * FROM studies WHERE id=?", (study_id,))
    if study is None:
        raise HTTPException(404, "study not found")
    return study_json(study)


class StudyNotes(BaseModel):
    notes: str = ""


@app.post("/api/studies/{study_id}/notes", dependencies=[Depends(require_token)])
def save_study_notes(study_id: str, body: StudyNotes):
    if db.query_one("SELECT id FROM studies WHERE id=?", (study_id,)) is None:
        raise HTTPException(404, "study not found")
    db.execute("UPDATE studies SET notes=? WHERE id=?", (body.notes, study_id))
    return {"ok": True}


class Review(BaseModel):
    organ_agree: bool | None = None
    organ_correction: str | None = None
    finding_agree: bool | None = None
    finding_correction: str | None = None
    notes: str = ""


@app.post("/api/images/{image_id}/review", dependencies=[Depends(require_token)])
def save_review(image_id: str, body: Review):
    if db.query_one("SELECT id FROM images WHERE id=?", (image_id,)) is None:
        raise HTTPException(404, "image not found")
    if body.finding_correction and body.finding_correction not in FINDING_CLASSES:
        raise HTTPException(400, f"finding_correction must be one of {FINDING_CLASSES}")
    db.execute(
        """INSERT INTO reviews (image_id, organ_agree, organ_correction,
                                finding_agree, finding_correction, notes, updated_at)
           VALUES (?,?,?,?,?,?,?)
           ON CONFLICT(image_id) DO UPDATE SET
             organ_agree=excluded.organ_agree,
             organ_correction=excluded.organ_correction,
             finding_agree=excluded.finding_agree,
             finding_correction=excluded.finding_correction,
             notes=excluded.notes,
             updated_at=excluded.updated_at""",
        (image_id,
         None if body.organ_agree is None else int(body.organ_agree),
         body.organ_correction,
         None if body.finding_agree is None else int(body.finding_agree),
         body.finding_correction,
         body.notes, db.now()),
    )
    return {"ok": True}


@app.get("/api/images/{image_id}/file", dependencies=[Depends(require_token)])
def image_file(image_id: str):
    img = db.query_one("SELECT path, filename FROM images WHERE id=?", (image_id,))
    if img is None or not Path(img["path"]).is_file():
        raise HTTPException(404, "image not found")
    return FileResponse(img["path"], filename=img["filename"])


@app.get("/api/studies/{study_id}/report/file", dependencies=[Depends(require_token)])
def report_file(study_id: str):
    study = db.query_one("SELECT report_path, report_name FROM studies WHERE id=?", (study_id,))
    if study is None or not study["report_path"] or not Path(study["report_path"]).is_file():
        raise HTTPException(404, "report not found")
    return FileResponse(study["report_path"], filename=study["report_name"])


# ----------------------------------------------------------- static frontend

if config.FRONTEND_DIST.is_dir():
    app.mount(
        "/assets",
        StaticFiles(directory=config.FRONTEND_DIST / "assets"),
        name="assets",
    )

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(404)
        candidate = config.FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(config.FRONTEND_DIST / "index.html")
