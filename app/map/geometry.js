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

export function boundsOf(lines) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const line of lines) {
    for (const [lon, lat] of line) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
  }
  return [minLon, minLat, maxLon, maxLat];
}
