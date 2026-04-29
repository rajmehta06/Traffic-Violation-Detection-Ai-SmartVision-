# SmartVision

**AI-assisted traffic monitoring demo** — a full-stack style project that runs **real** object detection and tracking on video frames, applies **configurable traffic rules**, persists violations to **SQLite**, and surfaces everything through a **Flask API** plus a **static landing page** with a live browser lab.

Use it as a portfolio piece to discuss computer vision, API design, calibration vs. model inference, and honest system boundaries.

---

## What it does

| Layer | Implementation |
|--------|----------------|
| **Detection** | YOLOv8 (Ultralytics) — vehicle classes configurable in `config.json` |
| **Tracking** | DeepSORT (`deep-sort-realtime`) — stable IDs across frames |
| **Rules** | Red-light crossing (stop line + signal state), wrong-way (LTR/RTL), overspeed (pixels → meters via calibration) |
| **OCR** | Optional EasyOCR on a bumper crop for plate-like text (best-effort, not a dedicated plate detector) |
| **API** | Flask + CORS — JSON in/out |
| **Storage** | SQLite — `backend/data/smartvision.db` (created on first run) |
| **UI** | Vanilla HTML/CSS/JS — metrics and violation list from the API; webcam or file upload → `POST /detect` |

**Not claimed here:** vision-based traffic-light color recognition, helmet/seatbelt classifiers, or production auth/monitoring. Those are natural extensions you can describe in interviews.

---

## Architecture

```text
┌─────────────────┐     JPEG data URL      ┌──────────────────┐
│  Browser Lab    │ ──────────────────────► │  Flask (8010)    │
│  index.html     │     POST /detect        │  main.py         │
└────────┬────────┘                         └────────┬─────────┘
         │                                           │
         │  GET /stats, /violations                  ▼
         └──────────────────────────────────  VisionPipeline
                                               (YOLO + DeepSORT + rules + OCR)
                                                      │
                                                      ▼
                                               SQLite (violations)
```

---

## Prerequisites

- **Python 3.10+** (3.11 recommended; Ultralytics/EasyOCR are tested broadly on recent versions)
- **Git** (to clone)
- **Webcam** optional — you can use uploaded video or the built-in synthetic frame button on the demo section
- First inference run may **download YOLO weights** (`yolov8n.pt` by default). Weights are **gitignored**; allow network on first start.

---

## Quick start

### 1. Clone and backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

API base URL: **`http://127.0.0.1:8010`**

Verify the stack:

```text
GET http://127.0.0.1:8010/health
```

Response includes `pipeline.loaded`, per-component flags (YOLO, tracker, OCR), and any load errors.

### 2. Frontend

Open **`frontend/index.html`** in a browser.

- Prefer **`http://localhost/...`** or **`http://127.0.0.1/...`** (or open via Cursor’s simple server) so **webcam** APIs work; file-only `file://` may block camera.
- The page is configured to call **`http://127.0.0.1:8010`** (see `frontend/script.js` → `API_BASE_URL`). Change it if you deploy elsewhere.

### 3. Try the lab

1. Start the backend.
2. Open the landing page → **Real-Time Violation Lab**.
3. **Connect Webcam** or **Upload Traffic Video**, then **Start Real-Time Detection**.
4. Optionally use **Run /detect (synthetic frame)** under Live Demo to ping the API without video.

---

## Configuration

### `backend/config.json`

| Section | Purpose |
|---------|---------|
| `camera` | `id`, `location` (stored on events / stats labels) |
| `red_light` | `enabled`, `signal_state` (`RED` / `GREEN`), `stop_line.p1` / `p2` `[x, y]` |
| `wrong_direction` | `enabled`, `expected_direction` (`LTR` or `RTL`), `min_dx_pixels` |
| `speed` | `enabled`, `meters_per_pixel`, `speed_limit_kmph` |
| `ocr` | `enabled` — toggle EasyOCR |
| `models.yolo` | `weights`, `vehicle_classes` |

