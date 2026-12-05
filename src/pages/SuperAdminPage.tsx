import React, { useEffect, useState } from 'react';
import { ShieldAlert, Building2, UserPlus, Users, CheckCircle2, Ban } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface AdminOverviewData {
  venues: {
    id: string;
    name: string;
    venue_type: string;
    address: string;
    zones: { id: string; name: string; direction: string; approved_capacity: number }[];
  }[];
  users: {
    id: string;
    email: string;
    full_name: string;
    role: string;
    venue_id: string | null;
    venue_name: string | null;
    zone_name: string | null;
    is_active: number;
  }[];
  volunteers: any[];
}

export const SuperAdminPage: React.FC = () => {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create venue state
  const [vName, setVName] = useState('');
  const [vType, setVType] = useState('railway_station');
  const [vAddress, setVAddress] = useState('');
  const [vCap, setVCap] = useState(120);

  // Create Management Head state
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPw, setMPw] = useState('Head@123');
  const [mVenueId, setMVenueId] = useState('');

  // Register Volunteer state
  const [volName, setVolName] = useState('');
  const [volEmail, setVolEmail] = useState('');
  const [volPw, setVolPw] = useState('Vol@123');
  const [volCode, setVolCode] = useState('VOL-301');
  const [volVenueId, setVolVenueId] = useState('');
  const [volZoneId, setVolZoneId] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminOverviewData>('/api/admin/overview');
      setData(res);
      if (res.venues[0]) {
        if (!mVenueId) setMVenueId(res.venues[0].id);
        if (!volVenueId) {
          setVolVenueId(res.venues[0].id);
          setVolZoneId(res.venues[0].zones[0]?.id || '');
        }
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreateVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/api/admin/venues', {
        method: 'POST',
        body: JSON.stringify({
          name: vName,
          venue_type: vType,
          address: vAddress,
          north_capacity: vCap,
          east_capacity: vCap,
          west_capacity: vCap,
          south_capacity: vCap,
        }),
      });
      setVName('');
      setVAddress('');
      setMsg('New venue created with 4 zones & safe corridor graph.');
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateHead = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/api/admin/management-accounts', {
        method: 'POST',
        body: JSON.stringify({
          full_name: mName,
          email: mEmail,
          password: mPw,
          venue_id: mVenueId,
        }),
      });
      setMName('');
      setMEmail('');
      setMsg('Management Head account created and scoped to venue.');
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiFetch('/api/admin/volunteers', {
        method: 'POST',
        body: JSON.stringify({
          full_name: volName,
          email: volEmail,
          password: volPw,
          volunteer_code: volCode,
          venue_id: volVenueId,
          assigned_zone_id: volZoneId,
        }),
      });
      setVolName('');
      setVolEmail('');
      setMsg('Volunteer registered and assigned to venue & zone.');
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const toggleUserAccess = async (userId: string, currentlyActive: number) => {
    setError(null);
    try {
      await apiFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !currentlyActive }),
      });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const selectedVolVenue = data?.venues.find((v) => v.id === volVenueId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-violet-400" />
          Super Admin — Venues, Accounts & Access Control
        </h1>
        <p className="text-xs text-slate-400">
          Provision venues, create Management Head accounts, register volunteers, and manage RBAC access.
          Private venue CCTV feeds remain strictly isolated to each venue&apos;s Management Head.
        </p>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200">{msg}</div>}
      {error && <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
        {/* Create Venue */}
        <form onSubmit={handleCreateVenue} className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-cyan-400" /> Create Venue
          </h2>
          <input
            required
            placeholder="Venue Name (e.g. Grand City Mall)"
            value={vName}
            onChange={(e) => setVName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          />
          <select
            value={vType}
            onChange={(e) => setVType(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          >
            <option value="temple">Temple</option>
            <option value="stadium">Stadium</option>
            <option value="railway_station">Railway Station</option>
            <option value="shopping_centre">Shopping Centre</option>
            <option value="public_event">Public Event</option>
          </select>
          <input
            placeholder="Address / Location"
            value={vAddress}
            onChange={(e) => setVAddress(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          />
          <div>
            <label className="block text-slate-400 mb-1">Default Zone Capacity</label>
            <input
              type="number"
              min={1}
              value={vCap}
              onChange={(e) => setVCap(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white font-mono"
            />
          </div>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold">
            Create Venue
          </button>
        </form>

        {/* Create Management Account */}
        <form onSubmit={handleCreateHead} className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-blue-400" /> Create Management Head
          </h2>
          <input
            required
            placeholder="Full Name"
            value={mName}
            onChange={(e) => setMName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={mEmail}
            onChange={(e) => setMEmail(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          />
          <input
            type="password"
            required
            placeholder="Initial Password"
            value={mPw}
            onChange={(e) => setMPw(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          />
          <select
            value={mVenueId}
            onChange={(e) => setMVenueId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          >
            {data?.venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold">
            Create Management Account
          </button>
        </form>

        {/* Register Volunteer */}
        <form onSubmit={handleCreateVolunteer} className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-violet-400" /> Register & Assign Volunteer
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Full Name"
              value={volName}
              onChange={(e) => setVolName(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
            />
            <input
              required
              placeholder="ID (VOL-301)"
              value={volCode}
              onChange={(e) => setVolCode(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white font-mono"
            />
          </div>
          <input
            type="email"
            required
            placeholder="Email"
            value={volEmail}
            onChange={(e) => setVolEmail(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          />
          <select
            value={volVenueId}
            onChange={(e) => {
              const vid = e.target.value;
              setVolVenueId(vid);
              const v = data?.venues.find((vn) => vn.id === vid);
              setVolZoneId(v?.zones[0]?.id || '');
            }}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          >
            {data?.venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <select
            value={volZoneId}
            onChange={(e) => setVolZoneId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
          >
            {selectedVolVenue?.zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
          <button type="submit" className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold">
            Register Volunteer
          </button>
        </form>
      </div>

      {/* User Access Table */}
      <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">User Access Directory</h2>
          <span className="text-xs font-mono text-slate-400">{data?.users.length || 0} accounts</span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 text-[11px] uppercase border-b border-white/10">
                <tr>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Assigned Venue</th>
                  <th className="px-4 py-2.5">Zone</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data?.users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-semibold text-white">{u.full_name}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-300">{u.email}</td>
                    <td className="px-4 py-2.5 uppercase font-mono text-cyan-300">{u.role.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-slate-300">{u.venue_name || 'Global'}</td>
                    <td className="px-4 py-2.5 text-slate-400">{u.zone_name || '--'}</td>
                    <td className="px-4 py-2.5">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-300">
                          <Ban className="w-3.5 h-3.5" /> Disabled
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {u.role !== 'super_admin' && (
                        <button
                          onClick={() => toggleUserAccess(u.id, u.is_active)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                            u.is_active
                              ? 'bg-red-500/15 border-red-500/30 text-red-200 hover:bg-red-500/25'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/25'
                          }`}
                        >
                          {u.is_active ? 'Revoke Access' : 'Restore Access'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
