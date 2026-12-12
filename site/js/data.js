// Loads files written by fetch.py. Same origin only (the CSP blocks anything else).
export async function loadData(name) {
  try {
    const res = await fetch(`data/${name}.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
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
