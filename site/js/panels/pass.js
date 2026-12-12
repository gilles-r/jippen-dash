// NEXT ISS PASS over the home station, plus the next one you can see with the naked eye.
import { STATION } from '../config.js';
import { findPasses, lookNow, compass } from '../iss.js';

const SEARCH_HOURS = 24 * 7;
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');

const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, weekday: 'short', day: '2-digit', month: 'short' });
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: STATION.timeZone });

function dayLabel(d, now) {
  const today = dayKey.format(now);
  const tomorrow = dayKey.format(new Date(now.getTime() + 86400000));
  const k = dayKey.format(d);
  if (k === today) return 'TODAY';
  if (k === tomorrow) return 'TOMORROW';
  return dayFmt.format(d).toUpperCase();
}

function countdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const hms = `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return d ? `${d}D ${hms}` : hms;
}

function describe(p, now) {
  return {
    when: `${dayLabel(p.start, now)} ${timeFmt.format(p.start)}–${timeFmt.format(p.end)}`,
    path: `${compass(p.startAz)} → ${compass(p.endAz)} · MAX ${Math.round(p.maxEl)}°`,
  };
}

export function createPassPanel() {
  let orbit = null;
  let passes = [];
  let searchedAt = 0;

  function search(now) {
    passes = findPasses(orbit, STATION, now, SEARCH_HOURS);
    searchedAt = now.getTime();
  }

  function render(now) {
    // Drop finished passes; search again when the list runs short or is an hour old.
    passes = passes.filter((p) => p.end > now);
    const age = now - searchedAt;
    if (age > 3600000 || (passes.length < 2 && age > 60000)) search(now);

    const next = passes[0];
    const vis = passes.find((p) => p.visible);

    if (!next) {
      $('pass-when').textContent = 'NONE IN 7 DAYS';
      $('pass-path').textContent = '';
      $('pass-count').textContent = '';
      $('pass-vis').textContent = '';
    } else {
      const d = describe(next, now);
      $('pass-when').textContent = d.when;
      $('pass-path').textContent = d.path;
      if (next.start <= now) {
        const l = lookNow(orbit, STATION, now);
        $('pass-count').textContent = l ? `OVERHEAD NOW · EL ${Math.round(l.el)}° ${compass(l.az)}` : 'OVERHEAD NOW';
      } else {
        $('pass-count').textContent = `T− ${countdown(next.start - now)}`;
      }
      $('pass-vis').textContent = next.visible ? 'VISIBLE TO THE EYE' : 'NOT VISIBLE (DAYLIGHT OR ISS IN SHADOW)';
      $('pass-vis').classList.toggle('hi', next.visible);
    }

    if (vis && vis !== next) {
      const d = describe(vis, now);
      $('pass-vis-when').textContent = d.when;
      $('pass-vis-path').textContent = d.path;
    } else {
      $('pass-vis-when').textContent = vis ? 'THIS ONE' : 'NONE IN 7 DAYS';
      $('pass-vis-path').textContent = '';
    }
  }

  return {
    setOrbit(o) { orbit = o; searchedAt = 0; passes = []; },
    tick(now) { if (orbit) render(now); },
  };
}
