"""Fetch dashboard data from a fixed list of sources and write it to site/data/*.json.

Usage:
  python fetch.py            fetch every source that is due
  python fetch.py --force    fetch every source now

Safety rules:
- Only the URLs in SOURCES are ever requested; nothing comes from user input.
- HTTPS only, also after redirects. Timeouts and a size cap on every response.
- XML with a DOCTYPE or ENTITY declaration is refused (no entity tricks), then parsed by ElementTree.
- Output is plain JSON with plain-text fields; HTML is stripped, links must be https://.
- A failed fetch keeps the previous file, so the page shows old data rather than none.
- Secrets (NASA API key) come from the environment or .env and never reach site/data.
"""
import email.utils
import functools
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "site" / "data"
USER_AGENT = "jippen-dash/1.0 (personal dashboard)"
TIMEOUT_S = 20
MAX_BYTES = 2_000_000

# Home station, used for the weather forecast. Keep in step with site/js/config.js.
STATION_LAT = 51.17
STATION_LON = 4.39

# Clock check: the difference between this computer's clock and the servers' clocks, so the page can
# correct a computer clock that is off. Measured on every fetch; if none was due, a HEAD request to a
# source we already use, at most every CLOCK_MAX_AGE_S.
CLOCK_URL = "https://celestrak.org/"
CLOCK_MAX_AGE_S = 15 * 60
_clock_samples = []


# ---------------------------------------------------------------- secrets

def _env(name):
    if os.environ.get(name):
        return os.environ[name]
    try:
        with open(ROOT / ".env", encoding="utf-8") as f:
            for line in f:
                key, _, value = line.strip().partition("=")
                if key.strip() == name:
                    return value.strip().strip('"').strip("'")
    except OSError:
        pass
    return None


# ---------------------------------------------------------------- HTTP

class _HttpsOnlyRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.lower().startswith("https://"):
            raise ValueError("refusing non-HTTPS redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(_HttpsOnlyRedirects)


def _sample_clock(date_header, age_header, t0, t1):
    # A cached response (Age header > 0) can carry the Date of when it was first stored: skip it.
    if age_header and age_header.strip() != "0":
        return
    try:
        server = email.utils.parsedate_to_datetime(date_header).timestamp()
    except (TypeError, ValueError):
        return
    # The header is truncated to whole seconds: on average the true time is half a second later.
    _clock_samples.append(server + 0.5 - (t0 + t1) / 2)


def http_get(url, method="GET", max_bytes=MAX_BYTES):
    if not url.lower().startswith("https://"):
        raise ValueError("HTTPS only")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT}, method=method)
    t0 = time.time()
    with _opener.open(req, timeout=TIMEOUT_S) as resp:
        _sample_clock(resp.headers.get("Date"), resp.headers.get("Age"), t0, time.time())
        body = resp.read(max_bytes + 1)
    if len(body) > max_bytes:
        raise ValueError("response larger than {} bytes".format(max_bytes))
    return body


def _json(body):
    return json.loads(body.decode("utf-8"))


# ---------------------------------------------------------------- text helpers

class _TextOnly(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def clean_text(value, limit=200):
    """Plain text from a string that may contain HTML: tags dropped, entities decoded, whitespace collapsed."""
    if not value:
        return ""
    p = _TextOnly()
    p.feed(str(value))
    p.close()
    text = " ".join("".join(p.parts).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def safe_link(url, hosts=None):
    """The URL if it is https:// and (when `hosts` is given) on one of those domains or their subdomains."""
    url = (url or "").strip()
    if not url.lower().startswith("https://") or len(url) >= 500:
        return None
    if hosts:
        host = (urllib.parse.urlsplit(url).hostname or "").lower()
        if not any(host == h or host.endswith("." + h) for h in hosts):
            return None
    return url


def _iso(dt):
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds") if dt else None


def _parse_date(text):
    text = (text or "").strip()
    if not text:
        return None
    try:
        return email.utils.parsedate_to_datetime(text)  # RSS: RFC 822
    except (TypeError, ValueError):
        pass
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))  # Atom: ISO 8601
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


# ---------------------------------------------------------------- parsers

def _tle_checksum_ok(line):
    total = 0
    for ch in line[:68]:
        if ch.isdigit():
            total += int(ch)
        elif ch == "-":
            total += 1
    return line[68].isdigit() and total % 10 == int(line[68])


def parse_tle(bodies):
    lines = [l.rstrip() for l in bodies["tle"].decode("ascii").splitlines() if l.strip()]
    if len(lines) < 3:
        raise ValueError("expected name + 2 TLE lines, got {} lines".format(len(lines)))
    name, l1, l2 = lines[0].strip(), lines[1], lines[2]
    for n, line in (("1", l1), ("2", l2)):
        if len(line) != 69 or not line.startswith(n + " ") or not _tle_checksum_ok(line):
            raise ValueError("invalid TLE line " + n)
    return {"name": name[:40], "line1": l1, "line2": l2}


