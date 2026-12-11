"""SQLite storage: studies, images (with model output), doctor reviews.

Model output and doctor review live in separate tables so a correction never
overwrites what the model said.
"""

from __future__ import annotations

import sqlite3
import threading
import uuid
from datetime import datetime, timezone

from sonar_app import config

_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS studies (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  report_name TEXT,
  report_path TEXT,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES studies(id),
  position INTEGER NOT NULL,
  filename TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',  -- queued | running | done | failed
  error TEXT,
  organ TEXT, organ_raw TEXT, organ_score REAL,
  finding TEXT, finding_raw TEXT, finding_score REAL,
  finding_mode TEXT,
  predicted_at TEXT
);
CREATE TABLE IF NOT EXISTS reviews (
  image_id TEXT PRIMARY KEY REFERENCES images(id),
  organ_agree INTEGER,
  organ_correction TEXT,
  finding_agree INTEGER,
  finding_correction TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_images_study ON images(study_id);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def get_conn() -> sqlite3.Connection:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(config.DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db() -> None:
    with _lock, get_conn() as conn:
        conn.executescript(SCHEMA)


def execute(sql: str, params: tuple = ()) -> None:
    with _lock, get_conn() as conn:
        conn.execute(sql, params)


def query(sql: str, params: tuple = ()) -> list[dict]:
    with _lock, get_conn() as conn:
        return [dict(r) for r in conn.execute(sql, params).fetchall()]


def query_one(sql: str, params: tuple = ()) -> dict | None:
    rows = query(sql, params)
    return rows[0] if rows else None
