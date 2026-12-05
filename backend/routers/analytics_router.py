import json
from typing import Optional

from fastapi import APIRouter, Depends

from auth import enforce_venue_access, require_roles
from database import get_db

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("")
def get_crowd_analytics(
    venue_id: str,
    date: Optional[str] = None,  # YYYY-MM-DD optional filter
    user: dict = Depends(require_roles("management_head")),
):
    enforce_venue_access(user, venue_id)
    with get_db() as conn:
        zones = [dict(r) for r in conn.execute("SELECT * FROM zones WHERE venue_id = ? ORDER BY direction", (venue_id,)).fetchall()]
        zone_map = {z["id"]: z for z in zones}

        snap_sql = "SELECT * FROM crowd_snapshots WHERE venue_id = ?"
        snap_params = [venue_id]
        if date:
            snap_sql += " AND substr(recorded_at, 1, 10) = ?"
            snap_params.append(date)
        snap_sql += " ORDER BY recorded_at ASC LIMIT 200"
        snapshots = [dict(r) for r in conn.execute(snap_sql, tuple(snap_params)).fetchall()]

        # Aggregate snapshots into time-ordered chart series
        series_map = {}
        for s in snapshots:
            ts_short = s["recorded_at"][11:16]  # HH:MM
            if ts_short not in series_map:
                series_map[ts_short] = {
                    "time": ts_short,
                    "recorded_at": s["recorded_at"],
                    "source": s["source"],
                    "north": 0,
                    "east": 0,
                    "west": 0,
                    "south": 0,
                    "total": 0,
                }
            z = zone_map.get(s["zone_id"])
            if z:
                series_map[ts_short][z["direction"]] = s["estimated_count"]
            series_map[ts_short]["total"] = (
                series_map[ts_short]["north"]
                + series_map[ts_short]["east"]
                + series_map[ts_short]["west"]
                + series_map[ts_short]["south"]
            )

        crowd_over_time = list(series_map.values())

        zone_comparison = [
            {
                "zone_id": z["id"],
                "name": z["name"],
                "direction": z["direction"],
                "estimated_count": z["current_estimated_count"],
                "approved_capacity": z["approved_capacity"],
                "density_pct": z["current_density_pct"],
                "status": z["current_status"],
                "data_source": z["data_source"],
            }
            for z in zones
        ]

        # Highest density periods from snapshots
        peak_snapshots = sorted(snapshots, key=lambda x: x["density_pct"], reverse=True)[:5]
        highest_periods = [
            {
                "zone_name": zone_map[p["zone_id"]]["name"] if p["zone_id"] in zone_map else "Zone",
                "recorded_at": p["recorded_at"],
                "estimated_count": p["estimated_count"],
                "density_pct": p["density_pct"],
                "status": p["status"],
                "source": p["source"],
            }
            for p in peak_snapshots
        ]

        alert_sql = "SELECT * FROM alerts WHERE venue_id = ?"
        alert_params = [venue_id]
        if date:
            alert_sql += " AND substr(created_at, 1, 10) = ?"
            alert_params.append(date)
        alert_sql += " ORDER BY created_at DESC"
        alerts = [dict(r) for r in conn.execute(alert_sql, tuple(alert_params)).fetchall()]

        alert_summary = {
            "total_alerts": len(alerts),
            "critical_alerts": sum(1 for a in alerts if a["severity"] == "red"),
            "high_alerts": sum(1 for a in alerts if a["severity"] == "orange"),
            "acknowledged": sum(1 for a in alerts if a["acknowledged"]),
            "pending": sum(1 for a in alerts if not a["acknowledged"]),
        }

        volunteers = [dict(r) for r in conn.execute("SELECT * FROM volunteers WHERE venue_id = ?", (venue_id,)).fetchall()]
        volunteer_status = {
            "total": len(volunteers),
            "available": sum(1 for v in volunteers if v["availability"] == "available"),
            "on_duty": sum(1 for v in volunteers if v["availability"] == "on_duty"),
            "responding": sum(1 for v in volunteers if v["availability"] == "responding"),
            "off_duty": sum(1 for v in volunteers if v["availability"] == "off_duty"),
        }

        vid_sql = """
            SELECT va.*, z.name AS zone_name
            FROM video_analyses va
            LEFT JOIN zones z ON va.zone_id = z.id
            WHERE va.venue_id = ?
        """
        vid_params = [venue_id]
        if date:
            vid_sql += " AND substr(va.created_at, 1, 10) = ?"
            vid_params.append(date)
        vid_sql += " ORDER BY va.created_at DESC LIMIT 20"
        video_history = []
        for r in conn.execute(vid_sql, tuple(vid_params)).fetchall():
            d = dict(r)
            d["timeline"] = json.loads(d.pop("timeline_json") or "[]")
            d["preview_frames"] = json.loads(d.pop("preview_frames_json") or "[]")
            video_history.append(d)

    return {
        "crowd_over_time": crowd_over_time,
        "zone_comparison": zone_comparison,
        "highest_periods": highest_periods,
        "alert_summary": alert_summary,
        "volunteer_status": volunteer_status,
        "video_history": video_history,
    }