**Coordinate system:** pixel space on the **incoming frame** — origin top-left, \(x\) increases right, \(y\) increases **down** (OpenCV image convention).

**Red-light rule:** when `signal_state` is `RED`, a violation is raised if a tracked vehicle’s centroid **crosses downward** through the horizontal stop line (see `vision/pipeline.py`). Signal color is **configuration**, not inferred from pixels.

**Override config path:**

```powershell
set SMARTVISION_CONFIG=C:\path\to\my_config.json
python main.py
```

Copy `config.example.json` to `config.json` and edit for your footage.

---

## API reference

### `POST /detect`

**Body (JSON):**

| Field | Type | Required |
|-------|------|----------|
| `image_data_url` | string | Yes — `data:image/jpeg;base64,...` |
| `camera_id` | string | No — default `CAM-01` |
| `frame_id` | string | No — default `frame-demo` |

**Success:** `200` — `detections` (counts), `events` (violations), `processed_at`, etc. Non-empty `events` are written to SQLite.

**Error:** `400` if `image_data_url` is missing or undecodable — JSON includes `error: "missing_frame"` and a short message.

### `GET /violations`

Recent violation rows from SQLite (newest first), including `type`, `confidence`, `plate_number`, `timestamp`, `camera_id`, `details`, etc.

### `GET /stats`

- **`summary`:** counts for **today (UTC)** — total, red-light, overspeeding, wrong-direction, etc.
- **`performance`:** placeholders (`null`) unless you instrument the server; avoids fake benchmark numbers.
- **`insights`:** e.g. configured location label; notes for future analytics.

### `GET /health`

Pipeline health and `health_version`.

### `GET /`

Minimal service JSON.

---

## Project layout

```text
smartvision/
├── README.md
├── .gitignore
├── frontend/
│   ├── index.html      # Landing page + Real-Time Lab
│   ├── styles.css
│   └── script.js       # API_BASE_URL, webcam/upload, charts
└── backend/
    ├── main.py         # Flask app
    ├── store.py        # SQLite access
    ├── config.json     # Active config (edit + restart)
    ├── config.example.json
    ├── requirements.txt
    ├── data/           # Created at runtime (smartvision.db) — gitignored
    └── vision/
        ├── __init__.py
        └── pipeline.py # YOLO, DeepSORT, rules, OCR
```

---

## Troubleshooting

| Issue | What to try |
|-------|-------------|
| **Webcam black / blocked** | Use `http://localhost` or `127.0.0.1`, grant camera permission, close other apps using the camera. |
| **`pipeline.loaded: false` in /health** | Read `pipeline.errors` — often first-time model download, missing dependency, or GPU/CPU path; reinstall `requirements.txt` in a clean venv. |
| **CORS / failed fetch** | Backend must be running; `flask-cors` is enabled. Check `API_BASE_URL` matches your host/port. |
| **No violations** | Rules may be off in `config.json`, or scene doesn’t cross the stop line / trigger speed; tighten calibration to your resolution. |
| **EasyOCR slow or fails** | First run downloads models; set `ocr.enabled: false` to skip OCR. |

---

## Interview / resume talking points

- **Separation of concerns:** neural nets detect/track; **policy** (lines, direction, speed limits, signal state) lives in config and code — easy to explain tuning and A/B rules.
- **End-to-end traceability:** frame → API → events → **SQLite** → UI; good for “how would you harden this for production?” (auth, queues, metrics, model CI).
- **Honest scope:** signal state and advanced violations are **roadmap** items unless you add models — recruiters prefer clarity over buzzwords.

---

## License

Add a license file if you open-source the repo (e.g. MIT). Until then, all rights reserved unless you state otherwise.

---

## Acknowledgments

- [Ultralytics YOLOv8](https://github.com/ultralytics/ultralytics)
- [DeepSORT](https://github.com/levan92/deep_sort_realtime) (realtime wrapper used here)
- [EasyOCR](https://github.com/JaidedAI/EasyOCR)
