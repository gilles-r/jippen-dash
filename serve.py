"""Serve the dashboard locally, on this machine only.

Usage:  python serve.py [port]      (default port 8000)
Works from any folder: it always serves the site/ folder next to this file.
"""
import functools
import http.server
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent / "site"
HOST = "127.0.0.1"  # localhost only: not reachable from other devices on the network


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))
    with http.server.ThreadingHTTPServer((HOST, port), handler) as httpd:
        print("Serving {} at http://{}:{}/  (Ctrl+C to stop)".format(SITE, HOST, port))
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
