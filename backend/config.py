import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = BASE_DIR / "uploads"
VIDEO_UPLOAD_DIR = UPLOAD_DIR / "videos"
FRAME_UPLOAD_DIR = UPLOAD_DIR / "frames"
VOICE_UPLOAD_DIR = UPLOAD_DIR / "voice"
FLOORPLAN_UPLOAD_DIR = UPLOAD_DIR / "floorplans"

for directory in [
    DATA_DIR,
    DATA_DIR / "ultralytics",
    UPLOAD_DIR,
    VIDEO_UPLOAD_DIR,
    FRAME_UPLOAD_DIR,
    VOICE_UPLOAD_DIR,
    FLOORPLAN_UPLOAD_DIR,
]:
    directory.mkdir(parents=True, exist_ok=True)

os.environ.setdefault("YOLO_CONFIG_DIR", str(DATA_DIR / "ultralytics"))

DB_PATH = Path(os.getenv("DB_PATH", str(DATA_DIR / "crowdguard.db")))
JWT_SECRET = os.getenv("JWT_SECRET", "crowdguard-dev-secret-change-in-production-2026")
JWT_ALGORITHM = "HS256"
JWT_EXPIRES_HOURS = int(os.getenv("JWT_EXPIRES_HOURS", "24"))
YOLO_MODEL_PATH = os.getenv("YOLO_MODEL_PATH", "yolov8n.pt")

SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
