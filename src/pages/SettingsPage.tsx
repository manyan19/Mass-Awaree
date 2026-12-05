import React, { useState } from 'react';
import { Settings as SettingsIcon, Save, ShieldCheck, Plus } from 'lucide-react';
import { apiFetch, statusColorMeta } from '../lib/api';
import { UserProfile, VenueOverview, Zone } from '../types';

interface SettingsPageProps {
  user: UserProfile;
  overview: VenueOverview;
  onRefresh: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ user, overview, onRefresh }) => {
  const isHead = user.role === 'management_head';

  const [zoneEdits, setZoneEdits] = useState<
    Record<string, { approved_capacity: number; threshold_moderate: number; threshold_high: number; threshold_critical: number }>
  >(() => {
    const map: Record<string, any> = {};
    overview.zones.forEach((z) => {
      map[z.id] = {
        approved_capacity: z.approved_capacity,
        threshold_moderate: z.threshold_moderate,
        threshold_high: z.threshold_high,
        threshold_critical: z.threshold_critical,
      };
    });
    return map;
  });

  const [autoAlert, setAutoAlert] = useState(Boolean(overview.settings?.auto_alert_enabled ?? 1));
  const [ttsEnabled, setTtsEnabled] = useState(Boolean(overview.settings?.tts_enabled ?? 1));
  const [cooldown, setCooldown] = useState(overview.settings?.alert_cooldown_sec ?? 30);

  const [tmplTitle, setTmplTitle] = useState('');
  const [tmplZone, setTmplZone] = useState(overview.zones[0]?.id || '');
  const [tmplSeverity, setTmplSeverity] = useState<'orange' | 'red'>('red');
  const [tmplText, setTmplText] = useState('');

  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveZone = async (z: Zone) => {
    setSavingId(z.id);
    setMsg(null);
    setError(null);
    try {
      await apiFetch(`/api/venues/${overview.venue.id}/zones/${z.id}`, {
        method: 'PATCH',
        body: JSON.stringify(zoneEdits[z.id]),
      });
      setMsg(`Updated capacity & thresholds for ${z.name}.`);
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingId('general');
    setMsg(null);
    setError(null);
    try {
      await apiFetch(`/api/venues/${overview.venue.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          auto_alert_enabled: autoAlert,
          tts_enabled: ttsEnabled,
          alert_cooldown_sec: Number(cooldown),
        }),
      });
      setMsg('Control room alert & TTS preferences saved.');
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingId('template');
    setMsg(null);
    setError(null);
    try {
      await apiFetch(`/api/venues/${overview.venue.id}/instruction-templates`, {
        method: 'POST',
        body: JSON.stringify({
          zone_id: tmplZone || null,
          severity: tmplSeverity,
          title: tmplTitle,
          instruction_text: tmplText,
        }),
      });
      setTmplTitle('');
      setTmplText('');
      setMsg('Approved instruction template saved.');
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  const myVolunteer = overview.volunteers.find((v) => v.user_id === user.id);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-cyan-400" />
          Venue & Alert Configuration
        </h1>
        <p className="text-xs text-slate-400">
          Configure per-zone capacities, crowd density alert thresholds, and approved emergency instructions.
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200">
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">{error}</div>
      )}

      {!isHead && myVolunteer && (
        <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-white">Your Volunteer Notification Preferences</h2>
          <p className="text-slate-400">
            Choose how you receive management alerts and instructions ({myVolunteer.volunteer_code}).
          </p>
          <div className="flex flex-wrap gap-2">
            {(['text', 'voice', 'both'] as const).map((pref) => (
              <button
                key={pref}
                onClick={async () => {
                  await apiFetch(`/api/volunteers/${myVolunteer.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ notification_pref: pref }),
                  });
                  setMsg(`Notification preference updated to '${pref}'.`);
                  onRefresh();
                }}
                className={`px-4 py-2 rounded-xl border capitalize font-medium ${
                  myVolunteer.notification_pref === pref
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                    : 'bg-slate-900 border-white/10 text-slate-300'
                }`}
              >
                {pref === 'both' ? 'Both (Text + Voice TTS)' : pref}
              </button>
            ))}
          </div>
        </div>
      )}

      {isHead && (
        <>
          {/* Per-Zone Capacity & Thresholds */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {overview.zones.map((z) => {
              const ed = zoneEdits[z.id] || z;
              const sm = statusColorMeta(z.current_status);
              return (
                <div key={z.id} className="glass-panel rounded-2xl p-4 border border-white/10 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">{z.name}</h2>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${sm.badge}`}>
                      Current: {z.current_density_pct}%
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">Approved Capacity</label>
                      <input
                        type="number"
                        min={1}
                        value={ed.approved_capacity}
                        onChange={(e) =>
                          setZoneEdits((prev) => ({
                            ...prev,
                            [z.id]: { ...ed, approved_capacity: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-white/10 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-amber-300 mb-1">Yellow (Moderate %)</label>
                      <input
                        type="number"
                        value={ed.threshold_moderate}
                        onChange={(e) =>
                          setZoneEdits((prev) => ({
                            ...prev,
                            [z.id]: { ...ed, threshold_moderate: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-white/10 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-orange-300 mb-1">Orange (High %)</label>
                      <input
                        type="number"
                        value={ed.threshold_high}
                        onChange={(e) =>
                          setZoneEdits((prev) => ({
                            ...prev,
                            [z.id]: { ...ed, threshold_high: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-white/10 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-red-300 mb-1">Red (Critical %)</label>
                      <input
                        type="number"
                        value={ed.threshold_critical}
                        onChange={(e) =>
                          setZoneEdits((prev) => ({
                            ...prev,
                            [z.id]: { ...ed, threshold_critical: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-white/10 text-white font-mono"
                      />
                    </div>
                  </div>

                  <button
                    onClick={() => handleSaveZone(z)}
                    disabled={savingId === z.id}
                    className="w-full py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingId === z.id ? 'Saving...' : `Save ${z.name} Thresholds`}
                  </button>
                </div>
              );
            })}
          </div>

          {/* General Alert & TTS Settings + Approved Templates */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleSaveGeneral}
              className="lg:col-span-5 glass-panel rounded-2xl p-5 border border-white/10 space-y-4 text-xs"
            >
              <h2 className="text-sm font-semibold text-white">Alert Engine & TTS Preferences</h2>
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-white/10">
                <span>Enable Automatic AI Threshold Alerts</span>
                <input
                  type="checkbox"
                  checked={autoAlert}
                  onChange={(e) => setAutoAlert(e.target.checked)}
                  className="accent-cyan-400 w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-white/10">
                <span>Enable Text-to-Speech (TTS) Voice Instructions</span>
                <input
                  type="checkbox"
                  checked={ttsEnabled}
                  onChange={(e) => setTtsEnabled(e.target.checked)}
                  className="accent-cyan-400 w-4 h-4"
                />
              </label>
              <div>
                <label className="block text-slate-400 mb-1">Alert Cooldown Window (seconds)</label>
                <input
                  type="number"
                  min={5}
                  value={cooldown}
                  onChange={(e) => setCooldown(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={savingId === 'general'}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold"
              >
                Save General Settings
              </button>
            </form>

            <form
              onSubmit={handleCreateTemplate}
              className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-white/10 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">Management-Approved Instruction Templates</h2>
              </div>
              <p className="text-slate-400">
                Automated alerts only dispatch these management-approved instructions (never AI-invented emergency directions).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  required
                  placeholder="Template title..."
                  value={tmplTitle}
                  onChange={(e) => setTmplTitle(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                />
                <select
                  value={tmplZone}
                  onChange={(e) => setTmplZone(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                >
                  {overview.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
                <select
                  value={tmplSeverity}
                  onChange={(e) => setTmplSeverity(e.target.value as any)}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                >
                  <option value="orange">High (Orange)</option>
                  <option value="red">Critical (Red)</option>
                </select>
              </div>

              <textarea
                rows={2}
                required
                placeholder="Approved instruction text..."
                value={tmplText}
                onChange={(e) => setTmplText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
              />

              <button
                type="submit"
                disabled={savingId === 'template'}
                className="px-4 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Approved Template
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
};
