export type UserRole = 'super_admin' | 'management_head' | 'volunteer';
export type DensityStatus = 'green' | 'yellow' | 'orange' | 'red';
export type NavPage =
  | 'dashboard'
  | 'monitoring'
  | 'upload'
  | 'analytics'
  | 'map'
  | 'volunteers'
  | 'alerts'
  | 'voice'
  | 'settings'
  | 'admin';

export interface VenueSummary {
  id: string;
  name: string;
  venue_type: string;
  address: string;
  latitude?: number;
  longitude?: number;
  map_mode: 'osm' | 'floorplan';
  floorplan_url?: string | null;
  floorplan_width?: number;
  floorplan_height?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  venue_id: string | null;
  assigned_zone_id: string | null;
  venue?: VenueSummary | null;
  volunteer_profile?: Volunteer | null;
}

export interface Zone {
  id: string;
  venue_id: string;
  name: string;
  direction: 'north' | 'east' | 'west' | 'south';
  approved_capacity: number;
  threshold_moderate: number;
  threshold_high: number;
  threshold_critical: number;
  current_estimated_count: number;
  current_density_pct: number;
  current_status: DensityStatus;
  data_source: string;
  polygon: [number, number][];
  floorplan_bounds: [[number, number], [number, number]];
  last_updated_at: string;
}

export interface CameraFeed {
  id: string;
  venue_id: string;
  zone_id: string;
  name: string;
  zone_label: string;
  source_type: 'webcam' | 'stream' | 'simulated' | 'offline';
  status: 'offline' | 'connecting' | 'active' | 'error';
  estimated_count: number | null;
  density_pct: number | null;
  error_message: string | null;
  lat: number;
  lng: number;
  fp_x: number;
  fp_y: number;
  last_updated_at: string | null;
}

export interface DetectionBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  nx1: number;
  ny1: number;
  nx2: number;
  ny2: number;
  confidence: number;
  label: string;
}

export interface Volunteer {
  id: string;
  user_id: string | null;
  volunteer_code: string;
  full_name: string;
  venue_id?: string;
  assigned_zone_id: string | null;
  assigned_zone_name?: string;
  availability: 'available' | 'on_duty' | 'responding' | 'off_duty';
  notification_pref: 'text' | 'voice' | 'both' | null;
  last_acknowledgement_at: string | null;
  lat?: number;
  lng?: number;
  fp_x?: number;
  fp_y?: number;
}

export interface MapWaypoint {
  id: string;
  label: string;
  feature_type: string;
  zone_id: string | null;
  lat: number;
  lng: number;
  fp_x: number;
  fp_y: number;
  zone_direction?: string;
}

export interface SafeRoute {
  waypoints: MapWaypoint[];
  avoids_overcrowded: boolean;
  avoided_zones?: string[];
  summary: string;
}

export interface AlertItem {
  id: string;
  venue_id: string;
  zone_id: string;
  zone_name: string;
  severity: 'yellow' | 'orange' | 'red';
  crowd_status: string;
  estimated_count: number;
  density_pct: number;
  title: string;
  message: string;
  approved_instruction: string;
  safe_route: SafeRoute;
  target_volunteer_ids: string[];
  delivery_channels: Record<string, any>;
  acknowledged: number | boolean;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface MapFeature {
  id: string;
  venue_id: string;
  feature_type: 'entrance' | 'exit' | 'waypoint' | 'walkable_edge';
  label: string;
  zone_id: string | null;
  lat: number | null;
  lng: number | null;
  fp_x: number | null;
  fp_y: number | null;
  metadata: Record<string, any>;
}

export interface InstructionTemplate {
  id: string;
  venue_id: string;
  zone_id: string | null;
  severity: 'orange' | 'red';
  title: string;
  instruction_text: string;
}

export interface VenueOverview {
  venue: VenueSummary;
  stats: {
    estimated_total_crowd: number;
    connected_cameras: number;
    total_cameras: number;
    high_density_zones: number;
    critical_alerts: number;
    available_volunteers: number;
  };
  zones: Zone[];
  cameras: CameraFeed[];
  map_features: MapFeature[];
  volunteers: Volunteer[];
  alerts: AlertItem[];
  settings: {
    venue_id: string;
    demo_simulation_enabled: number;
    auto_alert_enabled: number;
    tts_enabled: number;
    alert_cooldown_sec: number;
  };
  instruction_templates: InstructionTemplate[];
}

export interface VideoTimelinePoint {
  second: number;
  timestamp_label: string;
  estimated_count: number;
  density_pct: number;
  status: DensityStatus;
}

export interface VideoPreviewFrame {
  second: number;
  timestamp_label: string;
  estimated_count: number;
  density_pct: number;
  status: string;
  tag: string;
  image_url: string;
}

export interface VideoAnalysisJob {
  id: string;
  venue_id: string;
  zone_id: string | null;
  zone_name?: string;
  zone_capacity?: number;
  filename: string;
  duration_sec: number;
  fps: number;
  total_frames: number;
  sampled_frames: number;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress_pct: number;
  error_message: string | null;
  max_people_frame: number | null;
  avg_people_frame: number | null;
  highest_period_label: string | null;
  highest_period_count: number | null;
  lowest_period_label: string | null;
  lowest_period_count: number | null;
  classification: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | null;
  timeline: VideoTimelinePoint[];
  preview_frames: VideoPreviewFrame[];
  created_at: string;
}

export interface CommunicationItem {
  id: string;
  venue_id: string;
  sender_id: string | null;
  sender_name: string;
  sender_role: string;
  recipient_id: string | null;
  recipient_name: string | null;
  zone_id: string | null;
  message_type: 'text' | 'voice';
  text_content: string | null;
  audio_url: string | null;
  duration_sec: number | null;
  is_tts_instruction: number;
  alert_id: string | null;
  created_at: string;
}
