"""Environment-driven settings + auto-discovery of adapters under /kaggle/input.

Everything can be overridden with environment variables:

  SONAR_DATA_DIR         where SQLite + uploads live (default /kaggle/working/sonar_data
                         on Kaggle, ./sonar_data elsewhere)
  SONAR_TOKEN            access token (default: generated at import, printed at startup)
  SONAR_MOCK=1           fake predictions, no model load (local development)
  SONAR_ORGAN_ADAPTER    dir with the Task 1 Track C LoRA adapter
  SONAR_FINDING_ADAPTER  dir with the Task 2a LoRA adapter (optional)
  SONAR_CLASSES_JSON     artifacts/classes.json from the benchmark run
  SONAR_MODEL            base model (default Qwen/Qwen2.5-VL-7B-Instruct)
  SONAR_PORT             server port (default 8000)
"""

from __future__ import annotations

import json
import os
import secrets
from pathlib import Path

ON_KAGGLE = Path("/kaggle").exists()

DATA_DIR = Path(
    os.environ.get(
        "SONAR_DATA_DIR",
        "/kaggle/working/sonar_data" if ON_KAGGLE else "sonar_data",
    )
)
DB_PATH = DATA_DIR / "sonar.db"
UPLOAD_DIR = DATA_DIR / "uploads"

TOKEN = os.environ.get("SONAR_TOKEN") or secrets.token_urlsafe(24)
MOCK = os.environ.get("SONAR_MOCK", "") == "1"
MODEL_NAME = os.environ.get("SONAR_MODEL", "Qwen/Qwen2.5-VL-7B-Instruct")
PORT = int(os.environ.get("SONAR_PORT", "8000"))

FRONTEND_DIST = Path(__file__).parent / "frontend" / "dist"


def _scan_kaggle_input() -> dict[str, str | None]:
    """Find adapters + classes.json in attached Kaggle inputs.

    The benchmark notebook writes:
      results/task1/track_c_qwen_lora/adapter/adapter_config.json  (organ)
      results/task2a/task2a_qwen_lora/adapter/adapter_config.json  (finding)
      artifacts/classes.json                                       (organ labels)
    The package CLI (train_lora) writes results/track_c_qwen_lora/adapter.
    """
    found: dict[str, str | None] = {"organ": None, "finding": None, "classes": None}
    root = Path("/kaggle/input")
    if not root.is_dir():
        return found
    for dirpath, dirnames, filenames in os.walk(root):
        # don't descend into image dumps
        if sum(1 for f in filenames if f.lower().endswith((".jpg", ".jpeg", ".png"))) > 50:
            dirnames[:] = []
            continue
        if "adapter_config.json" in filenames:
            p = dirpath
            if "task2a" in p and found["finding"] is None:
                found["finding"] = p
            elif ("track_c" in p or "task1" in p) and found["organ"] is None:
                found["organ"] = p
        if "classes.json" in filenames and found["classes"] is None:
            found["classes"] = str(Path(dirpath) / "classes.json")
    return found


_scanned: dict[str, str | None] | None = None


def _get(env: str, key: str) -> str | None:
    global _scanned
    val = os.environ.get(env)
    if val:
        return val
    if MOCK:
        return None
    if _scanned is None:
        _scanned = _scan_kaggle_input()
    return _scanned[key]


def organ_adapter_dir() -> str | None:
    return _get("SONAR_ORGAN_ADAPTER", "organ")


def finding_adapter_dir() -> str | None:
    return _get("SONAR_FINDING_ADAPTER", "finding")


def classes_json_path() -> str | None:
    return _get("SONAR_CLASSES_JSON", "classes")


def load_organ_classes() -> list[str]:
    """Organ label list the adapter was trained with (artifacts/classes.json)."""
    path = classes_json_path()
    if path and Path(path).is_file():
        return json.loads(Path(path).read_text())["classes"]
    return []
