import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ASSUMPTIONS,
  assumptionStatus,
  buildCoreCase,
  summarizeValuation,
  valuationRequest,
  valuationRequestKey,
} from '../app/model/valuation.js';
import {
  T0,
  makeCargo,
  makeCommercial,
  makeSnapshot,
} from './fixtures.mjs';

function snapshotWithDiversion() {
  const cargo = makeCargo();
  return makeSnapshot({
    cargo,
    commercial: makeCommercial({
      cargoId: cargo.id,
      energyGJ: cargo.energyGJ,
      diversions: [
        {
          id: 'div-cargo-1',
          diversionId: 'div-cargo-1',
          cargoId: 'cargo-1',
          cargoRevision: 1,
          junctionId: 'junction',
          closesAtMs: T0 + 3_600_000,
          chargeUsd: 350_000,
          chargeBasis: 'Demo charge',
          eligibleDestinations: [
            { portId: 'alt', chargeUsd: 350_000, chargeBasis: 'Demo charge' },
          ],
          termsTemplateId: 'demo',
          termsTemplateVersion: 1,
          status: 'open',
        },
      ],
    }),
  });
}

test('missing assumptions produce no value and are listed explicitly', () => {
  const incomplete = { ...DEFAULT_ASSUMPTIONS, forwardPriceUsdPerGj: null };
  const status = assumptionStatus(incomplete);
  assert.equal(status.complete, false);
  assert.deepEqual(status.missing.map((item) => item.key), ['forwardPriceUsdPerGj']);
  const snapshot = snapshotWithDiversion();
  const built = buildCoreCase({
    snapshot,
    cargo: snapshot.cargos['cargo-1'],
    vessel: snapshot.vessels[0],
    assumptions: incomplete,
  });
  assert.equal(built.ok, false);
  assert.equal(built.reason, 'missing-assumptions');
  assert.equal(built.caseDocument, undefined);
  const request = valuationRequest({
    snapshot,
    cargoId: 'cargo-1',
    assumptions: incomplete,
  });
  assert.equal(request.ok, false);
  assert.equal(request.reason, 'missing-assumptions');
});

