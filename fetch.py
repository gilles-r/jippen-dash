"""Fetch dashboard data from a fixed list of sources and write it to site/data/*.json.

Usage:
  python fetch.py            fetch every source that is due
  python fetch.py --force    fetch every source now

Safety rules:
- Only the URLs in SOURCES are ever requested; nothing comes from user input.
- HTTPS only, also after redirects. Timeouts and a size cap on every response.
- Output is plain JSON with plain-text fields; the page never receives raw HTML.
- A failed fetch keeps the previous file, so the page shows old data rather than none.
"""
import email.utils
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent / "site" / "data"
USER_AGENT = "jippen-dash/1.0 (personal dashboard)"
TIMEOUT_S = 20
MAX_BYTES = 2_000_000
# Clock check: the difference between this computer's clock and the servers' clocks, so the page can
# correct a computer clock that is off. Measured on every fetch; if none was due, a HEAD request to a
# source we already use, at most every CLOCK_MAX_AGE_S.
CLOCK_URL = "https://celestrak.org/"
CLOCK_MAX_AGE_S = 15 * 60
_clock_samples = []


# ---------------------------------------------------------------- HTTP

class _HttpsOnlyRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.lower().startswith("https://"):
            raise ValueError("refusing non-HTTPS redirect to " + newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_HttpsOnlyRedirects)


def _sample_clock(date_header, t0, t1):
    try:
        server = email.utils.parsedate_to_datetime(date_header).timestamp()
    except (TypeError, ValueError):
        return
    # The header is truncated to whole seconds: on average the true time is half a second later.
    _clock_samples.append((server + 0.5 - (t0 + t1) / 2) * 1000)


def http_get(url, method="GET"):
    if not url.lower().startswith("https://"):
        raise ValueError("HTTPS only: " + url)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method=method)
    t0 = time.time()
    with _opener.open(req, timeout=TIMEOUT_S) as resp:
        _sample_clock(resp.headers.get("Date"), t0, time.time())
        body = resp.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError("response larger than {} bytes".format(MAX_BYTES))
    return body


# ---------------------------------------------------------------- parsers

def _tle_checksum_ok(line):
    total = 0
    for ch in line[:68]:
        if ch.isdigit():
            total += int(ch)
        elif ch == "-":
            total += 1
    return line[68].isdigit() and total % 10 == int(line[68])


def parse_tle(body):
    lines = [l.rstrip() for l in body.decode("ascii", errors="strict").splitlines() if l.strip()]
    if len(lines) < 3:
        raise ValueError("expected name + 2 TLE lines, got {} lines".format(len(lines)))
    name, l1, l2 = lines[0].strip(), lines[1], lines[2]
    for n, line in (("1", l1), ("2", l2)):
        if len(line) != 69 or not line.startswith(n + " ") or not _tle_checksum_ok(line):
            raise ValueError("invalid TLE line " + n)
    return {"name": name[:40], "line1": l1, "line2": l2}


# ---------------------------------------------------------------- sources
# name -> (url, minimum seconds between fetches, parser, source label)

SOURCES = {
    "iss-tle": (
        "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE",
        6 * 3600,  # CelesTrak asks for no more than one fetch per 2 h
        parse_tle,
        "CelesTrak",
    ),
}


# ---------------------------------------------------------------- runner

def _last_fetched(path):
    try:
        with open(path, encoding="utf-8") as f:
            return datetime.fromisoformat(json.load(f)["fetched"]).timestamp()
    except (OSError, ValueError, KeyError):
        return 0.0


def _write_atomic(path, payload):
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def _update_clock(now, log):
    path = DATA_DIR / "clock.json"
    if not _clock_samples and now - _last_fetched(path) >= CLOCK_MAX_AGE_S:
        try:
            http_get(CLOCK_URL, method="HEAD")
        except Exception as exc:
            log("[fetch] clock: FAILED ({})".format(exc))
    if not _clock_samples:
        return
    samples = sorted(_clock_samples)
    offset = samples[len(samples) // 2]
    _clock_samples.clear()
    fetched = datetime.now(timezone.utc).isoformat(timespec="seconds")
    _write_atomic(path, {"fetched": fetched, "source": "HTTPS Date headers", "data": {"offsetMs": round(offset)}})


def run(force=False, log=print):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    now = time.time()
    _clock_samples.clear()
    for name, (url, interval, parser, label) in SOURCES.items():
        path = DATA_DIR / (name + ".json")
        if not force and now - _last_fetched(path) < interval:
            continue
        try:
            data = parser(http_get(url))
        except Exception as exc:  # keep the old file, report, move on
            log("[fetch] {}: FAILED ({})".format(name, exc))
            continue
        fetched = datetime.now(timezone.utc).isoformat(timespec="seconds")
        _write_atomic(path, {"fetched": fetched, "source": label, "data": data})
        log("[fetch] {}: ok".format(name))
    _update_clock(now, log)


if __name__ == "__main__":
    run(force="--force" in sys.argv[1:])
