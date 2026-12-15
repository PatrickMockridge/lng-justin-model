import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const EARTH_RADIUS_KM = 6371;

export function mercator([lon, lat]) {
  const phi = (lat * Math.PI) / 180;
  return [
    (lon * Math.PI * EARTH_RADIUS_KM) / 180,
    EARTH_RADIUS_KM * Math.log(Math.tan(Math.PI / 4 + phi / 2)),
  ];
}

function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a, b, p) {
  return (
    Math.min(a[0], b[0]) <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] &&
    p[1] <= Math.max(a[1], b[1])
  );
}

export function segmentsIntersect(a, b, c, d) {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
      ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  return (
    (o1 === 0 && onSegment(a, b, c)) ||
    (o2 === 0 && onSegment(a, b, d)) ||
    (o3 === 0 && onSegment(c, d, a)) ||
    (o4 === 0 && onSegment(c, d, b))
  );
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    const intersects =
      a[1] > point[1] !== b[1] > point[1] &&
      point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0];
    if (intersects) inside = !inside;
  }
  return inside;
}

function splitAtAntimeridian(coordinates) {
  const pieces = [];
  let current = [coordinates[0]];
  for (let i = 1; i < coordinates.length; i += 1) {
    const previous = coordinates[i - 1];
    const next = coordinates[i];
    if (Math.abs(next[0] - previous[0]) > 180) {
      const boundary = previous[0] > 0 ? 180 : -180;
      const t = (boundary - previous[0]) / (next[0] - previous[0]);
      const crossing = [Math.max(-180, Math.min(180, boundary)), previous[1] + t * (next[1] - previous[1])];
      current.push(crossing);
      pieces.push(current);
      current = [[-boundary, crossing[1]], next];
    } else {
      current.push(next);
    }
  }
  pieces.push(current);
  return pieces;
}

export function createLandIndex(geojson, cellSize = 5) {
  const edges = [];
  const polygons = [];
  const edgeCells = new Map();
  const cellKm = cellSize * 1000;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const feature of geojson.features) {
    const geometry = feature.geometry;
    const polygonList =
      geometry.type === 'Polygon' ? [geometry.coordinates] :
      geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    for (const polygon of polygonList) {
      const rings = polygon.map((ring) => ring.map(mercator));
      let bbox = [Infinity, Infinity, -Infinity, -Infinity];
      for (const ring of rings) {
        for (let i = 1; i < ring.length; i += 1) {
          const a = ring[i - 1];
          const b = ring[i];
          const id = edges.length;
          edges.push([a, b]);
          const west = Math.min(a[0], b[0]);
          const east = Math.max(a[0], b[0]);
          const south = Math.min(a[1], b[1]);
          const north = Math.max(a[1], b[1]);
          bbox = [Math.min(bbox[0], west), Math.min(bbox[1], south), Math.max(bbox[2], east), Math.max(bbox[3], north)];
          const cell = {
            minX: Math.floor((west + 20000) / cellKm),
            maxX: Math.floor((east + 20000) / cellKm),
            minY: Math.floor((south + 20000) / cellKm),
            maxY: Math.floor((north + 20000) / cellKm),
          };
          for (let gx = cell.minX; gx <= cell.maxX; gx += 1) {
            for (let gy = cell.minY; gy <= cell.maxY; gy += 1) {
              const key = `${gx}:${gy}`;
              const list = edgeCells.get(key);
              if (list) list.push(id);
              else edgeCells.set(key, [id]);
            }
          }
        }
      }
      polygons.push({ rings, bbox });
      minLon = Math.min(minLon, bbox[0]);
      minLat = Math.min(minLat, bbox[1]);
      maxLon = Math.max(maxLon, bbox[2]);
      maxLat = Math.max(maxLat, bbox[3]);
    }
  }
  return { edges, polygons, edgeCells, cellKm, bbox: [minLon, minLat, maxLon, maxLat] };
}

export function pointInLand(pointLonLat, land) {
  const point = mercator(pointLonLat);
  for (const polygon of land.polygons) {
    const [west, south, east, north] = polygon.bbox;
    if (point[0] < west || point[0] > east || point[1] < south || point[1] > north) continue;
    if (pointInRing(point, polygon.rings[0])) return true;
  }
  return false;
}

