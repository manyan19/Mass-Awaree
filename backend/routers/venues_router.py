import json
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel

from auth import enforce_venue_access, get_current_user, require_roles
from config import FLOORPLAN_UPLOAD_DIR
from database import get_db, utc_now_iso
from services.density_and_alerts import calculate_density, compute_safe_route, evaluate_and_trigger_alerts

router = APIRouter(prefix="/api/venues", tags=["venues"])


class ZoneConfigUpdate(BaseModel):
    approved_capacity: Optional[int] = None
    threshold_moderate: Optional[int] = None
    threshold_high: Optional[int] = None
    threshold_critical: Optional[int] = None


class SimulationPayload(BaseModel):
    enabled: bool
    zone_counts: Optional[dict[str, int]] = None  # optional direction/zone_id -> count for explicit demo testing


class SettingsUpdate(BaseModel):
    auto_alert_enabled: Optional[bool] = None
    tts_enabled: Optional[bool] = None
    alert_cooldown_sec: Optional[int] = None
    demo_simulation_enabled: Optional[bool] = None


class MapModeUpdate(BaseModel):
    map_mode: str  # 'osm' | 'floorplan'


class InstructionTemplateCreate(BaseModel):
    zone_id: Optional[str] = None
    severity: str
    title: str
    instruction_text: str


@router.get("/{venue_id}/overview")
def get_venue_overview(venue_id: str, user: dict = Depends(get_current_user)):
    # Strict venue isolation: management_head & volunteer only access their assigned venue.
    # Super Admin has a separate admin endpoint and cannot view private venue camera feeds.
    enforce_venue_access(user, venue_id, allow_super_admin=False)

    with get_db() as conn:
        venue = conn.execute("SELECT * FROM venues WHERE id = ?", (venue_id,)).fetchone()
        if not venue:
            raise HTTPException(status_code=404, detail="Venue not found.")

        zones = [dict(r) for r in conn.execute("SELECT * FROM zones WHERE venue_id = ? ORDER BY CASE direction WHEN 'north' THEN 1 WHEN 'east' THEN 2 WHEN 'west' THEN 3 ELSE 4 END", (venue_id,)).fetchall()]
        for z in zones:
            z["polygon"] = json.loads(z.pop("polygon_json") or "[]")
            z["floorplan_bounds"] = json.loads(z.pop("floorplan_bounds_json") or "[]")

        # Private camera feeds are ONLY returned to management_head (never to volunteers)
        cameras = []
        if user["role"] == "management_head":
            cameras = [dict(r) for r in conn.execute("SELECT * FROM cameras WHERE venue_id = ? ORDER BY name", (venue_id,)).fetchall()]

        map_features = [dict(r) for r in conn.execute("SELECT * FROM venue_map_features WHERE venue_id = ?", (venue_id,)).fetchall()]
        for mf in map_features:
            mf["metadata"] = json.loads(mf.pop("metadata_json") or "{}")

        volunteers = [dict(r) for r in conn.execute("SELECT * FROM volunteers WHERE venue_id = ? ORDER BY volunteer_code", (venue_id,)).fetchall()]
        if user["role"] == "volunteer":
            # Show volunteers only their own record + minimal zone duty info necessary for coordination
            volunteers = [
                {
                    "id": v["id"],
                    "user_id": v["user_id"],
                    "volunteer_code": v["volunteer_code"],
                    "full_name": v["full_name"],
                    "assigned_zone_id": v["assigned_zone_id"],
                    "availability": v["availability"],
                    "notification_pref": v["notification_pref"] if v["user_id"] == user["id"] else None,
                    "last_acknowledgement_at": v["last_acknowledgement_at"],
                    "lat": v["lat"],
                    "lng": v["lng"],
                    "fp_x": v["fp_x"],
                    "fp_y": v["fp_y"],
                }
                for v in volunteers
            ]

        alerts = [dict(r) for r in conn.execute("SELECT * FROM alerts WHERE venue_id = ? ORDER BY created_at DESC LIMIT 30", (venue_id,)).fetchall()]
        for a in alerts:
            a["safe_route"] = json.loads(a.pop("safe_route_json") or "{}")
            a["target_volunteer_ids"] = json.loads(a.get("target_volunteer_ids") or "[]")
            a["delivery_channels"] = json.loads(a.pop("delivery_channels_json") or "{}")

        settings = conn.execute("SELECT * FROM settings WHERE venue_id = ?", (venue_id,)).fetchone()
        templates = [dict(r) for r in conn.execute("SELECT * FROM instruction_templates WHERE venue_id = ? ORDER BY created_at DESC", (venue_id,)).fetchall()]

    total_crowd = sum(z["current_estimated_count"] for z in zones)
    connected_cameras = sum(1 for c in cameras if c["status"] == "active")
    high_density_zones = sum(1 for z in zones if z["current_status"] in ("orange", "red"))
    critical_alerts = sum(1 for a in alerts if a["severity"] == "red" and not a["acknowledged"])
    available_volunteers = sum(1 for v in volunteers if v["availability"] in ("available", "on_duty"))

    return {
        "venue": dict(venue),
        "stats": {
            "estimated_total_crowd": total_crowd,
            "connected_cameras": connected_cameras,
            "total_cameras": 4,
            "high_density_zones": high_density_zones,
            "critical_alerts": critical_alerts,
            "available_volunteers": available_volunteers,
        },
        "zones": zones,
        "cameras": cameras,
        "map_features": map_features,
        "volunteers": volunteers,
        "alerts": alerts,
        "settings": dict(settings) if settings else {},
        "instruction_templates": templates,
    }


