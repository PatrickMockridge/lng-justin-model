import test from 'node:test';
import assert from 'node:assert/strict';
import { boundsOf, lineFeature } from '../app/map/geometry.js';
import {
  canalGeometryProblems,
  createCorridorIndex,
  findLandCrossings,
  loadRouteGeometry,
} from '../tools/routes/route_geometry.mjs';

test('every committed sea leg avoids the land drawn by the map', () => {
  const { land, routes } = loadRouteGeometry();
  for (const [name, leg] of Object.entries(routes.legs)) {
    assert.deepEqual(
      findLandCrossings(leg.coordinates, land),
      [],
      `${name} crosses land`,
    );
    assert.ok(leg.lengthKm > 0, `${name} should have a positive length`);
  }
});

test('the land validator rejects a known crossing and accepts a clear sea line', () => {
  const { land } = loadRouteGeometry();
  const acrossNorthAmerica = [
    [-105, 40],
    [-85, 40],
  ];
  const clearAtlantic = [
    [-40, 30],
    [-30, 30],
  ];
  assert.ok(findLandCrossings(acrossNorthAmerica, land).length > 0);
  assert.deepEqual(findLandCrossings(clearAtlantic, land), []);
});

test('route endpoints agree with their configured port coordinates', () => {
  const { routes } = loadRouteGeometry();
  for (const [name, leg] of Object.entries(routes.legs)) {
    const start = routes.nodes[leg.from].coordinates;
    const end = routes.nodes[leg.to].coordinates;
    assert.deepEqual(leg.coordinates[0], start, `${name} start`);
    assert.deepEqual(leg.coordinates[leg.coordinates.length - 1], end, `${name} end`);
  }
});

test('routes that change direction do so at a sea node', () => {
  const { land, routes } = loadRouteGeometry();
  for (const leg of Object.values(routes.legs)) {
    assert.ok(leg.coordinates.length >= 2);
    const first = routes.nodes[leg.from];
    const last = routes.nodes[leg.to];
    assert.ok(first.kind !== 'waypoint');
    assert.ok(last.kind !== 'waypoint');
    assert.deepEqual(findLandCrossings(leg.coordinates, land), []);
  }
});

test('an absent route produces no straight-line feature', async () => {
  const { lineFeature } = await import('../app/map/geometry.js');
  assert.deepEqual(lineFeature(null), []);
  assert.deepEqual(lineFeature([]), []);
  assert.deepEqual(lineFeature([[10, 20]]), []);
  assert.equal(lineFeature([[10, 20], [11, 21]])[0].geometry.type, 'LineString');
});


test('registered canal centerlines use their gates and cross land only inside their corridor', () => {
  const { land, routes, canals } = loadRouteGeometry();
  const corridor = createCorridorIndex(canals);
  for (const canal of Object.values(canals.canals)) {
    assert.deepEqual(canalGeometryProblems(canal, routes, land, corridor), [], canal.name);
  }
});

test('sea legs stay out of the registered canal barriers', () => {
  const { routes, canals } = loadRouteGeometry();
  const barrier = createCorridorIndex(canals, 'seaBarrier');
  for (const [name, leg] of Object.entries(routes.legs)) {
    assert.deepEqual(findLandCrossings(leg.coordinates, barrier), [], name);
  }
});

test('a line across the isthmus outside the registered canal corridor is rejected', () => {
  const { land, routes, canals } = loadRouteGeometry();
  const corridor = createCorridorIndex(canals);
  const fake = structuredClone(canals.canals.suez);
  fake.centerline = [fake.centerline[0], fake.centerline[fake.centerline.length - 1]];
  assert.ok(canalGeometryProblems(fake, routes, land, corridor).length > 0);
});


test('map route lines split at the antimeridian instead of spanning the world', () => {
  const features = lineFeature([[179, 10], [180, 10], [-180, 10], [-179, 10]]);
  assert.equal(features.length, 2);
  assert.deepEqual(features[0].geometry.coordinates, [[179, 10], [180, 10]]);
  assert.deepEqual(features[1].geometry.coordinates, [[-180, 10], [-179, 10]]);
});

test('a route across the antimeridian fits its true span around the vessel', () => {
  const bounds = boundsOf(
    [[[170, 10], [179, 12], [-179, 12], [-170, 10]]],
    175,
  );
  assert.deepEqual(bounds, [170, 10, 190, 12]);
});

test('a sea edge cannot use a canal channel as an ordinary shortcut', () => {
  const { canals } = loadRouteGeometry();
  const barrier = createCorridorIndex(canals, 'seaBarrier');
  const suez = canals.canals.suez;
  assert.ok(findLandCrossings(suez.centerline, barrier).length > 0);
});