export function findLandCrossings(coordinates, land) {
  const crossings = [];
  for (const piece of splitAtAntimeridian(coordinates)) {
    for (let i = 1; i < piece.length; i += 1) {
      const a = mercator(piece[i - 1]);
      const b = mercator(piece[i]);
      const minX = Math.floor((Math.min(a[0], b[0]) + 20000) / land.cellKm);
      const maxX = Math.floor((Math.max(a[0], b[0]) + 20000) / land.cellKm);
      const minY = Math.floor((Math.min(a[1], b[1]) + 20000) / land.cellKm);
      const maxY = Math.floor((Math.max(a[1], b[1]) + 20000) / land.cellKm);
      const candidates = new Set();
      for (let gx = minX; gx <= maxX; gx += 1) {
        for (let gy = minY; gy <= maxY; gy += 1) {
          for (const edgeId of land.edgeCells.get(`${gx}:${gy}`) ?? []) candidates.add(edgeId);
        }
      }
      let crossing = false;
      for (const edgeId of candidates) {
        const [c, d] = land.edges[edgeId];
        if (segmentsIntersect(a, b, c, d)) {
          crossing = true;
          break;
        }
      }
      if (!crossing) {
        const midpoint = [(piece[i - 1][0] + piece[i][0]) / 2, (piece[i - 1][1] + piece[i][1]) / 2];
        if (pointInLand(midpoint, land) || pointInLand(piece[i - 1], land) || pointInLand(piece[i], land)) {
          crossing = true;
        }
      }
      if (crossing) crossings.push(i - 1);
    }
  }
  return crossings;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function loadRouteGeometry() {
  const landPath = fileURLToPath(new URL('../../app/data/land.geojson', import.meta.url));
  const routesPath = fileURLToPath(new URL('../../app/data/routes.json', import.meta.url));
  const canalsPath = fileURLToPath(new URL('../../app/data/canals.json', import.meta.url));
  const land = createLandIndex(readJson(landPath));
  const routes = readJson(routesPath);
  const canals = readJson(canalsPath);
  return { land, routes, canals };
}

export function createCorridorIndex(canals, geometryKey = 'corridor') {
  return createLandIndex({
    type: 'FeatureCollection',
    features: Object.values(canals.canals).map((canal) => ({
      type: 'Feature',
      properties: { canalId: canal.id },
      geometry: canal[geometryKey],
    })),
  });
}

export function canalGeometryProblems(canal, routes, land, corridorIndex) {
  const problems = [];
  const gates = canal.gates.map((gate) => routes.nodes[gate]?.coordinates);
  if (gates.some((gate) => !gate)) return ['gate is not a navigation node'];
  const start = canal.centerline[0];
  const end = canal.centerline[canal.centerline.length - 1];
  if (start[0] !== gates[0][0] || start[1] !== gates[0][1]) {
    problems.push('centerline does not begin at its first gate');
  }
  if (end[0] !== gates[1][0] || end[1] !== gates[1][1]) {
    problems.push('centerline does not end at its second gate');
  }
  const crossings = findLandCrossings(canal.centerline, land);
  for (const segmentIndex of crossings) {
    const a = canal.centerline[segmentIndex];
    const b = canal.centerline[segmentIndex + 1];
    for (const fraction of [0.2, 0.5, 0.8]) {
      const point = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
      if (!pointInLand(point, corridorIndex)) {
        problems.push(`land crossing at segment ${segmentIndex} leaves the registered corridor`);
        break;
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { land, routes, canals } = loadRouteGeometry();
  const corridor = createCorridorIndex(canals);
  const seaBarrier = createCorridorIndex(canals, 'seaBarrier');
  const failures = [];
  for (const [name, leg] of Object.entries(routes.legs)) {
    const crossings = findLandCrossings(leg.coordinates, land);
    if (crossings.length) failures.push(`${name} at land segment(s) ${crossings.join(', ')}`);
    const corridorHits = findLandCrossings(leg.coordinates, seaBarrier);
    if (corridorHits.length) {
      failures.push(`${name} enters a canal corridor at segment(s) ${corridorHits.join(', ')}`);
    }
  }
  for (const canal of Object.values(canals.canals)) {
    for (const problem of canalGeometryProblems(canal, routes, land, corridor)) {
      failures.push(`${canal.name}: ${problem}`);
    }
  }
  if (failures.length) {
    console.error(`Route geometry failures:\n${failures.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log(
      `${Object.keys(routes.legs).length} sea legs clear of land and corridors; ${Object.keys(canals.canals).length} registered canals valid.`,
    );
  }
}
