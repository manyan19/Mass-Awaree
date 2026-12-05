import threading
import time
from pathlib import Path
from typing import Callable, Optional

import cv2
import numpy as np

from config import FRAME_UPLOAD_DIR, YOLO_MODEL_PATH

_model_lock = threading.Lock()
_yolo_model = None
_model_error: Optional[str] = None


def get_yolo_model():
    global _yolo_model, _model_error
    with _model_lock:
        if _yolo_model is not None:
            return _yolo_model
        try:
            from ultralytics import YOLO

            _yolo_model = YOLO(YOLO_MODEL_PATH)
            _model_error = None
            return _yolo_model
        except Exception as exc:
            _model_error = f"YOLO model initialization failed: {exc}"
            raise RuntimeError(_model_error) from exc


def get_ai_health() -> dict:
    try:
        model = get_yolo_model()
        return {
            "status": "ready",
            "model": YOLO_MODEL_PATH,
            "loaded": model is not None,
            "error": None,
        }
    except Exception as exc:
        return {
            "status": "error",
            "model": YOLO_MODEL_PATH,
            "loaded": False,
            "error": str(exc),
        }


def detect_people_in_bgr(frame: np.ndarray, conf_threshold: float = 0.28) -> dict:
    if frame is None or frame.size == 0:
        raise ValueError("Empty or unreadable video frame.")

    h, w = frame.shape[:2]
    model = get_yolo_model()

    t0 = time.perf_counter()
    # COCO class 0 = person. Never uses facial recognition or individual tracking IDs.
    results = model.predict(source=frame, classes=[0], conf=conf_threshold, verbose=False)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    detections = []
    if results and len(results) > 0:
        boxes = results[0].boxes
        if boxes is not None:
            for box in boxes:
                cls_id = int(box.cls[0].item())
                if cls_id != 0:
                    continue
                x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]
                conf = float(box.conf[0].item())
                detections.append(
                    {
                        "x1": round(x1, 1),
                        "y1": round(y1, 1),
                        "x2": round(x2, 1),
                        "y2": round(y2, 1),
                        "nx1": round(max(0.0, min(1.0, x1 / w)), 4),
                        "ny1": round(max(0.0, min(1.0, y1 / h)), 4),
                        "nx2": round(max(0.0, min(1.0, x2 / w)), 4),
                        "ny2": round(max(0.0, min(1.0, y2 / h)), 4),
                        "confidence": round(conf, 3),
                        "label": "Person (approx.)",
                    }
                )

    return {
        "estimated_count": len(detections),
        "detections": detections,
        "image_width": w,
        "image_height": h,
        "processing_ms": elapsed_ms,
        "approximate": True,
    }


def detect_people_in_bytes(image_bytes: bytes, conf_threshold: float = 0.28) -> dict:
    if not image_bytes:
        raise ValueError("No frame bytes received.")
    np_arr = np.frombuffer(image_bytes, np.uint8)
    frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Unable to decode image frame with OpenCV.")
    return detect_people_in_bgr(frame, conf_threshold=conf_threshold)


