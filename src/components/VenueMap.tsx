import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Navigation, Layers, AlertTriangle, ShieldCheck } from 'lucide-react';
import { apiFetch, statusColorMeta } from '../lib/api';
import { AlertItem, CameraFeed, MapFeature, SafeRoute, VenueSummary, Volunteer, Zone } from '../types';

interface VenueMapProps {
  venue: VenueSummary;
  zones: Zone[];
  cameras: CameraFeed[];
  volunteers: Volunteer[];
  mapFeatures: MapFeature[];
  alerts: AlertItem[];
  heightClass?: string;
  showCameras?: boolean;
  initialRouteTargetZoneId?: string | null;
}

export const VenueMap: React.FC<VenueMapProps> = ({
  venue,
  zones,
  cameras,
  volunteers,
  mapFeatures,
  alerts,
  heightClass = 'h-[430px]',
  showCameras = true,
  initialRouteTargetZoneId = null,
}) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [selectedTargetZone, setSelectedTargetZone] = useState<string>(initialRouteTargetZoneId || '');
  const [safeRoute, setSafeRoute] = useState<SafeRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  // Auto-select critical/high zone for safe route preview if none selected
  useEffect(() => {
    if (selectedTargetZone) return;
    const criticalZone = zones.find((z) => z.current_status === 'red') || zones.find((z) => z.current_status === 'orange');
    if (criticalZone) {
      setSelectedTargetZone(criticalZone.id);
    } else if (zones[0]) {
      setSelectedTargetZone(zones[0].id);
    }
  }, [zones, selectedTargetZone]);

  useEffect(() => {
    if (!selectedTargetZone || !venue.id) return;
    setRouteLoading(true);
    apiFetch<SafeRoute>(`/api/venues/${venue.id}/safe-route?target_zone_id=${encodeURIComponent(selectedTargetZone)}`)
      .then((res) => setSafeRoute(res))
      .catch(() => setSafeRoute(null))
      .finally(() => setRouteLoading(false));
  }, [venue.id, selectedTargetZone, zones]);

  // Initialize Leaflet map when venue or map_mode changes
  useEffect(() => {
    if (!mapElRef.current) return;
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    const isFloorplan = venue.map_mode === 'floorplan';
    const map = L.map(mapElRef.current, {
      crs: isFloorplan ? L.CRS.Simple : L.CRS.EPSG3857,
      zoomControl: true,
      attributionControl: false,
      minZoom: isFloorplan ? -1 : 14,
      maxZoom: isFloorplan ? 3 : 19,
    });

    if (isFloorplan) {
      const w = venue.floorplan_width || 1000;
      const h = venue.floorplan_height || 700;
      const bounds: L.LatLngBoundsExpression = [
        [0, 0],
        [h, w],
      ];
      if (venue.floorplan_url) {
        L.imageOverlay(venue.floorplan_url, bounds).addTo(map);
      } else {
        // Clean SVG schematic blueprint fallback for Indoor Floor Plan mode
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
          <rect width="${w}" height="${h}" fill="#070d1f"/>
          <g stroke="#1e293b" stroke-width="1">
            ${Array.from({ length: 20 }, (_, i) => `<line x1="${i * 50}" y1="0" x2="${i * 50}" y2="${h}"/>`).join('')}
            ${Array.from({ length: 14 }, (_, i) => `<line x1="0" y1="${i * 50}" x2="${w}" y2="${i * 50}"/>`).join('')}
          </g>
          <rect x="60" y="60" width="${w - 120}" height="${h - 120}" rx="18" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="3"/>
          <circle cx="${w / 2}" cy="${h / 2}" r="45" fill="#0f172a" stroke="#64748b" stroke-width="2"/>
          <text x="${w / 2}" y="${h / 2 + 4}" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="12">CENTRAL PLAZA</text>
        </svg>`;
        L.imageOverlay(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, bounds).addTo(map);
      }
      map.fitBounds(bounds);
    } else {
      const centerLat = venue.latitude || 12.9716;
      const centerLng = venue.longitude || 77.5946;
      map.setView([centerLat, centerLng], 17);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        className: 'dark-osm-tiles',
        maxZoom: 19,
      }).addTo(map);
    }

    const lg = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = lg;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, [venue.id, venue.map_mode, venue.floorplan_url]);

  // Render dynamic layers (zones, cameras, volunteers, entrances/exits, alerts, safe routes)
  useEffect(() => {
    const lg = layerGroupRef.current;
    if (!lg) return;
    lg.clearLayers();

    const isFloorplan = venue.map_mode === 'floorplan';
    const fpH = venue.floorplan_height || 700;

    const toLatLng = (lat?: number | null, lng?: number | null, fpx?: number | null, fpy?: number | null): [number, number] | null => {
      if (isFloorplan) {
        if (fpx == null || fpy == null) return null;
        return [fpH - fpy, fpx];
      }
      if (lat == null || lng == null) return null;
      return [lat, lng];
    };

    // 1. Zones (North, East, West, South)
    zones.forEach((z) => {
      const meta = statusColorMeta(z.current_status);
      const isCritical = z.current_status === 'red';

      let shape: L.Layer | null = null;
      if (isFloorplan && z.floorplan_bounds?.length === 2) {
        const [[y1, x1], [y2, x2]] = z.floorplan_bounds;
        const b: L.LatLngBoundsExpression = [
          [fpH - y2, x1],
          [fpH - y1, x2],
        ];
        shape = L.rectangle(b, {
          color: meta.hex,
          weight: isCritical ? 3 : 2,
          fillColor: meta.hex,
          fillOpacity: isCritical ? 0.36 : 0.22,
          className: isCritical ? 'zone-critical-pulse' : '',
        });
      } else if (!isFloorplan && z.polygon?.length >= 3) {
        shape = L.polygon(z.polygon as L.LatLngExpression[], {
          color: meta.hex,
          weight: isCritical ? 3 : 2,
          fillColor: meta.hex,
          fillOpacity: isCritical ? 0.38 : 0.22,
          className: isCritical ? 'zone-critical-pulse' : '',
        });
      }

      if (shape) {
        shape.bindPopup(`
          <div style="min-width:170px">
            <div style="font-weight:700;font-size:13px;color:#fff">${z.name}</div>
            <div style="font-size:11px;margin-top:4px;color:${meta.hex};font-weight:600">
              Status: ${meta.label.toUpperCase()} (${z.current_density_pct}%)
            </div>
            <div style="font-size:11px;color:#cbd5e1;margin-top:2px">
              Est. Crowd: ~${z.current_estimated_count} / ${z.approved_capacity} cap
            </div>
            <div style="font-size:10px;color:#94a3b8;margin-top:2px">
              Source: ${z.data_source}
            </div>
          </div>
        `);
        shape.addTo(lg);

        // Zone label badge at center
        const center = (shape as L.Polygon).getBounds().getCenter();
        L.marker(center, {
          interactive: false,
          icon: L.divIcon({
            className: '',
            html: `<div style="transform:translate(-50%,-50%);white-space:nowrap;padding:3px 8px;border-radius:8px;background:rgba(4,7,18,0.85);border:1px solid ${meta.hex};color:#f8fafc;font-size:10px;font-weight:700;font-family:JetBrains Mono,monospace;box-shadow:0 2px 10px rgba(0,0,0,0.6);">
              ${z.name.replace(' Zone', '')}: ~${z.current_estimated_count} (${z.current_density_pct}%)
            </div>`,
          }),
        }).addTo(lg);
      }
    });

    // 2. Entrances, Exits, and Walkable Corridors
    const nodePosMap: Record<string, [number, number]> = {};
    mapFeatures.forEach((f) => {
      if (f.feature_type === 'entrance' || f.feature_type === 'exit' || f.feature_type === 'waypoint') {
        const pt = toLatLng(f.lat, f.lng, f.fp_x, f.fp_y);
        if (!pt) return;
        nodePosMap[f.id] = pt;
        if (f.feature_type === 'entrance' || f.feature_type === 'exit') {
          const isExit = f.feature_type === 'exit';
          const bg = isExit ? '#10b981' : '#38bdf8';
          L.marker(pt, {
            icon: L.divIcon({
              className: '',
              html: `<div style="transform:translate(-50%,-50%);padding:2px 6px;border-radius:6px;background:${bg};color:#040712;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 0 10px ${bg}88;">
                ${isExit ? 'EXIT' : 'GATE'} · ${f.label.split(' ')[0]}
              </div>`,
            }),
          })
            .bindPopup(`<b>${f.label}</b><br/>Type: ${f.feature_type.toUpperCase()}`)
            .addTo(lg);
        }
      }
    });

    // Draw subtle walkable network lines
    mapFeatures.forEach((f) => {
      if (f.feature_type === 'walkable_edge') {
        const p1 = nodePosMap[f.metadata?.from_id];
        const p2 = nodePosMap[f.metadata?.to_id];
        if (p1 && p2) {
          L.polyline([p1, p2], {
            color: '#64748b',
            weight: 1.5,
            dashArray: '4 6',
            opacity: 0.45,
          }).addTo(lg);
        }
      }
    });

    // 3. Safe Approved Route overlay (avoids overcrowded zones)
    if (safeRoute?.waypoints && safeRoute.waypoints.length >= 2) {
      const routePts = safeRoute.waypoints
        .map((w) => toLatLng(w.lat, w.lng, w.fp_x, w.fp_y))
        .filter((p): p is [number, number] => p !== null);
      if (routePts.length >= 2) {
        L.polyline(routePts, {
          color: '#22d3ee',
          weight: 4,
          dashArray: '8 6',
          opacity: 0.95,
        })
          .bindPopup(`<b>Approved Safe Volunteer Route</b><br/>${safeRoute.summary}`)
          .addTo(lg);
      }
    }

    // 4. Camera Markers (Management Head only)
    if (showCameras) {
      cameras.forEach((cam) => {
        const pt = toLatLng(cam.lat, cam.lng, cam.fp_x, cam.fp_y);
        if (!pt) return;
        const active = cam.status === 'active';
        L.marker(pt, {
          icon: L.divIcon({
            className: '',
            html: `<div style="transform:translate(-50%,-50%);width:24px;height:24px;border-radius:999px;background:${
              active ? '#06b6d4' : '#334155'
            };border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:#040712;box-shadow:0 0 12px ${
              active ? '#06b6d4' : '#000'
            };">C</div>`,
          }),
        })
          .bindPopup(
            `<b>${cam.name}</b><br/>Status: ${cam.status.toUpperCase()}<br/>Est. People: ${
              cam.estimated_count != null ? `~${cam.estimated_count}` : 'N/A'
            }`
          )
          .addTo(lg);
      });
    }

    // 5. Volunteer Markers
    volunteers.forEach((v) => {
      const pt = toLatLng(v.lat, v.lng, v.fp_x, v.fp_y);
      if (!pt) return;
      const color = v.availability === 'responding' ? '#f59e0b' : v.availability === 'off_duty' ? '#64748b' : '#a78bfa';
      L.marker(pt, {
        icon: L.divIcon({
          className: '',
          html: `<div style="transform:translate(-50%,-50%);padding:2px 6px;border-radius:999px;background:${color};border:1.5px solid #040712;color:#040712;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.7);">
            ${v.volunteer_code}
          </div>`,
        }),
      })
        .bindPopup(`<b>${v.full_name}</b> (${v.volunteer_code})<br/>Availability: ${v.availability}`)
        .addTo(lg);
    });

    // 6. Active Unacknowledged Alert Markers
    alerts
      .filter((a) => !a.acknowledged)
      .slice(0, 6)
      .forEach((a) => {
        const z = zones.find((zn) => zn.id === a.zone_id);
        if (!z) return;
        const cam = cameras.find((c) => c.zone_id === z.id);
        const pt = cam
          ? toLatLng(cam.lat, cam.lng, cam.fp_x, cam.fp_y)
          : toLatLng(venue.latitude, venue.longitude, 500, 350);
        if (!pt) return;
        L.circleMarker([pt[0] + (isFloorplan ? 18 : 0.00018), pt[1]], {
          radius: 9,
          color: '#ef4444',
          fillColor: '#ef4444',
          fillOpacity: 0.75,
          weight: 2,
        })
          .bindPopup(`<b>${a.title}</b><br/>${a.zone_name}: ${a.crowd_status} (${a.density_pct}%)`)
          .addTo(lg);
      });
  }, [venue, zones, cameras, volunteers, mapFeatures, alerts, safeRoute, showCameras]);

  return (
    <div className="glass-panel rounded-2xl overflow-hidden border border-white/10 flex flex-col">
      {/* Top Map Toolbar */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-semibold text-white">
            Central Venue Navigation Map ({venue.map_mode === 'floorplan' ? 'Indoor Floor Plan' : 'Geo / OSM'})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500" /> Low
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-400" /> Mod
            </span>
            <span className="inline-flex items-center gap-1 text-orange-300">
              <span className="w-2 h-2 rounded-full bg-orange-500" /> High
            </span>
            <span className="inline-flex items-center gap-1 text-red-300">
              <span className="w-2 h-2 rounded-full bg-red-500" /> Critical
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-900/90 border border-white/10 rounded-lg px-2 py-1">
            <Navigation className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-[10px] text-slate-400">Safe Route To:</span>
            <select
              value={selectedTargetZone}
              onChange={(e) => setSelectedTargetZone(e.target.value)}
              className="bg-transparent text-[11px] text-cyan-200 font-medium focus:outline-none"
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id} className="bg-slate-900 text-white">
                  {z.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Leaflet Canvas */}
      <div className={`relative w-full ${heightClass}`}>
        <div ref={mapElRef} className="w-full h-full z-10" />
      </div>

      {/* Safe Route Advisory Strip */}
      <div className="px-4 py-2.5 border-t border-white/10 bg-slate-950/75 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {safeRoute?.avoided_zones && safeRoute.avoided_zones.length > 0 ? (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="text-slate-200 truncate">
            {routeLoading ? 'Computing approved safe volunteer corridor...' : safeRoute?.summary || 'Select a target zone to inspect approved safe routes.'}
          </span>
        </div>
        <span className="text-[10px] font-mono text-cyan-300 shrink-0">
          SAFE ROUTING ACTIVE
        </span>
      </div>
    </div>
  );
};
