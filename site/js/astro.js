// Sun and Moon positions, low precision (Meeus, "Astronomical Algorithms", ch. 25 and 47).
// Good to a few minutes for rise/set and phase times: plenty for a dashboard.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
export const SYNODIC_MONTH = 29.530589; // days

const norm360 = (x) => ((x % 360) + 360) % 360;
const julian = (date) => date.getTime() / 86400000 + 2440587.5;
const centuries = (date) => (julian(date) - 2451545) / 36525;

function sunLongitude(T) {
  const L0 = 280.46646 + 36000.76983 * T;
  const M = (357.52911 + 35999.05029 * T) * RAD;
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  return norm360(L0 + C);
}

// Main periodic terms of the Moon's longitude (1e-6 deg) and distance (1e-3 km):
// [D, M, M', F, sigmaL, sigmaR]
const MOON_TERMS = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
];

function moonLonDist(T) {
  const Lp = 218.3164477 + 481267.88123421 * T;
  const D = (297.8501921 + 445267.1114034 * T) * RAD;
  const M = (357.5291092 + 35999.0502909 * T) * RAD;
  const Mp = (134.9633964 + 477198.8675055 * T) * RAD;
  const F = (93.272095 + 483202.0175233 * T) * RAD;
  const E = 1 - 0.002516 * T;
  let sl = 0, sr = 0;
  for (const [d, m, mp, f, l, r] of MOON_TERMS) {
    const arg = d * D + m * M + mp * Mp + f * F;
    const e = Math.abs(m) === 1 ? E : 1;
    sl += l * e * Math.sin(arg);
    sr += r * e * Math.cos(arg);
  }
  return { lon: norm360(Lp + sl / 1e6), distKm: 385000.56 + sr / 1000 };
}

// Elongation of the Moon from the Sun along the ecliptic: 0 = new, 180 = full.
function elongation(date) {
  const T = centuries(date);
  return norm360(moonLonDist(T).lon - sunLongitude(T));
}

// Time at which `f` (an angle in degrees, increasing) next/previously equals `target`.
function findAngle(f, target, from, dir) {
  const step = dir * 6 * 3600000;
  const diff = (t) => ((f(new Date(t)) - target + 540) % 360) - 180; // in (-180, 180]
  let t0 = from.getTime();
  let d0 = diff(t0);
  for (let i = 0; i < 200; i++) {
    const t1 = t0 + step;
    const d1 = diff(t1);
    // A crossing from negative to positive (going forward in time) with no wrap-around jump.
    const [a, b, da, db] = dir > 0 ? [t0, t1, d0, d1] : [t1, t0, d1, d0];
    if (da <= 0 && db > 0 && db - da < 90) {
      let lo = a, hi = b;
      while (hi - lo > 30000) {
        const mid = (lo + hi) / 2;
        if (diff(mid) <= 0) lo = mid; else hi = mid;
      }
      return new Date(hi);
    }
    t0 = t1;
    d0 = d1;
  }
  return null;
}

const PHASES = [
  [6, 'NEW MOON'], [84, 'WAXING CRESCENT'], [96, 'FIRST QUARTER'], [174, 'WAXING GIBBOUS'],
  [186, 'FULL MOON'], [264, 'WANING GIBBOUS'], [276, 'LAST QUARTER'], [354, 'WANING CRESCENT'], [360, 'NEW MOON'],
];

export function moonInfo(date) {
  const T = centuries(date);
  const psi = elongation(date);
  const phaseAngle = 180 - psi; // Sun-Moon-Earth angle, signed: > 0 waxing
  const illum = (1 - Math.cos(psi * RAD)) / 2;
  const lastNew = findAngle(elongation, 0, date, -1);
  return {
    elongation: psi,
    phaseAngle,
    illum,
    waxing: psi < 180,
    name: PHASES.find(([lim]) => psi < lim)[1],
    ageDays: lastNew ? (date - lastNew) / 86400000 : (psi / 360) * SYNODIC_MONTH,
    distKm: moonLonDist(T).distKm,
    nextFull: findAngle(elongation, 180, date, 1),
    nextNew: findAngle(elongation, 0, date, 1),
  };
}

// ---------------------------------------------------------------- Sun in the sky

function gmstDeg(date) {
  const d = julian(date) - 2451545;
  return norm360(280.46061837 + 360.98564736629 * d);
}

export function sunAltAz(date, lat, lon) {
  const T = centuries(date);
  const lam = sunLongitude(T) * RAD;
  const eps = (23.439291 - 0.0130042 * T) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const H = (gmstDeg(date) + lon) * RAD - ra;
  const phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) * DEG + 180;
  return { alt: alt * DEG, az: norm360(az) };
}

// Times in [from, to] where the sun's altitude crosses `alt` degrees. Steps of 10 min, refined to ~1 s.
export function sunCrossings(lat, lon, from, to, alt = -0.833) {
  const f = (t) => sunAltAz(new Date(t), lat, lon).alt - alt;
  const out = [];
  const step = 600000;
  let t0 = from.getTime();
  let f0 = f(t0);
  for (let t1 = t0 + step; t1 <= to.getTime(); t1 += step) {
    const f1 = f(t1);
    if ((f0 < 0) !== (f1 < 0)) {
      let lo = t0, hi = t1, flo = f0;
      while (hi - lo > 1000) {
        const mid = (lo + hi) / 2;
        const fm = f(mid);
        if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid;
      }
      out.push({ time: new Date(hi), rising: f0 < 0 });
    }
    t0 = t1;
    f0 = f1;
  }
  return out;
}