test('missing physical inputs or route duration produce no value rather than defaults', () => {
  const snapshot = snapshotWithDiversion();
  const cargoWithoutPhysical = { ...snapshot.cargos['cargo-1'], physical: undefined };
  const built = buildCoreCase({
    snapshot,
    cargo: cargoWithoutPhysical,
    vessel: snapshot.vessels[0],
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  assert.equal(built.ok, false);
  assert.equal(built.reason, 'missing-inputs');
  assert.ok(built.missing.some((item) => item.key === 'cargo.physical'));

  const vesselWithoutDuration = {
    ...snapshot.vessels[0],
    route: { ...snapshot.vessels[0].route, durationHours: null },
  };
  const builtRoute = buildCoreCase({
    snapshot,
    cargo: snapshot.cargos['cargo-1'],
    vessel: vesselWithoutDuration,
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  assert.equal(builtRoute.ok, false);
  assert.ok(builtRoute.missing.some((item) => item.key === 'vessel.route.durationHours'));
});

test('a complete assumption set builds the core case from snapshot physical state and diversion terms', () => {
  const snapshot = snapshotWithDiversion();
  const built = buildCoreCase({
    snapshot,
    cargo: snapshot.cargos['cargo-1'],
    vessel: snapshot.vessels[0],
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  assert.equal(built.ok, true);
  const document = built.caseDocument;
  assert.deepEqual(document.network.hubs, ['dest', 'alt']);
  assert.deepEqual(document.network.edges.at_sea, ['dest', 'alt']);
  assert.equal(document.market.root, 0);
  assert.equal(document.market.nodes.length, 1);
  assert.equal(document.market.nodes[0].branches.length, 0);
  assert.equal(document.market.nodes[0].prices_per_j.dest, 9 / 1e9);
  assert.equal(document.market.nodes[0].fuel_price_per_j, 10 / 1e9);
  assert.equal(document.market.nodes[0].discount_factor, 0.9997);
  assert.equal(document.conditions.duration_s, 24 * 3600);
  assert.equal(document.conditions.sea_temperature_k, 288);
  assert.deepEqual(document.cargo.composition, [0.92, 0.05, 0.02, 0.01]);
  assert.equal(document.cargo.total_moles, 3880000000);
  assert.equal(document.cargo.pressure_pa, 120000);
  assert.equal(document.ship.tank_ua_w_per_k, 3000);
  assert.equal(document.location, 'at_sea');
  assert.equal(document.market_node, 0);
  assert.equal(built.inputs.modelVersion, 'justin-core-0.1.0');
  assert.equal(built.inputs.cargoId, 'cargo-1');
  assert.equal(built.inputs.remainingRouteHours, 24);
});

test('a closed diversion window leaves only the planned destination in the advisory network', () => {
  const snapshot = snapshotWithDiversion();
  snapshot.simTimeMs = T0 + 4_000_000;
  const built = buildCoreCase({
    snapshot,
    cargo: snapshot.cargos['cargo-1'],
    vessel: snapshot.vessels[0],
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  assert.equal(built.ok, true);
  assert.deepEqual(built.caseDocument.network.hubs, ['dest']);
});

test('advisory presentation carries provenance, range and a break-even view', () => {
  const assumptions = { ...DEFAULT_ASSUMPTIONS };
  const inputs = {
    modelVersion: 'justin-core-0.1.0',
    cargoId: 'cargo-1',
    cargoRevision: 1,
    vesselId: 'ship-1',
    energyGJ: 3472000,
    hubs: [
      { portId: 'dest', portName: 'Destination Port' },
      { portId: 'alt', portName: 'Alternative Port' },
    ],
    remainingRouteHours: 24,
  };
  const evaluation = {
    cargo: {},
    decision: {
      value: 45_000_000,
      at_hub: false,
      selected: { action: { next_location: 'alt', handling: {} }, value: 45_000_000 },
      alternatives: [
        {
          action: { next_location: 'dest', handling: {} },
          value: 43_000_000,
          ledger: { propulsion_energy_purchased_j: 2e11 },
          after: {},
        },
        {
          action: { next_location: 'alt', handling: {} },
          value: 45_000_000,
          ledger: { propulsion_energy_purchased_j: 2e11 },
          after: {},
        },
      ],
    },
    option: {
      full: 45_000_000,
      by_hub: { dest: 43_000_000, alt: 45_000_000 },
      best_single_hub: 45_000_000,
      flexibility: 0,
    },
  };
  const workerResult = {
    status: 'ok',
    modelVersion: 'justin-core-0.1.0',
    evaluation,
    marginalBogValueUsdPerMol: 0.008,
    calculatedAtSimTimeMs: T0,
    calculatedAtRealMs: 1_700_000_000_000,
  };
  const bid = {
    destinationPortId: 'dest',
    totalContractValueUsd: 43_000_000,
    priceUsdPerGj: 12.4,
  };
  const summary = summarizeValuation({
    workerResult,
    assumptions,
    inputs,
    bid,
  });
  assert.equal(summary.status, 'ok');
  assert.equal(summary.estimate.flexibleValueUsd, 45_000_000);
  assert.equal(summary.estimate.range.lowUsd, 43_000_000);
  assert.equal(summary.estimate.range.highUsd, 45_000_000);
  assert.equal(summary.estimate.byHub[0].portId, 'alt');
  assert.equal(summary.modelVersion, 'justin-core-0.1.0');
  assert.equal(summary.assumptionSetId, DEFAULT_ASSUMPTIONS.id);
  assert.equal(summary.assumptionSetVersion, DEFAULT_ASSUMPTIONS.version);
  assert.equal(summary.calculatedAtSimTimeMs, T0);
  assert.equal(summary.calculatedAtRealMs, 1_700_000_000_000);
  assert.ok(summary.estimate.breakEven);
  assert.equal(summary.estimate.breakEven.destinationPortId, 'dest');
  // Break-even at a bid total equal to the model value is the assumed forward price.
  const equalBidSummary = summarizeValuation({
    workerResult,
    assumptions,
    inputs,
    bid: { ...bid, totalContractValueUsd: 43_000_000 },
  });
  const breakeven = equalBidSummary.estimate.breakEven.forwardPriceUsdPerGj;
  assert.ok(breakeven > 8.9 && breakeven < 12, `break-even ${breakeven}`);
  const noBid = summarizeValuation({ workerResult, assumptions, inputs, bid: null });
  assert.equal(noBid.estimate.breakEven, null);
  const broken = summarizeValuation({
    workerResult: { status: 'error', error: 'failed' },
    assumptions,
    inputs,
  });
  assert.equal(broken.status, 'unavailable');
  assert.equal(broken.reason, 'model-error');
});

test('valuation request keys change with assumptions, revisions and diversion availability', () => {
  const snapshot = snapshotWithDiversion();
  const base = valuationRequestKey({
    snapshot,
    cargoId: 'cargo-1',
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  const changedAssumption = valuationRequestKey({
    snapshot,
    cargoId: 'cargo-1',
    assumptions: { ...DEFAULT_ASSUMPTIONS, seaTemperatureK: 300 },
  });
  assert.notEqual(base, changedAssumption);
  const missing = valuationRequestKey({
    snapshot,
    cargoId: 'cargo-1',
    assumptions: { ...DEFAULT_ASSUMPTIONS, seaTemperatureK: null },
  });
  assert.notEqual(base, missing);
  const revisedSnapshot = structuredClone(snapshot);
  revisedSnapshot.cargos['cargo-1'].revision = 2;
  const revised = valuationRequestKey({
    snapshot: revisedSnapshot,
    cargoId: 'cargo-1',
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  assert.notEqual(base, revised);

  const request = valuationRequest({
    snapshot,
    cargoId: 'cargo-1',
    assumptions: DEFAULT_ASSUMPTIONS,
  });
  assert.equal(request.ok, true);
  assert.equal(request.request.cargoId, 'cargo-1');
  assert.equal(request.request.inputs.modelVersion, 'justin-core-0.1.0');
  assert.equal(request.request.assumptions.forwardPriceUsdPerGj, 9);
  assert.equal(request.request.simTimeMs, snapshot.simTimeMs);
  // Model output is never written to the feed or authority records.
  assert.equal(snapshot.commercial.bids.length, 0);
  assert.equal(snapshot.commercial.audit.length, 0);
});
