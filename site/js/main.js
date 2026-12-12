import { STATION } from './config.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');

function formatCoords({ lat, lon }) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(3)}${ns} ${pad(Math.abs(lon).toFixed(3), 7)}${ew}`;
}

function dayOfYearUTC(d) {
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
}

function updateTopbarDate() {
  const d = new Date();
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  document.getElementById('topbar-date').textContent = `${date} UTC · DAY ${pad(dayOfYearUTC(d), 3)}`;
}

document.getElementById('station-name').textContent = STATION.name;
document.getElementById('station-coords').textContent = formatCoords(STATION);
updateTopbarDate();
setInterval(updateTopbarDate, 60_000);
