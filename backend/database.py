import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

from config import DB_PATH


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_db():
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS venues (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                venue_type TEXT NOT NULL,
                address TEXT NOT NULL DEFAULT '',
                latitude REAL NOT NULL DEFAULT 12.9716,
                longitude REAL NOT NULL DEFAULT 77.5946,
                map_mode TEXT NOT NULL DEFAULT 'osm',
                floorplan_url TEXT,
                floorplan_width INTEGER NOT NULL DEFAULT 1000,
                floorplan_height INTEGER NOT NULL DEFAULT 700,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('super_admin', 'management_head', 'volunteer')),
                venue_id TEXT REFERENCES venues(id) ON DELETE SET NULL,
                assigned_zone_id TEXT,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS zones (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                direction TEXT NOT NULL CHECK(direction IN ('north', 'east', 'west', 'south')),
                approved_capacity INTEGER NOT NULL DEFAULT 100,
                threshold_moderate INTEGER NOT NULL DEFAULT 50,
                threshold_high INTEGER NOT NULL DEFAULT 75,
                threshold_critical INTEGER NOT NULL DEFAULT 90,
                current_estimated_count INTEGER NOT NULL DEFAULT 0,
                current_density_pct REAL NOT NULL DEFAULT 0.0,
                current_status TEXT NOT NULL DEFAULT 'green',
                data_source TEXT NOT NULL DEFAULT 'awaiting_camera',
                polygon_json TEXT NOT NULL DEFAULT '[]',
                floorplan_bounds_json TEXT NOT NULL DEFAULT '[]',
                last_updated_at TEXT NOT NULL,
                UNIQUE(venue_id, direction)
            );

            CREATE TABLE IF NOT EXISTS cameras (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                zone_label TEXT NOT NULL,
                source_type TEXT NOT NULL DEFAULT 'offline',
                status TEXT NOT NULL DEFAULT 'offline',
                estimated_count INTEGER,
                density_pct REAL,
                error_message TEXT,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                fp_x REAL NOT NULL,
                fp_y REAL NOT NULL,
                last_updated_at TEXT
            );

            CREATE TABLE IF NOT EXISTS volunteers (
                id TEXT PRIMARY KEY,
                user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
                volunteer_code TEXT NOT NULL,
                full_name TEXT NOT NULL,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                assigned_zone_id TEXT REFERENCES zones(id) ON DELETE SET NULL,
                availability TEXT NOT NULL DEFAULT 'available',
                notification_pref TEXT NOT NULL DEFAULT 'both',
                last_acknowledgement_at TEXT,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                fp_x REAL NOT NULL,
                fp_y REAL NOT NULL,
                UNIQUE(venue_id, volunteer_code)
            );

            CREATE TABLE IF NOT EXISTS venue_map_features (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                feature_type TEXT NOT NULL,
                label TEXT NOT NULL,
                zone_id TEXT REFERENCES zones(id) ON DELETE SET NULL,
                lat REAL,
                lng REAL,
                fp_x REAL,
                fp_y REAL,
                metadata_json TEXT NOT NULL DEFAULT '{}'
            );

            CREATE TABLE IF NOT EXISTS instruction_templates (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                zone_id TEXT REFERENCES zones(id) ON DELETE CASCADE,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                instruction_text TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
                zone_name TEXT NOT NULL,
                severity TEXT NOT NULL,
                crowd_status TEXT NOT NULL,
                estimated_count INTEGER NOT NULL,
                density_pct REAL NOT NULL,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                approved_instruction TEXT NOT NULL,
                safe_route_json TEXT NOT NULL DEFAULT '[]',
                target_volunteer_ids TEXT NOT NULL DEFAULT '[]',
                delivery_channels_json TEXT NOT NULL DEFAULT '{}',
                acknowledged INTEGER NOT NULL DEFAULT 0,
                acknowledged_by TEXT,
                acknowledged_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS video_analyses (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                zone_id TEXT REFERENCES zones(id) ON DELETE SET NULL,
                uploaded_by TEXT REFERENCES users(id),
                filename TEXT NOT NULL,
                duration_sec REAL NOT NULL DEFAULT 0,
                fps REAL NOT NULL DEFAULT 0,
                total_frames INTEGER NOT NULL DEFAULT 0,
                sampled_frames INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'queued',
                progress_pct REAL NOT NULL DEFAULT 0,
                error_message TEXT,
                max_people_frame INTEGER,
                avg_people_frame REAL,
                highest_period_label TEXT,
                highest_period_count INTEGER,
                lowest_period_label TEXT,
                lowest_period_count INTEGER,
                classification TEXT,
                timeline_json TEXT NOT NULL DEFAULT '[]',
                preview_frames_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS crowd_snapshots (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
                estimated_count INTEGER NOT NULL,
                density_pct REAL NOT NULL,
                status TEXT NOT NULL,
                source TEXT NOT NULL,
                recorded_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS communications (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
                sender_id TEXT REFERENCES users(id),
                sender_name TEXT NOT NULL,
                sender_role TEXT NOT NULL,
                recipient_id TEXT,
                recipient_name TEXT,
                zone_id TEXT REFERENCES zones(id) ON DELETE SET NULL,
                message_type TEXT NOT NULL CHECK(message_type IN ('text', 'voice')),
                text_content TEXT,
                audio_url TEXT,
                duration_sec REAL,
                is_tts_instruction INTEGER NOT NULL DEFAULT 0,
                alert_id TEXT REFERENCES alerts(id) ON DELETE SET NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                venue_id TEXT PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
                demo_simulation_enabled INTEGER NOT NULL DEFAULT 0,
                auto_alert_enabled INTEGER NOT NULL DEFAULT 1,
                tts_enabled INTEGER NOT NULL DEFAULT 1,
                alert_cooldown_sec INTEGER NOT NULL DEFAULT 30,
                updated_at TEXT NOT NULL
            );
            """
        )


def _uid() -> str:
    return str(uuid.uuid4())


def _create_venue_bundle(
    conn: sqlite3.Connection,
    *,
    venue_id: str,
    name: str,
    venue_type: str,
    address: str,
    lat: float,
    lng: float,
    capacities: dict,
    now_iso: str,
) -> dict:
    conn.execute(
        """
        INSERT INTO venues (id, name, venue_type, address, latitude, longitude, map_mode, floorplan_width, floorplan_height, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'osm', 1000, 700, ?)
        """,
        (venue_id, name, venue_type, address, lat, lng, now_iso),
    )
    conn.execute(
        """
        INSERT INTO settings (venue_id, demo_simulation_enabled, auto_alert_enabled, tts_enabled, alert_cooldown_sec, updated_at)
        VALUES (?, 0, 1, 1, 30, ?)
        """,
        (venue_id, now_iso),
    )

    # Geographic offsets for the 4 quadrant zones around venue center
    d_lat = 0.0014
    d_lng = 0.0018

    zone_defs = [
        (
            "north",
            "North Zone",
            "Camera 1 – North Zone",
            capacities["north"],
            [[lat + 0.0002, lng - d_lng], [lat + d_lat, lng - d_lng], [lat + d_lat, lng + d_lng], [lat + 0.0002, lng + d_lng]],
            [[80, 120], [310, 880]],
            lat + 0.0009,
            lng,
            500,
            150,
        ),
        (
            "east",
            "East Zone",
            "Camera 2 – East Zone",
            capacities["east"],
            [[lat - 0.0005, lng + 0.0003], [lat + 0.0005, lng + 0.0003], [lat + 0.0005, lng + d_lng], [lat - 0.0005, lng + d_lng]],
            [[240, 620], [480, 920]],
            lat,
            lng + 0.0011,
            780,
            350,
        ),
        (
            "west",
            "West Zone",
            "Camera 3 – West Zone",
            capacities["west"],
            [[lat - 0.0005, lng - d_lng], [lat + 0.0005, lng - d_lng], [lat + 0.0005, lng - 0.0003], [lat - 0.0005, lng - 0.0003]],
            [[240, 80], [480, 380]],
            lat,
            lng - 0.0011,
            220,
            350,
        ),
        (
            "south",
            "South Zone",
            "Camera 4 – South Zone",
            capacities["south"],
            [[lat - d_lat, lng - d_lng], [lat - 0.0002, lng - d_lng], [lat - 0.0002, lng + d_lng], [lat - d_lat, lng + d_lng]],
            [[460, 120], [640, 880]],
            lat - 0.0009,
            lng,
            500,
            560,
        ),
    ]

    zone_ids = {}
    for direction, zname, cam_name, cap, poly, fp_bounds, clat, clng, fpx, fpy in zone_defs:
        zid = _uid()
        cid = _uid()
        zone_ids[direction] = zid
        conn.execute(
            """
            INSERT INTO zones (
                id, venue_id, name, direction, approved_capacity,
                threshold_moderate, threshold_high, threshold_critical,
                current_estimated_count, current_density_pct, current_status,
                data_source, polygon_json, floorplan_bounds_json, last_updated_at
            ) VALUES (?, ?, ?, ?, ?, 50, 75, 90, 0, 0.0, 'green', 'awaiting_camera', ?, ?, ?)
            """,
            (zid, venue_id, zname, direction, cap, json.dumps(poly), json.dumps(fp_bounds), now_iso),
        )
        conn.execute(
            """
            INSERT INTO cameras (
                id, venue_id, zone_id, name, zone_label, source_type, status,
                estimated_count, density_pct, lat, lng, fp_x, fp_y, last_updated_at
            ) VALUES (?, ?, ?, ?, ?, 'offline', 'offline', NULL, NULL, ?, ?, ?, ?, NULL)
            """,
            (cid, venue_id, zid, cam_name, zname, clat, clng, fpx, fpy),
        )

        # Management-approved instruction templates per zone & severity
        conn.execute(
            """
            INSERT INTO instruction_templates (id, venue_id, zone_id, severity, title, instruction_text, created_at)
            VALUES (?, ?, ?, 'orange', ?, ?, ?)
            """,
            (
                _uid(),
                venue_id,
                zid,
                f"High Density Crowd Control — {zname}",
                f"Attention volunteers: {zname} has reached High crowd density. Station at approved perimeter checkpoints, guide incoming visitors toward South/North overflow corridors, and maintain clear emergency egress.",
                now_iso,
            ),
        )
        conn.execute(
            """
            INSERT INTO instruction_templates (id, venue_id, zone_id, severity, title, instruction_text, created_at)
            VALUES (?, ?, ?, 'red', ?, ?, ?)
            """,
            (
                _uid(),
                venue_id,
                zid,
                f"Critical Crowd Diversion — {zname}",
                f"CRITICAL ALERT: {zname} has exceeded critical capacity threshold. Immediately halt inbound entry via approved barrier gates, redirect crowd along the marked safe perimeter route, and report status to Command Head.",
                now_iso,
            ),
        )

    # Map features: Entrances, Exits, Central Command Hub, Walkable Waypoints & Edges for Dijkstra safe routing
    nodes = [
        ("node_north_gate", "entrance", "North Main Entrance", zone_ids["north"], lat + 0.00125, lng, 500, 90, "north"),
        ("node_south_exit", "exit", "South Emergency Exit", zone_ids["south"], lat - 0.00125, lng, 500, 620, "south"),
        ("node_east_gate", "entrance", "East Pilgrim Gate", zone_ids["east"], lat, lng + 0.0016, 900, 350, "east"),
        ("node_west_exit", "exit", "West Corridor Exit", zone_ids["west"], lat, lng - 0.0016, 100, 350, "west"),
        ("node_central", "waypoint", "Central Command Plaza", None, lat, lng, 500, 350, "center"),
        ("node_ne", "waypoint", "NE Perimeter Link", zone_ids["north"], lat + 0.0008, lng + 0.0011, 780, 170, "north"),
        ("node_nw", "waypoint", "NW Perimeter Link", zone_ids["north"], lat + 0.0008, lng - 0.0011, 220, 170, "north"),
        ("node_se", "waypoint", "SE Perimeter Link", zone_ids["south"], lat - 0.0008, lng + 0.0011, 780, 530, "south"),
        ("node_sw", "waypoint", "SW Perimeter Link", zone_ids["south"], lat - 0.0008, lng - 0.0011, 220, 530, "south"),
    ]
    node_id_map = {}
    for key, ftype, label, zid, nlat, nlng, nfpx, nfpy, zdir in nodes:
        fid = _uid()
        node_id_map[key] = fid
        conn.execute(
            """
            INSERT INTO venue_map_features (id, venue_id, feature_type, label, zone_id, lat, lng, fp_x, fp_y, metadata_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (fid, venue_id, ftype, label, zid, nlat, nlng, nfpx, nfpy, json.dumps({"key": key, "zone_direction": zdir})),
        )

    # Ring + cross walkable corridors so safe routing can ALWAYS bypass an overcrowded zone via perimeter links!
    edges = [
        ("node_north_gate", "node_central", 1.0),
        ("node_south_exit", "node_central", 1.0),
        ("node_east_gate", "node_central", 1.0),
        ("node_west_exit", "node_central", 1.0),
        ("node_north_gate", "node_ne", 0.9),
        ("node_ne", "node_east_gate", 0.9),
        ("node_east_gate", "node_se", 0.9),
        ("node_se", "node_south_exit", 0.9),
        ("node_south_exit", "node_sw", 0.9),
        ("node_sw", "node_west_exit", 0.9),
        ("node_west_exit", "node_nw", 0.9),
        ("node_nw", "node_north_gate", 0.9),
    ]
    for a, b, weight in edges:
        conn.execute(
            """
            INSERT INTO venue_map_features (id, venue_id, feature_type, label, zone_id, metadata_json)
            VALUES (?, ?, 'walkable_edge', ?, NULL, ?)
            """,
            (
                _uid(),
                venue_id,
                f"{a} <-> {b}",
                json.dumps({"from_id": node_id_map[a], "to_id": node_id_map[b], "weight": weight}),
            ),
        )

    return zone_ids


def seed_initial_data(hash_password_fn):
    with get_db() as conn:
        existing = conn.execute("SELECT COUNT(*) as c FROM users").fetchone()["c"]
        if existing > 0:
            return

        now = datetime.now(timezone.utc)
        now_iso = now.isoformat()

        venue_temple_id = _uid()
        venue_stadium_id = _uid()

        temple_zones = _create_venue_bundle(
            conn,
            venue_id=venue_temple_id,
            name="Sri Kashi Heritage Temple Complex",
            venue_type="temple",
            address="Main Sanctum Corridor, Heritage Precinct",
            lat=12.9716,
            lng=77.5946,
            capacities={"north": 12, "east": 10, "west": 4, "south": 15},
            now_iso=now_iso,
        )

        stadium_zones = _create_venue_bundle(
            conn,
            venue_id=venue_stadium_id,
            name="Metro Central Arena & Stadium",
            venue_type="stadium",
            address="Olympic Way, Sector 4",
            lat=12.9792,
            lng=77.5998,
            capacities={"north": 250, "east": 200, "west": 180, "south": 220},
            now_iso=now_iso,
        )

        # Users
        super_admin_id = _uid()
        head_temple_id = _uid()
        head_stadium_id = _uid()
        vol_north_id = _uid()
        vol_west_id = _uid()
        vol_east_id = _uid()
        vol_south_id = _uid()
        vol_stadium_id = _uid()

        users = [
            (super_admin_id, "admin@crowdguard.ai", hash_password_fn("Admin@123"), "Arjun Mehta (Super Admin)", "super_admin", None, None),
            (head_temple_id, "head.temple@crowdguard.ai", hash_password_fn("Head@123"), "Priya Sharma (Temple Control Head)", "management_head", venue_temple_id, None),
            (head_stadium_id, "head.stadium@crowdguard.ai", hash_password_fn("Head@123"), "Vikram Rao (Stadium Control Head)", "management_head", venue_stadium_id, None),
            (vol_north_id, "vol.north@crowdguard.ai", hash_password_fn("Vol@123"), "Karthik Nair", "volunteer", venue_temple_id, temple_zones["north"]),
            (vol_west_id, "vol.west@crowdguard.ai", hash_password_fn("Vol@123"), "Ananya Verma", "volunteer", venue_temple_id, temple_zones["west"]),
            (vol_east_id, "vol.east@crowdguard.ai", hash_password_fn("Vol@123"), "Rohan Deshmukh", "volunteer", venue_temple_id, temple_zones["east"]),
            (vol_south_id, "vol.south@crowdguard.ai", hash_password_fn("Vol@123"), "Meera Iyer", "volunteer", venue_temple_id, temple_zones["south"]),
            (vol_stadium_id, "vol.stadium@crowdguard.ai", hash_password_fn("Vol@123"), "Siddharth Joshi", "volunteer", venue_stadium_id, stadium_zones["north"]),
        ]
        for uid, email, pw_hash, fname, role, vid, zid in users:
            conn.execute(
                """
                INSERT INTO users (id, email, password_hash, full_name, role, venue_id, assigned_zone_id, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (uid, email, pw_hash, fname, role, vid, zid, now_iso),
            )

        # Volunteers roster
        vol_rows = [
            (_uid(), vol_north_id, "VOL-101", "Karthik Nair", venue_temple_id, temple_zones["north"], "available", "both", 12.9725, 77.5944, 480, 140),
            (_uid(), vol_west_id, "VOL-102", "Ananya Verma", venue_temple_id, temple_zones["west"], "available", "voice", 12.9717, 77.5934, 210, 355),
            (_uid(), vol_east_id, "VOL-103", "Rohan Deshmukh", venue_temple_id, temple_zones["east"], "on_duty", "text", 12.9715, 77.5957, 790, 345),
            (_uid(), vol_south_id, "VOL-104", "Meera Iyer", venue_temple_id, temple_zones["south"], "available", "both", 12.9707, 77.5947, 515, 565),
            (_uid(), vol_stadium_id, "VOL-201", "Siddharth Joshi", venue_stadium_id, stadium_zones["north"], "available", "both", 12.9801, 77.5998, 500, 150),
        ]
        for vid_row, uid, code, fname, ven_id, zid, avail, pref, vlat, vlng, vfpx, vfpy in vol_rows:
            conn.execute(
                """
                INSERT INTO volunteers (
                    id, user_id, volunteer_code, full_name, venue_id, assigned_zone_id,
                    availability, notification_pref, lat, lng, fp_x, fp_y
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (vid_row, uid, code, fname, ven_id, zid, avail, pref, vlat, vlng, vfpx, vfpy),
            )

        # Seed clearly-labeled historical baseline snapshots for Analytics charts (tagged 'demo_historical')
        for hours_ago in range(6, 0, -1):
            ts = (now - timedelta(hours=hours_ago)).isoformat()
            for direction, base_count, cap in [("north", 4, 12), ("east", 5, 10), ("west", 2, 4), ("south", 6, 15)]:
                cnt = max(1, base_count + ((hours_ago + len(direction)) % 3) - 1)
                pct = round((cnt / cap) * 100.0, 1)
                st = "red" if pct >= 90 else ("orange" if pct >= 75 else ("yellow" if pct >= 50 else "green"))
                conn.execute(
                    """
                    INSERT INTO crowd_snapshots (id, venue_id, zone_id, estimated_count, density_pct, status, source, recorded_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'demo_historical', ?)
                    """,
                    (_uid(), venue_temple_id, temple_zones[direction], cnt, pct, st, ts),
                )

        # Seed initial welcome message in Temple comms channel
        conn.execute(
            """
            INSERT INTO communications (id, venue_id, sender_id, sender_name, sender_role, zone_id, message_type, text_content, created_at)
            VALUES (?, ?, ?, ?, 'management_head', NULL, 'text', ?, ?)
            """,
            (
                _uid(),
                venue_temple_id,
                head_temple_id,
                "Priya Sharma (Temple Control Head)",
                "Control room shift active. Volunteers please confirm availability and keep perimeter routes clear.",
                now_iso,
            ),
        )
