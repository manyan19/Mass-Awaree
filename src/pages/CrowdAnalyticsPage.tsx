import React, { useEffect, useState } from 'react';
import { Calendar, BarChart3, AlertTriangle, UserCheck, Film } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { apiFetch, formatTimeShort, statusColorMeta } from '../lib/api';
import { VenueOverview, VideoAnalysisJob } from '../types';

interface CrowdAnalyticsPageProps {
  overview: VenueOverview;
}

interface AnalyticsData {
  crowd_over_time: any[];
  zone_comparison: any[];
  highest_periods: any[];
  alert_summary: {
    total_alerts: number;
    critical_alerts: number;
    high_alerts: number;
    acknowledged: number;
    pending: number;
  };
  volunteer_status: {
    total: number;
    available: number;
    on_duty: number;
    responding: number;
    off_duty: number;
  };
  video_history: VideoAnalysisJob[];
}

export const CrowdAnalyticsPage: React.FC<CrowdAnalyticsPageProps> = ({ overview }) => {
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async (dateFilter: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = dateFilter ? `&date=${encodeURIComponent(dateFilter)}` : '';
      const res = await apiFetch<AnalyticsData>(`/api/analytics?venue_id=${encodeURIComponent(overview.venue.id)}${qs}`);
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics(selectedDate);
  }, [overview.venue.id, selectedDate]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-cyan-400" />
            Crowd Analytics & Historical Reports
          </h1>
          <p className="text-xs text-slate-400">
            Approximate crowd trends, zone comparisons, alert metrics, and uploaded CCTV analysis history.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl glass-panel border border-white/10">
            <Calendar className="w-4 h-4 text-cyan-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-xs text-white focus:outline-none"
            />
          </div>
          {selectedDate && (
            <button
              onClick={() => setSelectedDate('')}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-300 border border-white/10"
            >
              All Dates
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">{error}</div>
      )}

      {loading || !data ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-xs text-slate-400">
          Loading venue analytics...
        </div>
      ) : (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <div className="glass-panel rounded-2xl p-4 border border-white/10">
              <div className="text-[11px] text-slate-400">Total Alerts Generated</div>
              <div className="text-2xl font-bold font-mono text-white mt-1">{data.alert_summary.total_alerts}</div>
              <div className="text-[11px] text-red-300 mt-0.5">
                {data.alert_summary.critical_alerts} Critical · {data.alert_summary.high_alerts} High
              </div>
            </div>
            <div className="glass-panel rounded-2xl p-4 border border-white/10">
              <div className="text-[11px] text-slate-400">Alert Response Status</div>
              <div className="text-2xl font-bold font-mono text-emerald-300 mt-1">
                {data.alert_summary.acknowledged} Ack
              </div>
              <div className="text-[11px] text-amber-300 mt-0.5">{data.alert_summary.pending} Pending</div>
            </div>
            <div className="glass-panel rounded-2xl p-4 border border-white/10">
              <div className="text-[11px] text-slate-400">Volunteer Readiness</div>
              <div className="text-2xl font-bold font-mono text-violet-300 mt-1">
                {data.volunteer_status.available + data.volunteer_status.on_duty} / {data.volunteer_status.total}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {data.volunteer_status.responding} Responding now
              </div>
            </div>
            <div className="glass-panel rounded-2xl p-4 border border-white/10">
              <div className="text-[11px] text-slate-400">Analysed CCTV Videos</div>
              <div className="text-2xl font-bold font-mono text-cyan-300 mt-1">{data.video_history.length}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Stored reports</div>
            </div>
          </div>

          {/* Interactive Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-panel rounded-2xl p-4 border border-white/10">
              <h2 className="text-sm font-semibold text-white mb-1">Estimated Crowd Over Time</h2>
              <p className="text-[11px] text-slate-400 mb-3">
                Includes live webcam AI, video AI, and labeled baseline snapshots
              </p>
              <div className="h-72">
                {data.crowd_over_time.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    No snapshots for selected date.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.crowd_over_time}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#070c1c',
                          border: '1px solid rgba(56,189,248,0.3)',
                          borderRadius: '10px',
                          fontSize: '12px',
                        }}
                      />
                      <Legend />
                      <Area type="monotone" dataKey="north" stackId="1" stroke="#06b6d4" fill="#06b6d4" fillOpacity={0.35} name="North" />
                      <Area type="monotone" dataKey="east" stackId="1" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.35} name="East" />
                      <Area type="monotone" dataKey="west" stackId="1" stroke="#ef4444" fill="#ef4444" fillOpacity={0.35} name="West" />
                      <Area type="monotone" dataKey="south" stackId="1" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.35} name="South" />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 glass-panel rounded-2xl p-4 border border-white/10">
              <h2 className="text-sm font-semibold text-white mb-1">Zone-Wise Crowd Comparison</h2>
              <p className="text-[11px] text-slate-400 mb-3">Current approx. count vs approved zone capacity</p>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.zone_comparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#070c1c',
                        border: '1px solid rgba(56,189,248,0.3)',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend />
                    <Bar dataKey="estimated_count" fill="#22d3ee" radius={[6, 6, 0, 0]} name="Est. Crowd" />
                    <Bar dataKey="approved_capacity" fill="#334155" radius={[6, 6, 0, 0]} name="Capacity" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Highest Density Periods & Historical Video Analysis */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 glass-panel rounded-2xl p-4 border border-white/10">
              <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-400" />
                Highest-Density Periods
              </h2>
              <div className="space-y-2">
                {data.highest_periods.length === 0 ? (
                  <p className="text-xs text-slate-500">No peak records for this filter.</p>
                ) : (
                  data.highest_periods.map((p, idx) => {
                    const sm = statusColorMeta(p.status);
                    return (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-semibold text-white">{p.zone_name}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {formatTimeShort(p.recorded_at)} · Source: {p.source}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className={`font-mono font-bold ${sm.text}`}>{p.density_pct}%</div>
                          <div className="text-[10px] text-slate-400">~{p.estimated_count} people</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-7 glass-panel rounded-2xl p-4 border border-white/10">
              <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                <Film className="w-4 h-4 text-violet-400" />
                Historical Uploaded CCTV Video Analyses
              </h2>
              {data.video_history.length === 0 ? (
                <p className="text-xs text-slate-500">No uploaded videos analysed yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-slate-400 border-b border-white/10 text-[11px]">
                        <th className="pb-2">File</th>
                        <th className="pb-2">Zone</th>
                        <th className="pb-2">Max Frame</th>
                        <th className="pb-2">Avg Frame</th>
                        <th className="pb-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {data.video_history.map((v) => {
                        const sm = statusColorMeta(v.classification || 'green');
                        return (
                          <tr key={v.id}>
                            <td className="py-2.5 pr-3 font-medium text-white truncate max-w-[160px]">{v.filename}</td>
                            <td className="py-2.5 pr-3 text-slate-300">{v.zone_name || 'Zone'}</td>
                            <td className="py-2.5 pr-3 font-mono text-white">
                              {v.max_people_frame != null ? `~${v.max_people_frame}` : '--'}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-cyan-300">
                              {v.avg_people_frame != null ? `~${v.avg_people_frame}` : '--'}
                            </td>
                            <td className="py-2.5">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${sm.badge}`}>
                                {v.classification || v.status.toUpperCase()}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
