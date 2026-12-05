import React, { useEffect, useState } from 'react';
import { Cpu, FlaskConical, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { VenueOverview } from '../types';
import { CameraPanel } from '../components/CameraPanel';

interface LiveMonitoringPageProps {
  overview: VenueOverview;
  onRefresh: () => void;
}

export const LiveMonitoringPage: React.FC<LiveMonitoringPageProps> = ({ overview, onRefresh }) => {
  const [aiStatus, setAiStatus] = useState<{ status: string; model: string; error?: string | null } | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const checkHealth = () => {
    apiFetch('/api/ai/health')
      .then(setAiStatus)
      .catch((err) => setAiStatus({ status: 'error', model: 'yolov8n.pt', error: err.message }));
  };

  useEffect(() => {
    checkHealth();
  }, []);

  const simEnabled = Boolean(overview.settings?.demo_simulation_enabled);

  const toggleSimulation = async () => {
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Live CCTV Camera Monitoring</h1>
          <p className="text-xs text-slate-400">
            Connect your laptop webcam via <code className="text-cyan-300">getUserMedia</code> to run real-time YOLOv8
            person detection & automatic crowd-density updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl glass-panel border border-white/10 text-xs flex items-center gap-2">
            <Cpu className={`w-4 h-4 ${aiStatus?.status === 'ready' ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className="text-slate-300">
              AI Pipeline:{' '}
              <strong className={aiStatus?.status === 'ready' ? 'text-emerald-300' : 'text-amber-300'}>
                {aiStatus ? aiStatus.status.toUpperCase() : 'Checking...'}
              </strong>
            </span>
            <button onClick={checkHealth} className="text-slate-400 hover:text-white" title="Recheck AI health">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={toggleSimulation}
            disabled={simLoading}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-all ${
              simEnabled
                ? 'bg-violet-500/25 border-violet-400/50 text-violet-200'
                : 'bg-slate-900/80 border-white/10 text-slate-300 hover:border-violet-400/40'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5 text-violet-300" />
            {simEnabled ? 'Stop Demo Simulation' : 'Demo Simulation Mode'}
          </button>
        </div>
      </div>

      <div className="px-4 py-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-xs text-cyan-200 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
        <span>
          Privacy & Accuracy Notice: AI counts are <strong>approximate simultaneous visible people</strong>. No facial
          recognition or personal identity tracking is performed.
        </span>
      </div>

      {/* 4 Zone Camera Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {overview.cameras.map((cam) => {
          const zone = overview.zones.find((z) => z.id === cam.zone_id);
          return (
            <CameraPanel
              key={cam.id}
              camera={cam}
              zone={zone}
              venueId={overview.venue.id}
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
    </div>
  );
};
