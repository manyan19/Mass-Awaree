import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  VideoOff,
  Maximize2,
  Minimize2,
  Play,
  Square,
  AlertTriangle,
  Wifi,
  WifiOff,
  Cpu,
} from 'lucide-react';
import { apiFetch, formatTimeShort, statusColorMeta } from '../lib/api';
import { CameraFeed, DetectionBox, Zone } from '../types';

interface CameraPanelProps {
  camera: CameraFeed;
  zone?: Zone;
  venueId: string;
  compact?: boolean;
  onFrameProcessed: (payload: {
    camera_id: string;
    zone_id: string;
    estimated_count: number;
    density_pct: number;
    zone_status: string;
    triggered_alert?: any;
  }) => void;
  onStateChanged: () => void;
}

export const CameraPanel: React.FC<CameraPanelProps> = ({
  camera,
  zone,
  venueId,
  compact = false,
  onFrameProcessed,
  onStateChanged,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [detections, setDetections] = useState<DetectionBox[]>([]);
  const [processingMs, setProcessingMs] = useState<number | null>(null);
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [liveDensity, setLiveDensity] = useState<number | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>(zone?.current_status || 'green');
  const [lastUpdated, setLastUpdated] = useState<string | null>(camera.last_updated_at);

  useEffect(() => {
    if (!isStreaming) {
      setLiveCount(camera.estimated_count);
      setLiveDensity(camera.density_pct);
      setLiveStatus(zone?.current_status || 'green');
      setLastUpdated(camera.last_updated_at);
    }
  }, [camera.estimated_count, camera.density_pct, camera.last_updated_at, zone?.current_status, isStreaming]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      cleanupStream();
    };
  }, []);

  // Draw bounding boxes on overlay canvas whenever detections update
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    const video = videoRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = video?.clientWidth || canvas.clientWidth || 640;
    const h = video?.clientHeight || canvas.clientHeight || 360;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!isStreaming || detections.length === 0) return;

    const strokeColor = statusColorMeta(liveStatus).hex;

    detections.forEach((det) => {
      const x1 = det.nx1 * canvas.width;
      const y1 = det.ny1 * canvas.height;
      const bw = (det.nx2 - det.nx1) * canvas.width;
      const bh = (det.ny2 - det.ny1) * canvas.height;

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.strokeRect(x1, y1, bw, bh);

      const label = `Person ${Math.round(det.confidence * 100)}%`;
      ctx.font = '600 11px Inter, sans-serif';
      const tw = ctx.measureText(label).width;
      const ty = Math.max(y1 - 4, 16);
      ctx.fillStyle = strokeColor;
      ctx.fillRect(x1, ty - 14, tw + 8, 16);
      ctx.fillStyle = '#040712';
      ctx.fillText(label, x1 + 4, ty - 2);
    });
  }, [detections, isStreaming, liveStatus]);

  const cleanupStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const captureAndSendFrame = async () => {
    if (inFlightRef.current) return;
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return;

    inFlightRef.current = true;
    try {
      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      const cap = captureCanvasRef.current;
      cap.width = video.videoWidth;
      cap.height = video.videoHeight;
      const ctx = cap.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, cap.width, cap.height);

      const blob: Blob | null = await new Promise((resolve) => cap.toBlob(resolve, 'image/jpeg', 0.8));
      if (!blob) return;

      const form = new FormData();
      form.append('venue_id', venueId);
      form.append('camera_id', camera.id);
      form.append('frame', blob, 'frame.jpg');

      const res = await apiFetch('/api/ai/detect-frame', {
        method: 'POST',
        body: form,
      });

      setLocalError(null);
      setDetections(res.detections || []);
      setLiveCount(res.estimated_count);
      setLiveDensity(res.density_pct);
      setLiveStatus(res.zone_status);
      setLastUpdated(res.last_updated_at);
      setProcessingMs(res.processing_ms);

      onFrameProcessed({
        camera_id: camera.id,
        zone_id: res.zone_id,
        estimated_count: res.estimated_count,
        density_pct: res.density_pct,
        zone_status: res.zone_status,
        triggered_alert: res.triggered_alert,
      });
    } catch (err: any) {
      // Do NOT invent a live count when AI fails! Display the processing error clearly.
      setLocalError(err.message || 'AI frame processing failed.');
      setDetections([]);
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleStartCamera = async () => {
    setLocalError(null);
    setIsConnecting(true);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setIsConnecting(false);
      setLocalError('Browser getUserMedia API unavailable. Use localhost or HTTPS.');
      return;
    }

    try {
      await apiFetch('/api/ai/camera-state', {
        method: 'POST',
        body: JSON.stringify({ venue_id: venueId, camera_id: camera.id, status: 'connecting' }),
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setIsStreaming(true);
      setIsConnecting(false);

      // Process immediately, then every 950ms
      window.setTimeout(() => captureAndSendFrame(), 250);
      timerRef.current = window.setInterval(captureAndSendFrame, 950);
    } catch (err: any) {
      cleanupStream();
      setIsStreaming(false);
      setIsConnecting(false);
      const errMsg =
        err?.name === 'NotAllowedError'
          ? 'Webcam permission denied. Allow camera access in browser settings.'
          : err?.name === 'NotFoundError'
          ? 'No laptop webcam device found.'
          : err?.message || 'Unable to start webcam.';
      setLocalError(errMsg);
      apiFetch('/api/ai/camera-state', {
        method: 'POST',
        body: JSON.stringify({ venue_id: venueId, camera_id: camera.id, status: 'error', error_message: errMsg }),
      }).catch(() => {});
    }
  };

  const handleStopCamera = async () => {
    cleanupStream();
    setIsStreaming(false);
    setIsConnecting(false);
    setDetections([]);
    setLocalError(null);
    try {
      await apiFetch('/api/ai/camera-state', {
        method: 'POST',
        body: JSON.stringify({ venue_id: venueId, camera_id: camera.id, status: 'offline' }),
      });
      onStateChanged();
    } catch {
      // ignore
    }
  };

  const handleFullscreen = async () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement === containerRef.current) {
      await document.exitFullscreen();
    } else {
      await containerRef.current.requestFullscreen();
    }
  };

  const isSimulated = !isStreaming && camera.source_type === 'simulated' && camera.status === 'active';
  const effectiveStatus = isStreaming ? 'active' : camera.status;
  const statusMeta = statusColorMeta(liveStatus);

  return (
    <div
      ref={containerRef}
      className="glass-panel glass-panel-hover rounded-2xl overflow-hidden flex flex-col border border-white/10"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-950/60">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-cyan-400 shrink-0" />
            <h3 className="text-xs font-semibold text-white truncate">{camera.name}</h3>
          </div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex items-center gap-2">
            <span>Cap: {zone?.approved_capacity ?? '--'}</span>
            {processingMs !== null && isStreaming && (
              <span className="text-cyan-300">YOLO {processingMs}ms</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isStreaming ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              <Wifi className="w-3 h-3 animate-pulse" />
              LIVE AI
            </span>
          ) : isSimulated ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-violet-500/20 text-violet-300 border border-violet-500/40">
              DEMO SIM
            </span>
          ) : isConnecting ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
              CONNECTING
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-slate-800 text-slate-400 border border-white/10">
              <WifiOff className="w-3 h-3" />
              OFFLINE
            </span>
          )}
        </div>
      </div>

      {/* Video / Feed Viewport */}
      <div
        className={`relative bg-[#030610] flex items-center justify-center overflow-hidden ${
          compact ? 'h-44' : 'h-60 sm:h-64'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${isStreaming ? 'block' : 'hidden'}`}
        />
        <canvas
          ref={overlayCanvasRef}
          className={`absolute inset-0 w-full h-full pointer-events-none ${isStreaming ? 'block' : 'hidden'}`}
        />

        {/* Simulated feed state (explicitly labeled) */}
        {isSimulated && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-slate-900/90 to-indigo-950/70">
            <div className="px-2.5 py-1 rounded-full bg-violet-500/25 border border-violet-400/40 text-violet-200 text-[10px] font-mono uppercase tracking-wider mb-2">
              Demo Simulation Feed — Not Live AI
            </div>
            <Cpu className="w-7 h-7 text-violet-400 mb-1.5 opacity-80" />
            <p className="text-xs text-slate-300 font-medium">{camera.zone_label}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Simulated count: ~{liveCount ?? 0} ({liveDensity ?? 0}%)
            </p>
          </div>
        )}

        {/* Offline state */}
        {!isStreaming && !isSimulated && (
          <div className="flex flex-col items-center justify-center text-center p-4">
            <VideoOff className="w-8 h-8 text-slate-600 mb-2" />
            <p className="text-xs font-medium text-slate-400">Camera Feed Inactive</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Click <span className="text-cyan-400">Start Camera</span> to connect laptop webcam & YOLO AI
            </p>
          </div>
        )}

        {/* Processing Error Banner (no fake live count!) */}
        {(localError || (!isStreaming && camera.status === 'error' && camera.error_message)) && (
          <div className="absolute inset-x-2 bottom-2 p-2 rounded-lg bg-red-950/90 border border-red-500/50 text-red-200 text-[11px] flex items-start gap-2 backdrop-blur-md">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{localError || camera.error_message}</span>
          </div>
        )}

        {/* Live HUD overlay */}
        {isStreaming && !localError && (
          <div className="absolute top-2 left-2 px-2 py-1 rounded-lg bg-slate-950/75 border border-white/10 backdrop-blur-md text-[10px] font-mono text-cyan-200">
            YOLO PERSON DETECT · APPROX
          </div>
        )}
      </div>

      {/* Metrics Footer */}
      <div className="px-3.5 py-2.5 bg-slate-950/40 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs">
          <div>
            <div className="text-[10px] text-slate-400">Est. People</div>
            <div className="font-mono font-bold text-white">
              {localError
                ? 'Error'
                : effectiveStatus === 'active' && liveCount !== null
                ? `~${liveCount} (approx.)`
                : '--'}
            </div>
          </div>
          <div className="h-6 w-px bg-white/10" />
          <div>
            <div className="text-[10px] text-slate-400">Crowd Density</div>
            <div className="flex items-center gap-1.5">
              <span className={`font-mono font-bold ${statusMeta.text}`}>
                {effectiveStatus === 'active' && liveDensity !== null ? `${liveDensity}%` : '--'}
              </span>
              {effectiveStatus === 'active' && (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${statusMeta.badge}`}>
                  {statusMeta.label}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] text-slate-500">Updated</div>
          <div className="text-[10px] font-mono text-slate-300">{formatTimeShort(lastUpdated)}</div>
        </div>
      </div>

      {/* Controls */}
      <div className="px-3.5 py-2 border-t border-white/10 flex items-center gap-2 bg-slate-950/70">
        {!isStreaming ? (
          <button
            onClick={handleStartCamera}
            disabled={isConnecting}
            className="flex-1 py-1.5 px-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            {isConnecting ? 'Starting...' : 'Start Camera'}
          </button>
        ) : (
          <button
            onClick={handleStopCamera}
            className="flex-1 py-1.5 px-2.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-all"
          >
            <Square className="w-3.5 h-3.5" />
            Stop Camera
          </button>
        )}

        <button
          onClick={handleFullscreen}
          className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-xs flex items-center gap-1 transition-colors"
          title="Toggle Fullscreen"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">Fullscreen</span>
        </button>
      </div>
    </div>
  );
};
