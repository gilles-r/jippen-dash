# jippen-dash

A retro space-console dashboard: ISS, moon, space weather, local weather, launches and news feeds, in phosphor green.

The page only loads files from its own origin. A fetch script collects data from a fixed list of sources and writes JSON next to the page.

## Run locally

```
python serve.py
```

Then open http://127.0.0.1:8000. The server only listens on this machine and always serves the `site/` folder, whichever folder you start it from. The page uses JavaScript modules, so opening `index.html` directly from disk does not work.

`serve.py` also runs `fetch.py` every 5 minutes; each source has its own minimum interval. To fetch by hand: `python fetch.py` (or `--force`).

## Data sources

| Panel | Source | Every |
|---|---|---|
| ISS orbit (TLE) | CelesTrak | 6 h |
| Space weather | NOAA SWPC | 10 min |
| Local weather | Open-Meteo | 15 min |
| Launches | Launch Library 2 (The Space Devs) | 1 h |
| Crew in orbit | corquaid/international-space-station-APIs | 6 h |
| Picture of the day | NASA APOD API | 3 h |
| Feeds | Hackaday, NASA news releases, VRT NWS | 30 min |

Moon, sun and clocks are computed in the browser. The fetcher also compares this computer's clock with the servers' clocks, and the page corrects for the difference.

NASA APOD uses the shared `DEMO_KEY` unless you put your own key in a `.env` file (never committed):

```
NASA_API_KEY=your-key-here
```

## Credits

Font: [Martian Mono](https://github.com/evilmartians/mono), SIL Open Font License 1.1 (`site/fonts/OFL.txt`).
