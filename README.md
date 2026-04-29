# SmartVision

Portfolio-grade traffic analytics demo: **browser frame capture → Flask API → YOLOv8 + DeepSORT → rule engine → SQLite**, with a polished landing page that reads real data from the backend.

## Repository layout

```text
smartvision/
├─ frontend/          # Static landing page + Real-Time Lab (open index.html)
├─ backend/
│  ├─ main.py         # Flask API (/detect, /violations, /stats, /health)
│  ├─ store.py        # SQLite persistence (backend/data/smartvision.db)
│  ├─ config.json     # Active calibration + feature flags
│  ├─ config.example.json
│  └─ vision/
│     └─ pipeline.py  # YOLO + DeepSORT + rules + optional EasyOCR
└─ README.md
```

## Quick start

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

Server listens on **`http://127.0.0.1:8010`**. Check `GET /health` for pipeline component status.

### Frontend

Open `frontend/index.html` in a browser (localhost is recommended so webcam access works). The UI calls the API at `http://127.0.0.1:8010`.

## Calibration (`backend/config.json`)

Coordinates are **pixel space on the incoming frame** (OpenCV-style: origin top-left, \(x\) right, \(y\) down). The Real-Time Lab requests **ideal 1280×720** video; uploaded files use their native resolution—**retune the line if resolution changes**.

Defaults assume:

- **Travel direction**: left → right (`wrong_direction.expected_direction: "LTR"`).
- **Stop line**: horizontal segment near the **lower third** at \(y \approx 520\) for 720p, from \(x=80\) to \(x=1200\).
- **Red-light rule**: when `signal_state` is `RED`, a track’s centroid must move **downward across** that line (`prev_cy < y_line <= cy`).

Signal state is **configuration**, not vision: for interviews, describe the next step as “traffic signal ROI classifier or city feed integration.”

## API

- `POST /detect` — JSON body may include `image_data_url` (data URL) plus `camera_id` / `frame_id`. Violation events are inserted into SQLite when returned.
- `GET /violations` — recent rows from SQLite (not static JSON).
- `GET /stats` — counts for “today” (UTC) from SQLite; performance numbers are left blank unless you instrument them.
- `GET /health` — model/trackers loaded, OCR enabled, etc.

## Interview framing (short)

You can truthfully say you shipped a **real inference path** (Ultralytics + DeepSORT), separated **policy/calibration** from the model, and persisted **auditable events**—then exposed everything through a **clean API + UI loop**.
