import React, { useState } from 'react';
import { BellRing, CheckCircle2, Volume2, Navigation, Send, Radio } from 'lucide-react';
import { apiFetch, formatTimeShort, speakInstruction, statusColorMeta } from '../lib/api';
import { UserProfile, VenueOverview } from '../types';

interface AlertsPageProps {
  user: UserProfile;
  overview: VenueOverview;
  onRefresh: () => void;
}

export const AlertsPage: React.FC<AlertsPageProps> = ({ user, overview, onRefresh }) => {
  const isHead = user.role === 'management_head';
  const [ackId, setAckId] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState(overview.zones[0]?.id || '');
  const [severity, setSeverity] = useState<'yellow' | 'orange' | 'red'>('red');
  const [instruction, setInstruction] = useState(
    overview.instruction_templates[0]?.instruction_text ||
      'Restrict inbound crowd flow and guide visitors along approved safe perimeter exits.'
  );
  const [sending, setSending] = useState(false);

  const handleAck = async (id: string) => {
    setAckId(id);
    try {
      await apiFetch(`/api/alerts/${id}/acknowledge`, { method: 'POST' });
      onRefresh();
    } finally {
      setAckId(null);
    }
  };

  const handleManualDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zoneId || !instruction.trim()) return;
    setSending(true);
    try {
      await apiFetch('/api/alerts/manual', {
        method: 'POST',
        body: JSON.stringify({
          venue_id: overview.venue.id,
          zone_id: zoneId,
          severity,
          instruction_text: instruction,
        }),
      });
      onRefresh();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <BellRing className="w-5 h-5 text-red-400" />
            Alerts & Notifications Center
          </h1>
          <p className="text-xs text-slate-400">
            Automated threshold breach alerts with management-approved instructions, TTS spoken playback, and safe routes.
          </p>
        </div>

        <div className="px-3 py-1.5 rounded-xl glass-panel border border-white/10 text-[11px] font-mono text-slate-300 flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-emerald-400" />
          In-App Active · SMS / WhatsApp / Push Modular Ready
        </div>
      </div>

      {isHead && (
        <form
          onSubmit={handleManualDispatch}
          className="glass-panel rounded-2xl p-4 border border-white/10 space-y-3"
        >
          <h2 className="text-sm font-semibold text-white">Dispatch Approved Management Instruction</h2>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
            <div className="md:col-span-3">
              <label className="block text-slate-400 mb-1">Target Zone</label>
              <select
                value={zoneId}
                onChange={(e) => setZoneId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
              >
                {overview.zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Alert Level</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
              >
                <option value="yellow">Moderate</option>
                <option value="orange">High</option>
                <option value="red">Critical</option>
              </select>
            </div>
            <div className="md:col-span-5">
              <label className="block text-slate-400 mb-1">Management-Approved Instruction</label>
              <input
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
              />
            </div>
            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={sending}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? 'Sending...' : 'Dispatch'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Alerts List */}
      <div className="space-y-3">
        {overview.alerts.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center text-xs text-slate-500">
            No alerts triggered for this venue yet.
          </div>
        ) : (
          overview.alerts.map((al) => {
            const meta = statusColorMeta(al.severity);
            return (
              <div
                key={al.id}
                className={`glass-panel rounded-2xl p-4 border ${
                  al.severity === 'red' && !al.acknowledged ? 'border-red-500/50 shadow-glow-red' : 'border-white/10'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badge}`}>
                        {al.title}
                      </span>
                      <span className="text-sm font-bold text-white">{al.zone_name}</span>
                      <span className="text-xs font-mono text-slate-300">
                        ~{al.estimated_count} est. · {al.density_pct}% capacity
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">{formatTimeShort(al.created_at)}</span>
                    </div>

                    <p className="text-xs text-slate-200">{al.message}</p>

                    <div className="p-3 rounded-xl bg-slate-950/70 border border-white/10 text-xs space-y-1.5">
                      <div className="text-cyan-300 font-medium">
                        Approved Instruction: <span className="text-slate-100 font-normal">{al.approved_instruction}</span>
                      </div>
                      {al.safe_route?.summary && (
                        <div className="text-emerald-300 flex items-start gap-1.5 text-[11px]">
                          <Navigation className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{al.safe_route.summary}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex md:flex-col items-center md:items-end gap-2 shrink-0">
                    <button
                      onClick={() =>
                        speakInstruction(
                          `${al.title}. Location: ${al.zone_name}. Crowd status: ${al.crowd_status}. ${al.approved_instruction}`
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 text-xs flex items-center gap-1.5"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Speak (TTS)
                    </button>

                    {al.acknowledged ? (
                      <div className="text-right">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Acknowledged
                        </span>
                        <div className="text-[10px] text-slate-400 mt-1">
                          by {al.acknowledged_by} · {formatTimeShort(al.acknowledged_at)}
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => handleAck(al.id)}
                        disabled={ackId === al.id}
                        className="px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
                      >
                        {ackId === al.id ? 'Confirming...' : 'Acknowledge Alert'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
