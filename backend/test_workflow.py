"""
End-to-end verification script for CrowdGuard AI FastAPI backend:
Tests RBAC, strict venue isolation, live frame YOLO detection, uploaded CCTV video analysis,
crowd density calculation, safe routing avoiding overcrowded zones, automatic alert generation,
volunteer acknowledgement, voice/text comms, analytics, and Super Admin provisioning.
"""
import io
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def login(email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return res.json()


def auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def make_synthetic_frame_with_people_or_blank(width=640, height=480) -> bytes:
    # Try to draw simple human-like shapes or download/generate test frame;
    # Regardless of count (0+), YOLO + OpenCV must process without crashing.
    img = np.zeros((height, width, 3), dtype=np.uint8)
    img[:] = (28, 34, 48)
    cv2.putText(img, "CCTV TEST FRAME", (30, 50), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (200, 220, 240), 2)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


def make_test_mp4(path: Path, frames: int = 30, fps: int = 15):
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(path), fourcc, fps, (640, 480))
    assert writer.isOpened(), "Failed to create test MP4 video"
    for i in range(frames):
        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        frame[:] = (20 + (i % 30), 30, 45)
        cv2.putText(frame, f"Frame {i}", (40, 60), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (220, 240, 255), 2)
        writer.write(frame)
    writer.release()


