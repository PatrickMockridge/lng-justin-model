export function lineFeature(coordinates) {
  if (!coordinates || coordinates.length < 2) return [];
  const pieces = [];
  let piece = [coordinates[0]];
  for (let i = 1; i < coordinates.length; i += 1) {
    const previous = coordinates[i - 1];
    const current = coordinates[i];
    if (Math.abs(current[0] - previous[0]) > 180) {
      if (piece.length >= 2) pieces.push(piece);
      piece = [current];
    } else {
      piece.push(current);
    }
  }
  if (piece.length >= 2) pieces.push(piece);
  return pieces.map((points) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: points },
  }));
}

export function alternativesFeature(alternatives) {
  return alternatives.flatMap((alternative) =>
    lineFeature(alternative.coordinates).map((feature) => ({
      ...feature,
      properties: { portId: alternative.portId },
    })),
  );
}

function unwrapLongitude(lon, referenceLon) {
  let delta = lon - referenceLon;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return referenceLon + delta;
}

export function boundsOf(lines, referenceLon = null) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const line of lines) {
    for (const [lon, lat] of line) {
      const x =
        referenceLon == null ? lon : unwrapLongitude(lon, referenceLon);
      minLon = Math.min(minLon, x);
      maxLon = Math.max(maxLon, x);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
  }
  return [minLon, minLat, maxLon, maxLat];
}
