from flask import Flask, jsonify, request
from flask_cors import CORS
from datetime import datetime, timezone
import json
import os
import base64
from typing import Any, Dict, Optional

from vision.pipeline import VisionPipeline
import store

app = Flask(__name__)
CORS(app)

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore

    HAS_CV = True
except Exception:
    HAS_CV = False


def _decode_image_data_url(data_url: str):
    if not HAS_CV:
        return None
    if not data_url or "," not in data_url:
        return None
    try:
        b64 = data_url.split(",", 1)[1]
        raw = base64.b64decode(b64)
        arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        return img
    except Exception:
        return None


def _load_config() -> Dict[str, Any]:
    path = os.environ.get("SMARTVISION_CONFIG", os.path.join(os.path.dirname(__file__), "config.json"))
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


store.init_db()
PIPELINE = VisionPipeline(_load_config())


@app.get("/")
def root():
    return jsonify({"service": "SmartVision API", "status": "running"})

@app.get("/health")
def health():
    cfg_ocr_enabled = bool(getattr(PIPELINE, "config", {}).get("ocr", {}).get("enabled", True))
    return jsonify(
        {
            "health_version": "v2",
            "service": "SmartVision API",
            "status": "running",
            "pipeline": PIPELINE.status(),
            "config": {"ocr_enabled": cfg_ocr_enabled},
        }
    )


@app.post("/detect")
def detect_frame():
    payload = request.get_json(silent=True) or {}
    camera_id = payload.get("camera_id", "CAM-01")
    frame_id = payload.get("frame_id", "frame-demo")
    image_data_url = payload.get("image_data_url")

    frame = _decode_image_data_url(image_data_url) if isinstance(image_data_url, str) else None
    if frame is None:
        return jsonify(
            {
                "error": "missing_frame",
                "message": "Provide image_data_url (data:image/jpeg;base64,...) from frontend capture.",
                "camera_id": camera_id,
                "frame_id": frame_id,
            }
        ), 400

    result = PIPELINE.process_frame(camera_id=camera_id, frame_id=frame_id, frame_bgr=frame)

    events = result.get("events") or []
    if isinstance(events, list) and events:
        location = str(PIPELINE.config.get("camera", {}).get("location", "SmartVision Lab"))
        for e in events:
            if isinstance(e, dict) and "location" not in e:
                e["location"] = location
        store.insert_violation_events(
            camera_id=camera_id,
            frame_id=frame_id,
            processed_at=str(result.get("processed_at", "")),
            events=events,
        )

    return jsonify(result)


@app.get("/violations")
def get_violations():
    rows = store.fetch_recent_violations(limit=50)
    if not rows:
        return jsonify([])
    return jsonify(rows)


@app.get("/stats")
def get_stats():
    live = store.stats_for_today_utc()
    return jsonify(
        {
            **live,
            "performance": {
                "detection_accuracy": None,
                "ocr_accuracy": None,
                "average_latency_ms": None,
                "processing_fps": None,
                "note": "Accuracy/FPS here are not benchmarked in this repo; instrument the server to populate.",
            },
            "insights": {
                "high_risk_zone": str(PIPELINE.config.get("camera", {}).get("location", "Configured Junction")),
                "note": "Peak-hour analytics are not computed yet; SQLite stores violation rows for aggregation.",
            },
        }
    )


if __name__ == "__main__":
    # Avoid Flask reloader spawning multiple processes (makes debugging model imports confusing).
    app.run(host="127.0.0.1", port=8010, debug=False, use_reloader=False)
