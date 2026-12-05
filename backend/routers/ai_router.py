import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from auth import enforce_venue_access, require_roles
from database import get_db, utc_now_iso
from services.density_and_alerts import calculate_density, evaluate_and_trigger_alerts
from services.yolo_detector import detect_people_in_bytes, get_ai_health

router = APIRouter(prefix="/api/ai", tags=["ai"])


class CameraStateUpdate(BaseModel):
    venue_id: str
    camera_id: str
    status: str  # 'offline' | 'connecting' | 'error'
    error_message: str | None = None


@router.get("/health")
def ai_health():
    return get_ai_health()


@router.post("/camera-state")
def update_camera_state(
    body: CameraStateUpdate,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, body.venue_id)
    if body.status not in ("offline", "connecting", "error"):
        raise HTTPException(status_code=400, detail="Invalid camera state.")
    now_iso = utc_now_iso()
    with get_db() as conn:
        cam = conn.execute(
            "SELECT * FROM cameras WHERE id = ? AND venue_id = ?",
            (body.camera_id, body.venue_id),
        ).fetchone()
        if not cam:
            raise HTTPException(status_code=404, detail="Camera not found.")

        if body.status == "offline":
            conn.execute(
                """
                UPDATE cameras
                SET status = 'offline', source_type = 'offline', estimated_count = NULL, density_pct = NULL,
                    error_message = NULL, last_updated_at = ?
                WHERE id = ?
                """,
                (now_iso, body.camera_id),
            )
            conn.execute(
                """
                UPDATE zones
                SET current_estimated_count = 0, current_density_pct = 0.0, current_status = 'green',
                    data_source = 'awaiting_camera', last_updated_at = ?
                WHERE id = ? AND data_source = 'webcam_ai'
                """,
                (now_iso, cam["zone_id"]),
            )
        else:
            conn.execute(
                """
                UPDATE cameras
                SET status = ?, error_message = ?, last_updated_at = ?
                WHERE id = ?
                """,
                (body.status, body.error_message, now_iso, body.camera_id),
            )
    return {"camera_id": body.camera_id, "status": body.status}


@router.post("/detect-frame")
async def detect_frame(
    venue_id: str = Form(...),
    camera_id: str = Form(...),
    frame: UploadFile = File(...),
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)

    with get_db() as conn:
        cam = conn.execute(
            "SELECT * FROM cameras WHERE id = ? AND venue_id = ?",
            (camera_id, venue_id),
        ).fetchone()
        if not cam:
            raise HTTPException(status_code=404, detail="Camera not found for this venue.")
        zone = conn.execute("SELECT * FROM zones WHERE id = ?", (cam["zone_id"],)).fetchone()
        if not zone:
            raise HTTPException(status_code=404, detail="Associated zone not found.")
        zone_dict = dict(zone)

    image_bytes = await frame.read()
    now_iso = utc_now_iso()

    try:
        ai_result = detect_people_in_bytes(image_bytes)
    except Exception as exc:
        err_msg = f"AI frame processing error: {exc}"
        with get_db() as conn:
            conn.execute(
                """
                UPDATE cameras
                SET status = 'error', error_message = ?, last_updated_at = ?
                WHERE id = ?
                """,
                (err_msg, now_iso, camera_id),
            )
        raise HTTPException(status_code=500, detail=err_msg)

    est_count = ai_result["estimated_count"]
    density_pct, zone_status = calculate_density(est_count, zone_dict["approved_capacity"], zone_dict)

    triggered_alert = None
    with get_db() as conn:
        conn.execute(
            """
            UPDATE cameras
            SET source_type = 'webcam', status = 'active', estimated_count = ?, density_pct = ?,
                error_message = NULL, last_updated_at = ?
            WHERE id = ?
            """,
            (est_count, density_pct, now_iso, camera_id),
        )
        conn.execute(
            """
            UPDATE zones
            SET current_estimated_count = ?, current_density_pct = ?, current_status = ?,
                data_source = 'webcam_ai', last_updated_at = ?
            WHERE id = ?
            """,
            (est_count, density_pct, zone_status, now_iso, zone_dict["id"]),
        )

        # Record a time-series snapshot at most once every 5 seconds per zone
        cutoff = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat()
        recent_snap = conn.execute(
            "SELECT id FROM crowd_snapshots WHERE zone_id = ? AND source = 'webcam_ai' AND recorded_at >= ?",
            (zone_dict["id"], cutoff),
        ).fetchone()
        if not recent_snap:
            conn.execute(
                """
                INSERT INTO crowd_snapshots (id, venue_id, zone_id, estimated_count, density_pct, status, source, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, 'webcam_ai', ?)
                """,
                (str(uuid.uuid4()), venue_id, zone_dict["id"], est_count, density_pct, zone_status, now_iso),
            )

        triggered_alert = evaluate_and_trigger_alerts(conn, venue_id, zone_dict["id"])

    return {
        **ai_result,
        "camera_id": camera_id,
        "zone_id": zone_dict["id"],
        "zone_name": zone_dict["name"],
        "approved_capacity": zone_dict["approved_capacity"],
        "density_pct": density_pct,
        "zone_status": zone_status,
        "last_updated_at": now_iso,
        "triggered_alert": triggered_alert,
    }
