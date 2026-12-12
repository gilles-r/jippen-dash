// ISS orbit maths: everything is computed locally from one TLE (two-line element set).
import * as sat from '../vendor/satellite.js/index.js';

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
const KM_PER_AU = 149597870.7;

export function makeOrbit(tle) {
  const satrec = sat.twoline2satrec(tle.line1, tle.line2);
  const l2 = tle.line2;
  return {
    satrec,
    epoch: new Date((satrec.jdsatepoch - 2440587.5) * 86400000),
    revsPerDay: Number(l2.substring(52, 63)),
    revAtEpoch: Number(l2.substring(63, 68)),
    // Fraction of an orbit past the ascending node at epoch (argument of perigee + mean anomaly).
    phaseAtEpoch: ((Number(l2.substring(34, 42)) + Number(l2.substring(43, 51))) % 360) / 360,
  };
}

// Sun direction: right ascension/declination and the subsolar point on the ground.
export function sunAt(date) {
  const s = sat.sunPos(sat.jday(date));
  const gmst = sat.gstime(date);
  let lon = (s.rtasc - gmst) * DEG;
  lon = ((lon + 540) % 360) - 180;
  return { rsun: s.rsun, lat: s.decl * DEG, lon, gmst };
}

export function stateAt(orbit, date) {
  const pv = sat.propagate(orbit.satrec, date);
  if (!pv || !pv.position) return null;
  const gmst = sat.gstime(date);
  const geo = sat.eciToGeodetic(pv.position, gmst);
  const v = pv.velocity;
  const sun = sat.sunPos(sat.jday(date));
  const days = (date - orbit.epoch) / 86400000;
  return {
    date,
    lat: geo.latitude * DEG,
    lon: geo.longitude * DEG,
    altKm: geo.height,
    speedKms: Math.hypot(v.x, v.y, v.z),
    shadow: sat.shadowFraction(sun.rsun, pv.position), // 0 = sunlit, 1 = full shadow
    orbit: orbit.revAtEpoch + Math.floor(orbit.phaseAtEpoch + days * orbit.revsPerDay),
    eci: pv.position,
    gmst,
  };
}

// The orbit as a ring in space: one full revolution centred on `date`, seen against the Earth as it is
// at `date` (Earth's rotation is held still, so the ring closes). Points are [lat, lon, radius in Earth radii].
export function orbitRing(orbit, date, steps = 180) {
  const periodMs = 86400000 / orbit.revsPerDay;
  const gmst = sat.gstime(date);
  const point = (t) => {
    const pv = sat.propagate(orbit.satrec, t);
    if (!pv || !pv.position) return null;
    const e = sat.eciToEcf(pv.position, gmst);
    const r = Math.hypot(e.x, e.y, e.z);
    return [Math.asin(e.z / r) * DEG, Math.atan2(e.y, e.x) * DEG, r / EARTH_RADIUS_KM];
  };
  const past = [], next = [];
  for (let k = -steps / 2; k <= steps / 2; k++) {
    const p = point(new Date(date.getTime() + (k * periodMs) / steps));
    if (!p) continue;
    if (k <= 0) past.push(p);
    if (k >= 0) next.push(p);
  }
  return { past, next, now: past[past.length - 1] };
}

// Angular radius (degrees) of the area on Earth from which the ISS is above the horizon.
export function footprintRadiusDeg(altKm) {
  return Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + altKm)) * DEG;
}

// ---------------------------------------------------------------- passes

function observerOf(station) {
  return { latitude: station.lat * RAD, longitude: station.lon * RAD, height: 0.01 };
}

function lookAt(orbit, observer, date) {
  const pv = sat.propagate(orbit.satrec, date);
  if (!pv || !pv.position) return null;
  const gmst = sat.gstime(date);
  const look = sat.ecfToLookAngles(observer, sat.eciToEcf(pv.position, gmst));
  return { el: look.elevation * DEG, az: look.azimuth * DEG, pv };
}

function sunElevation(observer, date) {
  const s = sat.sunPos(sat.jday(date)).rsun;
  const gmst = sat.gstime(date);
  const ecf = sat.eciToEcf({ x: s.x * KM_PER_AU, y: s.y * KM_PER_AU, z: s.z * KM_PER_AU }, gmst);
  return sat.ecfToLookAngles(observer, ecf).elevation * DEG;
}

// Visible to the eye: ISS in sunlight while the sky at the station is dark (sun below -6°).
function visibleAt(observer, date, pv) {
  const sun = sat.sunPos(sat.jday(date));
  return sat.shadowFraction(sun.rsun, pv.position) < 0.5 && sunElevation(observer, date) < -6;
}

// Passes above `minMaxEl` degrees over the next `hours`. Steps of 20 s, then edges refined to 1 s.
export function findPasses(orbit, station, from, hours, minMaxEl = 10) {
  const observer = observerOf(station);
  const step = 20000;
  const end = from.getTime() + hours * 3600000;
  const passes = [];
  let cur = null;

  const refine = (t0, t1, rising) => {
    while (t1 - t0 > 1000) {
      const mid = (t0 + t1) / 2;
      const up = lookAt(orbit, observer, new Date(mid))?.el > 0;
      if (up === rising) t1 = mid; else t0 = mid;
    }
    return new Date(t1);
  };

  let prevT = from.getTime();
  let prevUp = (lookAt(orbit, observer, from)?.el ?? -90) > 0;
  if (prevUp) cur = { start: from, startAz: lookAt(orbit, observer, from).az, maxEl: -90, visible: false, inProgress: true };

  for (let t = prevT + step; t <= end; t += step) {
    const d = new Date(t);
    const look = lookAt(orbit, observer, d);
    if (!look) break;
    const up = look.el > 0;
    if (up && !prevUp) {
      const start = refine(prevT, t, true);
      cur = { start, startAz: lookAt(orbit, observer, start).az, maxEl: -90, visible: false, inProgress: false };
    }
    if (up && cur) {
      if (look.el > cur.maxEl) { cur.maxEl = look.el; cur.maxAt = d; cur.maxAz = look.az; }
      if (!cur.visible && visibleAt(observer, d, look.pv)) cur.visible = true;
    }
    if (!up && prevUp && cur) {
      cur.end = refine(prevT, t, false);
      cur.endAz = lookAt(orbit, observer, cur.end).az;
      if (cur.maxEl >= minMaxEl) passes.push(cur);
      cur = null;
    }
    prevT = t;
    prevUp = up;
  }
  return passes;
}

export function lookNow(orbit, station, date) {
  const l = lookAt(orbit, observerOf(station), date);
  return l && { el: l.el, az: l.az };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function compass(azDeg) {
  return COMPASS[Math.round((((azDeg % 360) + 360) % 360) / 22.5) % 16];
}
