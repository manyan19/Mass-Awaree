-- CrowdGuard AI: Crowd Management & Volunteer Coordination Schema (PostgreSQL / Supabase)
-- Includes Role-Based Access Control (RBAC) and Row-Level Security (RLS) policies.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. VENUES
CREATE TABLE IF NOT EXISTS public.venues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  venue_type TEXT NOT NULL CHECK (venue_type IN ('temple', 'stadium', 'railway_station', 'shopping_centre', 'public_event')),
  address TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION NOT NULL DEFAULT 12.9716,
  longitude DOUBLE PRECISION NOT NULL DEFAULT 77.5946,
  map_mode TEXT NOT NULL DEFAULT 'osm' CHECK (map_mode IN ('osm', 'floorplan')),
  floorplan_url TEXT,
  floorplan_width INTEGER DEFAULT 1000,
  floorplan_height INTEGER DEFAULT 700,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. PROFILES (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'management_head', 'volunteer')),
  venue_id UUID REFERENCES public.venues(id) ON DELETE SET NULL,
  assigned_zone_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. ZONES (4 zones per venue: North, East, West, South)
CREATE TABLE IF NOT EXISTS public.zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('north', 'east', 'west', 'south')),
  approved_capacity INTEGER NOT NULL DEFAULT 100 CHECK (approved_capacity > 0),
  threshold_moderate INTEGER NOT NULL DEFAULT 50,
  threshold_high INTEGER NOT NULL DEFAULT 75,
  threshold_critical INTEGER NOT NULL DEFAULT 90,
  current_estimated_count INTEGER NOT NULL DEFAULT 0,
  current_density_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  current_status TEXT NOT NULL DEFAULT 'green' CHECK (current_status IN ('green', 'yellow', 'orange', 'red')),
  data_source TEXT NOT NULL DEFAULT 'awaiting_camera',
  polygon_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  floorplan_bounds_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (venue_id, direction)
);

-- 4. CAMERAS
CREATE TABLE IF NOT EXISTS public.cameras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  zone_label TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'offline' CHECK (source_type IN ('webcam', 'stream', 'simulated', 'offline')),
  status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('offline', 'connecting', 'active', 'error')),
  estimated_count INTEGER,
  density_pct DOUBLE PRECISION,
  error_message TEXT,
  lat DOUBLE PRECISION NOT NULL DEFAULT 12.9716,
  lng DOUBLE PRECISION NOT NULL DEFAULT 77.5946,
  fp_x DOUBLE PRECISION NOT NULL DEFAULT 500,
  fp_y DOUBLE PRECISION NOT NULL DEFAULT 350,
  last_updated_at TIMESTAMPTZ
);

-- 5. VOLUNTEERS
CREATE TABLE IF NOT EXISTS public.volunteers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  volunteer_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  assigned_zone_id UUID REFERENCES public.zones(id) ON DELETE SET NULL,
  availability TEXT NOT NULL DEFAULT 'available' CHECK (availability IN ('available', 'on_duty', 'responding', 'off_duty')),
  notification_pref TEXT NOT NULL DEFAULT 'both' CHECK (notification_pref IN ('text', 'voice', 'both')),
  last_acknowledgement_at TIMESTAMPTZ,
  lat DOUBLE PRECISION NOT NULL DEFAULT 12.9716,
  lng DOUBLE PRECISION NOT NULL DEFAULT 77.5946,
  fp_x DOUBLE PRECISION NOT NULL DEFAULT 500,
  fp_y DOUBLE PRECISION NOT NULL DEFAULT 350,
  UNIQUE (venue_id, volunteer_code)
);

-- 6. APPROVED INSTRUCTIONS & SAFE ROUTE GRAPH
CREATE TABLE IF NOT EXISTS public.instruction_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  zone_id UUID REFERENCES public.zones(id) ON DELETE CASCADE,
  severity TEXT NOT NULL CHECK (severity IN ('orange', 'red')),
  title TEXT NOT NULL,
  instruction_text TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.venue_map_features (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  feature_type TEXT NOT NULL CHECK (feature_type IN ('entrance', 'exit', 'waypoint', 'walkable_edge')),
  label TEXT NOT NULL,
  zone_id UUID REFERENCES public.zones(id) ON DELETE SET NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  fp_x DOUBLE PRECISION,
  fp_y DOUBLE PRECISION,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 7. ALERTS & NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE CASCADE,
  zone_name TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('yellow', 'orange', 'red')),
  crowd_status TEXT NOT NULL,
  estimated_count INTEGER NOT NULL,
  density_pct DOUBLE PRECISION NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  approved_instruction TEXT NOT NULL,
  safe_route_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_volunteer_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. CCTV VIDEO ANALYSES
