// Clock correction, in ms, added to this computer's clock:
// - fetcherOffset: the fetch machine's clock vs real time (from data/clock.json)
// - serverOffset: the web server's clock vs this computer's clock (from the HTTP Date header)
// Locally both clocks are the same PC, so the fetcher's measurement does the work; deployed, the
// fetcher's clock is right and the Date header from the web host corrects the visitor's clock.
let fetcherOffset = 0;
let serverOffset = 0;
export const clockOffsetMs = () => fetcherOffset + serverOffset;
export const now = () => new Date(Date.now() + clockOffsetMs());

// Loads files written by fetch.py. Same origin only (the CSP blocks anything else).
export async function loadData(name) {
  try {
    const t0 = Date.now();
    const res = await fetch(`data/${name}.json`, { cache: 'no-cache' });
    const t1 = Date.now();
    const date = Date.parse(res.headers.get('Date') ?? '');
    // The header is truncated to whole seconds: on average the true time is half a second later.
    if (!Number.isNaN(date)) serverOffset = date + 500 - (t0 + t1) / 2;
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function syncClock() {
  const file = await loadData('clock');
  const ms = file?.data?.offsetMs;
  if (Number.isFinite(ms)) fetcherOffset = ms;
}

export function setStatus(panelId, text, stale = false) {
  const el = document.querySelector(`#${panelId} .status`);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('stale', stale);
}

export function formatAge(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min}M`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h}H`;
  return `${Math.round(h / 24)}D`;
}
