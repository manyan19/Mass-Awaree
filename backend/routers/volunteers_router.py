import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import enforce_venue_access, get_current_user, hash_password, require_roles
from database import get_db, utc_now_iso

router = APIRouter(prefix="/api/volunteers", tags=["volunteers"])


class VolunteerCreate(BaseModel):
    venue_id: str
    full_name: str
    email: str
    password: str = "Vol@123"
    volunteer_code: str
    assigned_zone_id: str
    notification_pref: str = "both"


class VolunteerUpdate(BaseModel):
    assigned_zone_id: Optional[str] = None
    availability: Optional[str] = None
    notification_pref: Optional[str] = None


@router.get("")
def list_volunteers(venue_id: str, user: dict = Depends(get_current_user)):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT v.*, z.name AS assigned_zone_name, z.direction AS assigned_zone_direction
            FROM volunteers v
            LEFT JOIN zones z ON v.assigned_zone_id = z.id
            WHERE v.venue_id = ?
            ORDER BY v.volunteer_code
            """,
            (venue_id,),
        ).fetchall()
    items = [dict(r) for r in rows]
    if user["role"] == "volunteer":
        # Volunteers only see info necessary for their assigned duties
        return [
            {
                "id": v["id"],
                "user_id": v["user_id"],
                "volunteer_code": v["volunteer_code"],
                "full_name": v["full_name"],
                "assigned_zone_id": v["assigned_zone_id"],
                "assigned_zone_name": v["assigned_zone_name"],
                "availability": v["availability"],
                "notification_pref": v["notification_pref"] if v["user_id"] == user["id"] else None,
                "last_acknowledgement_at": v["last_acknowledgement_at"],
            }
            for v in items
        ]
    return items


@router.post("")
def create_volunteer(
    body: VolunteerCreate,
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, body.venue_id)
    if body.notification_pref not in ("text", "voice", "both"):
        raise HTTPException(status_code=400, detail="notification_pref must be text, voice, or both.")
    now_iso = utc_now_iso()
    user_id = str(uuid.uuid4())
    vol_id = str(uuid.uuid4())
    email = body.email.strip().lower()

    with get_db() as conn:
        existing = conn.execute("SELECT id FROM users WHERE lower(email) = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="An account with this email already exists.")
        zone = conn.execute("SELECT * FROM zones WHERE id = ? AND venue_id = ?", (body.assigned_zone_id, body.venue_id)).fetchone()
        if not zone:
            raise HTTPException(status_code=404, detail="Assigned zone not found in this venue.")
        cam = conn.execute("SELECT lat, lng, fp_x, fp_y FROM cameras WHERE zone_id = ?", (zone["id"],)).fetchone()
        lat = cam["lat"] if cam else 12.9716
        lng = cam["lng"] if cam else 77.5946
        fpx = cam["fp_x"] if cam else 500
        fpy = cam["fp_y"] if cam else 350

        conn.execute(
            """
            INSERT INTO users (id, email, password_hash, full_name, role, venue_id, assigned_zone_id, is_active, created_at)
            VALUES (?, ?, ?, ?, 'volunteer', ?, ?, 1, ?)
            """,
            (user_id, email, hash_password(body.password), body.full_name.strip(), body.venue_id, body.assigned_zone_id, now_iso),
        )
        conn.execute(
            """
            INSERT INTO volunteers (
                id, user_id, volunteer_code, full_name, venue_id, assigned_zone_id,
                availability, notification_pref, lat, lng, fp_x, fp_y
            ) VALUES (?, ?, ?, ?, ?, ?, 'available', ?, ?, ?, ?, ?)
            """,
            (vol_id, user_id, body.volunteer_code.strip().upper(), body.full_name.strip(), body.venue_id, body.assigned_zone_id, body.notification_pref, lat, lng, fpx, fpy),
        )
        created = dict(
            conn.execute(
                """
                SELECT v.*, z.name AS assigned_zone_name
                FROM volunteers v LEFT JOIN zones z ON v.assigned_zone_id = z.id
                WHERE v.id = ?
                """,
                (vol_id,),
            ).fetchone()
        )
    return created


@router.patch("/{vol_id}")
def update_volunteer(
    vol_id: str,
    body: VolunteerUpdate,
    user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        vol = conn.execute("SELECT * FROM volunteers WHERE id = ?", (vol_id,)).fetchone()
        if not vol:
            raise HTTPException(status_code=404, detail="Volunteer not found.")
        enforce_venue_access(user, vol["venue_id"])

        # Volunteers can update their own availability and notification_pref, but not zone assignment
        if user["role"] == "volunteer":
            if vol["user_id"] != user["id"]:
                raise HTTPException(status_code=403, detail="Volunteers can only update their own status and notification preferences.")
            if body.assigned_zone_id is not None:
                raise HTTPException(status_code=403, detail="Only Management Head or Super Admin can change zone assignment.")

        new_zone = body.assigned_zone_id if body.assigned_zone_id is not None else vol["assigned_zone_id"]
        new_avail = body.availability if body.availability is not None else vol["availability"]
        new_pref = body.notification_pref if body.notification_pref is not None else vol["notification_pref"]

        if new_avail not in ("available", "on_duty", "responding", "off_duty"):
            raise HTTPException(status_code=400, detail="Invalid availability value.")
        if new_pref not in ("text", "voice", "both"):
            raise HTTPException(status_code=400, detail="Invalid notification preference.")

        lat, lng, fpx, fpy = vol["lat"], vol["lng"], vol["fp_x"], vol["fp_y"]
        if body.assigned_zone_id and body.assigned_zone_id != vol["assigned_zone_id"]:
            cam = conn.execute("SELECT lat, lng, fp_x, fp_y FROM cameras WHERE zone_id = ?", (new_zone,)).fetchone()
            if cam:
                lat, lng, fpx, fpy = cam["lat"], cam["lng"], cam["fp_x"], cam["fp_y"]
            conn.execute("UPDATE users SET assigned_zone_id = ? WHERE id = ?", (new_zone, vol["user_id"]))

        conn.execute(
            """
            UPDATE volunteers
            SET assigned_zone_id = ?, availability = ?, notification_pref = ?, lat = ?, lng = ?, fp_x = ?, fp_y = ?
            WHERE id = ?
            """,
            (new_zone, new_avail, new_pref, lat, lng, fpx, fpy, vol_id),
        )
        updated = dict(
            conn.execute(
                "SELECT v.*, z.name AS assigned_zone_name FROM volunteers v LEFT JOIN zones z ON v.assigned_zone_id = z.id WHERE v.id = ?",
                (vol_id,),
            ).fetchone()
        )
    return updated
