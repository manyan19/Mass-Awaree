# CrowdGuard AI — Crowd Management & AI-Powered Volunteer Coordination System

A full-stack security operations control-room web application for monitoring public venue crowd density, running live YOLOv8 people detection via browser webcam (`getUserMedia`) and uploaded CCTV video, managing volunteers, dispatching approved instructions with Text-to-Speech, and visualizing safe congestion-avoiding routes on an interactive Leaflet map.

## Architecture

- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide Icons, Leaflet, Recharts, Supabase JS client.
- **Backend (`backend/`)**: Python 3.12, FastAPI, OpenCV (`cv2`), Ultralytics YOLOv8 (`yolov8n.pt`), JWT RBAC, SQLite persistence (with full PostgreSQL + Supabase RLS schema in `supabase/schema.sql`).

## Running Locally

### 1. Start the FastAPI Backend
```powershell
cd backend
.\.venv\Scripts\uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Start the Vite Frontend (`localhost` for `getUserMedia` webcam & microphone access)
```powershell
npm.cmd --prefix frontend run dev -- --host localhost --port 5173
```

Open `http://localhost:5173` in Chrome/Edge.

## Pre-Seeded Demo Accounts

| Role | Email | Password | Assigned Venue |
| :--- | :--- | :--- | :--- |
| Crowd Management Head | `head.temple@crowdguard.ai` | `Head@123` | Sri Kashi Heritage Temple Complex |
| Crowd Management Head | `head.stadium@crowdguard.ai` | `Head@123` | Metro Central Arena & Stadium |
| Volunteer (West Zone) | `vol.west@crowdguard.ai` | `Vol@123` | Sri Kashi Heritage Temple Complex |
| Volunteer (North Zone) | `vol.north@crowdguard.ai` | `Vol@123` | Sri Kashi Heritage Temple Complex |
| Super Admin | `admin@crowdguard.ai` | `Admin@123` | Global Venues & Access Control |

## Key Safety & Privacy Guarantees

- **Strict Venue Isolation**: Management Heads can only access their assigned venue's cameras, video analyses, alerts, volunteers, and analytics (`403 Forbidden` enforced server-side on cross-venue access).
- **Privacy-First AI**: Uses COCO `person` detection only — zero facial recognition or individual identity tracking.
- **Approximate Counts & No Unique-Visitor Overclaiming**: Live and uploaded video counts are explicitly labeled as approximate simultaneous visible people.
- **No AI-Invented Emergency Directions**: Threshold alerts dispatch management-approved instruction templates and Dijkstra-computed safe routes avoiding overcrowded (`Orange`/`Red`) zones.
