// TIME / SUN: local, UTC and Moscow time; sunrise, sunset, day length and the sun's position now.
import { STATION } from '../config.js';
import { sunAltAz, sunCrossings } from '../astro.js';
import { compass } from '../iss.js';

const $ = (id) => document.getElementById(id);
const DAY = 86400000;

const hms = (tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const localFmt = hms(STATION.timeZone), utcFmt = hms('UTC'), mskFmt = hms('Europe/Moscow');
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const tzName = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, timeZoneName: 'short' })
  .formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: STATION.timeZone });

function duration(ms) {
  const m = Math.round(Math.abs(ms) / 60000);
  return `${Math.floor(m / 60)}H ${String(m % 60).padStart(2, '0')}M`;
}

// Sunrise and sunset on the local calendar day that contains `d`.
function sunDay(d) {
  const key = dayKey.format(d);
  const events = sunCrossings(STATION.lat, STATION.lon, new Date(d - DAY), new Date(d.getTime() + DAY))
    .filter((e) => dayKey.format(e.time) === key);
  return { rise: events.find((e) => e.rising)?.time, set: events.find((e) => !e.rising)?.time };
}

function skyState(alt) {
  if (alt > -0.833) return 'DAYLIGHT';
  if (alt > -6) return 'CIVIL TWILIGHT';
  if (alt > -12) return 'NAUTICAL TWILIGHT';
  if (alt > -18) return 'ASTRONOMICAL TWILIGHT';
  return 'NIGHT';
}

export function createClockPanel() {
  let today = '';

  function updateSunDay(now) {
    const t = sunDay(now), y = sunDay(new Date(now - DAY));
    $('sun-rise').textContent = t.rise ? hmFmt.format(t.rise) : '—';
    $('sun-set').textContent = t.set ? hmFmt.format(t.set) : '—';
    if (t.rise && t.set) {
      const len = t.set - t.rise;
      let delta = '';
      if (y.rise && y.set) {
        const s = Math.round((len - (y.set - y.rise)) / 1000);
        delta = ` (${s >= 0 ? '+' : '−'}${Math.floor(Math.abs(s) / 60)}M ${String(Math.abs(s) % 60).padStart(2, '0')}S)`;
      }
      $('sun-len').textContent = duration(len) + delta;
    }
  }

  return {
    tick(now) {
      $('clk-local').textContent = localFmt.format(now);
      $('clk-tz').textContent = `${STATION.name} ${tzName(now)}`;
      $('clk-utc').textContent = utcFmt.format(now);
      $('clk-msk').textContent = mskFmt.format(now);

      const key = dayKey.format(now);
      if (key !== today) { today = key; updateSunDay(now); }

      const sun = sunAltAz(now, STATION.lat, STATION.lon);
      $('sun-pos').textContent = `EL ${sun.alt >= 0 ? '+' : '−'}${Math.abs(sun.alt).toFixed(1)}° · AZ ${Math.round(sun.az)}° ${compass(sun.az)}`;
      $('sun-sky').textContent = skyState(sun.alt);
    },
  };
}