CREATE TABLE IF NOT EXISTS public.video_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  zone_id UUID REFERENCES public.zones(id) ON DELETE SET NULL,
  uploaded_by UUID REFERENCES public.profiles(id),
  filename TEXT NOT NULL,
  duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0,
  fps DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_frames INTEGER NOT NULL DEFAULT 0,
  sampled_frames INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  progress_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  error_message TEXT,
  max_people_frame INTEGER,
  avg_people_frame DOUBLE PRECISION,
  highest_period_label TEXT,
  highest_period_count INTEGER,
  lowest_period_label TEXT,
  lowest_period_count INTEGER,
  classification TEXT CHECK (classification IN ('GREEN', 'YELLOW', 'ORANGE', 'RED')),
  timeline_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  preview_frames_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. CROWD SNAPSHOTS (TIME-SERIES)
CREATE TABLE IF NOT EXISTS public.crowd_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE CASCADE,
  estimated_count INTEGER NOT NULL,
  density_pct DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL,
  source TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. VOICE & TEXT COMMUNICATIONS
CREATE TABLE IF NOT EXISTS public.communications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES public.profiles(id),
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  recipient_id UUID REFERENCES public.profiles(id),
  recipient_name TEXT,
  zone_id UUID REFERENCES public.zones(id) ON DELETE SET NULL,
  message_type TEXT NOT NULL CHECK (message_type IN ('text', 'voice')),
  text_content TEXT,
  audio_url TEXT,
  duration_sec DOUBLE PRECISION,
  is_tts_instruction BOOLEAN NOT NULL DEFAULT FALSE,
  alert_id UUID REFERENCES public.alerts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- HELPER FUNCTIONS FOR RLS
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.current_user_venue()
RETURNS UUID AS $$
  SELECT venue_id FROM public.profiles WHERE id = auth.uid();
$$ LANGUAGE SQL SECURITY DEFINER STABLE;

-- ENABLE ROW LEVEL SECURITY
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cameras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.volunteers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instruction_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_map_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crowd_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communications ENABLE ROW LEVEL SECURITY;

-- RLS POLICIES: STRICT VENUE ISOLATION & ROLE-BASED ACCESS
CREATE POLICY venues_access ON public.venues FOR ALL USING (
  public.current_user_role() = 'super_admin' OR id = public.current_user_venue()
);

CREATE POLICY profiles_access ON public.profiles FOR SELECT USING (
  public.current_user_role() = 'super_admin'
  OR id = auth.uid()
  OR (public.current_user_role() = 'management_head' AND venue_id = public.current_user_venue())
);

CREATE POLICY zones_access ON public.zones FOR ALL USING (
  venue_id = public.current_user_venue() OR public.current_user_role() = 'super_admin'
);

-- Cameras are strictly restricted to the venue's Management Head (never exposed to other venues or volunteers)
CREATE POLICY cameras_management_only ON public.cameras FOR ALL USING (
  public.current_user_role() = 'management_head' AND venue_id = public.current_user_venue()
);

CREATE POLICY volunteers_venue_scoped ON public.volunteers FOR ALL USING (
  public.current_user_role() = 'super_admin'
  OR venue_id = public.current_user_venue()
);

CREATE POLICY alerts_venue_scoped ON public.alerts FOR ALL USING (
  venue_id = public.current_user_venue()
);

CREATE POLICY videos_management_only ON public.video_analyses FOR ALL USING (
  public.current_user_role() = 'management_head' AND venue_id = public.current_user_venue()
);

CREATE POLICY snapshots_venue_scoped ON public.crowd_snapshots FOR SELECT USING (
  venue_id = public.current_user_venue()
);

CREATE POLICY comms_venue_scoped ON public.communications FOR ALL USING (
  venue_id = public.current_user_venue()
);

CREATE POLICY map_features_venue_scoped ON public.venue_map_features FOR ALL USING (
  venue_id = public.current_user_venue() OR public.current_user_role() = 'super_admin'
);

CREATE POLICY templates_venue_scoped ON public.instruction_templates FOR ALL USING (
  venue_id = public.current_user_venue() OR public.current_user_role() = 'super_admin'
);