@router.patch("/{venue_id}/zones/{zone_id}")
def update_zone_config(
    venue_id: str,
    zone_id: str,
    body: ZoneConfigUpdate,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        zone = conn.execute("SELECT * FROM zones WHERE id = ? AND venue_id = ?", (zone_id, venue_id)).fetchone()
        if not zone:
            raise HTTPException(status_code=404, detail="Zone not found.")
        z = dict(zone)

        cap = body.approved_capacity if body.approved_capacity is not None else z["approved_capacity"]
        t_mod = body.threshold_moderate if body.threshold_moderate is not None else z["threshold_moderate"]
        t_high = body.threshold_high if body.threshold_high is not None else z["threshold_high"]
        t_crit = body.threshold_critical if body.threshold_critical is not None else z["threshold_critical"]

        if cap <= 0:
            raise HTTPException(status_code=400, detail="Approved capacity must be greater than zero.")
        if not (0 < t_mod < t_high < t_crit <= 200):
            raise HTTPException(status_code=400, detail="Thresholds must satisfy: 0 < Moderate < High < Critical <= 200.")

        z["threshold_moderate"] = t_mod
        z["threshold_high"] = t_high
        z["threshold_critical"] = t_crit
        pct, new_status = calculate_density(z["current_estimated_count"], cap, z)
        now_iso = utc_now_iso()

        conn.execute(
            """
            UPDATE zones
            SET approved_capacity = ?, threshold_moderate = ?, threshold_high = ?, threshold_critical = ?,
                current_density_pct = ?, current_status = ?, last_updated_at = ?
            WHERE id = ?
            """,
            (cap, t_mod, t_high, t_crit, pct, new_status, now_iso, zone_id),
        )
        evaluate_and_trigger_alerts(conn, venue_id, zone_id)

        updated = dict(conn.execute("SELECT * FROM zones WHERE id = ?", (zone_id,)).fetchone())
    return updated


@router.get("/{venue_id}/safe-route")
def get_safe_route(
    venue_id: str,
    target_zone_id: str = Query(...),
    start_label: str = Query("Central Command Plaza"),
    user: dict = Depends(get_current_user),
):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        return compute_safe_route(conn, venue_id, target_zone_id, start_label)


@router.post("/{venue_id}/floorplan")
async def upload_floorplan(
    venue_id: str,
    file: UploadFile = File(...),
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)
    ext = (file.filename or "floorplan.png").split(".")[-1].lower()
    if ext not in ("png", "jpg", "jpeg", "webp", "svg"):
        raise HTTPException(status_code=400, detail="Unsupported floor plan format. Use PNG, JPG, WEBP, or SVG.")
    fname = f"{venue_id}_{uuid.uuid4().hex[:8]}.{ext}"
    out_path = FLOORPLAN_UPLOAD_DIR / fname
    content = await file.read()
    out_path.write_bytes(content)
    url = f"/uploads/floorplans/{fname}"
    with get_db() as conn:
        conn.execute("UPDATE venues SET floorplan_url = ?, map_mode = 'floorplan' WHERE id = ?", (url, venue_id))
    return {"floorplan_url": url, "map_mode": "floorplan"}


@router.patch("/{venue_id}/map-mode")
def set_map_mode(
    venue_id: str,
    body: MapModeUpdate,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)
    if body.map_mode not in ("osm", "floorplan"):
        raise HTTPException(status_code=400, detail="map_mode must be 'osm' or 'floorplan'.")
    with get_db() as conn:
        conn.execute("UPDATE venues SET map_mode = ? WHERE id = ?", (body.map_mode, venue_id))
    return {"map_mode": body.map_mode}


@router.patch("/{venue_id}/settings")
def update_settings(
    venue_id: str,
    body: SettingsUpdate,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)
    now_iso = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute("SELECT * FROM settings WHERE venue_id = ?", (venue_id,)).fetchone()
        cur_d = dict(cur) if cur else {}
        conn.execute(
            """
            UPDATE settings
            SET auto_alert_enabled = ?, tts_enabled = ?, alert_cooldown_sec = ?,
                demo_simulation_enabled = ?, updated_at = ?
            WHERE venue_id = ?
            """,
            (
                int(body.auto_alert_enabled) if body.auto_alert_enabled is not None else cur_d.get("auto_alert_enabled", 1),
                int(body.tts_enabled) if body.tts_enabled is not None else cur_d.get("tts_enabled", 1),
                body.alert_cooldown_sec if body.alert_cooldown_sec is not None else cur_d.get("alert_cooldown_sec", 30),
                int(body.demo_simulation_enabled) if body.demo_simulation_enabled is not None else cur_d.get("demo_simulation_enabled", 0),
                now_iso,
                venue_id,
            ),
        )
        updated = dict(conn.execute("SELECT * FROM settings WHERE venue_id = ?", (venue_id,)).fetchone())
    return updated


@router.post("/{venue_id}/simulate")
def run_explicit_demo_simulation(
    venue_id: str,
    body: SimulationPayload,
    user: dict = Depends(require_roles("management_head")),
):
    """
    Explicitly labeled Demo Simulation Mode for zones without physical cameras connected.
    Never disguised as live AI — sets data_source='demo_simulation' and camera source_type='simulated'.
    """
    enforce_venue_access(user, venue_id)
    now_iso = utc_now_iso()
    triggered_alerts = []
    with get_db() as conn:
        conn.execute("UPDATE settings SET demo_simulation_enabled = ?, updated_at = ? WHERE venue_id = ?", (int(body.enabled), now_iso, venue_id))
        zones = [dict(r) for r in conn.execute("SELECT * FROM zones WHERE venue_id = ?", (venue_id,)).fetchall()]

        if not body.enabled:
            # Reset only simulated cameras back to offline without disturbing live webcam cameras
            conn.execute(
                """
                UPDATE cameras
                SET source_type = 'offline', status = 'offline', estimated_count = NULL, density_pct = NULL, last_updated_at = ?
                WHERE venue_id = ? AND source_type = 'simulated'
                """,
                (now_iso, venue_id),
            )
            for z in zones:
                if z["data_source"] == "demo_simulation":
                    conn.execute(
                        """
                        UPDATE zones
                        SET current_estimated_count = 0, current_density_pct = 0.0, current_status = 'green',
                            data_source = 'awaiting_camera', last_updated_at = ?
                        WHERE id = ?
                        """,
                        (now_iso, z["id"]),
                    )
            return {"enabled": False, "triggered_alerts": []}

        # Default explicit demo scenario if caller didn't pass custom counts
        default_ratios = {"north": 0.35, "east": 0.62, "west": 0.96, "south": 0.28}
        for z in zones:
            cam = conn.execute("SELECT * FROM cameras WHERE zone_id = ?", (z["id"],)).fetchone()
            # Do not overwrite an active live webcam feed
            if cam and cam["source_type"] == "webcam" and cam["status"] == "active":
                continue

            if body.zone_counts and (z["direction"] in body.zone_counts or z["id"] in body.zone_counts):
                cnt = int(body.zone_counts.get(z["direction"], body.zone_counts.get(z["id"], 0)))
            else:
                cnt = max(1, round(z["approved_capacity"] * default_ratios.get(z["direction"], 0.3)))

            pct, st = calculate_density(cnt, z["approved_capacity"], z)
            conn.execute(
                """
                UPDATE zones
                SET current_estimated_count = ?, current_density_pct = ?, current_status = ?,
                    data_source = 'demo_simulation', last_updated_at = ?
                WHERE id = ?
                """,
                (cnt, pct, st, now_iso, z["id"]),
            )
            if cam:
                conn.execute(
                    """
                    UPDATE cameras
                    SET source_type = 'simulated', status = 'active', estimated_count = ?, density_pct = ?,
                        error_message = NULL, last_updated_at = ?
                    WHERE id = ?
                    """,
                    (cnt, pct, now_iso, cam["id"]),
                )
            conn.execute(
                """
                INSERT INTO crowd_snapshots (id, venue_id, zone_id, estimated_count, density_pct, status, source, recorded_at)
                VALUES (?, ?, ?, ?, ?, ?, 'demo_simulation', ?)
                """,
                (str(uuid.uuid4()), venue_id, z["id"], cnt, pct, st, now_iso),
            )
            al = evaluate_and_trigger_alerts(conn, venue_id, z["id"])
            if al:
                triggered_alerts.append(al)

    return {"enabled": True, "triggered_alerts": triggered_alerts}


@router.post("/{venue_id}/instruction-templates")
def create_instruction_template(
    venue_id: str,
    body: InstructionTemplateCreate,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)
    if body.severity not in ("orange", "red"):
        raise HTTPException(status_code=400, detail="Severity must be 'orange' or 'red'.")
    tid = str(uuid.uuid4())
    now_iso = utc_now_iso()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO instruction_templates (id, venue_id, zone_id, severity, title, instruction_text, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (tid, venue_id, body.zone_id, body.severity, body.title.strip(), body.instruction_text.strip(), now_iso),
        )
        row = dict(conn.execute("SELECT * FROM instruction_templates WHERE id = ?", (tid,)).fetchone())
    return row
