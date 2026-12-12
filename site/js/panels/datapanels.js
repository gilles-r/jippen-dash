// Panels fed by fetch.py: crew, space weather, local weather, launches, APOD, news feeds.
// All text goes in with textContent; links only when they are https://.
import { STATION } from '../config.js';
import { compass } from '../iss.js';

const pad = (n) => String(n).padStart(2, '0');
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const body = (id) => document.querySelector(`#${id} .panel-b`);
const fmtNum = (v, digits = 0) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(digits));
const signed = (v, digits = 0) => (v == null ? '—' : `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(digits)}`);

function link(text, href, cls) {
  if (!href || !/^https:\/\//i.test(href)) return el('span', cls, text);
  const a = el('a', cls, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function kv(label, value, cls) {
  const d = el('div', cls);
  d.append(el('span', null, label), el('b', null, value));
  return d;
}

const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const localDay = new Intl.DateTimeFormat('en-GB', { timeZone: STATION.timeZone, day: '2-digit', month: 'short' });
const utcTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const utcDayTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function age(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}M`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}H` : `${Math.floor(h / 24)}D`;
}

// ---------------------------------------------------------------- crew

const AGENCY_SHORT = { ROSCOSMOS: 'ROS', 'NASA': 'NASA', 'CMSA': 'CMSA', 'CSA': 'CSA', 'ESA': 'ESA', 'JAXA': 'JAXA', 'ISRO': 'ISRO' };
const agencyShort = (a) => AGENCY_SHORT[a.toUpperCase()] ?? a.toUpperCase().slice(0, 5);

export const crew = {
  id: 'panel-crew', file: 'crew', reloadMin: 30, staleMin: 24 * 60,
  render(d, now) {
    const b = body(this.id);
    b.replaceChildren();
    const groups = new Map();
    for (const p of d.people) {
      const station = p.iss ? 'ISS' : /^shenzhou/i.test(p.spacecraft) ? 'TIANGONG' : p.spacecraft.toUpperCase();
      if (!groups.has(station)) groups.set(station, []);
      groups.get(station).push(p);
    }
    for (const [station, people] of groups) {
      const crafts = [...new Set(people.map((p) => p.spacecraft.toUpperCase()))].join(' · ');
      const head = el('p', 'label crew-head');
      head.append(el('b', null, station === 'ISS' && d.issExpedition ? `ISS · EXP ${d.issExpedition}` : station), ` ${crafts}`);
      const list = el('ul', 'crew-list');
      for (const p of people) {
        const li = el('li');
        const days = p.launched ? Math.floor((now - p.launched * 1000) / 86400000) : null;
        li.title = `${p.name} · ${p.agency} · ${p.position} · ${p.spacecraft}`;
        li.append(el('span', null, p.name.toUpperCase()), el('em', null, `${agencyShort(p.agency)}${days != null ? ` D${days}` : ''}`));
        list.append(li);
      }
      b.append(head, list);
    }
    return `${d.people.length} IN ORBIT`;
  },
};

// ---------------------------------------------------------------- space weather

export const spaceWeather = {
  id: 'panel-swx', file: 'space-weather', reloadMin: 5, staleMin: 60,
  render(d) {
    const b = body(this.id);
    b.replaceChildren();
    const g = Number(d.scales.G);
    const top = el('div', 'kv kv-row');
    top.append(
      kv('KP NOW', fmtNum(d.kpNow, 1)),
      kv('NOAA', `G${d.scales.G} S${d.scales.S} R${d.scales.R}`, g >= 1 ? 'warn' : ''),
    );

    // Kp, 3-hour values over the last 3 days. Kp 5+ is a geomagnetic storm (G1+).
    const chart = el('div', 'bars kp-bars');
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', `Kp index, last ${d.kp3h.length} three-hour periods`);
    const storm = el('div', 'bars-ref');
    storm.style.bottom = `${(5 / 9) * 100}%`;
    storm.append(el('span', null, 'STORM 5'));
    chart.append(storm);
    for (const k of d.kp3h) {
      const bar = el('div', k.kp >= 5 ? 'bar warn' : 'bar');
      bar.style.height = `${Math.max(2, (k.kp / 9) * 100)}%`;
      bar.title = `${utcDayTime.format(new Date(k.time)).toUpperCase()} UTC · KP ${k.kp.toFixed(2)}`;
      chart.append(bar);
    }
    const axis = el('div', 'bars-axis');
    axis.append(el('span', null, 'KP · 3H · LAST 3 DAYS'), el('span', null, 'NOW'));

    const bottom = el('div', 'kv kv-row');
    bottom.append(
      kv('WIND', `${fmtNum(d.windSpeed)} KM/S`),
      kv('BZ', `${signed(d.bz)} NT`),
      kv('X-RAY', d.xrayNow || '—'),
    );
    const flare = el('p', 'sub', d.flareMax ? `LAST FLARE PEAK ${d.flareMax} AT ${utcTime.format(new Date(d.flareMaxTime))} UTC` : '');
    b.append(top, chart, axis, bottom, flare);
    return null;
  },
};

// ---------------------------------------------------------------- local weather

const WMO = {
  0: 'CLEAR', 1: 'MAINLY CLEAR', 2: 'PARTLY CLOUDY', 3: 'OVERCAST', 45: 'FOG', 48: 'RIME FOG',
  51: 'LIGHT DRIZZLE', 53: 'DRIZZLE', 55: 'HEAVY DRIZZLE', 56: 'FREEZING DRIZZLE', 57: 'FREEZING DRIZZLE',
  61: 'LIGHT RAIN', 63: 'RAIN', 65: 'HEAVY RAIN', 66: 'FREEZING RAIN', 67: 'FREEZING RAIN',
  71: 'LIGHT SNOW', 73: 'SNOW', 75: 'HEAVY SNOW', 77: 'SNOW GRAINS',
  80: 'LIGHT SHOWERS', 81: 'SHOWERS', 82: 'HEAVY SHOWERS', 85: 'SNOW SHOWERS', 86: 'SNOW SHOWERS',
  95: 'THUNDERSTORM', 96: 'THUNDERSTORM, HAIL', 99: 'THUNDERSTORM, HAIL',
};

function tempLine(hours) {
  const NS = 'http://www.w3.org/2000/svg';
  const temps = hours.map((h) => h.temp);
  const lo = Math.floor(Math.min(...temps)), hi = Math.ceil(Math.max(...temps));
  const span = Math.max(1, hi - lo);
  const W = 240, H = 40;
  const x = (i) => (i / Math.max(1, hours.length - 1)) * W;
  const y = (t) => H - 3 - ((t - lo) / span) * (H - 6);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Temperature next 24 hours, ${lo} to ${hi} °C`);
  const path = document.createElementNS(NS, 'polyline');
  path.setAttribute('points', hours.map((h, i) => `${x(i).toFixed(1)},${y(h.temp).toFixed(1)}`).join(' '));
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(path);
  return { svg, lo, hi };
}

export const weather = {
  id: 'panel-wx', file: 'weather', reloadMin: 5, staleMin: 90,
  render(d) {
    const b = body(this.id);
    b.replaceChildren();
    const top = el('div', 'wx-top');
    top.append(el('p', 'big', `${fmtNum(d.temp, 1)}°C`), el('p', 'hi', WMO[d.code] ?? `CODE ${d.code}`));
    const row1 = el('div', 'kv kv-row');
    row1.append(kv('FEELS', `${fmtNum(d.feels, 1)}°`), kv('HUM', `${fmtNum(d.humidity)}%`), kv('CLOUD', `${fmtNum(d.cloud)}%`));
    const row2 = el('div', 'kv kv-row');
    row2.append(kv('WIND', `${fmtNum(d.wind)} KM/H ${compass(d.windDir)}`), kv('GUST', fmtNum(d.gust)), kv('P', `${fmtNum(d.pressure)} HPA`));
    b.append(top, row1, row2);

    const hours = d.hourly.slice(0, 24);
    if (hours.length > 1) {
      // Two small charts with their own scales: temperature line, then rain probability bars.
      const { svg, lo, hi } = tempLine(hours);
      const t = el('div', 'mini');
      const tl = el('div', 'mini-labels');
      tl.append(el('span', null, `${hi}°`), el('span', null, `${lo}°`));
      const tc = el('div', 'mini-chart');
      tc.append(svg);
      const hover = el('div', 'mini-hover');
      for (const h of hours) {
        const cell = el('i');
        cell.title = `${localTime.format(new Date(h.time))} · ${h.temp.toFixed(1)}°C · RAIN ${h.rain ?? '—'}%`;
        hover.append(cell);
      }
      tc.append(hover);
      t.append(tl, tc);

      const r = el('div', 'mini');
      const rl = el('div', 'mini-labels');
      rl.append(el('span', null, 'RAIN'));
      const rc = el('div', 'bars rain-bars');
      for (const h of hours) {
        const bar = el('div', 'bar');
        bar.style.height = `${Math.max(2, h.rain ?? 0)}%`;
        bar.title = `${localTime.format(new Date(h.time))} · RAIN ${h.rain ?? '—'}%`;
        rc.append(bar);
      }
      r.append(rl, rc);
      const axis = el('div', 'bars-axis mini-axis');
      axis.append(el('span', null, localTime.format(new Date(hours[0].time))), el('span', null, 'NEXT 24 H'), el('span', null, localTime.format(new Date(hours[hours.length - 1].time))));
      b.append(t, r, axis);
    }
    return null;
  },
};

// ---------------------------------------------------------------- launches

function countdown(ms) {
  const neg = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(s / 86400);
  const hms = `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return `${neg ? 'T+' : 'T−'} ${d ? `${d}D ` : ''}${hms}`;
}

export const launches = {
  id: 'panel-launch', file: 'launches', reloadMin: 15, staleMin: 4 * 60,
  data: null,
  render(d, now) {
    this.data = d;
    const b = body(this.id);
    b.replaceChildren();
    const list = d.launches.filter((l) => new Date(l.net) > now - 3600000);
    if (!list.length) { b.append(el('p', 'sub', 'NO UPCOMING LAUNCHES LISTED')); return null; }
    const [first, ...rest] = list;
    const exact = ['SEC', 'MIN', ''].includes(first.precision);
    b.append(
      el('p', 'big launch-count', ''),
      el('p', 'hi', `${first.rocket.toUpperCase()} · ${first.mission.toUpperCase()}`),
      el('p', 'sub', `${first.provider.toUpperCase()} · ${first.statusName.toUpperCase()}${exact ? '' : ` · TIME ±${first.precision}`}`),
    );
    const ul = el('ul', 'launch-list');
    for (const l of rest.slice(0, 3)) {
      const t = new Date(l.net);
      const li = el('li');
      li.title = `${l.rocket} · ${l.mission} · ${l.provider} · ${l.location} · ${l.statusName}`;
      li.append(el('em', null, `${localDay.format(t).toUpperCase()} ${localTime.format(t)}`), el('span', null, `${l.rocket} · ${l.mission}`.toUpperCase()));
      ul.append(li);
    }
    b.append(ul);
    this.tick(now);
    return null;
  },
  tick(now) {
    const c = document.querySelector(`#${this.id} .launch-count`);
    const first = this.data?.launches.find((l) => new Date(l.net) > now - 3600000);
    if (c && first) c.textContent = countdown(new Date(first.net) - now);
  },
};

// ---------------------------------------------------------------- APOD

export const apod = {
  id: 'panel-apod', file: 'apod', reloadMin: 30, staleMin: 30 * 60,
  render(d) {
    const b = body(this.id);
    b.replaceChildren(
      link(d.title.toUpperCase(), d.page, 'hi apod-title'),
      el('p', 'sub', [d.date, d.mediaType && d.mediaType !== 'image' ? d.mediaType.toUpperCase() : '', d.copyright ? `© ${d.copyright}` : ''].filter(Boolean).join(' · ')),
      el('p', 'apod-text', d.explanation),
    );
    return null;
  },
};

// ---------------------------------------------------------------- news feeds

function feed(id, file) {
  return {
    id, file, reloadMin: 5, staleMin: 6 * 60,
    render(d, now) {
      const ul = el('ul', 'feed-list');
      for (const item of d.items) {
        const li = el('li');
        li.append(el('em', null, item.published ? age(now - new Date(item.published)) : ''), link(item.title, item.link));
        li.title = item.title;
        ul.append(li);
      }
      body(this.id).replaceChildren(ul);
      return null;
    },
  };
}

export const feeds = [
  feed('panel-feed-hackaday', 'feed-hackaday'),
  feed('panel-feed-nasa', 'feed-nasa'),
  feed('panel-feed-vrt', 'feed-vrt'),
];
