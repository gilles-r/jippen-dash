import { STATION } from './config.js';
import { loadData, setStatus, formatAge, now as clockNow, syncClock, clockOffsetMs } from './data.js';
import { makeOrbit } from './iss.js';
import { createEarthPanel } from './panels/earth.js';
import { createPassPanel } from './panels/pass.js';
import { createMoonPanel } from './panels/moon.js';
import { createClockPanel } from './panels/clock.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const TLE_RELOAD_MS = 30 * 60000;
const TLE_STALE_DAYS = 3;   // SGP4 accuracy drops off after a few days

function formatCoords({ lat, lon }) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(3)}${ns} ${pad(Math.abs(lon).toFixed(3), 7)}${ew}`;
}

function dayOfYearUTC(d) {
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
}

function updateTopbarDate(d) {
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  document.getElementById('topbar-date').textContent = `${date} UTC · DAY ${pad(dayOfYearUTC(d), 3)}`;

  // Show the correction when this computer's clock is noticeably off.
  const off = Math.round(clockOffsetMs() / 1000);
  const el = document.getElementById('topbar-clock');
  el.hidden = Math.abs(off) < 2;
  el.textContent = `PC CLOCK ${off < 0 ? 'FAST' : 'SLOW'} ${Math.abs(off)} S · CORRECTED`;
}

// ---- ISS: load TLE, hand the orbit to the panels that use it
let orbit = null;
let tleKey = '';

async function loadTle() {
  const file = await loadData('iss-tle');
  if (!file?.data?.line1) return;
  const key = file.data.line1 + file.data.line2;
  if (key === tleKey) return;
  try {
    orbit = makeOrbit(file.data);
    tleKey = key;
    earth.setOrbit(orbit);
    pass.setOrbit(orbit);
  } catch (e) {
    console.error('Bad TLE', e);
  }
}

function updateTleStatus(now) {
  if (!orbit) {
    setStatus('panel-earth', 'NO TLE');
    setStatus('panel-pass', 'NO TLE');
    return;
  }
  const age = now - orbit.epoch;
  const text = `TLE ${formatAge(age)} OLD`;
  const stale = age > TLE_STALE_DAYS * 86400000;
  setStatus('panel-earth', text, stale);
  setStatus('panel-pass', text, stale);
}

// ---- start
document.getElementById('station-name').textContent = STATION.name;
document.getElementById('station-coords').textContent = formatCoords(STATION);

const coast = await loadJsonAsset('assets/coastline-110m.json');
const earth = createEarthPanel(coast?.lines ?? []);
const pass = createPassPanel();
const moon = createMoonPanel();
const clock = createClockPanel();

async function loadJsonAsset(path) {
  try { return await (await fetch(path)).json(); } catch { return null; }
}

function tick() {
  const now = clockNow();
  updateTopbarDate(now);
  updateTleStatus(now);
  clock.tick(now);
  moon.tick(now);
  earth.tick(now);
  pass.tick(now);
}

await syncClock();
await loadTle();
tick();
setInterval(syncClock, 5 * 60000);
setInterval(tick, 1000);
setInterval(loadTle, TLE_RELOAD_MS);
