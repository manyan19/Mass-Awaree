import React, { useState } from 'react';
import { MapPin, Upload, Globe, Layers } from 'lucide-react';
import { apiFetch, statusColorMeta } from '../lib/api';
import { UserProfile, VenueOverview } from '../types';
import { VenueMap } from '../components/VenueMap';

interface VenueMapPageProps {
  user: UserProfile;
  overview: VenueOverview;
  onRefresh: () => void;
}

export const VenueMapPage: React.FC<VenueMapPageProps> = ({ user, overview, onRefresh }) => {
  const [uploadingFp, setUploadingFp] = useState(false);
  const [modeLoading, setModeLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isHead = user.role === 'management_head';

  const handleModeChange = async (mode: 'osm' | 'floorplan') => {
    setModeLoading(true);
    setError(null);
    try {
      await apiFetch(`/api/venues/${overview.venue.id}/map-mode`, {
        method: 'PATCH',
        body: JSON.stringify({ map_mode: mode }),
      });
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setModeLoading(false);
    }
  };

  const handleFloorplanUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFp(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      await apiFetch(`/api/venues/${overview.venue.id}/floorplan`, {
        method: 'POST',
        body: form,
      });
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploadingFp(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <MapPin className="w-5 h-5 text-cyan-400" />
            Venue Navigation Map & Safe Volunteer Routing
          </h1>
          <p className="text-xs text-slate-400">
            Interactive 4-zone crowd density map with entrances, exits, cameras, volunteers, and congestion-avoiding corridors.
          </p>
        </div>

        {isHead && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl p-1 glass-panel border border-white/10">
              <button
                onClick={() => handleModeChange('osm')}
                disabled={modeLoading}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                  overview.venue.map_mode === 'osm'
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                OpenStreetMap
              </button>
              <button
                onClick={() => handleModeChange('floorplan')}
                disabled={modeLoading}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                  overview.venue.map_mode === 'floorplan'
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Indoor Floor Plan
              </button>
            </div>

            <label className="cursor-pointer px-3 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 text-xs font-medium flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              {uploadingFp ? 'Uploading...' : 'Upload Floor Plan'}
              <input type="file" accept="image/*" className="hidden" onChange={handleFloorplanUpload} />
            </label>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">{error}</div>
      )}

      <VenueMap
        venue={overview.venue}
        zones={overview.zones}
        cameras={overview.cameras}
        volunteers={overview.volunteers}
        mapFeatures={overview.map_features}
        alerts={overview.alerts}
        heightClass="h-[560px]"
        showCameras={isHead}
      />

      {/* Zone Capacity & Density Legend Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {overview.zones.map((z) => {
          const meta = statusColorMeta(z.current_status);
          return (
            <div key={z.id} className="glass-panel rounded-2xl p-4 border border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold text-white">{z.name}</span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badge}`}>
                  {meta.label.toUpperCase()}
                </span>
              </div>
              <div className="text-xs text-slate-300 font-mono">
                Approx. Crowd: ~{z.current_estimated_count} / {z.approved_capacity}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Density: <strong className={meta.text}>{z.current_density_pct}%</strong>
              </div>
              <div className="text-[10px] text-slate-500 mt-2 font-mono">
                Thresholds: Mod {z.threshold_moderate}% · High {z.threshold_high}% · Crit {z.threshold_critical}%
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
