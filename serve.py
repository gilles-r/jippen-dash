"""Serve the dashboard locally, on this machine only, and keep its data fresh.

Usage:  python serve.py [port]      (default port 8000)
Works from any folder: it always serves the site/ folder next to this file.
Runs fetch.py every 5 minutes in the background (each source has its own minimum interval).
"""
import functools
import http.server
import sys
import threading
from pathlib import Path

import fetch

SITE = Path(__file__).resolve().parent / "site"
HOST = "127.0.0.1"  # localhost only: not reachable from other devices on the network
FETCH_EVERY_S = 300


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):  # only log errors, not every request
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


def fetch_loop(stop):
    while not stop.is_set():
        try:
            fetch.run()
        except Exception as exc:
            print("[fetch] loop error: {}".format(exc))
        stop.wait(FETCH_EVERY_S)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    stop = threading.Event()
    threading.Thread(target=fetch_loop, args=(stop,), daemon=True).start()

    handler = functools.partial(QuietHandler, directory=str(SITE))
    with http.server.ThreadingHTTPServer((HOST, port), handler) as httpd:
        print("Serving {} at http://{}:{}/  (Ctrl+C to stop)".format(SITE, HOST, port))
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()


if __name__ == "__main__":
    main()
