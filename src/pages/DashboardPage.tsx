import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Users,
  Video,
  Flame,
  AlertOctagon,
  UserCheck,
  BellRing,
  CheckCircle2,
  FlaskConical,
  ArrowUpRight,
  Volume2,
} from 'lucide-react';
import { apiFetch, formatTimeShort, speakInstruction, statusColorMeta } from '../lib/api';
import { NavPage, UserProfile, VenueOverview } from '../types';
import { CameraPanel } from '../components/CameraPanel';
import { VenueMap } from '../components/VenueMap';

interface DashboardPageProps {
  user: UserProfile;
  overview: VenueOverview;
  onRefresh: () => void;
  onNavigate: (page: NavPage) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  user,
  overview,
  onRefresh,
  onNavigate,
}) => {
  const [simLoading, setSimLoading] = useState(false);
  const [ackLoadingId, setAckLoadingId] = useState<string | null>(null);

  const isHead = user.role === 'management_head';
  const simEnabled = Boolean(overview.settings?.demo_simulation_enabled);

  const kpis = [
    {
      label: 'Estimated Total Crowd',
      value: `~${overview.stats.estimated_total_crowd}`,
      sub: 'Approx. across 4 zones',
      icon: Users,
      accent: 'from-cyan-500/20 to-blue-600/10 border-cyan-500/30 text-cyan-300',
    },
    {
      label: 'Connected Cameras',
      value: isHead ? `${overview.stats.connected_cameras} / ${overview.stats.total_cameras}` : 'Restricted',
      sub: isHead ? 'Live CCTV / Webcam AI' : 'Management Head Only',
      icon: Video,
      accent: 'from-blue-500/20 to-indigo-600/10 border-blue-500/30 text-blue-300',
    },
    {
      label: 'High-Density Zones',
      value: `${overview.stats.high_density_zones}`,
      sub: 'Orange or Red threshold',
      icon: Flame,
      accent: 'from-orange-500/20 to-amber-600/10 border-orange-500/30 text-orange-300',
    },
    {
      label: 'Critical Alerts',
      value: `${overview.stats.critical_alerts}`,
      sub: 'Unacknowledged Red alerts',
      icon: AlertOctagon,
      accent: 'from-red-500/20 to-rose-600/10 border-red-500/30 text-red-300',
    },
    {
      label: 'Available Volunteers',
      value: `${overview.stats.available_volunteers}`,
      sub: `Of ${overview.volunteers.length} venue roster`,
      icon: UserCheck,
      accent: 'from-violet-500/20 to-purple-600/10 border-violet-500/30 text-violet-300',
    },
  ];

  const handleToggleSimulation = async () => {
    setSimLoading(true);
    try {
      await apiFetch(`/api/venues/${overview.venue.id}/simulate`, {
        method: 'POST',
        body: JSON.stringify({ enabled: !simEnabled }),
      });
      onRefresh();
    } finally {
      setSimLoading(false);
    }
  };

  const handleAck = async (alertId: string) => {
    setAckLoadingId(alertId);
    try {
      await apiFetch(`/api/alerts/${alertId}/acknowledge`, { method: 'POST' });
      onRefresh();
    } finally {
      setAckLoadingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Control-room header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-white tracking-tight">
            {overview.venue.name}
          </h1>
          <p className="text-xs text-slate-400">
            {overview.venue.address} · Real-time Crowd Density & Volunteer Operations
          </p>
        </div>

        {isHead && (
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleToggleSimulation}
              disabled={simLoading}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition-all ${
                simEnabled
                  ? 'bg-violet-500/25 border-violet-400/50 text-violet-200 shadow-glow-violet'
                  : 'bg-slate-900/80 border-white/10 text-slate-300 hover:border-violet-400/40'
              }`}
            >
              <FlaskConical className="w-4 h-4 text-violet-300" />
              {simLoading
                ? 'Updating...'
                : simEnabled
                ? 'Stop Demo Simulation'
                : 'Run Demo Simulation (4 Zones)'}
            </button>
          </div>
        )}
      </div>

      {simEnabled && (
        <div className="px-4 py-2.5 rounded-xl bg-violet-500/15 border border-violet-400/40 text-violet-200 text-xs flex items-center justify-between gap-2">
          <span>
            <strong>DEMO SIMULATION ACTIVE:</strong> Simulated crowd values are displayed for zones without a live
            webcam. Live webcam feeds always run real YOLOv8 people detection.
          </span>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-violet-500/30 shrink-0">SIMULATED DATA</span>
        </div>
      )}

      {/* Top 5 KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.04 }}
              className={`glass-panel rounded-2xl p-4 bg-gradient-to-br ${kpi.accent}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium text-slate-300">{kpi.label}</span>
                <Icon className="w-4 h-4 opacity-90" />
              </div>
              <div className="text-2xl font-bold font-mono text-white">{kpi.value}</div>
              <div className="text-[11px] text-slate-400 mt-1">{kpi.sub}</div>
            </motion.div>
          );
        })}
      </div>

      {/* Central Monitoring Layout: Map in Centre + Camera Panels beside it */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Central Prominent Venue Navigation Map */}
        <div className="xl:col-span-7 space-y-4">
          <VenueMap
            venue={overview.venue}
            zones={overview.zones}
            cameras={overview.cameras}
            volunteers={overview.volunteers}
            mapFeatures={overview.map_features}
            alerts={overview.alerts}
            heightClass="h-[460px] lg:h-[520px]"
            showCameras={isHead}
          />

          {/* 4-Zone Density Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {overview.zones.map((z) => {
              const meta = statusColorMeta(z.current_status);
              return (
                <div key={z.id} className="glass-panel rounded-xl p-3 border border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{z.name}</span>
                    <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} />
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between">
                    <span className="text-lg font-bold font-mono text-white">~{z.current_estimated_count}</span>
                    <span className={`text-xs font-mono font-semibold ${meta.text}`}>
                      {z.current_density_pct}% · {meta.label}
                    </span>
                  </div>
                  <div className="mt-1.5 w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, z.current_density_pct)}%`,
                        backgroundColor: meta.hex,
                      }}
                    />
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500 font-mono truncate">
                    Cap {z.approved_capacity} · {z.data_source}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Camera Monitoring Panels beside the Map (or Volunteer Duty Panel for Volunteers) */}
        <div className="xl:col-span-5 space-y-3">
          {isHead ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Live CCTV & Webcam AI Panels</h2>
                <button
                  onClick={() => onNavigate('monitoring')}
                  className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                >
                  Full Monitor <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-2 gap-3">
                {overview.cameras.map((cam) => {
                  const zone = overview.zones.find((z) => z.id === cam.zone_id);
                  return (
                    <CameraPanel
                      key={cam.id}
                      camera={cam}
                      zone={zone}
                      venueId={overview.venue.id}
                      compact
                      onFrameProcessed={(res) => {
                        if (res.triggered_alert) {
                          onRefresh();
                        }
                      }}
                      onStateChanged={onRefresh}
                    />
                  );
                })}
              </div>
            </>
          ) : (
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Your Assigned Duty & Zone Status</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {user.volunteer_profile?.volunteer_code || 'VOLUNTEER'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Private CCTV feeds are restricted to Management Head. Monitor live zone density,
                safe approved corridors, and incoming management instructions below.
              </p>
              <div className="space-y-2.5">
                {overview.zones.map((z) => {
                  const isMine = z.id === user.assigned_zone_id;
                  const meta = statusColorMeta(z.current_status);
                  return (
                    <div
                      key={z.id}
                      className={`p-3 rounded-xl border ${
                        isMine ? 'bg-cyan-500/10 border-cyan-400/40' : 'bg-slate-900/50 border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-white">
                          {z.name} {isMine && <span className="text-cyan-300">(Assigned)</span>}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${meta.badge}`}>
                          {meta.label} · {z.current_density_pct}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Below Map: Recent Alerts & Volunteer Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-4 border border-white/10">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-red-400" />
              <h2 className="text-sm font-semibold text-white">Recent Crowd Alerts</h2>
            </div>
            <button
              onClick={() => onNavigate('alerts')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >
              All Alerts <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {overview.alerts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No threshold breaches recorded yet. Start a camera or run a video analysis to monitor live density.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {overview.alerts.slice(0, 5).map((al) => {
                const meta = statusColorMeta(al.severity);
                return (
                  <div
                    key={al.id}
                    className="p-3 rounded-xl bg-slate-950/60 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badge}`}>
                          {al.crowd_status.toUpperCase()}
                        </span>
                        <span className="text-xs font-semibold text-white">{al.zone_name}</span>
                        <span className="text-[10px] font-mono text-slate-400">{formatTimeShort(al.created_at)}</span>
                      </div>
                      <p className="text-xs text-slate-300">{al.message}</p>
                      <p className="text-[11px] text-cyan-300">Instruction: {al.approved_instruction}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => speakInstruction(`${al.zone_name}. ${al.approved_instruction}`)}
                        className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-cyan-300"
                        title="Play Spoken Instruction (TTS)"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      {al.acknowledged ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Ack
                        </span>
                      ) : (
                        <button
                          onClick={() => handleAck(al.id)}
                          disabled={ackLoadingId === al.id}
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-medium"
                        >
                          {ackLoadingId === al.id ? '...' : 'Acknowledge'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-panel rounded-2xl p-4 border border-white/10">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-violet-400" />
              <h2 className="text-sm font-semibold text-white">Volunteer Activity</h2>
            </div>
            <button
              onClick={() => onNavigate('volunteers')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >
              Manage <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {overview.volunteers.map((v) => {
              const z = overview.zones.find((zn) => zn.id === v.assigned_zone_id);
              return (
                <div
                  key={v.id}
                  className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {v.full_name}{' '}
                      <span className="text-[10px] font-mono text-slate-400">({v.volunteer_code})</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {z?.name || 'Unassigned'} · Last ack: {formatTimeShort(v.last_acknowledgement_at)}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border shrink-0 ${
                      v.availability === 'responding'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : v.availability === 'off_duty'
                        ? 'bg-slate-800 text-slate-400 border-white/10'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    }`}
                  >
                    {v.availability.replace('_', ' ')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
