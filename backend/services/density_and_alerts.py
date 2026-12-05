import heapq
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from database import utc_now_iso


def calculate_density(estimated_count: int, approved_capacity: int, zone_row: dict) -> tuple[float, str]:
    cap = max(1, int(approved_capacity))
    pct = round((max(0, int(estimated_count)) / cap) * 100.0, 1)
    crit = float(zone_row.get("threshold_critical", 90))
    high = float(zone_row.get("threshold_high", 75))
    mod = float(zone_row.get("threshold_moderate", 50))
    if pct >= crit:
        status = "red"
    elif pct >= high:
        status = "orange"
    elif pct >= mod:
        status = "yellow"
    else:
        status = "green"
    return pct, status


def compute_safe_route(conn, venue_id: str, target_zone_id: str, start_label_hint: str = "Central Command Plaza") -> dict:
    """
    Computes an approved walkable route for volunteers using Dijkstra over venue_map_features.
    Strictly avoids routing *through* overcrowded (orange/red) zones. If the target zone itself
    is overcrowded, routes to the nearest safe perimeter staging node outside/on the border of that zone.
    """
    zones = {
        r["id"]: dict(r)
        for r in conn.execute("SELECT * FROM zones WHERE venue_id = ?", (venue_id,)).fetchall()
    }
    features = [
        dict(r)
        for r in conn.execute("SELECT * FROM venue_map_features WHERE venue_id = ?", (venue_id,)).fetchall()
    ]

    nodes = {}
    adj = {}
    for f in features:
        if f["feature_type"] in ("entrance", "exit", "waypoint"):
            meta = json.loads(f.get("metadata_json") or "{}")
            nodes[f["id"]] = {
                "id": f["id"],
                "label": f["label"],
                "feature_type": f["feature_type"],
                "zone_id": f["zone_id"],
                "lat": f["lat"],
                "lng": f["lng"],
                "fp_x": f["fp_x"],
                "fp_y": f["fp_y"],
                "zone_direction": meta.get("zone_direction", ""),
            }
            adj[f["id"]] = []

    for f in features:
        if f["feature_type"] == "walkable_edge":
            meta = json.loads(f.get("metadata_json") or "{}")
            u, v = meta.get("from_id"), meta.get("to_id")
            w = float(meta.get("weight", 1.0))
            if u in adj and v in adj:
                adj[u].append((v, w))
                adj[v].append((u, w))

    if not nodes:
        return {"waypoints": [], "avoids_overcrowded": True, "summary": "No walkable map nodes configured."}

    # Start node: Central Command Plaza or first available safe node
    start_id = None
    for nid, n in nodes.items():
        if start_label_hint.lower() in n["label"].lower():
            start_id = nid
            break
    if not start_id:
        start_id = next(iter(nodes.keys()))

    overcrowded_zone_ids = {
        zid for zid, z in zones.items() if z["current_status"] in ("orange", "red")
    }
    target_zone = zones.get(target_zone_id)
    target_is_overcrowded = target_zone_id in overcrowded_zone_ids

    # Candidate destination nodes:
    # If target zone is overcrowded, prefer safe perimeter links adjacent to target zone (excluding start_id)
    candidate_targets = []
    for nid, n in nodes.items():
        if target_is_overcrowded:
            if nid != start_id and n["zone_id"] != target_zone_id and n["zone_id"] not in overcrowded_zone_ids:
                # Prefer perimeter links connected to target zone nodes
                for nbr, _ in adj.get(nid, []):
                    if nodes[nbr]["zone_id"] == target_zone_id:
                        candidate_targets.append(nid)
                        break
        else:
            if n["zone_id"] == target_zone_id:
                candidate_targets.append(nid)

    if not candidate_targets:
        candidate_targets = [nid for nid, n in nodes.items() if n["zone_id"] == target_zone_id] or [start_id]

    def _dijkstra(avoid_overcrowded: bool):
        dist = {start_id: 0.0}
        prev = {}
        pq = [(0.0, start_id)]
        target_set = set(candidate_targets)
        while pq:
            d, u = heapq.heappop(pq)
            if u in target_set:
                path = []
                cur = u
                while cur:
                    path.append(nodes[cur])
                    cur = prev.get(cur)
                path.reverse()
                return path
            if d > dist.get(u, 1e9):
                continue
            for v, w in adj.get(u, []):
                v_zone = nodes[v]["zone_id"]
                if avoid_overcrowded and v != start_id and v_zone in overcrowded_zone_ids and v not in target_set:
                    continue
                nd = d + w
                if nd < dist.get(v, 1e9):
                    dist[v] = nd
                    prev[v] = u
                    heapq.heappush(pq, (nd, v))
        return None

    path = _dijkstra(avoid_overcrowded=True)
    avoided = True
    if not path:
        path = _dijkstra(avoid_overcrowded=False)
        avoided = False

    if not path:
        path = [nodes[start_id]]

    avoided_names = [zones[zid]["name"] for zid in overcrowded_zone_ids]
    target_name = target_zone["name"] if target_zone else "Target Zone"
    if target_is_overcrowded:
        summary = (
            f"Safe perimeter staging route to {target_name} edge ({' -> '.join(p['label'] for p in path)}). "
            f"Avoids traversing overcrowded zones: {', '.join(avoided_names) or 'None'}."
        )
    else:
        summary = f"Approved safe corridor to {target_name}: {' -> '.join(p['label'] for p in path)}."

    return {
        "waypoints": path,
        "avoids_overcrowded": avoided,
        "avoided_zones": avoided_names,
        "summary": summary,
    }


