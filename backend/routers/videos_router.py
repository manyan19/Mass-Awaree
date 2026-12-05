import json
import threading
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from auth import enforce_venue_access, require_roles
from config import VIDEO_UPLOAD_DIR
from database import get_db, utc_now_iso
from services.density_and_alerts import calculate_density, evaluate_and_trigger_alerts
from services.yolo_detector import analyze_video_file

router = APIRouter(prefix="/api/videos", tags=["videos"])


def _run_video_analysis_job(job_id: str, video_path: Path, venue_id: str, zone_id: Optional[str]):
    with get_db() as conn:
        conn.execute("UPDATE video_analyses SET status = 'processing', progress_pct = 3.0 WHERE id = ?", (job_id,))
        zone = None
        if zone_id:
            zone = conn.execute("SELECT * FROM zones WHERE id = ? AND venue_id = ?", (zone_id, venue_id)).fetchone()
        if not zone:
            zone = conn.execute("SELECT * FROM zones WHERE venue_id = ? ORDER BY direction LIMIT 1", (venue_id,)).fetchone()
        zone_dict = dict(zone) if zone else {"id": None, "approved_capacity": 50, "threshold_moderate": 50, "threshold_high": 75, "threshold_critical": 90}

    def on_progress(pct: float, sampled: int):
        with get_db() as conn:
            conn.execute(
                "UPDATE video_analyses SET progress_pct = ?, sampled_frames = ? WHERE id = ?",
                (pct, sampled, job_id),
            )

    try:
        result = analyze_video_file(
            video_path=video_path,
            job_id=job_id,
            zone_capacity=zone_dict["approved_capacity"],
            thresholds=zone_dict,
            on_progress=on_progress,
        )
        now_iso = utc_now_iso()
        with get_db() as conn:
            conn.execute(
                """
                UPDATE video_analyses
                SET status = 'completed',
                    progress_pct = 100.0,
                    duration_sec = ?,
                    fps = ?,
                    total_frames = ?,
                    sampled_frames = ?,
                    max_people_frame = ?,
                    avg_people_frame = ?,
                    highest_period_label = ?,
                    highest_period_count = ?,
                    lowest_period_label = ?,
                    lowest_period_count = ?,
                    classification = ?,
                    timeline_json = ?,
                    preview_frames_json = ?
                WHERE id = ?
                """,
                (
                    result["duration_sec"],
                    result["fps"],
                    result["total_frames"],
                    result["sampled_frames"],
                    result["max_people_frame"],
                    result["avg_people_frame"],
                    result["highest_period_label"],
                    result["highest_period_count"],
                    result["lowest_period_label"],
                    result["lowest_period_count"],
                    result["classification"],
                    json.dumps(result["timeline"]),
                    json.dumps(result["preview_frames"]),
                    job_id,
                ),
            )

            # Update zone density with video peak/latest reading if zone is specified and not currently streaming live webcam
            if zone_dict.get("id"):
                cam = conn.execute("SELECT * FROM cameras WHERE zone_id = ?", (zone_dict["id"],)).fetchone()
                if not cam or cam["status"] != "active" or cam["source_type"] != "webcam":
                    est = result["max_people_frame"]
                    pct, st = calculate_density(est, zone_dict["approved_capacity"], zone_dict)
                    conn.execute(
                        """
                        UPDATE zones
                        SET current_estimated_count = ?, current_density_pct = ?, current_status = ?,
                            data_source = 'video_ai', last_updated_at = ?
                        WHERE id = ?
                        """,
                        (est, pct, st, now_iso, zone_dict["id"]),
                    )
                    conn.execute(
                        """
                        INSERT INTO crowd_snapshots (id, venue_id, zone_id, estimated_count, density_pct, status, source, recorded_at)
                        VALUES (?, ?, ?, ?, ?, ?, 'video_ai', ?)
                        """,
                        (str(uuid.uuid4()), venue_id, zone_dict["id"], est, pct, st, now_iso),
                    )
                    evaluate_and_trigger_alerts(conn, venue_id, zone_dict["id"])
    except Exception as exc:
        with get_db() as conn:
            conn.execute(
                "UPDATE video_analyses SET status = 'failed', error_message = ? WHERE id = ?",
                (str(exc), job_id),
            )


@router.post("/analyze")
async def upload_and_analyze_video(
    venue_id: str = Form(...),
    zone_id: Optional[str] = Form(None),
    file: UploadFile = File(...),
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)

    orig_name = file.filename or "recording.mp4"
    ext = orig_name.split(".")[-1].lower()
    if ext not in ("mp4", "avi", "mov", "mkv", "webm"):
        raise HTTPException(status_code=400, detail="Unsupported video format. Supported containers: MP4, AVI, MOV.")

    job_id = str(uuid.uuid4())
    saved_name = f"{job_id}.{ext}"
    video_path = VIDEO_UPLOAD_DIR / saved_name

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded video file is empty.")
    video_path.write_bytes(content)

    now_iso = utc_now_iso()
    with get_db() as conn:
        target_zone_id = zone_id
        if not target_zone_id:
            z = conn.execute("SELECT id FROM zones WHERE venue_id = ? AND direction = 'north'", (venue_id,)).fetchone()
            target_zone_id = z["id"] if z else None

        conn.execute(
            """
            INSERT INTO video_analyses (
                id, venue_id, zone_id, uploaded_by, filename, status, progress_pct, created_at
            ) VALUES (?, ?, ?, ?, ?, 'queued', 0.0, ?)
            """,
            (job_id, venue_id, target_zone_id, user["id"], orig_name, now_iso),
        )

    thread = threading.Thread(
        target=_run_video_analysis_job,
        args=(job_id, video_path, venue_id, target_zone_id),
        daemon=True,
    )
    thread.start()

    return {"job_id": job_id, "status": "queued", "filename": orig_name}


@router.get("/{job_id}")
def get_video_analysis(job_id: str, user: dict = Depends(require_roles("management_head"))):
    with get_db() as conn:
        row = conn.execute("SELECT * FROM video_analyses WHERE id = ?", (job_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Video analysis job not found.")
        d = dict(row)
        enforce_venue_access(user, d["venue_id"])
        d["timeline"] = json.loads(d.pop("timeline_json") or "[]")
        d["preview_frames"] = json.loads(d.pop("preview_frames_json") or "[]")
        z = conn.execute("SELECT name, approved_capacity FROM zones WHERE id = ?", (d["zone_id"],)).fetchone() if d["zone_id"] else None
        d["zone_name"] = z["name"] if z else "Assigned Zone"
        d["zone_capacity"] = z["approved_capacity"] if z else None
    return d


@router.get("")
def list_video_analyses(venue_id: str, user: dict = Depends(require_roles("management_head"))):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT va.*, z.name AS zone_name
            FROM video_analyses va
            LEFT JOIN zones z ON va.zone_id = z.id
            WHERE va.venue_id = ?
            ORDER BY va.created_at DESC
            LIMIT 30
            """,
            (venue_id,),
        ).fetchall()
    items = []
    for r in rows:
        d = dict(r)
        d["timeline"] = json.loads(d.pop("timeline_json") or "[]")
        d["preview_frames"] = json.loads(d.pop("preview_frames_json") or "[]")
        items.append(d)
    return items
