import React, { useState } from 'react';
import { Users, Plus, Send, CheckCircle2, Volume2, X } from 'lucide-react';
import { apiFetch, formatTimeShort, speakInstruction } from '../lib/api';
import { UserProfile, VenueOverview, Volunteer } from '../types';

interface VolunteerManagementPageProps {
  user: UserProfile;
  overview: VenueOverview;
  onRefresh: () => void;
}

export const VolunteerManagementPage: React.FC<VolunteerManagementPageProps> = ({
  user,
  overview,
  onRefresh,
}) => {
  const isHead = user.role === 'management_head';

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCode, setNewCode] = useState('VOL-105');
  const [newZoneId, setNewZoneId] = useState(overview.zones[0]?.id || '');
  const [newPref, setNewPref] = useState<'text' | 'voice' | 'both'>('both');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [instTarget, setInstTarget] = useState<Volunteer | null>(null);
  const [instText, setInstText] = useState('');
  const [instSeverity, setInstSeverity] = useState<'orange' | 'red'>('orange');
  const [sendingInst, setSendingInst] = useState(false);

  const handleCreateVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/volunteers', {
        method: 'POST',
        body: JSON.stringify({
          venue_id: overview.venue.id,
          full_name: newName,
          email: newEmail,
          volunteer_code: newCode,
          assigned_zone_id: newZoneId || overview.zones[0]?.id,
          notification_pref: newPref,
        }),
      });
      setShowAdd(false);
      setNewName('');
      setNewEmail('');
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePatchVolunteer = async (volId: string, patch: Record<string, any>) => {
    setError(null);
    try {
      await apiFetch(`/api/volunteers/${volId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSendInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instTarget || !instText.trim()) return;
    setSendingInst(true);
    setError(null);
    try {
      const zoneId = instTarget.assigned_zone_id || overview.zones[0]?.id;
      await apiFetch('/api/alerts/manual', {
        method: 'POST',
        body: JSON.stringify({
          venue_id: overview.venue.id,
          zone_id: zoneId,
          severity: instSeverity,
          instruction_text: instText,
          volunteer_ids: [instTarget.id],
        }),
      });
      if (instTarget.notification_pref === 'voice' || instTarget.notification_pref === 'both') {
        speakInstruction(instText);
      }
      setInstTarget(null);
      setInstText('');
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSendingInst(false);
    }
  };

  const visibleVolunteers = isHead
    ? overview.volunteers
    : overview.volunteers.filter((v) => v.user_id === user.id || v.assigned_zone_id === user.assigned_zone_id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-cyan-400" />
            Volunteer Management
          </h1>
          <p className="text-xs text-slate-400">
            {isHead
              ? 'Assign venue volunteers to zones, monitor alert acknowledgements, and dispatch approved instructions.'
              : 'View your assigned zone, update duty availability, and configure your alert notification preference.'}
          </p>
        </div>

        {isHead && (
          <button
            onClick={() => setShowAdd(true)}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-glow"
          >
            <Plus className="w-4 h-4" />
            Add Volunteer
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">{error}</div>
      )}

      {/* Volunteer Table */}
      <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 text-[11px] uppercase tracking-wider border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Volunteer</th>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Assigned Zone</th>
                <th className="px-4 py-3">Availability</th>
                <th className="px-4 py-3">Notification Pref</th>
                <th className="px-4 py-3">Last Acknowledgement</th>
                {isHead && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {visibleVolunteers.map((v) => {
                const isSelf = v.user_id === user.id;
                const canEditStatus = isHead || isSelf;
                const zoneName = overview.zones.find((z) => z.id === v.assigned_zone_id)?.name || 'Unassigned';
                return (
                  <tr key={v.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-semibold text-white">
                      {v.full_name} {isSelf && <span className="text-cyan-400 text-[10px]">(You)</span>}
                    </td>
                    <td className="px-4 py-3 font-mono text-cyan-300">{v.volunteer_code}</td>
                    <td className="px-4 py-3">
                      {isHead ? (
                        <select
                          value={v.assigned_zone_id || ''}
                          onChange={(e) => handlePatchVolunteer(v.id, { assigned_zone_id: e.target.value })}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                        >
                          {overview.zones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-200">{zoneName}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canEditStatus ? (
                        <select
                          value={v.availability}
                          onChange={(e) => handlePatchVolunteer(v.id, { availability: e.target.value })}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                        >
                          <option value="available">Available</option>
                          <option value="on_duty">On Duty</option>
                          <option value="responding">Responding</option>
                          <option value="off_duty">Off Duty</option>
                        </select>
                      ) : (
                        <span className="capitalize text-slate-300">{v.availability.replace('_', ' ')}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canEditStatus && v.notification_pref ? (
                        <select
                          value={v.notification_pref}
                          onChange={(e) => handlePatchVolunteer(v.id, { notification_pref: e.target.value })}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                        >
                          <option value="text">Text Notification</option>
                          <option value="voice">Voice Message (TTS)</option>
                          <option value="both">Both (Text + Voice)</option>
                        </select>
                      ) : (
                        <span className="text-slate-500">Restricted</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      {v.last_acknowledgement_at ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {formatTimeShort(v.last_acknowledgement_at)}
                        </span>
                      ) : (
                        'No ack yet'
                      )}
                    </td>
                    {isHead && (
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => {
                            setInstTarget(v);
                            const tmpl = overview.instruction_templates.find((t) => t.zone_id === v.assigned_zone_id);
                            setInstText(
                              tmpl?.instruction_text ||
                                `Proceed to assigned perimeter checkpoint via approved safe corridor.`
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs inline-flex items-center gap-1"
                        >
                          <Send className="w-3 h-3" />
                          Send Instruction
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Volunteer Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-panel rounded-2xl p-6 max-w-md w-full border border-white/15 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Register Venue Volunteer</h2>
              <button onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateVolunteer} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Full Name</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                  placeholder="e.g. Neha Kulkarni"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Volunteer ID</label>
                  <input
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Notification Pref</label>
                  <select
                    value={newPref}
                    onChange={(e) => setNewPref(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                  >
                    <option value="both">Both</option>
                    <option value="text">Text</option>
                    <option value="voice">Voice</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Email (Default Password: Vol@123)</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                  placeholder="vol.neha@crowdguard.ai"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Assigned Zone</label>
                <select
                  value={newZoneId}
                  onChange={(e) => setNewZoneId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                >
                  {overview.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
              >
                {saving ? 'Adding...' : 'Create & Assign Volunteer'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Send Instruction Modal */}
      {instTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-panel rounded-2xl p-6 max-w-lg w-full border border-white/15 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Dispatch Approved Instruction → {instTarget.full_name}
              </h2>
              <button onClick={() => setInstTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendInstruction} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Approved Template Quick Select</label>
                <select
                  onChange={(e) => {
                    if (e.target.value) setInstText(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                >
                  <option value="">-- Choose management-approved template --</option>
                  {overview.instruction_templates.map((t) => (
                    <option key={t.id} value={t.instruction_text}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">Severity Level</label>
                <select
                  value={instSeverity}
                  onChange={(e) => setInstSeverity(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                >
                  <option value="orange">High (Orange)</option>
                  <option value="red">Critical (Red)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">Instruction Message</label>
                <textarea
                  rows={3}
                  required
                  value={instText}
                  onChange={(e) => setInstText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => speakInstruction(instText)}
                  className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-cyan-300 flex items-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Preview TTS Voice
                </button>
                <button
                  type="submit"
                  disabled={sendingInst}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-semibold"
                >
                  {sendingInst ? 'Dispatching...' : `Send (${instTarget.notification_pref || 'both'})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
