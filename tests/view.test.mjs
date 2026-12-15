import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCargoView,
  cargoBoardView,
  filterFleet,
  fleetView,
  shipView,
  sortCargoBoard,
} from '../app/model/view.js';
import { acceptFeedUpdate } from '../app/model/feed.js';
import {
  T0,
  liveConnection,
  makeCargo,
  makeSnapshot,
  makeVessel,
  staleConnection,
} from './fixtures.mjs';

function cargoOf(snapshot) {
  return snapshot.cargos['cargo-1'];
}

test('a locked cargo never shows a price or optionality', () => {
  const cargo = makeCargo({ status: 'locked' });
  const snapshot = makeSnapshot({ cargo });
  const view = buildCargoView(cargo, snapshot, liveConnection());
  assert.equal(view.kind, 'locked');
  assert.equal(view.price, null);
  assert.equal(view.optionality, null);
  assert.equal(view.optionalityReason, 'locked');
  assert.equal(view.priceReason, 'locked');
});

test('a quote must match cargo identity and revision and remain valid', () => {
  const snapshot = makeSnapshot();
  const cargo = cargoOf(snapshot);
  const live = liveConnection();

  const ok = buildCargoView(cargo, snapshot, live);
  assert.equal(ok.priceReason, 'ok');
  assert.ok(ok.price);

  const expired = buildCargoView(
    cargo,
    { ...snapshot, simTimeMs: cargo.quote.expiresAtMs },
    live,
  );
  assert.equal(expired.price, null);
  assert.equal(expired.priceReason, 'expired');

  const justBeforeExpiry = buildCargoView(
    cargo,
    { ...snapshot, simTimeMs: cargo.quote.expiresAtMs - 1 },
    live,
  );
  assert.equal(justBeforeExpiry.priceReason, 'ok');

  const superseded = buildCargoView(
    { ...cargo, revision: 2 },
    snapshot,
    live,
  );
  assert.equal(superseded.price, null);
  assert.equal(superseded.priceReason, 'superseded');

  const missing = buildCargoView({ ...cargo, quote: null }, snapshot, live);
  assert.equal(missing.price, null);
  assert.equal(missing.priceReason, 'missing');
});

test('optionality can close while available cargo keeps its current price', () => {
  const cargo = makeCargo({ optionality: { open: false } });
  const snapshot = makeSnapshot({ cargo });
  const view = buildCargoView(cargo, snapshot, liveConnection());
  assert.equal(view.kind, 'available');
  assert.ok(view.price);
  assert.equal(view.price.optionValueUsd, null);
  assert.equal(view.optionality, null);
  assert.equal(view.optionalityReason, 'closed');
});

test('a stale connection removes economics and optionality', () => {
  const snapshot = makeSnapshot();
  const cargo = cargoOf(snapshot);
  const view = buildCargoView(cargo, snapshot, staleConnection());
  assert.equal(view.kind, 'available');
  assert.equal(view.price, null);
  assert.equal(view.priceReason, 'stale-connection');
  assert.equal(view.optionality, null);
  assert.equal(view.optionalityReason, 'stale-connection');
  assert.equal(view.details.volumeM3, cargo.volumeM3);
});

test('a missing quote leaves optional destinations without money', () => {
  const cargo = makeCargo({ quote: null });
  const snapshot = makeSnapshot({ cargo });
  const view = buildCargoView(cargo, snapshot, liveConnection());
  assert.equal(view.price, null);
  assert.equal(view.priceReason, 'missing');
  assert.equal(view.optionalityReason, 'open');
  assert.equal(view.optionality.alternatives.length, 1);
  assert.equal(view.optionality.alternatives[0].valueUsd, null);
  assert.equal(view.optionality.alternatives[0].deltaVsCurrentUsd, null);
});

