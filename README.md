# jippen-dash

A retro space-console dashboard: ISS, moon, space weather, local weather, launches and news feeds, in phosphor green.

The page only loads files from its own origin. A fetch script collects data from a fixed list of sources and writes JSON next to the page.

## Run locally

```
python serve.py
```

Then open http://127.0.0.1:8000. The server only listens on this machine and always serves the `site/` folder, whichever folder you start it from. The page uses JavaScript modules, so opening `index.html` directly from disk does not work.

## Credits

Font: [Martian Mono](https://github.com/evilmartians/mono), SIL Open Font License 1.1 (`site/fonts/OFL.txt`).
