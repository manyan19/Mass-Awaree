import json
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import enforce_venue_access, get_current_user, require_roles
from database import get_db, utc_now_iso
from services.density_and_alerts import NotificationDispatcher, compute_safe_route

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class ManualAlertRequest(BaseModel):
    venue_id: str
    zone_id: str
    severity: str = "orange"
    instruction_text: str
    volunteer_ids: Optional[list[str]] = None


@router.get("")
def list_alerts(venue_id: str, user: dict = Depends(get_current_user)):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM alerts WHERE venue_id = ? ORDER BY created_at DESC LIMIT 50",
            (venue_id,),
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["safe_route"] = json.loads(d.pop("safe_route_json") or "{}")
        d["target_volunteer_ids"] = json.loads(d.get("target_volunteer_ids") or "[]")
        d["delivery_channels"] = json.loads(d.pop("delivery_channels_json") or "{}")
        out.append(d)
    return out


@router.post("/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: str, user: dict = Depends(get_current_user)):
    now_iso = utc_now_iso()
    with get_db() as conn:
        row = conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alert not found.")
        enforce_venue_access(user, row["venue_id"])
        conn.execute(
            """
            UPDATE alerts
            SET acknowledged = 1, acknowledged_by = ?, acknowledged_at = ?
            WHERE id = ?
            """,
            (user["full_name"], now_iso, alert_id),
        )
        if user["role"] == "volunteer":
            conn.execute(
                "UPDATE volunteers SET last_acknowledgement_at = ?, availability = 'responding' WHERE user_id = ?",
                (now_iso, user["id"]),
            )
        updated = dict(conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone())
        updated["safe_route"] = json.loads(updated.pop("safe_route_json") or "{}")
        updated["target_volunteer_ids"] = json.loads(updated.get("target_volunteer_ids") or "[]")
        updated["delivery_channels"] = json.loads(updated.pop("delivery_channels_json") or "{}")
    return updated


@router.post("/manual")
def send_manual_instruction_alert(
    body: ManualAlertRequest,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, body.venue_id)
    if body.severity not in ("yellow", "orange", "red"):
        raise HTTPException(status_code=400, detail="Severity must be yellow, orange, or red.")
    now_iso = utc_now_iso()
    alert_id = str(uuid.uuid4())
    with get_db() as conn:
        zone = conn.execute("SELECT * FROM zones WHERE id = ? AND venue_id = ?", (body.zone_id, body.venue_id)).fetchone()
        if not zone:
            raise HTTPException(status_code=404, detail="Zone not found.")
        z = dict(zone)

        if body.volunteer_ids:
            placeholders = ",".join("?" for _ in body.volunteer_ids)
            volunteers = [
                dict(r)
                for r in conn.execute(
                    f"SELECT * FROM volunteers WHERE venue_id = ? AND id IN ({placeholders})",
                    (body.venue_id, *body.volunteer_ids),
                ).fetchall()
            ]
        else:
            volunteers = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM volunteers WHERE venue_id = ? AND availability != 'off_duty'",
                    (body.venue_id,),
                ).fetchall()
            ]

        safe_route = compute_safe_route(conn, body.venue_id, body.zone_id)
        crowd_label = "Critical" if body.severity == "red" else ("High" if body.severity == "orange" else "Moderate")

        conn.execute(
            """
            INSERT INTO alerts (
                id, venue_id, zone_id, zone_name, severity, crowd_status,
                estimated_count, density_pct, title, message, approved_instruction,
                safe_route_json, target_volunteer_ids, delivery_channels_json,
                acknowledged, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                alert_id,
                body.venue_id,
                body.zone_id,
                z["name"],
                body.severity,
                crowd_label,
                z["current_estimated_count"],
                z["current_density_pct"],
                "MANAGEMENT INSTRUCTION DISPATCH",
                f"Location: {z['name']}. Crowd Status: {crowd_label}. Dispatched by {user['full_name']}.",
                body.instruction_text.strip(),
                json.dumps(safe_route),
                json.dumps([v["id"] for v in volunteers]),
                json.dumps({}),
                now_iso,
            ),
        )

        channels = NotificationDispatcher.dispatch(
            conn,
            venue_id=body.venue_id,
            alert_id=alert_id,
            zone_id=body.zone_id,
            zone_name=z["name"],
            instruction_text=f"{body.instruction_text.strip()} Safe route: {safe_route['summary']}",
            volunteers=volunteers,
            now_iso=now_iso,
        )

        conn.execute(
            "UPDATE alerts SET delivery_channels_json = ? WHERE id = ?",
            (json.dumps(channels), alert_id),
        )
        created = dict(conn.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)).fetchone())
        created["safe_route"] = json.loads(created.pop("safe_route_json") or "{}")
        created["target_volunteer_ids"] = json.loads(created.get("target_volunteer_ids") or "[]")
        created["delivery_channels"] = json.loads(created.pop("delivery_channels_json") or "{}")
    return created