ATOM = "{http://www.w3.org/2005/Atom}"


def parse_feed(bodies, hosts, max_items=15):
    body = bodies["feed"]
    head = body[:4096].upper()
    if b"<!DOCTYPE" in head or b"<!ENTITY" in body.upper():
        raise ValueError("feed contains a DTD; refused")
    root = ET.fromstring(body)
    items = []
    for item in root.iter("item"):  # RSS 2.0
        items.append({
            "title": clean_text(item.findtext("title"), 160),
            "link": safe_link(item.findtext("link"), hosts),
            "published": _iso(_parse_date(item.findtext("pubDate"))),
        })
    for entry in root.iter(ATOM + "entry"):  # Atom
        link = None
        for l in entry.findall(ATOM + "link"):
            if l.get("rel", "alternate") == "alternate":
                link = l.get("href")
                break
        items.append({
            "title": clean_text(entry.findtext(ATOM + "title"), 160),
            "link": safe_link(link, hosts),
            "published": _iso(_parse_date(entry.findtext(ATOM + "published") or entry.findtext(ATOM + "updated"))),
        })
    items = [i for i in items if i["title"]]
    items.sort(key=lambda i: i["published"] or "", reverse=True)
    if not items:
        raise ValueError("no items in feed")
    return {"items": items[:max_items]}


def parse_space_weather(bodies):
    kp = _json(bodies["kp"])
    kp_now = _json(bodies["kp_now"])
    speed = _json(bodies["speed"])
    mag = _json(bodies["mag"])
    scales = _json(bodies["scales"])["0"]
    flares = _json(bodies["flares"])
    latest = flares[0] if flares else {}
    return {
        "kp3h": [{"time": k["time_tag"] + "Z", "kp": float(k["Kp"])} for k in kp[-24:]],
        "kpNow": float(kp_now[-1]["estimated_kp"]) if kp_now else None,
        "kpNowTime": (kp_now[-1]["time_tag"] + "Z") if kp_now else None,
        "windSpeed": speed[0].get("proton_speed") if speed else None,
        "bt": mag[0].get("bt") if mag else None,
        "bz": mag[0].get("bz_gsm") if mag else None,
        "scales": {k: str(scales[k]["Scale"] or "0") for k in ("R", "S", "G")},
        "xrayNow": clean_text(latest.get("current_class"), 8),
        "flareMax": clean_text(latest.get("max_class"), 8),
        "flareMaxTime": latest.get("max_time"),
    }


def parse_weather(bodies):
    d = _json(bodies["weather"])
    cur, hourly = d["current"], d["hourly"]
    return {
        "time": cur["time"] + "Z",
        "temp": cur["temperature_2m"],
        "feels": cur["apparent_temperature"],
        "humidity": cur["relative_humidity_2m"],
        "code": cur["weather_code"],
        "cloud": cur["cloud_cover"],
        "wind": cur["wind_speed_10m"],
        "windDir": cur["wind_direction_10m"],
        "gust": cur["wind_gusts_10m"],
        "pressure": cur["pressure_msl"],
        "hourly": [
            {"time": t + "Z", "temp": temp, "rain": rain}
            for t, temp, rain in zip(hourly["time"], hourly["temperature_2m"], hourly["precipitation_probability"])
        ],
    }


def parse_launches(bodies):
    d = _json(bodies["launches"])
    out = []
    for r in d["results"][:6]:
        status = r.get("status") or {}
        precision = r.get("net_precision") or {}
        pad = r.get("pad") or {}
        out.append({
            "rocket": clean_text(((r.get("rocket") or {}).get("configuration") or {}).get("name"), 40),
            "mission": clean_text((r.get("mission") or {}).get("name") or r.get("name"), 60),
            "provider": clean_text((r.get("launch_service_provider") or {}).get("name"), 50),
            "location": clean_text((pad.get("location") or {}).get("name"), 80),
            "net": r.get("net"),
            "precision": clean_text(precision.get("abbrev"), 8),
            "status": clean_text(status.get("abbrev"), 12),
            "statusName": clean_text(status.get("name"), 40),
        })
    return {"launches": out}


def parse_crew(bodies):
    d = _json(bodies["crew"])
    return {
        "issExpedition": d.get("iss_expedition"),
        "people": [{
            "name": clean_text(p.get("name"), 50),
            "agency": clean_text(p.get("agency"), 12),
            "spacecraft": clean_text(p.get("spacecraft"), 30),
            "iss": bool(p.get("iss")),
            "position": clean_text(p.get("position"), 30),
            "launched": p.get("launched"),
        } for p in d.get("people", [])],
    }


def parse_apod(bodies):
    d = _json(bodies["apod"])
    date = clean_text(d.get("date"), 10)
    page = None
    try:
        y, m, dd = date.split("-")
        page = "https://apod.nasa.gov/apod/ap{}{}{}.html".format(y[2:], m, dd)
    except ValueError:
        pass
    return {
        "title": clean_text(d.get("title"), 120),
        "date": date,
        "mediaType": clean_text(d.get("media_type"), 10),
        "explanation": clean_text(d.get("explanation"), 700),
        "copyright": clean_text(d.get("copyright"), 80),
        "page": page,
    }


