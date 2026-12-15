import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimulator } from '../app/sim/engine.js';

const routeData = JSON.parse(readFileSync(new URL('../app/data/routes.json', import.meta.url)));
const canalsData = JSON.parse(readFileSync(new URL('../app/data/canals.json', import.meta.url)));

function near(a, b, tolerance = 1e-9) {
  return Math.abs(a - b) <= tolerance;
}

function samePoint(a, b, tolerance = 1e-6) {
  return near(a[0], b[0], tolerance) && near(a[1], b[1], tolerance);
}

test('the simulated fleet is deterministic from elapsed time', () => {
  const first = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  const second = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  assert.deepEqual(first.snapshotAt(600, 10), second.snapshotAt(600, 10));
  assert.notDeepEqual(first.snapshotAt(600, 10), first.snapshotAt(601, 11));
});

test('vessels move on the routes and recorded tracks the feed supplies', () => {
  const simulator = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  const snapshot = simulator.snapshotAt(600, 10);
  assert.equal(snapshot.vessels.length, 26);
  for (const vessel of snapshot.vessels) {
    assert.ok(Number.isFinite(vessel.position.coordinates[0]));
    assert.ok(Number.isFinite(vessel.position.coordinates[1]));
    assert.ok(vessel.track.length > 0, `${vessel.id} should have a recorded track`);
    assert.ok(
      samePoint(vessel.track[vessel.track.length - 1], vessel.position.coordinates),
      `${vessel.id} should end its track at its reported position`,
    );
    if (vessel.route) {
      assert.ok(
        samePoint(vessel.route.coordinates[0], vessel.position.coordinates),
        `${vessel.id} should start its projected route at its reported position`,
      );
    }
  }
});

test('a locking cargo loses its quote in the same snapshot it locks', () => {
  const simulator = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  let sawOpen = false;
  let sawLock = false;
  for (let elapsed = 0; elapsed <= 60_000; elapsed += 60) {
    const snapshot = simulator.snapshotAt(elapsed, Math.floor(elapsed));
    const vessel = snapshot.vessels.find((candidate) => candidate.id === 'lng-cape');
    const cargo = vessel.cargoId ? snapshot.cargos[vessel.cargoId] : null;
    if (!cargo) continue;
    if (cargo.status === 'available') {
      sawOpen = true;
      assert.ok(cargo.quote, 'available cargo should carry a quote');
    }
    if (cargo.status === 'locked' && sawOpen) {
      sawLock = true;
      assert.equal(cargo.quote, null, 'locked cargo must lose its quote');
      assert.equal(cargo.optionality, null, 'locked cargo must lose optionality');
      assert.equal(cargo.revision, 2);
      break;
    }
  }
  assert.equal(sawOpen, true, 'scenario should contain available cargo before locking');
  assert.equal(sawLock, true, 'scenario should contain a lock transition');
});

test('optionality closes while available cargo keeps a current quote', () => {
  const simulator = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  const open = simulator.snapshotAt(0, 0);
  const openVessel = open.vessels.find((candidate) => candidate.id === 'lng-aurora');
  const openCargo = open.cargos[openVessel.cargoId];
  assert.equal(openCargo.status, 'available');
  assert.equal(openCargo.optionality.open, true);

  const closed = simulator.snapshotAt(900, 900);
  const closedVessel = closed.vessels.find((candidate) => candidate.id === 'lng-aurora');
  const closedCargo = closed.cargos[closedVessel.cargoId];
  assert.equal(closedCargo.status, 'available');
  assert.equal(closedCargo.optionality.open, false);
  assert.ok(closedCargo.quote);
  assert.equal(closedCargo.quote.cargoRevision, closedCargo.revision);
  assert.ok(closedCargo.quote.issuedAtMs <= closed.simTimeMs);
  assert.ok(closed.simTimeMs < closedCargo.quote.expiresAtMs);
});

test('only available cargo carries a quote, at a matching revision and current time', () => {
  const simulator = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  for (const elapsed of [0, 300, 1800, 5000]) {
    const snapshot = simulator.snapshotAt(elapsed, elapsed);
    for (const cargo of Object.values(snapshot.cargos)) {
      if (cargo.status === 'locked') {
        assert.equal(cargo.quote, null);
        assert.equal(cargo.optionality, null);
        continue;
      }
      assert.equal(cargo.status, 'available');
      assert.ok(cargo.quote);
      assert.equal(cargo.quote.cargoId, cargo.id);
      assert.equal(cargo.quote.cargoRevision, cargo.revision);
      assert.ok(cargo.quote.issuedAtMs <= snapshot.simTimeMs);
      assert.ok(snapshot.simTimeMs < cargo.quote.expiresAtMs);
    }
  }
});

test('the simulated fleet uses Suez and Panama only where dimensions allow', () => {
  const simulator = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  const snapshot = simulator.snapshotAt(0, 0);

  const panamaFit = snapshot.vessels.find((vessel) => vessel.id === 'lng-panama');
  assert.equal(panamaFit.canalAccess.canals.find((canal) => canal.canalId === 'panama').eligible, true);
  assert.ok(panamaFit.route.canals.some((canal) => canal.canalId === 'panama'));
  assert.ok(panamaFit.route.canalSegments.some((segment) => segment.canalId === 'panama'));

  const panamaWide = snapshot.vessels.find((vessel) => vessel.id === 'lng-titan');
  const widePanama = panamaWide.canalAccess.canals.find((canal) => canal.canalId === 'panama');
  assert.equal(widePanama.eligible, false);
  assert.ok(widePanama.primaryFailure.checks.some((check) => check.key === 'beamM'));
  assert.equal(panamaWide.route.canals.some((canal) => canal.canalId === 'panama'), false);
  assert.ok(
    panamaWide.route.denied.some((candidate) =>
      candidate.reasons.some((reason) => reason.canalId === 'panama'),
    ),
  );

  const suez = snapshot.vessels.find((vessel) => vessel.id === 'lng-levant');
  assert.ok(suez.route.canals.some((canal) => canal.canalId === 'suez'));
  assert.ok(suez.route.canalSegments.some((segment) => segment.canalId === 'suez'));
});

test('the simulator supplies physical boil-off as cargo moles fall over the laden leg', () => {
  const simulator = createSimulator({ routeData, canalsData, startedAtRealMs: 0 });
  const first = simulator.snapshotAt(0, 0);
  const firstCargo = first.cargos['lng-aurora-cargo-0'];
  assert.ok(firstCargo.physical.totalMoles > 0);
  assert.ok(firstCargo.physical.composition.length === 4);
  assert.ok(firstCargo.physical.pressurePa > 0);
  const second = simulator.snapshotAt(30, 30);
  const secondCargo = second.cargos['lng-aurora-cargo-0'];
  assert.ok(
    secondCargo.physical.totalMoles < firstCargo.physical.totalMoles,
    'cargo moles should fall as boil-off occurs',
  );
  assert.ok(secondCargo.physical.elapsedDays > firstCargo.physical.elapsedDays);
  assert.ok(secondCargo.energyGJ <= firstCargo.energyGJ);
});
