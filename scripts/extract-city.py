"""Cuts Guatemala City out of a country file and writes it in the Overpass JSON shape.

    pip install osmium
    python scripts/extract-city.py guatemala-latest.osm.pbf data/raw/guatemala.json
    npm run map:build -- data/raw/guatemala.json

Country file: https://download.geofabrik.de/central-america/guatemala.html
"""
import json
import re
import sys
from collections import Counter

import osmium

WEST, SOUTH, EAST, NORTH = -90.565, 14.570, -90.465, 14.652
STREET = re.compile(r"^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(residential|unclassified|living_street)$")
GREEN = {
    "leisure": {"park", "garden", "golf_course", "pitch"},
    "landuse": {"grass", "forest", "cemetery", "recreation_ground", "meadow"},
    "natural": {"wood", "scrub", "grassland", "water"},
    "waterway": {"river", "stream"},
}
MEMBER = {"w": "way", "n": "node", "r": "relation"}


def wanted(tags):
    return bool(STREET.match(tags.get("highway", ""))) or "aeroway" in tags or any(tags.get(k) in v for k, v in GREEN.items())


def inside(lon, lat):
    return WEST <= lon <= EAST and SOUTH <= lat <= NORTH


def main(source, target):
    relations, members = {}, set()
    for o in osmium.FileProcessor(source, osmium.osm.RELATION):
        tags = dict(o.tags)
        kind = tags.get("type")
        zone = tags.get("boundary") == "administrative" and re.match(r"(?i)^zona", tags.get("name", ""))
        green = kind == "multipolygon" and any(tags.get(k) in v for k, v in GREEN.items())
        if kind == "restriction" or zone or green:
            relations[o.id] = (tags, [(m.type, m.ref, m.role) for m in o.members])
            if kind != "restriction":
                members |= {m.ref for m in o.members if m.type == "w"}

    elements, shapes, near = [], {}, set()
    for o in osmium.FileProcessor(source).with_locations():
        if o.is_node():
            if "place" in o.tags and "name" in o.tags and inside(o.lon, o.lat):
                elements.append({"type": "node", "id": o.id, "lat": o.lat, "lon": o.lon, "tags": dict(o.tags)})
        elif o.is_way():
            tags = dict(o.tags)
            if not wanted(tags) and o.id not in members:
                continue
            nodes = [(n.ref, round(n.lon, 7), round(n.lat, 7)) for n in o.nodes if n.location.valid()]
            shape = [{"lat": lat, "lon": lon} for _, lon, lat in nodes]
            if o.id in members:
                shapes[o.id] = shape
            if any(inside(lon, lat) for _, lon, lat in nodes):
                near.add(o.id)
                if wanted(tags):
                    elements.append({"type": "way", "id": o.id, "nodes": [n[0] for n in nodes], "geometry": shape, "tags": tags})

    for key, (tags, parts) in relations.items():
        if any(kind == "w" and ref in near for kind, ref, _ in parts):
            elements.append({"type": "relation", "id": key, "tags": tags, "members": [
                {"type": MEMBER[kind], "ref": ref, "role": role, **({"geometry": shapes[ref]} if kind == "w" and ref in shapes else {})}
                for kind, ref, role in parts
            ]})

    date = osmium.io.Reader(source).header().get("osmosis_replication_timestamp")
    with open(target, "w", encoding="utf-8") as f:
        json.dump({"osm3s": {"timestamp_osm_base": date}, "elements": elements}, f)
    print(date, dict(Counter(e["type"] for e in elements)))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