# ---------------------------------------------------------------- sources

SWPC = "https://services.swpc.noaa.gov"

WEATHER_URL = "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode({
    "latitude": STATION_LAT,
    "longitude": STATION_LON,
    "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,cloud_cover,"
               "wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl",
    "hourly": "temperature_2m,precipitation_probability",
    "forecast_hours": 24,
    "timezone": "UTC",
})


def _apod_url():
    return "https://api.nasa.gov/planetary/apod?" + urllib.parse.urlencode({"api_key": _env("NASA_API_KEY") or "DEMO_KEY"})


SOURCES = [
    # name, {key: url}, minimum seconds between fetches, parser, source label
    ("iss-tle", {"tle": "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE"},
     6 * 3600, parse_tle, "CelesTrak"),  # CelesTrak asks for no more than one fetch per 2 h
    ("space-weather", {
        "kp": SWPC + "/products/noaa-planetary-k-index.json",
        "kp_now": SWPC + "/json/planetary_k_index_1m.json",
        "speed": SWPC + "/products/summary/solar-wind-speed.json",
        "mag": SWPC + "/products/summary/solar-wind-mag-field.json",
        "scales": SWPC + "/products/noaa-scales.json",
        "flares": SWPC + "/json/goes/primary/xray-flares-latest.json",
    }, 10 * 60, parse_space_weather, "NOAA SWPC"),
    ("weather", {"weather": WEATHER_URL}, 15 * 60, parse_weather, "Open-Meteo"),
    ("launches", {"launches": "https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=6"},
     3600, parse_launches, "Launch Library 2"),  # free tier: 15 requests per hour
    ("crew", {"crew": "https://corquaid.github.io/international-space-station-APIs/JSON/people-in-space.json"},
     6 * 3600, parse_crew, "corquaid/people-in-space"),
    ("apod", {"apod": _apod_url}, 3 * 3600, parse_apod, "NASA APOD"),
    # Feed links are kept only when they point to the feed's own site.
    ("feed-hackaday", {"feed": "https://hackaday.com/blog/feed/"}, 30 * 60,
     functools.partial(parse_feed, hosts=("hackaday.com",)), "Hackaday"),
    ("feed-nasa", {"feed": "https://www.nasa.gov/news-release/feed/"}, 30 * 60,
     functools.partial(parse_feed, hosts=("nasa.gov",)), "NASA"),
    ("feed-vrt", {"feed": "https://www.vrt.be/vrtnws/nl.rss.articles.xml"}, 30 * 60,
     functools.partial(parse_feed, hosts=("vrt.be", "vrtnws.be")), "VRT NWS"),
]


# ---------------------------------------------------------------- runner

def _read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _offset_s():
    """Best estimate of (true time - this computer's clock), in seconds."""
    if _clock_samples:
        s = sorted(_clock_samples)
        return s[len(s) // 2]
    stored = _read_json(DATA_DIR / "clock.json")
    try:
        return stored["data"]["offsetMs"] / 1000
    except (TypeError, KeyError):
        return 0.0


def _true_now():
    return time.time() + _offset_s()


def _last_fetched(path):
    try:
        return datetime.fromisoformat(_read_json(path)["fetched"]).timestamp()
    except (TypeError, KeyError, ValueError):
        return 0.0


def _write_atomic(path, payload):
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def _stamp():
    return datetime.fromtimestamp(_true_now(), timezone.utc).isoformat(timespec="seconds")


def _update_clock(log):
    path = DATA_DIR / "clock.json"
    if not _clock_samples and _true_now() - _last_fetched(path) >= CLOCK_MAX_AGE_S:
        try:
            http_get(CLOCK_URL, method="HEAD")
        except Exception as exc:
            log("[fetch] clock: FAILED ({})".format(exc))
    if _clock_samples:
        _write_atomic(path, {"fetched": _stamp(), "source": "HTTPS Date headers",
                             "data": {"offsetMs": round(_offset_s() * 1000)}})


def run(force=False, log=print):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    _clock_samples.clear()
    for name, urls, interval, parser, label in SOURCES:
        path = DATA_DIR / (name + ".json")
        if not force and _true_now() - _last_fetched(path) < interval:
            continue
        try:
            bodies = {key: http_get(url() if callable(url) else url) for key, url in urls.items()}
            data = parser(bodies)
        except Exception as exc:  # keep the old file, report, move on
            log("[fetch] {}: FAILED ({}: {})".format(name, type(exc).__name__, exc))
            continue
        _write_atomic(path, {"fetched": _stamp(), "source": label, "data": data})
        log("[fetch] {}: ok".format(name))
    _update_clock(log)


if __name__ == "__main__":
    run(force="--force" in sys.argv[1:])
