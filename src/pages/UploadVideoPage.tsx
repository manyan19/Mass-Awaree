import React, { useEffect, useRef, useState } from 'react';
import {
  UploadCloud,
  FileVideo,
  PlayCircle,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Info,
  Eye,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { apiFetch, statusColorMeta } from '../lib/api';
import { VenueOverview, VideoAnalysisJob } from '../types';

interface UploadVideoPageProps {
  overview: VenueOverview;
  onAnalysisComplete: () => void;
}

const CLASSIFICATION_LABELS: Record<string, { label: string; desc: string; style: string }> = {
  GREEN: {
    label: 'GREEN – Low crowd',
    desc: 'Within safe capacity limits',
    style: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  YELLOW: {
    label: 'YELLOW – Moderate crowd',
    desc: 'Elevated occupancy — monitor flow',
    style: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
  },
  ORANGE: {
    label: 'ORANGE – High crowd',
    desc: 'High density — prepare volunteer diversion',
    style: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  },
  RED: {
    label: 'RED – Critical crowd',
    desc: 'Threshold breached — immediate intervention required',
    style: 'bg-red-500/20 text-red-300 border-red-500/40',
  },
};

export const UploadVideoPage: React.FC<UploadVideoPageProps> = ({ overview, onAnalysisComplete }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [targetZoneId, setTargetZoneId] = useState<string>(overview.zones[0]?.id || '');
  const [isDragging, setIsDragging] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<VideoAnalysisJob | null>(null);
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(0);

  useEffect(() => {
    if (!targetZoneId && overview.zones[0]) {
      setTargetZoneId(overview.zones[0].id);
    }
  }, [overview.zones, targetZoneId]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Poll job status while queued/processing
  useEffect(() => {
    if (!activeJob || activeJob.status === 'completed' || activeJob.status === 'failed') return;
    const timer = window.setInterval(async () => {
      try {
        const updated = await apiFetch<VideoAnalysisJob>(`/api/videos/${activeJob.id}`);
        setActiveJob(updated);
        if (updated.status === 'completed') {
          onAnalysisComplete();
        }
      } catch (err: any) {
        setUploadError(err.message);
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [activeJob?.id, activeJob?.status]);

  const handleFileSelected = (file: File) => {
    setUploadError(null);
    setActiveJob(null);
    setSelectedPreviewIdx(0);
    setVideoDuration(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileSelected(file);
  };

  const handleAnalyse = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append('venue_id', overview.venue.id);
      if (targetZoneId) form.append('zone_id', targetZoneId);
      form.append('file', selectedFile);

      const created = await apiFetch<{ job_id: string }>('/api/videos/analyze', {
        method: 'POST',
        body: form,
      });

      const job = await apiFetch<VideoAnalysisJob>(`/api/videos/${created.job_id}`);
      setActiveJob(job);
    } catch (err: any) {
      setUploadError(err.message || 'Video upload or analysis failed.');
    } finally {
      setUploading(false);
    }
  };

  const fmtDuration = (sec: number | null) => {
    if (sec === null || Number.isNaN(sec)) return '--';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')} (${sec.toFixed(1)}s)`;
  };

  const classMeta = activeJob?.classification ? CLASSIFICATION_LABELS[activeJob.classification] : null;

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-widest text-cyan-400">
          Offline & Recorded Footage AI Pipeline
        </div>
        <h1 className="text-2xl font-bold text-white tracking-tight mt-0.5">UPLOAD CCTV VIDEO</h1>
        <p className="text-xs text-slate-400 mt-1">
          Upload MP4, AVI, or MOV CCTV recordings for server-side OpenCV frame sampling & YOLOv8 crowd estimation.
        </p>
      </div>

      {/* Upload Dropzone & Video Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
              isDragging
                ? 'border-cyan-400 bg-cyan-500/15'
                : 'border-slate-700 hover:border-cyan-500/60 bg-slate-950/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp4,.avi,.mov,.mkv,.webm,video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f);
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center mx-auto mb-3">
              <UploadCloud className="w-6 h-6 text-cyan-300" />
            </div>
            <p className="text-sm font-semibold text-white">
              Drag & drop CCTV footage here, or <span className="text-cyan-400 underline">Browse files</span>
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Supports MP4, AVI, and MOV formats (processed by Python OpenCV + YOLOv8)
            </p>
          </div>

          {selectedFile && (
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileVideo className="w-5 h-5 text-cyan-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{selectedFile.name}</div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Duration: {fmtDuration(videoDuration)} · Size: {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Apply Zone Capacity & Thresholds</label>
                  <select
                    value={targetZoneId}
                    onChange={(e) => setTargetZoneId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    {overview.zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} (Cap: {z.approved_capacity})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  onClick={handleAnalyse}
                  disabled={uploading || (activeJob?.status === 'processing' || activeJob?.status === 'queued')}
                  className="w-full py-2 px-4 rounded-xl bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 hover:brightness-110 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-glow disabled:opacity-50"
                >
                  {uploading || activeJob?.status === 'processing' || activeJob?.status === 'queued' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Analysing Video...
                    </>
                  ) : (
                    <>
                      <PlayCircle className="w-4 h-4" />
                      Analyse Video
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {uploadError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}
        </div>

        {/* Video Preview */}
        <div className="lg:col-span-6 glass-panel rounded-2xl p-5 border border-white/10 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-white">Source Video Preview</span>
            {videoDuration !== null && (
              <span className="text-[11px] font-mono text-cyan-300">Length: {fmtDuration(videoDuration)}</span>
            )}
          </div>
          <div className="flex-1 min-h-[240px] rounded-xl bg-[#030610] border border-white/10 overflow-hidden flex items-center justify-center">
            {previewUrl ? (
              <video
                src={previewUrl}
                controls
                onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration)}
                className="w-full max-h-[300px] object-contain"
              />
            ) : (
              <div className="text-center p-6 text-xs text-slate-500">
                Select a video file to preview footage before backend AI analysis.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Processing Progress & Results */}
      {activeJob && (
        <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {activeJob.status === 'completed' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : activeJob.status === 'failed' ? (
                <AlertTriangle className="w-5 h-5 text-red-400" />
              ) : (
                <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
              )}
              <div>
                <h2 className="text-sm font-semibold text-white">
                  AI Video Processing Status:{' '}
                  <span className="uppercase font-mono text-cyan-300">{activeJob.status}</span>
                </h2>
                <p className="text-[11px] text-slate-400">
                  {activeJob.filename} · Sampled frames processed: {activeJob.sampled_frames}
                </p>
              </div>
            </div>

            <div className="text-sm font-mono font-bold text-cyan-300">
              {Math.round(activeJob.progress_pct)}%
            </div>
          </div>

          <div className="w-full h-2.5 rounded-full bg-slate-900 overflow-hidden border border-white/5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 transition-all duration-300"
              style={{ width: `${Math.min(100, activeJob.progress_pct)}%` }}
            />
          </div>

          {activeJob.status === 'failed' && (
            <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">
              {activeJob.error_message || 'Video analysis failed.'}
            </div>
          )}

          {activeJob.status === 'completed' && (
            <div className="space-y-5 pt-2">
              {/* Important Approximate / Unique Visitor Disclaimer */}
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/35 text-xs text-amber-100 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <strong>Approximate Simultaneous Count Notice:</strong> Values below represent{' '}
                  <strong>approximate simultaneous visible people per sampled frame</strong>, NOT total unique visitors.
                  Calculating unique visitors from arbitrary CCTV video is not claimed without continuous multi-camera
                  re-identification and full-coverage tracking.
                </div>
              </div>

              {/* Metrics Summary Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[11px] text-slate-400">Approx. Max in Frame</div>
                  <div className="text-2xl font-bold font-mono text-white mt-1">
                    ~{activeJob.max_people_frame}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Peak simultaneous visible</div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[11px] text-slate-400">Approx. Avg per Frame</div>
                  <div className="text-2xl font-bold font-mono text-cyan-300 mt-1">
                    ~{activeJob.avg_people_frame}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Across {activeJob.sampled_frames} sampled frames</div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[11px] text-slate-400">Highest Crowd Period</div>
                  <div className="text-sm font-bold font-mono text-orange-300 mt-1.5">
                    {activeJob.highest_period_label}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    ~{activeJob.highest_period_count} people
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[11px] text-slate-400">Lowest Crowd Period</div>
                  <div className="text-sm font-bold font-mono text-emerald-300 mt-1.5">
                    {activeJob.lowest_period_label}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    ~{activeJob.lowest_period_count} people
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                  <div className="text-[11px] text-slate-400">Crowd Classification</div>
                  {classMeta && (
                    <>
                      <div className={`inline-block mt-1.5 px-2 py-0.5 rounded text-xs font-bold border ${classMeta.style}`}>
                        {classMeta.label}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1">{classMeta.desc}</div>
                    </>
                  )}
                </div>
              </div>

              {/* Timeline + Bounding-Box Annotated Frame Previews */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 p-4 rounded-xl bg-slate-950/70 border border-white/10">
                  <h3 className="text-xs font-semibold text-white mb-3">
                    Crowd Level Timeline (Sampled Frames)
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={activeJob.timeline}>
                        <defs>
                          <linearGradient id="vidCrowdGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.5} />
                            <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="timestamp_label" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#070c1c',
                            border: '1px solid rgba(56,189,248,0.35)',
                            borderRadius: '10px',
                            fontSize: '12px',
                          }}
                          formatter={(val: any, name: any) => [
                            name === 'estimated_count' ? `~${val} people` : `${val}%`,
                            name === 'estimated_count' ? 'Approx. Visible' : 'Density',
                          ]}
                        />
                        <Area
                          type="monotone"
                          dataKey="estimated_count"
                          stroke="#22d3ee"
                          strokeWidth={2}
                          fill="url(#vidCrowdGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-5 p-4 rounded-xl bg-slate-950/70 border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-cyan-400" />
                      Detection Preview (Bounding Boxes)
                    </h3>
                    {activeJob.preview_frames[selectedPreviewIdx] && (
                      <span className="text-[11px] font-mono text-cyan-300">
                        {activeJob.preview_frames[selectedPreviewIdx].tag} ·{' '}
                        {activeJob.preview_frames[selectedPreviewIdx].timestamp_label}
                      </span>
                    )}
                  </div>

                  {activeJob.preview_frames[selectedPreviewIdx] && (
                    <div className="rounded-xl overflow-hidden border border-white/10 bg-black">
                      <img
                        src={activeJob.preview_frames[selectedPreviewIdx].image_url}
                        alt="YOLO Detection Preview"
                        className="w-full h-48 object-contain"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-3 gap-2">
                    {activeJob.preview_frames.map((pf, idx) => {
                      const sm = statusColorMeta(pf.status);
                      return (
                        <button
                          key={pf.image_url}
                          onClick={() => setSelectedPreviewIdx(idx)}
                          className={`p-1.5 rounded-lg border text-left transition-all ${
                            idx === selectedPreviewIdx
                              ? 'border-cyan-400 bg-cyan-500/15'
                              : 'border-white/10 bg-slate-900/70 hover:border-white/30'
                          }`}
                        >
                          <div className="text-[10px] font-mono text-white truncate">{pf.timestamp_label}</div>
                          <div className={`text-[10px] font-mono font-bold ${sm.text}`}>~{pf.estimated_count}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
