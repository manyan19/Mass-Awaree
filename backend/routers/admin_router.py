import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import hash_password, require_roles
from database import _create_venue_bundle, get_db, utc_now_iso

router = APIRouter(prefix="/api/admin", tags=["super_admin"])


class CreateVenueRequest(BaseModel):
    name: str
    venue_type: str = "public_event"
    address: str = ""
    latitude: float = 12.9716
    longitude: float = 77.5946
    north_capacity: int = 100
    east_capacity: int = 100
    west_capacity: int = 100
    south_capacity: int = 100


class CreateManagementRequest(BaseModel):
    full_name: str
    email: str
    password: str
    venue_id: str


class AdminCreateVolunteerRequest(BaseModel):
    full_name: str
    email: str
    password: str
    volunteer_code: str
    venue_id: str
    assigned_zone_id: str
    notification_pref: str = "both"


class UpdateUserAccessRequest(BaseModel):
    is_active: Optional[bool] = None
    venue_id: Optional[str] = None
    assigned_zone_id: Optional[str] = None


@router.get("/overview")
def admin_overview(user: dict = Depends(require_roles("super_admin"))):
    with get_db() as conn:
        venues = [dict(r) for r in conn.execute("SELECT * FROM venues ORDER BY created_at DESC").fetchall()]
        for v in venues:
            v["zones"] = [
                dict(z)
                for z in conn.execute(
                    "SELECT id, name, direction, approved_capacity FROM zones WHERE venue_id = ? ORDER BY direction",
                    (v["id"],),
                ).fetchall()
            ]
        users = [
            dict(r)
            for r in conn.execute(
                """
                SELECT u.id, u.email, u.full_name, u.role, u.venue_id, u.assigned_zone_id, u.is_active, u.created_at,
                       v.name AS venue_name, z.name AS zone_name
                FROM users u
                LEFT JOIN venues v ON u.venue_id = v.id
                LEFT JOIN zones z ON u.assigned_zone_id = z.id
                ORDER BY u.created_at DESC
                """
            ).fetchall()
        ]
        volunteers = [
            dict(r)
            for r in conn.execute(
                """
                SELECT vol.*, v.name AS venue_name, z.name AS zone_name
                FROM volunteers vol
                LEFT JOIN venues v ON vol.venue_id = v.id
                LEFT JOIN zones z ON vol.assigned_zone_id = z.id
                ORDER BY vol.volunteer_code
                """
            ).fetchall()
        ]
    return {"venues": venues, "users": users, "volunteers": volunteers}


@router.post("/venues")
def create_venue(body: CreateVenueRequest, user: dict = Depends(require_roles("super_admin"))):
    if body.venue_type not in ("temple", "stadium", "railway_station", "shopping_centre", "public_event"):
        raise HTTPException(status_code=400, detail="Invalid venue_type.")
    vid = str(uuid.uuid4())
    now_iso = utc_now_iso()
    with get_db() as conn:
        _create_venue_bundle(
            conn,
            venue_id=vid,
            name=body.name.strip(),
            venue_type=body.venue_type,
            address=body.address.strip(),
            lat=body.latitude,
            lng=body.longitude,
            capacities={
                "north": max(1, body.north_capacity),
                "east": max(1, body.east_capacity),
                "west": max(1, body.west_capacity),
                "south": max(1, body.south_capacity),
            },
            now_iso=now_iso,
        )
        venue = dict(conn.execute("SELECT * FROM venues WHERE id = ?", (vid,)).fetchone())
        venue["zones"] = [dict(z) for z in conn.execute("SELECT id, name, direction, approved_capacity FROM zones WHERE venue_id = ?", (vid,)).fetchall()]
    return venue


@router.post("/management-accounts")
def create_management_account(body: CreateManagementRequest, user: dict = Depends(require_roles("super_admin"))):
    email = body.email.strip().lower()
    now_iso = utc_now_iso()
    uid = str(uuid.uuid4())
    with get_db() as conn:
        if conn.execute("SELECT id FROM users WHERE lower(email) = ?", (email,)).fetchone():
            raise HTTPException(status_code=400, detail="Email already registered.")
        if not conn.execute("SELECT id FROM venues WHERE id = ?", (body.venue_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Venue not found.")
        conn.execute(
            """
            INSERT INTO users (id, email, password_hash, full_name, role, venue_id, is_active, created_at)
            VALUES (?, ?, ?, ?, 'management_head', ?, 1, ?)
            """,
            (uid, email, hash_password(body.password), body.full_name.strip(), body.venue_id, now_iso),
        )
        created = dict(
            conn.execute(
                "SELECT id, email, full_name, role, venue_id, is_active, created_at FROM users WHERE id = ?",
                (uid,),
            ).fetchone()
        )
    return created


@router.post("/volunteers")
def register_volunteer(body: AdminCreateVolunteerRequest, user: dict = Depends(require_roles("super_admin"))):
    email = body.email.strip().lower()
    now_iso = utc_now_iso()
    uid = str(uuid.uuid4())
    vol_id = str(uuid.uuid4())
    with get_db() as conn:
        if conn.execute("SELECT id FROM users WHERE lower(email) = ?", (email,)).fetchone():
            raise HTTPException(status_code=400, detail="Email already registered.")
        zone = conn.execute("SELECT * FROM zones WHERE id = ? AND venue_id = ?", (body.assigned_zone_id, body.venue_id)).fetchone()
        if not zone:
            raise HTTPException(status_code=404, detail="Zone not found in selected venue.")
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
            (uid, email, hash_password(body.password), body.full_name.strip(), body.venue_id, body.assigned_zone_id, now_iso),
        )
        conn.execute(
            """
            INSERT INTO volunteers (
                id, user_id, volunteer_code, full_name, venue_id, assigned_zone_id,
                availability, notification_pref, lat, lng, fp_x, fp_y
            ) VALUES (?, ?, ?, ?, ?, ?, 'available', ?, ?, ?, ?, ?)
            """,
            (vol_id, uid, body.volunteer_code.strip().upper(), body.full_name.strip(), body.venue_id, body.assigned_zone_id, body.notification_pref, lat, lng, fpx, fpy),
        )
    return {"id": vol_id, "user_id": uid, "email": email, "full_name": body.full_name.strip(), "volunteer_code": body.volunteer_code.strip().upper()}


@router.patch("/users/{target_user_id}")
def update_user_access(target_user_id: str, body: UpdateUserAccessRequest, user: dict = Depends(require_roles("super_admin"))):
    with get_db() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (target_user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="User not found.")
        t = dict(target)
        new_active = int(body.is_active) if body.is_active is not None else t["is_active"]
        new_venue = body.venue_id if body.venue_id is not None else t["venue_id"]
        new_zone = body.assigned_zone_id if body.assigned_zone_id is not None else t["assigned_zone_id"]

        conn.execute(
            "UPDATE users SET is_active = ?, venue_id = ?, assigned_zone_id = ? WHERE id = ?",
            (new_active, new_venue, new_zone, target_user_id),
        )
        if t["role"] == "volunteer":
            conn.execute(
                "UPDATE volunteers SET venue_id = ?, assigned_zone_id = ? WHERE user_id = ?",
                (new_venue, new_zone, target_user_id),
            )
        updated = dict(
            conn.execute(
                "SELECT id, email, full_name, role, venue_id, assigned_zone_id, is_active FROM users WHERE id = ?",
                (target_user_id,),
            ).fetchone()
        )
    return updated