def draw_detections_on_frame(frame: np.ndarray, detections: list[dict], density_status: str = "green") -> np.ndarray:
    annotated = frame.copy()
    color_map = {
        "green": (80, 220, 100),   # BGR
        "yellow": (0, 215, 255),
        "orange": (0, 140, 255),
        "red": (68, 68, 239),
    }
    box_color = color_map.get(density_status.lower(), (245, 200, 66))

    for det in detections:
        x1, y1, x2, y2 = int(det["x1"]), int(det["y1"]), int(det["x2"]), int(det["y2"])
        conf = det.get("confidence", 0.0)
        cv2.rectangle(annotated, (x1, y1), (x2, y2), box_color, 2)
        tag = f"Person {int(conf * 100)}%"
        (tw, th), _ = cv2.getTextSize(tag, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1)
        ty = max(y1 - 6, th + 6)
        cv2.rectangle(annotated, (x1, ty - th - 4), (x1 + tw + 6, ty + 2), box_color, -1)
        cv2.putText(annotated, tag, (x1 + 3, ty - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (10, 14, 26), 1, cv2.LINE_AA)

    count_label = f"Approx. Visible Count: ~{len(detections)} (YOLO)"
    cv2.rectangle(annotated, (12, 12), (340, 42), (10, 15, 32), -1)
    cv2.putText(annotated, count_label, (20, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.58, (235, 248, 255), 1, cv2.LINE_AA)
    return annotated


def _fmt_ts(seconds: float) -> str:
    sec = max(0, int(round(seconds)))
    m, s = divmod(sec, 60)
    return f"{m:02d}:{s:02d}"


def analyze_video_file(
    video_path: Path,
    job_id: str,
    zone_capacity: int,
    thresholds: dict,
    on_progress: Callable[[float, int], None],
) -> dict:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV could not open video file '{video_path.name}'. Codec or container may be unsupported.")

    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if fps <= 0.1 or fps > 240:
            fps = 25.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration_sec = round(total_frames / fps, 2) if total_frames > 0 else 0.0

        # Sample roughly 1 frame per second, capped at 48 sampled frames for responsive processing
        if total_frames > 0:
            step = max(1, int(round(fps)))
            expected_samples = max(1, total_frames // step)
            if expected_samples > 48:
                step = max(1, total_frames // 48)
        else:
            step = 25

        sample_indices = list(range(0, max(1, total_frames), step)) if total_frames > 0 else []
        if not sample_indices:
            # Fallback for containers where FRAME_COUNT isn't reported in header
            sample_indices = None

        job_frame_dir = FRAME_UPLOAD_DIR / job_id
        job_frame_dir.mkdir(parents=True, exist_ok=True)

        timeline = []
        sampled_cache = []  # store light metadata + frame index for saving key previews
        frame_idx = 0
        sampled_count = 0

        if sample_indices is not None:
            total_to_process = len(sample_indices)
            for idx_pos, target_idx in enumerate(sample_indices):
                cap.set(cv2.CAP_PROP_POS_FRAMES, target_idx)
                ok, frame = cap.read()
                if not ok or frame is None:
                    continue
                det_res = detect_people_in_bgr(frame)
                cnt = det_res["estimated_count"]
                sec = round(target_idx / fps, 1)
                pct = round((cnt / max(1, zone_capacity)) * 100.0, 1)
                status = _classify_status(pct, thresholds)

                timeline.append(
                    {
                        "second": sec,
                        "timestamp_label": _fmt_ts(sec),
                        "estimated_count": cnt,
                        "density_pct": pct,
                        "status": status,
                    }
                )
                sampled_cache.append((target_idx, sec, cnt, pct, status, det_res["detections"], frame))
                sampled_count += 1
                progress = round(((idx_pos + 1) / max(1, total_to_process)) * 92.0, 1)
                on_progress(progress, sampled_count)
        else:
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                if frame_idx % step == 0:
                    det_res = detect_people_in_bgr(frame)
                    cnt = det_res["estimated_count"]
                    sec = round(frame_idx / fps, 1)
                    pct = round((cnt / max(1, zone_capacity)) * 100.0, 1)
                    status = _classify_status(pct, thresholds)
                    timeline.append(
                        {
                            "second": sec,
                            "timestamp_label": _fmt_ts(sec),
                            "estimated_count": cnt,
                            "density_pct": pct,
                            "status": status,
                        }
                    )
                    sampled_cache.append((frame_idx, sec, cnt, pct, status, det_res["detections"], frame))
                    sampled_count += 1
                    on_progress(min(90.0, sampled_count * 3.0), sampled_count)
                frame_idx += 1
                if sampled_count >= 48:
                    break
            if duration_sec == 0.0:
                duration_sec = round(frame_idx / fps, 2)

        if not timeline:
            raise RuntimeError("No readable video frames could be sampled from the uploaded file.")

        counts = [t["estimated_count"] for t in timeline]
        max_people = max(counts)
        min_people = min(counts)
        avg_people = round(sum(counts) / len(counts), 1)

        peak_item = max(timeline, key=lambda x: x["estimated_count"])
        low_item = min(timeline, key=lambda x: x["estimated_count"])

        peak_pct = peak_item["density_pct"]
        classification = _classify_status(peak_pct, thresholds).upper()

        # Select up to 6 key preview frames (peak, low, and evenly spaced samples) with bounding boxes drawn
        chosen_indices = set()
        peak_pos = max(range(len(sampled_cache)), key=lambda i: sampled_cache[i][2])
        low_pos = min(range(len(sampled_cache)), key=lambda i: sampled_cache[i][2])
        chosen_indices.add(peak_pos)
        chosen_indices.add(low_pos)
        if len(sampled_cache) > 2:
            for k in range(min(4, len(sampled_cache))):
                chosen_indices.add(int(k * (len(sampled_cache) - 1) / max(1, min(3, len(sampled_cache) - 1))))

        preview_frames = []
        for pos in sorted(chosen_indices):
            _, sec, cnt, pct, status, dets, raw_frame = sampled_cache[pos]
            annotated = draw_detections_on_frame(raw_frame, dets, status)
            out_name = f"frame_{pos:03d}.jpg"
            out_path = job_frame_dir / out_name
            cv2.imwrite(str(out_path), annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
            tag = "Peak Frame" if pos == peak_pos else ("Lowest Frame" if pos == low_pos else "Sample Frame")
            preview_frames.append(
                {
                    "second": sec,
                    "timestamp_label": _fmt_ts(sec),
                    "estimated_count": cnt,
                    "density_pct": pct,
                    "status": status.upper(),
                    "tag": tag,
                    "image_url": f"/uploads/frames/{job_id}/{out_name}",
                }
            )

        on_progress(100.0, sampled_count)

        return {
            "duration_sec": duration_sec,
            "fps": round(fps, 2),
            "total_frames": total_frames if total_frames > 0 else frame_idx,
            "sampled_frames": sampled_count,
            "max_people_frame": max_people,
            "avg_people_frame": avg_people,
            "highest_period_label": f"{peak_item['timestamp_label']} (approx. peak)",
            "highest_period_count": peak_item["estimated_count"],
            "lowest_period_label": f"{low_item['timestamp_label']} (approx. low)",
            "lowest_period_count": low_item["estimated_count"],
            "classification": classification,
            "timeline": timeline,
            "preview_frames": preview_frames,
        }
    finally:
        cap.release()


def _classify_status(density_pct: float, thresholds: dict) -> str:
    crit = float(thresholds.get("threshold_critical", 90))
    high = float(thresholds.get("threshold_high", 75))
    mod = float(thresholds.get("threshold_moderate", 50))
    if density_pct >= crit:
        return "red"
    if density_pct >= high:
        return "orange"
    if density_pct >= mod:
        return "yellow"
    return "green"