def run_all_tests():
    # Trigger startup event via TestClient context
    with TestClient(app) as tc:
        # 1. Health & AI Health
        r = tc.get("/api/health")
        assert r.status_code == 200
        ai_h = tc.get("/api/ai/health").json()
        print("AI Health:", ai_h)
        assert ai_h["status"] == "ready", f"YOLO model failed to load: {ai_h}"

        # 2. Login as Temple Management Head, Stadium Management Head, Volunteer, Super Admin
        temple_head = tc.post("/api/auth/login", json={"email": "head.temple@crowdguard.ai", "password": "Head@123"}).json()
        stadium_head = tc.post("/api/auth/login", json={"email": "head.stadium@crowdguard.ai", "password": "Head@123"}).json()
        vol_west = tc.post("/api/auth/login", json={"email": "vol.west@crowdguard.ai", "password": "Vol@123"}).json()
        super_admin = tc.post("/api/auth/login", json={"email": "admin@crowdguard.ai", "password": "Admin@123"}).json()

        temple_id = temple_head["user"]["venue_id"]
        stadium_id = stadium_head["user"]["venue_id"]
        assert temple_id != stadium_id

        # 3. Strict Venue Isolation & Role Access Checks
        # Temple head cannot access Stadium overview
        r_cross = tc.get(f"/api/venues/{stadium_id}/overview", headers=auth_headers(temple_head["access_token"]))
        assert r_cross.status_code == 403, f"Expected 403 on cross-venue access, got {r_cross.status_code}"

        # Volunteer cannot view private camera feeds
        r_vol = tc.get(f"/api/venues/{temple_id}/overview", headers=auth_headers(vol_west["access_token"]))
        assert r_vol.status_code == 200
        assert r_vol.json()["cameras"] == [], "Volunteer should not receive private camera feeds!"

        # Temple head CAN view own overview and 4 cameras
        overview = tc.get(f"/api/venues/{temple_id}/overview", headers=auth_headers(temple_head["access_token"])).json()
        assert len(overview["zones"]) == 4
        assert len(overview["cameras"]) == 4
        west_zone = next(z for z in overview["zones"] if z["direction"] == "west")
        west_cam = next(c for c in overview["cameras"] if c["zone_id"] == west_zone["id"])

        # 4. Live AI frame detection endpoint (real OpenCV + YOLO)
        jpg_bytes = make_synthetic_frame_with_people_or_blank()
        r_det = tc.post(
            "/api/ai/detect-frame",
            headers=auth_headers(temple_head["access_token"]),
            data={"venue_id": temple_id, "camera_id": west_cam["id"]},
            files={"frame": ("webcam.jpg", jpg_bytes, "image/jpeg")},
        )
        assert r_det.status_code == 200, f"Frame detection failed: {r_det.text}"
        det_json = r_det.json()
        assert "estimated_count" in det_json and det_json["approximate"] is True
        print("Live frame YOLO test:", det_json["estimated_count"], "ms:", det_json["processing_ms"])

        # Stop camera (returns camera to offline state)
        r_stop = tc.post(
            "/api/ai/camera-state",
            headers=auth_headers(temple_head["access_token"]),
            json={"venue_id": temple_id, "camera_id": west_cam["id"], "status": "offline"},
        )
        assert r_stop.status_code == 200

        # 5. CCTV Video Upload & Processing Pipeline
        tmp_vid = Path("data/test_sample.mp4")
        make_test_mp4(tmp_vid, frames=30, fps=15)
        with open(tmp_vid, "rb") as f:
            r_vid = tc.post(
                "/api/videos/analyze",
                headers=auth_headers(temple_head["access_token"]),
                data={"venue_id": temple_id, "zone_id": west_zone["id"]},
                files={"file": ("test_sample.mp4", f, "video/mp4")},
            )
        assert r_vid.status_code == 200, f"Video upload failed: {r_vid.text}"
        job_id = r_vid.json()["job_id"]

        job_res = None
        for _ in range(30):
            job_res = tc.get(f"/api/videos/{job_id}", headers=auth_headers(temple_head["access_token"])).json()
            if job_res["status"] in ("completed", "failed"):
                break
            time.sleep(0.5)
        assert job_res and job_res["status"] == "completed", f"Video job did not complete: {job_res}"
        assert len(job_res["timeline"]) >= 1
        assert len(job_res["preview_frames"]) >= 1
        print("Video analysis completed:", job_res["classification"], "sampled:", job_res["sampled_frames"])
        tmp_vid.unlink(missing_ok=True)

        # 6. Explicit Demo Simulation -> West Zone becomes Critical (Red) -> Triggers Alert + Safe Route
        r_sim = tc.post(
            f"/api/venues/{temple_id}/simulate",
            headers=auth_headers(temple_head["access_token"]),
            json={"enabled": True, "zone_counts": {"north": 2, "east": 6, "west": 4, "south": 3}},
        )
        assert r_sim.status_code == 200
        sim_data = r_sim.json()
        print("Simulation triggered alerts:", len(sim_data["triggered_alerts"]))
        assert len(sim_data["triggered_alerts"]) >= 1

        # Verify Safe Route avoids overcrowded West Zone
        r_route = tc.get(
            f"/api/venues/{temple_id}/safe-route?target_zone_id={west_zone['id']}",
            headers=auth_headers(vol_west["access_token"]),
        )
        assert r_route.status_code == 200
        route_data = r_route.json()
        assert route_data["avoids_overcrowded"] is True
        print("Safe route:", route_data["summary"])

        # 7. Volunteer Acknowledges Alert & Management Manual Dispatch
        alerts = tc.get(f"/api/alerts?venue_id={temple_id}", headers=auth_headers(vol_west["access_token"])).json()
        assert len(alerts) >= 1
        first_alert_id = alerts[0]["id"]
        r_ack = tc.post(
            f"/api/alerts/{first_alert_id}/acknowledge",
            headers=auth_headers(vol_west["access_token"]),
        )
        assert r_ack.status_code == 200
        assert r_ack.json()["acknowledged"] == 1

        r_manual = tc.post(
            "/api/alerts/manual",
            headers=auth_headers(temple_head["access_token"]),
            json={
                "venue_id": temple_id,
                "zone_id": west_zone["id"],
                "severity": "red",
                "instruction_text": "Maintain West perimeter barricade.",
            },
        )
        assert r_manual.status_code == 200, f"Manual alert failed: {r_manual.text}"

        # 8. Voice & Text Communication
        r_txt = tc.post(
            "/api/comms/text",
            headers=auth_headers(vol_west["access_token"]),
            json={"venue_id": temple_id, "text_content": "Arrived at West perimeter gate, diverting crowd."},
        )
        assert r_txt.status_code == 200

        r_voice = tc.post(
            "/api/comms/voice",
            headers=auth_headers(vol_west["access_token"]),
            data={"venue_id": temple_id, "duration_sec": "3.5", "text_note": "West Gate audio report"},
            files={"audio": ("note.webm", b"RIFF0000WAVEfmt ", "audio/webm")},
        )
        assert r_voice.status_code == 200
        assert r_voice.json()["audio_url"].startswith("/uploads/voice/")

        # 9. Crowd Analytics
        r_ana = tc.get(f"/api/analytics?venue_id={temple_id}", headers=auth_headers(temple_head["access_token"]))
        assert r_ana.status_code == 200
        assert r_ana.json()["alert_summary"]["acknowledged"] >= 1

        # 10. Super Admin Overview
        r_adm = tc.get("/api/admin/overview", headers=auth_headers(super_admin["access_token"]))
        assert r_adm.status_code == 200
        assert len(r_adm.json()["venues"]) >= 2

        # Turn off demo simulation after test
        tc.post(
            f"/api/venues/{temple_id}/simulate",
            headers=auth_headers(temple_head["access_token"]),
            json={"enabled": False},
        )

    print("ALL END-TO-END TESTS PASSED SUCCESSFULLY!")


if __name__ == "__main__":
    run_all_tests()
