from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple


@dataclass
class Detection:
    cls: str
    conf: float
    xyxy: Tuple[int, int, int, int]


@dataclass
class Track:
    track_id: str
    cls: str
    conf: float
    xyxy: Tuple[int, int, int, int]
    cx: int
    cy: int


class VisionPipeline:
    """
    Real pipeline wrapper:
    - YOLOv8 detection
    - DeepSORT tracking
    - Violation engine (red-light, wrong-way, speed)
    - Plate OCR (optional)
    """

    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self._yolo = None
        self._tracker = None
        self._ocr = None
        self._loaded = False
        self._load_errors: List[str] = []

        self._track_state: Dict[str, Dict[str, Any]] = {}

        self._load_models()

    def status(self) -> Dict[str, Any]:
        return {
            "loaded": self._loaded,
            "errors": self._load_errors,
            "components": {
                "yolo": self._yolo is not None,
                "tracker": self._tracker is not None,
                "ocr": self._ocr is not None,
            },
        }

    def _load_models(self) -> None:
        self._load_errors = []
        try:
            from ultralytics import YOLO  # type: ignore

            weights = self.config.get("models", {}).get("yolo", {}).get("weights", "yolov8n.pt")
            self._yolo = YOLO(weights)
        except Exception as e:
            self._yolo = None
            self._load_errors.append(f"YOLO load failed: {e}")

        try:
            from deep_sort_realtime.deepsort_tracker import DeepSort  # type: ignore

            # Lightweight defaults suitable for a demo.
            self._tracker = DeepSort(max_age=20, n_init=2)
        except Exception as e:
            self._tracker = None
            self._load_errors.append(f"DeepSORT load failed: {e}")

        if bool(self.config.get("ocr", {}).get("enabled", True)):
            try:
                import easyocr  # type: ignore

                self._ocr = easyocr.Reader(["en"], gpu=False)
            except Exception as e:
                self._ocr = None
                self._load_errors.append(f"EasyOCR load failed: {e}")

        self._loaded = self._yolo is not None and self._tracker is not None

    def process_frame(self, camera_id: str, frame_id: str, frame_bgr) -> Dict[str, Any]:
        processed_at = datetime.now(timezone.utc).isoformat()

        if not self._loaded:
            return {
                "camera_id": camera_id,
                "frame_id": frame_id,
                "processed_at": processed_at,
                "detections": {"vehicles": 0, "tracks_active": 0, "violations_found": 0},
                "events": [],
                "pipeline_status": self.status(),
            }

        dets = self._detect(frame_bgr)
        tracks = self._track(frame_bgr, dets)
        events = self._violations(camera_id, tracks, frame_bgr)

        return {
            "camera_id": camera_id,
            "frame_id": frame_id,
            "processed_at": processed_at,
            "detections": {
                "vehicles": sum(1 for d in dets if d.cls in self._vehicle_classes()),
                "tracks_active": len(tracks),
                "violations_found": len(events),
            },
            "events": events,
        }

    def _vehicle_classes(self) -> List[str]:
        return list(self.config.get("models", {}).get("yolo", {}).get("vehicle_classes", ["car", "motorcycle", "bus", "truck"]))

    def _detect(self, frame_bgr) -> List[Detection]:
        # ultralytics expects BGR numpy array.
        results = self._yolo.predict(frame_bgr, verbose=False)[0]
        names = results.names
        out: List[Detection] = []
        for b in results.boxes:
            cls_id = int(b.cls[0])
            cls_name = str(names.get(cls_id, cls_id))
            conf = float(b.conf[0])
            x1, y1, x2, y2 = [int(v) for v in b.xyxy[0].tolist()]
            out.append(Detection(cls=cls_name, conf=conf, xyxy=(x1, y1, x2, y2)))
        return out

    def _track(self, frame_bgr, detections: List[Detection]) -> List[Track]:
        # DeepSort expects: [ [x1,y1,x2,y2], conf, class_name ]
        ds_inputs = []
        for d in detections:
            if d.cls not in self._vehicle_classes():
                continue
            ds_inputs.append([list(d.xyxy), d.conf, d.cls])

        ds_tracks = self._tracker.update_tracks(ds_inputs, frame=frame_bgr)
        tracks: List[Track] = []
        for t in ds_tracks:
            if not t.is_confirmed():
                continue
            x1, y1, x2, y2 = [int(v) for v in t.to_ltrb()]
            cx = int((x1 + x2) / 2)
            cy = int((y1 + y2) / 2)
            tracks.append(
                Track(
                    track_id=str(t.track_id),
                    cls=str(t.det_class) if t.det_class is not None else "vehicle",
                    conf=float(t.det_conf) if t.det_conf is not None else 0.0,
                    xyxy=(x1, y1, x2, y2),
                    cx=cx,
                    cy=cy,
                )
            )
        return tracks

    def _violations(self, camera_id: str, tracks: List[Track], frame_bgr) -> List[Dict[str, Any]]:
        events: List[Dict[str, Any]] = []

        if self.config.get("red_light", {}).get("enabled", True):
            events.extend(self._red_light_events(camera_id, tracks))
        if self.config.get("wrong_direction", {}).get("enabled", True):
            events.extend(self._wrong_direction_events(camera_id, tracks))
        if self.config.get("speed", {}).get("enabled", True):
            events.extend(self._speed_events(camera_id, tracks))

        # Optional OCR for any violation track (best-effort on lower region crop)
        if self._ocr is not None and bool(self.config.get("ocr", {}).get("enabled", True)):
            track_by_id = {t.track_id: t for t in tracks}
            for e in events:
                if e.get("plate_number"):
                    continue
                tr = track_by_id.get(str(e.get("track_id")))
                if not tr:
                    continue
                plate = self._ocr_plate(frame_bgr, tr.xyxy)
                if plate:
                    e["plate_number"] = plate

        return events

    def _ocr_plate(self, frame_bgr, xyxy: Tuple[int, int, int, int]) -> Optional[str]:
        """
        Best-effort OCR: crop the bottom portion of the vehicle bbox and run EasyOCR.
        This is not as accurate as a dedicated plate detector, but works for clear close-up plates.
        """
        if self._ocr is None:
            return None
        x1, y1, x2, y2 = xyxy
        h = max(1, y2 - y1)
        crop_y1 = y1 + int(h * 0.55)
        crop = frame_bgr[max(0, crop_y1) : max(0, y2), max(0, x1) : max(0, x2)]
        if crop is None or getattr(crop, "size", 0) == 0:
            return None

        try:
            results = self._ocr.readtext(crop, detail=1, paragraph=False)
        except Exception:
            return None

        # Pick the highest-confidence candidate that looks like a plate-ish token
        best = None
        best_conf = 0.0
        for _bbox, text, conf in results:
            cleaned = "".join([c for c in str(text).upper() if c.isalnum()])
            if len(cleaned) < 6:
                continue
            if float(conf) > best_conf:
                best_conf = float(conf)
                best = cleaned
        return best

    def _red_light_events(self, camera_id: str, tracks: List[Track]) -> List[Dict[str, Any]]:
        cfg = self.config.get("red_light", {})
        signal = str(cfg.get("signal_state", "RED")).upper()
        if signal != "RED":
            return []

        stop_line = cfg.get("stop_line", {})
        p1 = stop_line.get("p1")
        p2 = stop_line.get("p2")
        if not (isinstance(p1, list) and isinstance(p2, list) and len(p1) == 2 and len(p2) == 2):
            return []

        # Simple rule: if centroid crosses below the stop-line while RED → violation.
        y_line = int((p1[1] + p2[1]) / 2)
        out = []
        for tr in tracks:
            key = f"{camera_id}:{tr.track_id}"
            st = self._track_state.setdefault(key, {})
            prev = st.get("prev_cy")
            # Update previous centroid *after* evaluating crossing against prior frame.
            st["prev_cy"] = tr.cy
            if prev is not None and prev < y_line <= tr.cy:
                out.append({"type": "red_light_violation", "track_id": tr.track_id, "confidence": 0.86, "plate_number": None})
        return out

    def _wrong_direction_events(self, camera_id: str, tracks: List[Track]) -> List[Dict[str, Any]]:
        cfg = self.config.get("wrong_direction", {})
        expected = str(cfg.get("expected_direction", "LTR")).upper()
        min_dx = int(cfg.get("min_dx_pixels", 30))

        out = []
        for tr in tracks:
            key = f"{camera_id}:{tr.track_id}"
            st = self._track_state.setdefault(key, {})
            prev = st.get("prev_cx")
            if prev is None:
                st["prev_cx"] = tr.cx
                continue
            dx = tr.cx - int(prev)
            st["prev_cx"] = tr.cx
            if expected == "LTR" and dx < -min_dx:
                out.append({"type": "wrong_direction", "track_id": tr.track_id, "confidence": 0.82, "plate_number": None})
            if expected == "RTL" and dx > min_dx:
                out.append({"type": "wrong_direction", "track_id": tr.track_id, "confidence": 0.82, "plate_number": None})
        return out

    def _speed_events(self, camera_id: str, tracks: List[Track]) -> List[Dict[str, Any]]:
        cfg = self.config.get("speed", {})
        meters_per_pixel = float(cfg.get("meters_per_pixel", 0.03))
        limit_kmph = float(cfg.get("speed_limit_kmph", 45))
        out = []

        now_ts = datetime.now(timezone.utc).timestamp()
        for tr in tracks:
            key = f"{camera_id}:{tr.track_id}"
            st = self._track_state.setdefault(key, {})
            last_pos = st.get("speed_last_pos")
            last_ts = st.get("speed_last_ts")
            if last_pos is None or last_ts is None:
                st["speed_last_pos"] = (tr.cx, tr.cy)
                st["speed_last_ts"] = now_ts
                continue
            dt = max(1e-3, now_ts - float(last_ts))
            dx = tr.cx - int(last_pos[0])
            dy = tr.cy - int(last_pos[1])
            dist_px = (dx * dx + dy * dy) ** 0.5
            dist_m = dist_px * meters_per_pixel
            speed_mps = dist_m / dt
            speed_kmph = speed_mps * 3.6
            if speed_kmph > limit_kmph:
                conf = min(0.95, 0.75 + (speed_kmph - limit_kmph) / (limit_kmph + 1e-6) * 0.2)
                out.append(
                    {
                        "type": "overspeeding",
                        "track_id": tr.track_id,
                        "confidence": round(conf, 2),
                        "speed_kmph": round(speed_kmph, 1),
                        "plate_number": None,
                    }
                )
            st["speed_last_pos"] = (tr.cx, tr.cy)
            st["speed_last_ts"] = now_ts
        return out