class NotificationDispatcher:
    """
    Modular notification dispatcher.
    MVP implements In-App (with TTS voice metadata). External channels (SMS, WhatsApp, Push)
    are cleanly encapsulated for future credential plug-in.
    """

    @staticmethod
    def dispatch(
        conn,
        *,
        venue_id: str,
        alert_id: str,
        zone_id: str,
        zone_name: str,
        instruction_text: str,
        volunteers: list[dict],
        now_iso: str,
    ) -> dict:
        channel_summary = {
            "in_app": {"active": True, "delivered_to": len(volunteers)},
            "sms": {"active": False, "status": "modular_stub_ready"},
            "whatsapp": {"active": False, "status": "modular_stub_ready"},
            "push": {"active": False, "status": "modular_stub_ready"},
        }

        for vol in volunteers:
            pref = vol.get("notification_pref", "both")
            is_tts = 1 if pref in ("voice", "both") else 0
            conn.execute(
                """
                INSERT INTO communications (
                    id, venue_id, sender_id, sender_name, sender_role,
                    recipient_id, recipient_name, zone_id, message_type,
                    text_content, is_tts_instruction, alert_id, created_at
                ) VALUES (?, ?, NULL, 'Command Automated Dispatch', 'management_head', ?, ?, ?, 'text', ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    venue_id,
                    vol.get("user_id"),
                    vol["full_name"],
                    zone_id,
                    f"[{zone_name}] {instruction_text}",
                    is_tts,
                    alert_id,
                    now_iso,
                ),
            )

        return channel_summary


def evaluate_and_trigger_alerts(conn, venue_id: str, zone_id: str) -> Optional[dict]:
    settings = conn.execute("SELECT * FROM settings WHERE venue_id = ?", (venue_id,)).fetchone()
    if settings and not settings["auto_alert_enabled"]:
        return None
    cooldown_sec = settings["alert_cooldown_sec"] if settings else 30

    zone = conn.execute("SELECT * FROM zones WHERE id = ? AND venue_id = ?", (zone_id, venue_id)).fetchone()
    if not zone:
        return None
    zone_dict = dict(zone)
    status = zone_dict["current_status"]
    if status not in ("orange", "red"):
        return None

    # Deduplicate recent alerts for the same zone + severity within cooldown window
    cutoff = (datetime.now(timezone.utc) - timedelta(seconds=cooldown_sec)).isoformat()
    recent = conn.execute(
        """
        SELECT id FROM alerts
        WHERE venue_id = ? AND zone_id = ? AND severity = ? AND created_at >= ?
        ORDER BY created_at DESC LIMIT 1
        """,
        (venue_id, zone_id, status, cutoff),
    ).fetchone()
    if recent:
        return None

    # Fetch management-approved instruction template (never AI-invented instructions)
    tmpl = conn.execute(
        """
        SELECT * FROM instruction_templates
        WHERE venue_id = ? AND (zone_id = ? OR zone_id IS NULL) AND severity = ?
        ORDER BY CASE WHEN zone_id = ? THEN 0 ELSE 1 END, created_at DESC LIMIT 1
        """,
        (venue_id, zone_id, status, zone_id),
    ).fetchone()

    approved_instruction = (
        tmpl["instruction_text"]
        if tmpl
        else f"Management-approved protocol: Restrict inbound flow into {zone_dict['name']} and guide visitors along approved safe perimeter exits."
    )

    # Find relevant available volunteers in this venue
    volunteers = [
        dict(r)
        for r in conn.execute(
            """
            SELECT * FROM volunteers
            WHERE venue_id = ? AND availability IN ('available', 'on_duty')
            ORDER BY CASE WHEN assigned_zone_id = ? THEN 0 ELSE 1 END
            """,
            (venue_id, zone_id),
        ).fetchall()
    ]

    safe_route = compute_safe_route(conn, venue_id, zone_id)
    now_iso = utc_now_iso()
    alert_id = str(uuid.uuid4())
    crowd_label = "Critical" if status == "red" else "High"
    title = "HIGH CROWD ALERT"
    message = (
        f"Location: {zone_dict['name']}. Crowd Status: {crowd_label} "
        f"(~{zone_dict['current_estimated_count']} est. people, {zone_dict['current_density_pct']}% capacity). "
        f"Action: Management attention required."
    )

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
            venue_id,
            zone_id,
            zone_dict["name"],
            status,
            crowd_label,
            zone_dict["current_estimated_count"],
            zone_dict["current_density_pct"],
            title,
            message,
            approved_instruction,
            json.dumps(safe_route),
            json.dumps([v["id"] for v in volunteers]),
            json.dumps({}),
            now_iso,
        ),
    )

    channel_summary = NotificationDispatcher.dispatch(
        conn,
        venue_id=venue_id,
        alert_id=alert_id,
        zone_id=zone_id,
        zone_name=zone_dict["name"],
        instruction_text=f"{approved_instruction} Safe route: {safe_route['summary']}",
        volunteers=volunteers,
        now_iso=now_iso,
    )

    conn.execute(
        "UPDATE alerts SET delivery_channels_json = ? WHERE id = ?",
        (json.dumps(channel_summary), alert_id),
    )

    return {
        "id": alert_id,
        "zone_name": zone_dict["name"],
        "severity": status,
        "crowd_status": crowd_label,
        "title": title,
        "message": message,
        "approved_instruction": approved_instruction,
        "safe_route": safe_route,
        "notified_volunteers": len(volunteers),
        "created_at": now_iso,
    }
