// MOON: halftone drawing of the current phase with the main maria, plus phase data.
import { STATION } from '../config.js';
import { moonInfo } from '../astro.js';

const RAD = Math.PI / 180;
const $ = (id) => document.getElementById(id);

// Main dark plains on the near side: [selenographic lon, lat, radius] in degrees (approximate outlines).
const MARIA = [
  [-16, 33, 17], [-57, 18, 22], [-45, 35, 12], [-60, -2, 14], [17.5, 28, 10], [31, 8.5, 11],
  [59, 17, 8], [51, -8, 9], [34, -15, 6], [-17, -21, 10], [-39, -24, 6], [3.6, 13, 4],
  [-30, 57, 6], [0, 57, 7], [25, 57, 6], [-14, 0, 6],
];
const MARIA_VECS = MARIA.map(([lon, lat, r]) => ({
  x: Math.cos(lat * RAD) * Math.sin(lon * RAD), y: Math.sin(lat * RAD), z: Math.cos(lat * RAD) * Math.cos(lon * RAD),
  cosR: Math.cos(r * RAD),
}));

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmt = (d) => (d ? dateFmt.format(d).replace(',', '').toUpperCase() : '—');

export function createMoonPanel() {
  const canvas = document.querySelector('#panel-moon canvas');
  const ctx = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  const C = { bright: css.getPropertyValue('--bright').trim(), text: css.getPropertyValue('--text').trim(), dim: css.getPropertyValue('--dim').trim() };
  let info = null;
  let computedAt = 0;

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const size = canvas.clientWidth;
    if (!size) return;
    canvas.width = canvas.height = Math.round(size * dpr);
    const W = canvas.width;
    const R = W / 2 - 4 * dpr;
    const c = W / 2;

    // Sun direction seen from Earth, in the Moon's view frame (x right, y up, z towards us).
    // Waxing: lit from the right, as seen from the northern hemisphere.
    const i = Math.abs(info.phaseAngle) * RAD;
    const side = info.waxing ? 1 : -1;
    const sx = side * Math.sin(i), sz = Math.cos(i);

    ctx.clearRect(0, 0, W, W);
    const g = Math.max(2, Math.round(2 * dpr));
    const bright = new Path2D(), mare = new Path2D(), dark = new Path2D();
    for (let py = c - R; py <= c + R; py += g) {
      for (let px = c - R; px <= c + R; px += g) {
        const x = (px - c) / R, y = -(py - c) / R;
        const rr = x * x + y * y;
        if (rr > 1) continue;
        const z = Math.sqrt(1 - rr);
        if (x * sx + z * sz < 0) { dark.rect(px, py, dpr, dpr); continue; }
        const inMare = MARIA_VECS.some((m) => x * m.x + y * m.y + z * m.z > m.cosR);
        (inMare ? mare : bright).rect(px, py, 1.5 * dpr, 1.5 * dpr);
      }
    }
    ctx.fillStyle = C.dim; ctx.globalAlpha = 0.25; ctx.fill(dark);   // earthshine
    ctx.fillStyle = C.text; ctx.globalAlpha = 0.5; ctx.fill(mare);
    ctx.fillStyle = C.bright; ctx.globalAlpha = 0.95; ctx.fill(bright);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = C.dim;
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.arc(c, c, R + 2 * dpr, 0, Math.PI * 2);
    ctx.stroke();
  }

  function render(now) {
    info = moonInfo(now);
    computedAt = now.getTime();
    $('moon-name').textContent = info.name;
    $('moon-illum').textContent = `${(info.illum * 100).toFixed(1)}%`;
    $('moon-age').textContent = `${info.ageDays.toFixed(1)} D`;
    $('moon-dist').textContent = `${Math.round(info.distKm).toLocaleString('en-US').replace(/,/g, ' ')} KM`;
    $('moon-full').textContent = fmt(info.nextFull);
    $('moon-new').textContent = fmt(info.nextNew);
    draw();
  }

  new ResizeObserver(() => { if (info) draw(); }).observe(canvas);

  return {
    tick(now) { if (now - computedAt >= 60000) render(now); },
  };
}
