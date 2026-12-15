import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRouter } from '../app/sim/routing.js';
import { scenario } from '../app/sim/scenario.js';
import { positionAtHours } from '../app/sim/paths.js';

const routeData = JSON.parse(
  readFileSync(new URL('../app/data/routes.json', import.meta.url)),
);
const canalsData = JSON.parse(
  readFileSync(new URL('../app/data/canals.json', import.meta.url)),
);
const router = createRouter(routeData, canalsData);
const DATE = scenario.startTimeMs;

function planShip(id, condition = 'laden') {
  const ship = scenario.ships.find((candidate) => candidate.id === id);
  return router.plan({
    from: ship.route.from,
    to: ship.route.to,
    via: ship.route.via,
    vessel: ship,
    condition,
    dateMs: DATE,
    speedKnots: ship.speedKnots,
  });
}

test('a ship that fits Neopanamax uses Panama and pays its transit time', () => {
  const route = planShip('lng-panama');
  assert.deepEqual(route.canals.map((canal) => canal.canalId), ['panama']);
  assert.equal(route.canals[0].laneId, 'neopanamax');
  const canalStage = route.stages.find((stage) => stage.kind === 'canal');
  assert.ok(canalStage);
  assert.equal(canalStage.durationHours, 10);
  assert.ok(route.totalHours > 10);
  assert.equal(route.denied.length, 0);
});

test('a Q-Max-like ship cannot use Panama and is routed without it', () => {
  const route = planShip('lng-titan');
  assert.equal(route.canals.some((canal) => canal.canalId === 'panama'), false);
  assert.equal(route.canals.some((canal) => canal.canalId === 'suez'), true);
  const denied = route.denied.flatMap((candidate) => candidate.reasons);
  const panama = denied.find((reason) => reason.canalId === 'panama');
  assert.ok(panama, 'the faster Panama candidate should be recorded as rejected');
  assert.ok(panama.failures.some((failure) => failure.key === 'beamM'));
});

test('a Gulf-to-Europe service uses Suez rather than the open-sea alternative', () => {
  const route = planShip('lng-levant');
  assert.deepEqual(route.canals.map((canal) => canal.canalId), ['suez']);
  assert.ok(route.stages.some((stage) => stage.kind === 'canal' && stage.canalId === 'suez'));
});

test('condition can change canal eligibility and therefore the chosen route', () => {
  const base = scenario.ships.find((ship) => ship.id === 'lng-aurora');
  const ship = structuredClone(base);
  ship.dimensions.beamM = 55.06;
  ship.dimensions.draughts.seawater = { laden: 18.27, ballast: 9 };

  const laden = router.plan({
    from: 'gulf_of_oman',
    to: 'gibraltar_west',
    vessel: ship,
    condition: 'laden',
    dateMs: DATE,
    speedKnots: 18,
  });
  const ballast = router.plan({
    from: 'gulf_of_oman',
    to: 'gibraltar_west',
    vessel: ship,
    condition: 'ballast',
    dateMs: DATE,
    speedKnots: 18,
  });
  assert.equal(laden.canals.some((canal) => canal.canalId === 'suez'), false);
  assert.equal(ballast.canals.some((canal) => canal.canalId === 'suez'), true);
  assert.ok(laden.denied.some((candidate) => candidate.reasons.some((reason) => reason.canalId === 'suez')));
});


test('canal transit time moves a position through the channel and exceeds distance-over-speed', () => {
  const route = planShip('lng-panama');
  const stage = route.stages.find((candidate) => candidate.kind === 'canal');
  const middle = positionAtHours(
    route,
    (stage.startHours + stage.endHours) / 2,
  );
  assert.equal(middle.stage.kind, 'canal');
  assert.ok(middle.distanceKm > stage.startKm);
  assert.ok(middle.distanceKm < stage.endKm);

  const ship = scenario.ships.find((candidate) => candidate.id === 'lng-panama');
  const seaHoursOnly = route.totalKm / (ship.speedKnots * 1.852);
  assert.ok(route.totalHours > seaHoursOnly);
});
