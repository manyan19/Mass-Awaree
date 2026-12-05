import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from auth import enforce_venue_access, get_current_user
from config import VOICE_UPLOAD_DIR
from database import get_db, utc_now_iso

router = APIRouter(prefix="/api/comms", tags=["communications"])


class TextMessageRequest(BaseModel):
    venue_id: str
    text_content: str
    recipient_id: Optional[str] = None
    recipient_name: Optional[str] = None
    zone_id: Optional[str] = None
    is_tts_instruction: bool = False


@router.get("")
def list_communications(venue_id: str, user: dict = Depends(get_current_user)):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        if user["role"] == "volunteer":
            # Volunteer sees messages sent by them, addressed to them, or broadcast to all/their zone
            rows = conn.execute(
                """
                SELECT * FROM communications
                WHERE venue_id = ?
                  AND (
                    sender_id = ?
                    OR recipient_id = ?
                    OR recipient_id IS NULL
                  )
                ORDER BY created_at DESC
                LIMIT 80
                """,
                (venue_id, user["id"], user["id"]),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM communications WHERE venue_id = ? ORDER BY created_at DESC LIMIT 80",
                (venue_id,),
            ).fetchall()
    return [dict(r) for r in rows]


@router.post("/text")
def send_text_message(body: TextMessageRequest, user: dict = Depends(get_current_user)):
    enforce_venue_access(user, body.venue_id)
    content = body.text_content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="Message content cannot be empty.")

    cid = str(uuid.uuid4())
    now_iso = utc_now_iso()
    with get_db() as conn:
        recipient_name = body.recipient_name
        if body.recipient_id and not recipient_name:
            u = conn.execute("SELECT full_name FROM users WHERE id = ?", (body.recipient_id,)).fetchone()
            if u:
                recipient_name = u["full_name"]

        conn.execute(
            """
            INSERT INTO communications (
                id, venue_id, sender_id, sender_name, sender_role,
                recipient_id, recipient_name, zone_id, message_type,
                text_content, is_tts_instruction, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'text', ?, ?, ?)
            """,
            (
                cid,
                body.venue_id,
                user["id"],
                user["full_name"],
                user["role"],
                body.recipient_id,
                recipient_name or ("Command Head" if user["role"] == "volunteer" else "All Venue Volunteers"),
                body.zone_id,
                content,
                1 if body.is_tts_instruction else 0,
                now_iso,
            ),
        )
        created = dict(conn.execute("SELECT * FROM communications WHERE id = ?", (cid,)).fetchone())
    return created


@router.post("/voice")
async def upload_voice_message(
    venue_id: str = Form(...),
    duration_sec: float = Form(0.0),
    recipient_id: Optional[str] = Form(None),
    recipient_name: Optional[str] = Form(None),
    zone_id: Optional[str] = Form(None),
    text_note: Optional[str] = Form(None),
    audio: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    enforce_venue_access(user, venue_id)
    raw = await audio.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Recorded audio file is empty.")

    ext = (audio.filename or "voice.webm").split(".")[-1].lower()
    if ext not in ("webm", "ogg", "wav", "mp3", "m4a", "mp4"):
        ext = "webm"

    cid = str(uuid.uuid4())
    fname = f"{cid}.{ext}"
    (VOICE_UPLOAD_DIR / fname).write_bytes(raw)
    audio_url = f"/uploads/voice/{fname}"
    now_iso = utc_now_iso()

    with get_db() as conn:
        rec_name = recipient_name
        if recipient_id and not rec_name:
            u = conn.execute("SELECT full_name FROM users WHERE id = ?", (recipient_id,)).fetchone()
            if u:
                rec_name = u["full_name"]

        conn.execute(
            """
            INSERT INTO communications (
                id, venue_id, sender_id, sender_name, sender_role,
                recipient_id, recipient_name, zone_id, message_type,
                text_content, audio_url, duration_sec, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'voice', ?, ?, ?, ?)
            """,
            (
                cid,
                venue_id,
                user["id"],
                user["full_name"],
                user["role"],
                recipient_id,
                rec_name or ("Command Head" if user["role"] == "volunteer" else "All Venue Volunteers"),
                zone_id,
                text_note.strip() if text_note else None,
                audio_url,
                round(max(0.1, float(duration_sec)), 1),
                now_iso,
            ),
        )
        created = dict(conn.execute("SELECT * FROM communications WHERE id = ?", (cid,)).fetchone())
    return created
