// EARTH / ISS: wireframe globe with coastlines, night side, ISS position, ground track and footprint.
import { STATION } from '../config.js';
import { stateAt, sunAt, groundTrack, footprintRadiusDeg } from '../iss.js';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const TRACK_MIN = 45;        // minutes of track shown each way: together about one orbit
const TRACK_REFRESH_MS = 30000;

const $ = (id) => document.getElementById(id);
const pad = (n, w) => String(n).padStart(w, '0');

function fmtLat(v) { return `${Math.abs(v).toFixed(2)}°${v >= 0 ? 'N' : 'S'}`; }
function fmtLon(v) { return `${pad(Math.abs(v).toFixed(2), 6)}°${v >= 0 ? 'E' : 'W'}`; }

// Point at angular distance `d` (deg) and bearing `b` (deg) from lat/lon (deg).
function destination(lat, lon, d, b) {
  const p1 = lat * RAD, l1 = lon * RAD, dr = d * RAD, br = b * RAD;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(dr) + Math.cos(p1) * Math.sin(dr) * Math.cos(br));
  const l2 = l1 + Math.atan2(Math.sin(br) * Math.sin(dr) * Math.cos(p1), Math.cos(dr) - Math.sin(p1) * Math.sin(p2));
  return [p2 * DEG, l2 * DEG];
}

