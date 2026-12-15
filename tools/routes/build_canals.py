#!/usr/bin/env python3
"""Build committed canal geometry and the validation corridor from source data."""

from __future__ import annotations

import json
import math
from pathlib import Path

from shapely.geometry import LineString, Point, mapping, shape
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SOURCE = HERE / "canals_source.json"
OUTPUT = ROOT / "app" / "data" / "canals.json"
NETWORK = HERE / "network.json"
LAND = ROOT / "app" / "data" / "land.geojson"


def geojson(geometry):
    return mapping(geometry)


def main() -> None:
    source = json.loads(SOURCE.read_text())
    network = json.loads(NETWORK.read_text())
    land = unary_union(
        [shape(feature["geometry"]) for feature in json.loads(LAND.read_text())["features"]]
    )
    for canal in source["canals"].values():
        gates = [network["nodes"][gate]["coordinates"] for gate in canal["gates"]]
        for gate, coordinate in zip(canal["gates"], gates):
            if land.contains(Point(coordinate)):
                raise SystemExit(f"{canal['id']} gate {gate} is on land")
        line = LineString(canal["centerline"])
        corridor = line.buffer(
            canal["corridorRadiusDeg"], cap_style=2, join_style=2, resolution=2
        )
        sea_barrier = corridor
        for gate in gates:
            sea_barrier = sea_barrier.difference(
                Point(gate).buffer(canal["gateExclusionRadiusDeg"], resolution=4)
            )
        canal["corridor"] = geojson(corridor)
        canal["seaBarrier"] = geojson(sea_barrier)
        def haversine(a, b):
            lon1, lat1 = a
            lon2, lat2 = b
            p1, p2 = math.radians(lat1), math.radians(lat2)
            dp = math.radians(lat2 - lat1)
            dl = math.radians(lon2 - lon1)
            h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
            return 2 * 6371.0 * math.asin(min(1.0, math.sqrt(h)))

        canal["lengthKm"] = round(
            sum(
                haversine(canal["centerline"][i], canal["centerline"][i + 1])
                for i in range(len(canal["centerline"]) - 1)
            ),
            1,
        )
    OUTPUT.write_text(json.dumps(source, separators=(",", ":")) + "\n")
    print(f"Wrote {len(source['canals'])} canals to {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
