const EARTH_RADIUS_KM = 6371;

export function haversineKm(a, b) {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a, b) {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function cumulativeDistances(coordinates) {
  const cumulative = [0];
  for (let i = 1; i < coordinates.length; i += 1) {
    cumulative.push(cumulative[i - 1] + haversineKm(coordinates[i - 1], coordinates[i]));
  }
  return cumulative;
}

function legCoordinates(from, to, routeData) {
  const forward = routeData.legs[`${from}>${to}`];
  if (forward) return { coordinates: forward.coordinates, reversed: false };
  const backward = routeData.legs[`${to}>${from}`];
  if (backward) return { coordinates: backward.coordinates, reversed: true };
  throw new Error(`No sea leg between ${from} and ${to}`);
}

function withCumulative(coordinates) {
  return { coordinates, cumulativeKm: cumulativeDistances(coordinates) };
}

export function buildPath(nodePairs, routeData) {
  const coordinates = [];
  const boundaries = [];
  for (const [from, to] of nodePairs) {
    const leg = legCoordinates(from, to, routeData);
    const points = leg.reversed ? [...leg.coordinates].reverse() : leg.coordinates;
    const start = coordinates.length ? 1 : 0;
    for (let i = start; i < points.length; i += 1) coordinates.push(points[i]);
    const path = withCumulative(coordinates);
    boundaries.push({
      nodeId: to,
      atKm: path.cumulativeKm[path.cumulativeKm.length - 1],
    });
  }
  const path = withCumulative(coordinates);
  return { ...path, totalKm: path.cumulativeKm[path.cumulativeKm.length - 1], boundaries };
}

export function reversePath(path) {
  const coordinates = [...path.coordinates].reverse();
  const cumulativeKm = cumulativeDistances(coordinates);
  return { coordinates, cumulativeKm, totalKm: cumulativeKm[cumulativeKm.length - 1] };
}

export function pointAt(path, distanceKm) {
  const total = path.cumulativeKm[path.cumulativeKm.length - 1];
  const target = Math.max(0, Math.min(total, distanceKm));
  let low = 0;
  let high = path.cumulativeKm.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (path.cumulativeKm[mid] <= target) low = mid;
    else high = mid;
  }
  const a = path.coordinates[low];
  const b = path.coordinates[Math.min(low + 1, path.coordinates.length - 1)];
  const span = path.cumulativeKm[high] - path.cumulativeKm[low];
  const t = span > 0 ? (target - path.cumulativeKm[low]) / span : 0;
  const coordinates = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const heading = a === b ? 0 : bearingDeg(a, b);
  return { coordinates, headingDeg: heading, segment: low };
}

export function slicePath(path, startKm, endKm) {
  const total = path.cumulativeKm[path.cumulativeKm.length - 1];
  const start = Math.max(0, Math.min(total, startKm));
  const end = Math.max(start, Math.min(total, endKm));
  const points = [pointAt(path, start).coordinates];
  for (let i = 0; i < path.coordinates.length; i += 1) {
    if (path.cumulativeKm[i] > start && path.cumulativeKm[i] < end) {
      points.push(path.coordinates[i]);
    }
  }
  if (end > start) points.push(pointAt(path, end).coordinates);
  return points;
}

export function concatenateLines(first, second) {
  const result = first.map((point) => [...point]);
  if (!result.length) return second.map((point) => [...point]);
  for (const point of second) {
    const last = result[result.length - 1];
    if (last[0] !== point[0] || last[1] !== point[1]) result.push([...point]);
  }
  return result;
}

function sameCoordinate(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}

export function buildTimedPath(edges, speedKnots, canalHoursById) {
  if (!edges.length) throw new Error('A route needs at least one edge');
  const coordinates = [];
  const stages = [];
  const boundaries = [];
  let startKm = 0;
  let startHours = 0;
  for (const edge of edges) {
    const edgeCoordinates = edge.reversed
      ? [...edge.coordinates].reverse()
      : edge.coordinates;
    if (coordinates.length === 0) {
      for (const point of edgeCoordinates) coordinates.push([...point]);
    } else {
      const last = coordinates[coordinates.length - 1];
      for (const point of edgeCoordinates) {
        if (sameCoordinate(last, point)) continue;
        coordinates.push([...point]);
      }
    }
    const localCumulative = cumulativeDistances(edgeCoordinates);
    const lengthKm = localCumulative[localCumulative.length - 1];
    const durationHours =
      edge.kind === 'canal'
        ? canalHoursById[edge.canalId]
        : lengthKm / (speedKnots * 1.852);
    if (!Number.isFinite(durationHours)) {
      throw new Error(`No transit time for ${edge.id}`);
    }
    const stage = {
      kind: edge.kind,
      edgeId: edge.id,
      canalId: edge.canalId ?? null,
      from: edge.from,
      to: edge.to,
      reversed: edge.reversed,
      coordinates: edgeCoordinates,
      lengthKm,
      startKm,
      endKm: startKm + lengthKm,
      startHours,
      endHours: startHours + durationHours,
      durationHours,
    };
    stages.push(stage);
    boundaries.push({
      nodeId: edge.reversed ? edge.from : edge.to,
      atKm: stage.endKm,
      atHours: stage.endHours,
      stageIndex: stages.length - 1,
    });
    startKm = stage.endKm;
    startHours = stage.endHours;
  }
  const cumulativeKm = cumulativeDistances(coordinates);
  return {
    coordinates,
    cumulativeKm,
    totalKm: startKm,
    totalHours: startHours,
    stages,
    boundaries,
    edges,
  };
}

export function stageAtHours(path, hours) {
  const target = Math.max(0, Math.min(path.totalHours, hours));
  for (const stage of path.stages) {
    if (target <= stage.endHours) return { stage, localHours: target - stage.startHours };
  }
  const stage = path.stages[path.stages.length - 1];
  return { stage, localHours: stage.durationHours };
}

export function distanceAtHours(path, hours) {
  const { stage, localHours } = stageAtHours(path, hours);
  const fraction = stage.durationHours > 0
    ? Math.max(0, Math.min(1, localHours / stage.durationHours))
    : 0;
  return stage.startKm + fraction * stage.lengthKm;
}

export function positionAtHours(path, hours) {
  const { stage, localHours } = stageAtHours(path, hours);
  const fraction = stage.durationHours > 0
    ? Math.max(0, Math.min(1, localHours / stage.durationHours))
    : 0;
  const distanceKm = stage.startKm + fraction * stage.lengthKm;
  const position = pointAt(path, distanceKm);
  return { ...position, distanceKm, stage };
}

export function hoursAtDistance(path, distanceKm) {
  const distance = Math.max(0, Math.min(path.totalKm, distanceKm));
  for (const stage of path.stages) {
    if (distance <= stage.endKm) {
      const fraction = stage.lengthKm > 0
        ? Math.max(0, Math.min(1, (distance - stage.startKm) / stage.lengthKm))
        : 0;
      return stage.startHours + fraction * stage.durationHours;
    }
  }
  return path.totalHours;
}

export function remainingHours(path, distanceKm) {
  return Math.max(0, path.totalHours - hoursAtDistance(path, distanceKm));
}
