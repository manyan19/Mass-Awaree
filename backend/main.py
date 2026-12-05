from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from auth import hash_password
from config import UPLOAD_DIR
from database import init_db, seed_initial_data
from routers import (
    admin_router,
    ai_router,
    alerts_router,
    auth_router,
    comms_router,
    analytics_router,
    venues_router,
    videos_router,
    volunteers_router,
)

app = FastAPI(
    title="CrowdGuard AI Control Room API",
    version="1.0.0",
    description="Crowd Management & AI-Powered Volunteer Coordination Backend",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()
    seed_initial_data(hash_password)


app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.include_router(auth_router.router)
app.include_router(venues_router.router)
app.include_router(ai_router.router)
app.include_router(videos_router.router)
app.include_router(alerts_router.router)
app.include_router(volunteers_router.router)
app.include_router(comms_router.router)
app.include_router(analytics_router.router)
app.include_router(admin_router.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "crowdguard-backend"}
