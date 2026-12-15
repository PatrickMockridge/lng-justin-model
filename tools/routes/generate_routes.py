#!/usr/bin/env python3
"""Generate committed sea legs that stay off Natural Earth land.

Builds a coarse navigable-water graph from the same land polygons the map uses,
adds port and strait waypoints, and finds a shortest sea path for each configured
leg. The result is checked again by tools/routes/route_geometry.mjs and the route
tests before the site is built.
"""

from __future__ import annotations

import heapq
import json
import math
from pathlib import Path

import numpy as np
from shapely import contains_xy
from shapely.geometry import LineString, Point, shape
from shapely.ops import unary_union
from shapely.prepared import prep

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
NETWORK = HERE / "network.json"
LAND = ROOT / "app" / "data" / "land.geojson"
CANALS = ROOT / "app" / "data" / "canals.json"
OUTPUT = ROOT / "app" / "data" / "routes.json"
GRID_STEP = 1.0
GRID_SOUTH, GRID_NORTH = -70.0, 70.0
GRID_BUFFER_DEGREES = 0.03


def haversine(a: tuple[float, float], b: tuple[float, float]) -> float:
    lon1, lat1 = a
    lon2, lat2 = b
    radius = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * radius * math.asin(min(1.0, math.sqrt(h)))


