from __future__ import annotations

import json
import os
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple


@dataclass(frozen=True)
class StoredViolation:
    violation_id: int
    camera_id: str
    frame_id: str
    vtype: str
    track_id: Optional[str]
    confidence: Optional[float]
    plate_number: Optional[str]
    payload_json: str
    created_at: str


def _db_path() -> str:
    base_dir = os.path.join(os.path.dirname(__file__), "data")
    os.makedirs(base_dir, exist_ok=True)
    return os.path.join(base_dir, "smartvision.db")


def init_db() -> None:
    path = _db_path()
    con = sqlite3.connect(path)
    try:
        con.execute(
            """
            CREATE TABLE IF NOT EXISTS violations (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              camera_id TEXT NOT NULL,
              frame_id TEXT NOT NULL,
              type TEXT NOT NULL,
              track_id TEXT,
              confidence REAL,
              plate_number TEXT,
              payload_json TEXT NOT NULL,
              created_at TEXT NOT NULL
            );
            """
        )
        con.execute("CREATE INDEX IF NOT EXISTS idx_violations_created_at ON violations(created_at);")
        con.execute("CREATE INDEX IF NOT EXISTS idx_violations_type ON violations(type);")
        con.commit()
    finally:
        con.close()


def insert_violation_events(
    *,
    camera_id: str,
    frame_id: str,
    processed_at: str,
    events: Iterable[Dict[str, Any]],
) -> int:
    """
    Inserts violation rows for each event. Returns number inserted.
    """
    path = _db_path()
    con = sqlite3.connect(path)
    inserted = 0
    try:
        for e in events:
            payload = dict(e)
            payload.setdefault("processed_at", processed_at)
            con.execute(
                """
                INSERT INTO violations
                  (camera_id, frame_id, type, track_id, confidence, plate_number, payload_json, created_at)
                VALUES
                  (?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    camera_id,
                    frame_id,
                    str(e.get("type", "unknown")),
                    str(e.get("track_id")) if e.get("track_id") is not None else None,
                    float(e["confidence"]) if e.get("confidence") is not None else None,
                    str(e["plate_number"]) if e.get("plate_number") is not None else None,
                    json.dumps(payload, ensure_ascii=False),
                    processed_at,
                ),
            )
            inserted += 1
        con.commit()
    finally:
        con.close()
    return inserted


def fetch_recent_violations(limit: int = 50) -> List[Dict[str, Any]]:
    path = _db_path()
    con = sqlite3.connect(path)
    try:
        rows = con.execute(
            """
            SELECT id, camera_id, frame_id, type, track_id, confidence, plate_number, payload_json, created_at
            FROM violations
            ORDER BY id DESC
            LIMIT ?;
            """,
            (int(limit),),
        ).fetchall()
    finally:
        con.close()

    out: List[Dict[str, Any]] = []
    for row in rows:
        vid, cam, fid, vtype, track_id, conf, plate, payload_json, created_at = row
        loc = ""
        try:
            payload = json.loads(payload_json)
            loc = str(payload.get("location", ""))
        except Exception:
            payload = {}

        out.append(
            {
                "violation_id": f"VIO-{vid}",
                "type": vtype,
                "plate_number": plate,
                "confidence": conf,
                "location": loc or "SmartVision Lab",
                "timestamp": created_at,
                "track_id": track_id,
                "frame_id": fid,
                "camera_id": cam,
                "details": payload,
            }
        )
    return out


def stats_for_today_utc() -> Dict[str, Any]:
    """
    Computes simple counts for 'today' in UTC based on violations.created_at ISO strings.
    """
    today = datetime.now(timezone.utc).date().isoformat()
    path = _db_path()
    con = sqlite3.connect(path)
    try:
        rows = con.execute(
            """
            SELECT type, COUNT(*)
            FROM violations
            WHERE substr(created_at, 1, 10) = ?
            GROUP BY type;
            """,
            (today,),
        ).fetchall()
        total = con.execute(
            """
            SELECT COUNT(*)
            FROM violations
            WHERE substr(created_at, 1, 10) = ?;
            """,
            (today,),
        ).fetchone()[0]
    finally:
        con.close()

    counts = {t: int(c) for t, c in rows}
    return {
        "summary": {
            "total_violations_today": int(total),
            "red_light": int(counts.get("red_light_violation", 0)),
            "overspeeding": int(counts.get("overspeeding", 0)),
            "wrong_direction": int(counts.get("wrong_direction", 0)),
            "helmet_or_seatbelt": int(counts.get("helmet_violation", 0) + counts.get("seatbelt_violation", 0)),
            "illegal_parking": int(counts.get("illegal_parking", 0)),
        }
    }
