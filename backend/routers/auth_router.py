from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from auth import create_access_token, get_current_user, verify_password
from config import SUPABASE_URL
from database import get_db

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


@router.post("/login")
def login(body: LoginRequest):
    email = body.email.strip().lower()
    with get_db() as conn:
        user = conn.execute(
            "SELECT * FROM users WHERE lower(email) = ?",
            (email,),
        ).fetchone()
        if not user or not verify_password(body.password, user["password_hash"]):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
        if not user["is_active"]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been deactivated by Super Admin.")

        user_dict = dict(user)
        venue = None
        if user_dict.get("venue_id"):
            v = conn.execute("SELECT id, name, venue_type, address, map_mode FROM venues WHERE id = ?", (user_dict["venue_id"],)).fetchone()
            if v:
                venue = dict(v)

        volunteer_profile = None
        if user_dict["role"] == "volunteer":
            vp = conn.execute("SELECT * FROM volunteers WHERE user_id = ?", (user_dict["id"],)).fetchone()
            if vp:
                volunteer_profile = dict(vp)

    token = create_access_token(user_dict)
    return {
        "access_token": token,
        "token_type": "bearer",
        "auth_mode": "supabase" if SUPABASE_URL else "local_rbac",
        "user": {
            "id": user_dict["id"],
            "email": user_dict["email"],
            "full_name": user_dict["full_name"],
            "role": user_dict["role"],
            "venue_id": user_dict["venue_id"],
            "assigned_zone_id": user_dict["assigned_zone_id"],
            "venue": venue,
            "volunteer_profile": volunteer_profile,
        },
    }


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    with get_db() as conn:
        venue = None
        if user.get("venue_id"):
            v = conn.execute("SELECT id, name, venue_type, address, map_mode FROM venues WHERE id = ?", (user["venue_id"],)).fetchone()
            if v:
                venue = dict(v)
        volunteer_profile = None
        if user["role"] == "volunteer":
            vp = conn.execute("SELECT * FROM volunteers WHERE user_id = ?", (user["id"],)).fetchone()
            if vp:
                volunteer_profile = dict(vp)
    return {
        **user,
        "venue": venue,
        "volunteer_profile": volunteer_profile,
        "auth_mode": "supabase" if SUPABASE_URL else "local_rbac",
    }
