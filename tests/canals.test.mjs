import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  evaluateCanal,
  selectRuleSnapshot,
} from '../app/sim/canals.js';

const canalsData = JSON.parse(
  readFileSync(new URL('../app/data/canals.json', import.meta.url)),
);
const { suez, panama } = canalsData.canals;
const DATE = Date.UTC(2026, 11, 15, 8, 0, 0);

function ship(overrides = {}) {
  return {
    vesselType: 'lng_carrier',
    dimensions: {
      lengthOverallM: 315,
      beamM: 50,
      airDraughtM: 50,
      draughts: {
        seawater: { laden: 12.1, ballast: 8.8 },
        tropical_fresh_water: { laden: 12.35, ballast: 9 },
      },
    },
    ...overrides,
  };
}

function dimension(vessel, dimensionOverrides = {}, draughtOverrides = {}) {
  return {
    ...vessel,
    dimensions: {
      ...vessel.dimensions,
      ...dimensionOverrides,
      draughts: {
        ...vessel.dimensions.draughts,
        ...draughtOverrides,
      },
    },
  };
}

test('Suez accepts LNG carriers that fit its length, beam, air draught and beam-dependent draught table', () => {
  const result = evaluateCanal(suez, ship(), 'laden', DATE);
  assert.equal(result.eligible, true);
  assert.equal(result.selectedLaneId, 'canal');
  assert.equal(result.transitHours, 14);
  const draught = result.lanes[0].checks.find((check) => check.key === 'draught');
  assert.equal(draught.pass, true);
  assert.equal(draught.limit, 19.18);
});

test('Suez boundaries are inclusive at the limit and exclusive above it', () => {
  const atLimit = dimension(ship(), { beamM: 55.06 }, {
    seawater: { laden: 18.26, ballast: 9 },
  });
  assert.equal(evaluateCanal(suez, atLimit, 'laden', DATE).eligible, true);
  const over = dimension(ship(), { beamM: 55.06 }, {
    seawater: { laden: 18.27, ballast: 9 },
  });
  assert.equal(evaluateCanal(suez, over, 'laden', DATE).eligible, false);

  assert.equal(evaluateCanal(suez, dimension(ship(), { lengthOverallM: 400 }), 'laden', DATE).eligible, true);
  assert.equal(evaluateCanal(suez, dimension(ship(), { lengthOverallM: 400.1 }), 'laden', DATE).eligible, false);
  assert.equal(evaluateCanal(suez, dimension(ship(), { beamM: 75 }), 'laden', DATE).eligible, true);
  assert.equal(evaluateCanal(suez, dimension(ship(), { beamM: 75.1 }), 'laden', DATE).eligible, false);
  assert.equal(evaluateCanal(suez, dimension(ship(), { airDraughtM: 68 }), 'laden', DATE).eligible, true);
  assert.equal(evaluateCanal(suez, dimension(ship(), { airDraughtM: 68.1 }), 'laden', DATE).eligible, false);
});

test('Suez applies separate ballast draught and fails closed on missing references', () => {
  const ballastAtLimit = dimension(ship(), {}, {
    seawater: { laden: 12, ballast: 12.19 },
  });
  assert.equal(evaluateCanal(suez, ballastAtLimit, 'ballast', DATE).eligible, true);
  const ballastOver = dimension(ship(), {}, {
    seawater: { laden: 12, ballast: 12.2 },
  });
  assert.equal(evaluateCanal(suez, ballastOver, 'ballast', DATE).eligible, false);

  const missing = dimension(ship(), {}, { seawater: { laden: 12, ballast: 9 } });
  delete missing.dimensions.draughts.seawater;
  const result = evaluateCanal(suez, missing, 'laden', DATE);
  assert.equal(result.eligible, false);
  assert.ok(result.primaryFailure.checks.some((check) => check.key === 'draught'));
});

test('Panama accepts Neopanamax dimensions and rejects an over-beam Q-Max-like ship', () => {
  const qflex = ship();
  const accepted = evaluateCanal(panama, qflex, 'laden', DATE);
  assert.equal(accepted.eligible, true);
  assert.equal(accepted.selectedLaneId, 'neopanamax');
  assert.equal(accepted.transitHours, 10);

  const qmax = dimension(ship(), { lengthOverallM: 345, beamM: 55 }, {
    tropical_fresh_water: { laden: 12.75, ballast: 9.3 },
  });
  const rejected = evaluateCanal(panama, qmax, 'laden', DATE);
  assert.equal(rejected.eligible, false);
  assert.equal(rejected.primaryFailure.laneId, 'neopanamax');
  assert.ok(
    rejected.primaryFailure.checks.some(
      (check) => check.key === 'beamM' && check.actual === 55 && check.limit === 51.25,
    ),
  );
});

test('Panama checks its published length, beam, air, draft and smaller lane boundaries', () => {
  assert.equal(
    evaluateCanal(
      panama,
      dimension(ship(), { lengthOverallM: 366, beamM: 51.25, airDraughtM: 57.91 }, {
        tropical_fresh_water: { laden: 15.24, ballast: 9 },
      }),
      'laden',
      DATE,
    ).eligible,
    true,
  );
  assert.equal(
    evaluateCanal(panama, dimension(ship(), { lengthOverallM: 366.1, beamM: 51.25 }), 'laden', DATE).eligible,
    false,
  );
  assert.equal(
    evaluateCanal(panama, dimension(ship(), { beamM: 51.26 }), 'laden', DATE).eligible,
    false,
  );
  assert.equal(
    evaluateCanal(panama, dimension(ship(), { airDraughtM: 57.92 }), 'laden', DATE).eligible,
    false,
  );
  assert.equal(
    evaluateCanal(panama, dimension(ship(), {}, { tropical_fresh_water: { laden: 15.25, ballast: 9 } }), 'laden', DATE).eligible,
    false,
  );

  const small = dimension(ship(), { lengthOverallM: 250, beamM: 30 }, {
    tropical_fresh_water: { laden: 11, ballast: 8 },
  });
  const result = evaluateCanal(panama, small, 'laden', DATE);
  assert.equal(result.eligible, true);
  assert.equal(result.selectedLaneId, 'panamax');
});

test('a canal rule snapshot is selected by simulated date and fails closed before it applies', () => {
  assert.equal(selectRuleSnapshot(panama, DATE).id, 'panama-2026-11-09');
  const before = Date.UTC(2026, 10, 1, 0, 0, 0);
  assert.equal(selectRuleSnapshot(panama, before), null);
  const result = evaluateCanal(panama, ship(), 'laden', before);
  assert.equal(result.eligible, false);
  assert.equal(result.reason, 'No rule snapshot applies at this simulation date');
});

test('unsupported rules and vessel types deny transit rather than defaulting to eligible', () => {
  const unknown = structuredClone(suez);
  unknown.ruleSnapshots[0].lanes[0].limits.someNewRule = { max: 5 };
  assert.equal(evaluateCanal(unknown, ship(), 'laden', DATE).eligible, false);

  assert.equal(
    evaluateCanal(suez, ship({ vesselType: 'container_ship' }), 'laden', DATE).eligible,
    false,
  );
});