test('a cargo record is never invented for an empty hold', () => {
  const snapshot = makeSnapshot({
    vessel: makeVessel({ cargoId: null }),
    cargo: null,
  });
  const view = shipView(snapshot, 'ship-1', liveConnection());
  assert.equal(view.cargo.kind, 'none');
  assert.equal(view.cargo.price, null);
  assert.equal(view.cargo.optionality, null);
  assert.equal(view.cargo.details, null);
});

test('the cargo board contains available cargos and applies the same quote rules', () => {
  const snapshot = makeSnapshot();
  const live = liveConnection();
  const rows = cargoBoardView(snapshot, live);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cargoId, 'cargo-1');
  assert.equal(rows[0].price.unitPriceUsdPerGj, 12.4);
  assert.equal(rows[0].diversionValueUsd, 2_000_000);
  assert.ok(rows[0].quoteRemainingMs > 0);

  const expired = cargoBoardView(
    { ...snapshot, simTimeMs: cargoOf(snapshot).quote.expiresAtMs },
    live,
  );
  assert.equal(expired[0].price, null);
  assert.equal(expired[0].priceReason, 'expired');
  assert.equal(expired[0].diversionValueUsd, null);

  const stale = cargoBoardView(snapshot, staleConnection());
  assert.equal(stale[0].price, null);
  assert.equal(stale[0].lastKnown, true);

  const locked = makeSnapshot({ cargo: makeCargo({ status: 'locked' }) });
  assert.deepEqual(cargoBoardView(locked, live), []);
});

test('cargo board sorting uses supplied values and puts missing amounts last', () => {
  const snapshot = makeSnapshot();
  const low = cargoBoardView(snapshot, liveConnection())[0];
  const high = {
    ...low,
    cargoId: 'cargo-2',
    vesselName: 'Second Carrier',
    price: { ...low.price, cargoValueUsd: 60_000_000 },
  };
  const missing = {
    ...low,
    cargoId: 'cargo-3',
    vesselName: 'Third Carrier',
    price: null,
    diversionValueUsd: null,
  };
  const byValue = sortCargoBoard([missing, low, high], { sort: 'value' });
  assert.deepEqual(
    byValue.map((row) => row.cargoId),
    ['cargo-2', 'cargo-1', 'cargo-3'],
  );
});

test('an older snapshot is ignored and a repeated one only changes connection', () => {
  const first = makeSnapshot({ sequence: 5, simTimeMs: T0 + 5_000 });
  const older = makeSnapshot({ sequence: 4, simTimeMs: T0 + 4_000 });
  const newer = makeSnapshot({ sequence: 6, simTimeMs: T0 + 6_000 });
  const current = { snapshot: first, connection: liveConnection(5) };

  assert.equal(acceptFeedUpdate(current, { snapshot: older, connection: liveConnection(4) }), current);

  const stale = acceptFeedUpdate(current, {
    snapshot: structuredClone(first),
    connection: staleConnection(5),
  });
  assert.equal(stale.snapshot, current.snapshot);
  assert.equal(stale.connection.status, 'stale');

  const replaced = acceptFeedUpdate(current, { snapshot: newer, connection: liveConnection(6) });
  assert.equal(replaced.snapshot, newer);
  assert.equal(replaced.snapshot.simTimeMs, T0 + 6_000);
});

test('fleet filters use reported status and cargo state', () => {
  const snapshot = makeSnapshot();
  const fleet = fleetView(snapshot, liveConnection());
  assert.equal(fleet.ships.length, 1);
  assert.equal(fleet.ships[0].cargoStatus, 'available');
  assert.equal(filterFleet(fleet.ships, { search: 'carrier' }).length, 1);
  assert.equal(filterFleet(fleet.ships, { search: '9700999' }).length, 1);
  assert.equal(filterFleet(fleet.ships, { status: 'loading' }).length, 0);
  assert.equal(filterFleet(fleet.ships, { cargo: 'locked' }).length, 0);
  assert.equal(filterFleet(fleet.ships, { cargo: 'available' }).length, 1);
});
