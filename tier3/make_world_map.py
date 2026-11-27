#!/usr/bin/env python3
"""Build data/map/world.json, the country outlines behind the clickable map.

Source: Natural Earth 1:50m cultural vectors as packaged in the npm module
world-atlas 2.0.2 (countries-50m.json, TopoJSON, public domain). Run:

    npm pack world-atlas@2.0.2 && tar xzf world-atlas-2.0.2.tgz
    python3 tier3/make_world_map.py package/countries-50m.json

What the script does:
  * decodes the TopoJSON arcs to longitude/latitude polygons;
  * drops Antarctica;
  * renames features to the names the portal's data files use (ALIASES);
  * simplifies each ring (Douglas-Peucker, 0.04 degree) and drops islets
    under 0.01 square degree except a feature's largest piece;
  * records a centroid per feature, used to place a marker for countries too
    small to click.
The output is not a statistic: it is drawing geometry only.
"""
import json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "map", "world.json")
TOL = 0.04
ISLET = 0.01

# Natural Earth name -> name used by the portal's data files (V-Dem country names).
ALIASES = {
    "Bosnia and Herz.": "Bosnia and Herzegovina",
    "Myanmar": "Burma/Myanmar",
    "Cabo Verde": "Cape Verde",
    "Central African Rep.": "Central African Republic",
    "Dem. Rep. Congo": "Democratic Republic of the Congo",
    "Dominican Rep.": "Dominican Republic",
    "Eq. Guinea": "Equatorial Guinea",
    "eSwatini": "Eswatini",
    "Côte d'Ivoire": "Ivory Coast",
    "Macedonia": "North Macedonia",
    "Congo": "Republic of the Congo",
    "São Tomé and Principe": "Sao Tome and Principe",
    "Solomon Is.": "Solomon Islands",
    "Gambia": "The Gambia",
    "Turkey": "Türkiye",
}

def decode(topo):
    sc, tl = topo["transform"]["scale"], topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0; pts = []
        for dx, dy in arc:
            x += dx; y += dy; pts.append((x * sc[0] + tl[0], y * sc[1] + tl[1]))
        arcs.append(pts)
    def ring(idxs):
        out = []
        for i in idxs:
            a = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.extend(a[1:] if out and out[-1] == a[0] else a)
        return out
    feats = []
    for g in topo["objects"]["countries"]["geometries"]:
        name = g["properties"]["name"]
        if g["type"] == "Polygon": polys = [[ring(r) for r in g["arcs"]]]
        elif g["type"] == "MultiPolygon": polys = [[ring(r) for r in p] for p in g["arcs"]]
        else: continue
        feats.append((name, g.get("id"), polys))
    return feats

def area(r):
    s = 0
    for i in range(len(r) - 1):
        s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]
    return abs(s) / 2

def dp(pts, tol):
    if len(pts) < 5: return pts
    def perp(p, a, b):
        (x, y), (x1, y1), (x2, y2) = p, a, b
        dx, dy = x2 - x1, y2 - y1
        if dx == 0 and dy == 0: return math.hypot(x - x1, y - y1)
        t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1: continue
        md, mi = -1, -1
        for k in range(i + 1, j):
            d = perp(pts[k], pts[i], pts[j])
            if d > md: md, mi = d, k
        if md > tol:
            keep[mi] = True; stack.append((i, mi)); stack.append((mi, j))
    out = [p for p, k in zip(pts, keep) if k]
    return out if len(out) >= 4 else pts

def main(src):
    topo = json.load(open(src))
    out = []
    for name, gid, polys in decode(topo):
        if name == "Antarctica": continue
        rnd = lambda p: [round(p[0], 2), round(p[1], 2)]
        clean = []
        for poly in polys:
            rings = []
            for rg in poly:
                q = [rnd(p) for p in rg]; d = [q[0]]
                for p in q[1:]:
                    if p != d[-1]: d.append(p)
                if len(d) >= 4: rings.append(d)
            if rings: clean.append(rings)
        if not clean: continue
        amax = max(area(p[0]) for p in clean)
        big = max(clean, key=lambda p: area(p[0]))[0]
        cx = sum(p[0] for p in big) / len(big); cy = sum(p[1] for p in big) / len(big)
        simp = []
        for p in clean:
            a = area(p[0])
            if a < ISLET and a < amax: continue
            simp.append([dp(p[0], TOL)] + [dp(h, TOL) for h in p[1:] if area(h) >= 0.05])
        out.append({"n": ALIASES.get(name, name), "ne": name, "id": gid, "c": [round(cx, 2), round(cy, 2)],
                    "a": round(sum(area(p[0]) for p in clean), 3), "p": simp})
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump({
        "source": "Natural Earth 1:50m via world-atlas 2.0.2 (countries-50m.json); Antarctica omitted; coordinates rounded to 0.01 degree; rings simplified (Douglas-Peucker 0.04 degree); islets under 0.01 square degree dropped except a feature's largest piece",
        "fields": "n = name as used by the portal's data files; ne = Natural Earth name; id = ISO 3166-1 numeric; c = centroid [lon, lat] of the largest piece; a = area in square degrees; p = polygons as rings of [lon, lat]",
        "features": out,
    }, open(OUT, "w"), separators=(",", ":"))
    print(len(out), "features,", round(os.path.getsize(OUT) / 1e6, 3), "MB ->", OUT)

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "package/countries-50m.json")