def main() -> None:
    network = json.loads(NETWORK.read_text())
    land = unary_union(
        [shape(feature["geometry"]) for feature in json.loads(LAND.read_text())["features"]]
    )
    canals = json.loads(CANALS.read_text())["canals"]
    corridors = unary_union(
        [shape(canal["seaBarrier"]) for canal in canals.values() if canal.get("seaBarrier")]
    )
    forbidden = land.union(corridors)
    prepared = prep(forbidden)
    coords: list[tuple[float, float]] = []
    index: dict[tuple[float, float], int] = {}
    grid_ids: set[int] = set()

    def key(lon: float, lat: float) -> tuple[float, float]:
        return (round(lon, 3), round(lat, 3))

    def add(coordinate: tuple[float, float], *, grid: bool = False) -> int:
        k = key(*coordinate)
        if k in index:
            return index[k]
        i = len(coords)
        coords.append(coordinate)
        index[k] = i
        if grid:
            grid_ids.add(i)
        return i

    lons = np.arange(-179.0, 180.0, GRID_STEP)
    lats = np.arange(GRID_SOUTH, GRID_NORTH + 0.1, GRID_STEP)
    x, y = np.meshgrid(lons, lats)
    on_land = contains_xy(forbidden.buffer(GRID_BUFFER_DEGREES), x, y)
    for lon, lat, blocked in zip(x.ravel(), y.ravel(), on_land.ravel()):
        if not blocked:
            add((float(lon), float(lat)), grid=True)

    custom = []
    for name, node in network["nodes"].items():
        custom.append((name, add(tuple(node["coordinates"]))))

    adjacency: list[list[tuple[int, float]]] = [[] for _ in coords]

    def clear(a: int, b: int) -> bool:
        return not prepared.intersects(LineString([coords[a], coords[b]]))

    def connect(a: int, b: int) -> None:
        if not clear(a, b):
            return
        distance = haversine(coords[a], coords[b])
        adjacency[a].append((b, distance))
        adjacency[b].append((a, distance))

    for i in grid_ids:
        lon, lat = coords[i]
        for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
            j = index.get(key(lon + dx, lat + dy))
            if j is not None:
                connect(i, j)

    # The lon grid stops at -179 and 179. Join those columns across the dateline
    # where the two short pieces on either side of +/-180 are clear of land.
    for lat in lats:
        west = index.get(key(-179.0, float(lat)))
        east = index.get(key(179.0, float(lat)))
        if west is None or east is None:
            continue
        left = LineString([(179.0, float(lat)), (180.0, float(lat))])
        right = LineString([(-180.0, float(lat)), (-179.0, float(lat))])
        if prepared.intersects(left) or prepared.intersects(right):
            continue
        distance = haversine(coords[west], coords[east])
        adjacency[west].append((east, distance))
        adjacency[east].append((west, distance))

    for _, i in custom:
        lon, lat = coords[i]
        for j in grid_ids:
            if abs(coords[j][0] - lon) <= 4 and abs(coords[j][1] - lat) <= 4:
                connect(i, j)
    for a in range(len(custom)):
        for b in range(a + 1, len(custom)):
            i, j = custom[a][1], custom[b][1]
            if (
                abs(coords[i][0] - coords[j][0]) <= 5
                and abs(coords[i][1] - coords[j][1]) <= 5
            ):
                connect(i, j)

    def route(start: str, goal: str) -> list[int]:
        source = index[key(*network["nodes"][start]["coordinates"])]
        target = index[key(*network["nodes"][goal]["coordinates"])]

        def heuristic(i: int) -> float:
            return haversine(coords[i], coords[target])

        queue = [(heuristic(source), 0.0, source)]
        best = {source: 0.0}
        parent: dict[int, int] = {}
        seen: set[int] = set()
        while queue:
            _, cost, current = heapq.heappop(queue)
            if current in seen:
                continue
            seen.add(current)
            if current == target:
                path = [current]
                while path[-1] != source:
                    path.append(parent[path[-1]])
                return list(reversed(path))
            for neighbour, weight in adjacency[current]:
                candidate = cost + weight
                if candidate < best.get(neighbour, math.inf):
                    best[neighbour] = candidate
                    parent[neighbour] = current
                    heapq.heappush(
                        queue, (candidate + heuristic(neighbour), candidate, neighbour)
                    )
        raise SystemExit(f"No sea route from {start} to {goal}")

    def split_dateline(lon1, lat1, lon2, lat2):
        if abs(lon2 - lon1) <= 180:
            return []
        if lon2 - lon1 > 180:
            boundary = -180.0
            opposite = 180.0
        else:
            boundary = 180.0
            opposite = -180.0
        t = (boundary - lon1) / (lon2 - lon1)
        lat = lat1 + t * (lat2 - lat1)
        return [[boundary, round(lat, 4)], [opposite, round(lat, 4)]]

    legs = {}
    for start, goal in network["legs"]:
        path = route(start, goal)
        coordinates = []
        for index_in_path, i in enumerate(path):
            lon, lat = coords[i]
            if index_in_path:
                prev = coords[path[index_in_path - 1]]
                coordinates.extend(split_dateline(prev[0], prev[1], lon, lat))
            coordinates.append([round(lon, 4), round(lat, 4)])
        pieces = [[coordinates[0]]]
        for previous, current in zip(coordinates, coordinates[1:]):
            if abs(current[0] - previous[0]) > 180:
                pieces.append([[-180.0 if current[0] == 180.0 else 180.0, current[1]]])
                pieces[-1] = [[current[0], current[1]]]
            else:
                pieces[-1].append(current)
        lines = [LineString(piece) for piece in pieces if len(piece) >= 2]
        if any(piece.intersects(land) for piece in lines):
            bad = []
            for piece in lines:
                if piece.intersects(land):
                    bad.append(piece.coordinates[0])
                    break
            raise SystemExit(f"Generated route {start}>{goal} intersects land near {bad}")
        legs[f"{start}>{goal}"] = {
            "from": start,
            "to": goal,
            "coordinates": coordinates,
            "lengthKm": round(
                sum(haversine(coords[a], coords[b]) for a, b in zip(path, path[1:])), 1
            ),
            "clearanceKm": round(min(line.distance(land) for line in lines) * 111.0, 2),
        }

    OUTPUT.write_text(
        json.dumps(
            {
                "source": {
                    "method": "navigable-water grid with strait waypoints",
                    "land": "Natural Earth 1:50m land",
                },
                "nodes": network["nodes"],
                "legs": legs,
            },
            separators=(",", ":"),
        )
        + "\n"
    )
    print(f"Wrote {len(legs)} sea legs to {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