export function createEarthPanel(coastlines) {
  const body = document.querySelector('#panel-earth .panel-b');
  const canvas = body.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const C = { text: color('--text'), bright: color('--bright'), dim: color('--dim'), line: color('--line') };

  let orbit = null;
  let track = null;  // { at, past: [[lat,lon]], next: [[lat,lon]] }
  let w = 0, h = 0, dpr = 1;

  function resize() {
    dpr = window.devicePixelRatio || 1;
    w = body.clientWidth;
    h = body.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  new ResizeObserver(() => { resize(); if (orbit) draw(new Date()); }).observe(body);
  resize();

  // Orthographic projection centred on (lat0, lon0).
  function projector(lat0, lon0, cx, cy, R) {
    const sp0 = Math.sin(lat0 * RAD), cp0 = Math.cos(lat0 * RAD);
    return (lat, lon) => {
      const p = lat * RAD, dl = (lon - lon0) * RAD;
      const cp = Math.cos(p), sp = Math.sin(p), cdl = Math.cos(dl);
      return {
        x: cx + R * cp * Math.sin(dl),
        y: cy - R * (cp0 * sp - sp0 * cp * cdl),
        z: sp0 * sp + cp0 * cp * cdl, // > 0: front of the globe
      };
    };
  }

  // Strokes the part of a line on the front of the globe, or with back = true the part behind it.
  function strokeLine(proj, pts, flat = false, back = false) {
    ctx.beginPath();
    let pen = false;
    const n = flat ? pts.length / 2 : pts.length;
    for (let i = 0; i < n; i++) {
      const q = flat ? proj(pts[2 * i + 1], pts[2 * i]) : proj(pts[i][0], pts[i][1]);
      if ((q.z < 0) !== back) { pen = false; continue; }
      if (pen) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      pen = true;
    }
    ctx.stroke();
  }

  function draw(now) {
    const st = stateAt(orbit, now);
    if (!st) return;
    if (!track || now - track.at > TRACK_REFRESH_MS) {
      track = { at: now, past: groundTrack(orbit, now, -TRACK_MIN, 0), next: groundTrack(orbit, now, 0, TRACK_MIN) };
    }
    const sun = sunAt(now);

    const W = w * dpr, H = h * dpr;
    const R = Math.min(W, H) / 2 - 18 * dpr;
    const cx = W / 2, cy = H / 2;
    const lat0 = st.lat * 0.6, lon0 = st.lon;
    const proj = projector(lat0, lon0, cx, cy, R);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round';

    // Night side: halftone dots wherever the sun is below the horizon.
    const s = proj(sun.lat, sun.lon);
    const sx = (s.x - cx) / R, sy = -(s.y - cy) / R, sz = s.z;
    const g = Math.max(3, Math.round(3 * dpr));
    ctx.fillStyle = C.dim;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (let py = cy - R; py <= cy + R; py += g) {
      const y = -(py - cy) / R;
      const half = Math.sqrt(Math.max(0, 1 - y * y));
      for (let px = cx - half * R; px <= cx + half * R; px += g) {
        const x = (px - cx) / R;
        const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        if (x * sx + y * sy + z * sz < 0) ctx.rect(px, py, dpr, dpr);
      }
    }
    ctx.fill();
    ctx.globalAlpha = 1;

    // Limb.
    ctx.strokeStyle = C.dim;
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Graticule every 30°.
    ctx.strokeStyle = C.line;
    for (let lon = -180; lon < 180; lon += 30) {
      const pts = [];
      for (let lat = -90; lat <= 90; lat += 3) pts.push([lat, lon]);
      strokeLine(proj, pts);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 3) pts.push([lat, lon]);
      strokeLine(proj, pts);
    }

    // Coastlines.
    ctx.strokeStyle = C.text;
    ctx.globalAlpha = 0.85;
    for (const line of coastlines) strokeLine(proj, line, true);
    ctx.globalAlpha = 1;

    // ISS footprint: where the ISS is above the horizon.
    const fr = footprintRadiusDeg(st.altKm);
    const fp = [];
    for (let b = 0; b <= 360; b += 5) fp.push(destination(st.lat, st.lon, fr, b));
    ctx.strokeStyle = C.dim;
    ctx.setLineDash([2 * dpr, 3 * dpr]);
    strokeLine(proj, fp);

    // Ground track: past solid, next dashed. The part behind the globe shows through faintly.
    ctx.strokeStyle = C.bright;
    for (const back of [true, false]) {
      ctx.lineWidth = (back ? 1 : 1.5) * dpr;
      ctx.setLineDash([]);
      ctx.globalAlpha = back ? 0.2 : 0.6;
      strokeLine(proj, track.past, false, back);
      ctx.setLineDash([6 * dpr, 5 * dpr]);
      ctx.globalAlpha = back ? 0.3 : 0.95;
      strokeLine(proj, track.next, false, back);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.lineWidth = dpr;

    ctx.font = `${10 * dpr}px ${css.getPropertyValue('--font')}`;
    ctx.textBaseline = 'middle';

    // Home station.
    const home = proj(STATION.lat, STATION.lon);
    if (home.z > 0) {
      ctx.strokeStyle = C.text;
      ctx.strokeRect(home.x - 3 * dpr, home.y - 3 * dpr, 6 * dpr, 6 * dpr);
      ctx.fillStyle = C.dim;
      ctx.fillText(STATION.name, home.x + 7 * dpr, home.y);
    }

    // ISS marker.
    const iss = proj(st.lat, st.lon);
    ctx.strokeStyle = C.bright;
    ctx.fillStyle = C.bright;
    ctx.shadowColor = C.text;
    ctx.shadowBlur = 8 * dpr;
    ctx.beginPath();
    ctx.arc(iss.x, iss.y, 4 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(iss.x - 12 * dpr, iss.y); ctx.lineTo(iss.x - 7 * dpr, iss.y);
    ctx.moveTo(iss.x + 7 * dpr, iss.y); ctx.lineTo(iss.x + 12 * dpr, iss.y);
    ctx.moveTo(iss.x, iss.y - 12 * dpr); ctx.lineTo(iss.x, iss.y - 7 * dpr);
    ctx.moveTo(iss.x, iss.y + 7 * dpr); ctx.lineTo(iss.x, iss.y + 12 * dpr);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillText('ISS', iss.x + 15 * dpr, iss.y - 9 * dpr);

    // Readouts.
    $('iss-lat').textContent = fmtLat(st.lat);
    $('iss-lon').textContent = fmtLon(st.lon);
    $('iss-alt').textContent = `${st.altKm.toFixed(1)} KM`;
    $('iss-vel').textContent = `${st.speedKms.toFixed(2)} KM/S`;
    $('iss-orbit').textContent = String(st.orbit);
    $('iss-sun').textContent = st.shadow >= 0.99 ? 'EARTH SHADOW' : st.shadow > 0.01 ? 'PENUMBRA' : 'SUNLIT';
  }

  return {
    setOrbit(o) { orbit = o; track = null; },
    tick(now) { if (orbit) draw(now); },
  };
}
