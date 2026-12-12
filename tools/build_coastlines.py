"""Convert Natural Earth 110m coastlines (GeoJSON) into a compact list of polylines.

Usage:  python -I tools/build_coastlines.py <ne_110m_coastline.geojson> site/assets/coastline-110m.json
Source: https://github.com/nvkelso/natural-earth-vector (public domain).
Output: {"source": ..., "lines": [[lon, lat, lon, lat, ...], ...]} with coordinates rounded to 0.01 degree.
"""
import json
import sys


def main(src, dst):
    with open(src, encoding="utf-8") as f:
        geo = json.load(f)

    lines = []
    for feature in geo["features"]:
        geom = feature["geometry"]
        parts = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
        for part in parts:
            flat = []
            for lon, lat in part:
                flat += [round(float(lon), 2), round(float(lat), 2)]
            if len(flat) >= 4:
                lines.append(flat)

    out = {"source": "Natural Earth 110m coastline, public domain", "lines": lines}
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print("{} polylines, {} points".format(len(lines), sum(len(l) // 2 for l in lines)))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
