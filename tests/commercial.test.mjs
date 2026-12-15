import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimulator } from '../app/sim/engine.js';
import {
  commercialInvariants,
  historyView,
  tradeBookView,
  workQueueView,
  bidView,
  firmBidsView,
  diversionView,
} from '../app/model/commercial-view.js';
import { createBuyerRequirement } from '../app/sim/buyers.js';
import {
  createCommercialAuthority,
  replayCommercialScript,
} from '../app/sim/commercial.js';
import { scenario } from '../app/sim/scenario.js';
import { isSnapshot, validateSnapshot } from '../app/feed/contract.js';
import { T0, makeBid, makeCargo, makeCommercial, makeSnapshot } from './fixtures.mjs';

const routeData = JSON.parse(readFileSync(new URL('../app/data/routes.json', import.meta.url)));
const canalsData = JSON.parse(readFileSync(new URL('../app/data/canals.json', import.meta.url)));

function makeAuthority(scenarioData = scenario) {
  const simulator = createSimulator({ routeData, canalsData, scenarioData });
  return createCommercialAuthority({ simulator, scenarioData });
}

function firstSaleableBid(snapshot) {
  return snapshot.commercial.bids.find(
    (bid) =>
      bid.status === 'current' &&
      snapshot.cargos[bid.cargoId]?.status === 'available' &&
      snapshot.cargos[bid.cargoId]?.revision === bid.cargoRevision &&
      snapshot.cargos[bid.cargoId]?.destinationPort === bid.destinationPortId &&
      snapshot.commercial.commitments[bid.cargoId]?.state === 'uncommitted',
  );
}

function saleCommand(id, bid) {
  return {
    id,
    type: 'submitCargoSale',
    cargoId: bid.cargoId,
    cargoRevision: bid.cargoRevision,
    bidId: bid.bidId,
    bidVersion: bid.version,
  };
}

function liveConnection(snapshot) {
  return {
    status: 'live',
    updatedAtMs: Date.now(),
    lastSequence: snapshot.sequence,
  };
}

test('every authority snapshot is a valid versioned snapshot with one live commitment per cargo', () => {
  const authority = makeAuthority();
  const snapshot = authority.emitSnapshot();
  const validation = validateSnapshot(snapshot);
  assert.deepEqual(validation, { ok: true, errors: [] });
  assert.equal(isSnapshot(snapshot), true);
  assert.deepEqual(commercialInvariants(snapshot), []);

  const bid = firstSaleableBid(snapshot);
  assert.ok(bid, 'the scenario starts with a saleable firm bid');
  assert.equal(authority.submitCommand(saleCommand('instr-valid', bid)).outcome, 'accepted');
  const afterSubmit = authority.emitSnapshot();
  assert.deepEqual(validateSnapshot(afterSubmit), { ok: true, errors: [] });
  assert.deepEqual(commercialInvariants(afterSubmit), []);
});

test('the same seed and ordered commands produce identical snapshots and replay', () => {
  const first = makeAuthority();
  const second = makeAuthority();
  const initialA = first.emitSnapshot();
  const initialB = second.emitSnapshot();
  assert.deepEqual(initialA, initialB);

  const bid = firstSaleableBid(initialA);
  const command = saleCommand('instr-replay-1', bid);
  const ackA = first.submitCommand(command);
  const ackB = second.submitCommand(command);
  assert.deepEqual(ackA, ackB);
  const advanceA = first.advanceTo(first.simTimeMs + 120_000);
  const advanceB = second.advanceTo(second.simTimeMs + 120_000);
  assert.equal(advanceA, advanceB);
  const laterA = first.emitSnapshot();
  const laterB = second.emitSnapshot();
  assert.deepEqual(laterA, laterB);

  const replay = makeAuthority();
  assert.deepEqual(replay.emitSnapshot(), initialA);
  assert.deepEqual(replay.submitCommand(command), ackA);
  replay.advanceTo(replay.simTimeMs + 120_000);
  assert.deepEqual(replay.emitSnapshot(), laterA);

  const replayed = replayCommercialScript({
    simulator: createSimulator({ routeData, canalsData }),
    scenarioData: scenario,
    seed: scenario.seed,
    steps: [
      { snapshot: true },
      { command },
      { advanceMs: 120_000 },
      { snapshot: true },
    ],
  });
  assert.equal(replayed.snapshots[1].schemaVersion, 2);
  assert.equal(replayed.snapshots[1].scenarioVersion, scenario.version);
  assert.equal(replayed.snapshots[1].seed, scenario.seed);
  assert.deepEqual(replayed.snapshots[1], laterA);
});

test('chunked advances match one advance and wall-clock time does not change the outcome', () => {
  const oneStep = makeAuthority();
  const manySteps = makeAuthority();
  const initial = oneStep.emitSnapshot();
  manySteps.emitSnapshot();
  const bid = firstSaleableBid(initial);
  const command = saleCommand('instr-steps', bid);
  oneStep.submitCommand(command);
  manySteps.submitCommand(command);

  const originalNow = Date.now;
  try {
    Date.now = () => 111;
    oneStep.advanceTo(oneStep.simTimeMs + 400_000);
    Date.now = () => 999_999_999;
    for (let elapsed = 0; elapsed < 400_000; elapsed += 25_000) {
      manySteps.advanceTo(manySteps.simTimeMs + 25_000);
    }
  } finally {
    Date.now = originalNow;
  }
  const snapshotA = oneStep.emitSnapshot();
  const snapshotB = manySteps.emitSnapshot();
  assert.equal(snapshotA.simTimeMs, snapshotB.simTimeMs);
  assert.deepEqual(snapshotA.commercial, snapshotB.commercial);
  assert.deepEqual(snapshotA.vessels, snapshotB.vessels);
});

test('a sale reserves the cargo, rejects a second sale, and commits before confirmation', () => {
  const authority = makeAuthority();
  const snapshot = authority.emitSnapshot();
  const bid = firstSaleableBid(snapshot);
  const command = saleCommand('instr-sale-1', bid);

  const ack = authority.submitCommand(command);
  assert.equal(ack.outcome, 'accepted');
  assert.equal(ack.status, 'received');
  const reserved = authority.emitSnapshot();
  assert.equal(reserved.commercial.commitments[bid.cargoId].state, 'reserved');
  assert.equal(reserved.commercial.reservations.length, 1);
  assert.equal(reserved.commercial.reservations[0].cargoId, bid.cargoId);
  assert.equal(reserved.commercial.agreements.length, 0, 'no agreement before the feed records it');
  assert.equal(reserved.commercial.limits.usage.agreedSaleValueUsd, bid.totalContractValueUsd);
  assert.deepEqual(commercialInvariants(reserved), []);

  const second = authority.submitCommand({
    ...command,
    id: 'instr-sale-2',
  });
  assert.equal(second.outcome, 'rejected');
  assert.equal(second.blockCode, 'cargo-reserved');
  const afterRejected = authority.emitSnapshot();
  assert.equal(afterRejected.commercial.commitments[bid.cargoId].state, 'reserved');
  assert.equal(afterRejected.commercial.agreements.length, 0);
  assert.equal(afterRejected.commercial.reservations.length, 1);

  authority.advanceTo(authority.simTimeMs + scenario.commercial.workflow.agreementDelayMs + 1);
  const agreed = authority.emitSnapshot();
  assert.equal(agreed.commercial.instructions.find((i) => i.id === 'instr-sale-1').status, 'completed');
  assert.equal(agreed.commercial.reservations.length, 0);
  assert.equal(agreed.commercial.agreements.length, 1);
  assert.equal(agreed.commercial.agreements[0].status, 'agreed');
  assert.equal(agreed.commercial.commitments[bid.cargoId].state, 'committed');
  assert.equal(agreed.commercial.contracts.length, 0, 'confirmation has not happened yet');
  assert.equal(bidView(agreed, liveConnection(agreed), agreed.commercial.bids.find((b) => b.id === bid.id)).blockCode, 'cargo-committed');
  assert.deepEqual(commercialInvariants(agreed), []);

  const third = authority.submitCommand({ ...command, id: 'instr-sale-3' });
  assert.equal(third.outcome, 'rejected');
  assert.equal(third.blockCode, 'cargo-committed');

  authority.advanceTo(authority.simTimeMs + scenario.commercial.workflow.confirmationDelayMs + 1);
  const confirmed = authority.emitSnapshot();
  const agreement = confirmed.commercial.agreements[0];
  assert.equal(agreement.status, 'confirmed');
  assert.equal(confirmed.commercial.contracts.length, 1);
  assert.equal(confirmed.commercial.contracts[0].agreementId, agreement.id);
  assert.equal(confirmed.commercial.commitments[bid.cargoId].contractId, confirmed.commercial.contracts[0].id);
  assert.equal(confirmed.commercial.commitments[bid.cargoId].state, 'committed');
  assert.deepEqual(commercialInvariants(confirmed), []);
  const book = tradeBookView(confirmed, liveConnection(confirmed));
  assert.equal(book.contracts.length, 1);
  assert.equal(book.agreements.length, 1);
  assert.ok(book.obligations.length >= 1);
});

test('duplicate delivery and a replayed instruction id have exactly one effect', () => {
  const authority = makeAuthority();
  const snapshot = authority.emitSnapshot();
  const bid = firstSaleableBid(snapshot);
  const command = saleCommand('instr-dup', bid);
  const first = authority.submitCommand(command);
  const second = authority.submitCommand(command);
  assert.equal(first.outcome, 'accepted');
  assert.equal(second.outcome, 'duplicate');
  assert.equal(second.duplicate, true);
  assert.equal(second.status, first.status);
  let after = authority.emitSnapshot();
  assert.equal(after.commercial.instructions.length, 1);
  assert.equal(after.commercial.reservations.length, 1);

  authority.advanceTo(authority.simTimeMs + 400_000);
  const late = authority.submitCommand(command);
  assert.equal(late.outcome, 'duplicate');
  after = authority.emitSnapshot();
  assert.equal(after.commercial.instructions.length, 1);
  assert.equal(after.commercial.agreements.length, 1);
  assert.equal(after.commercial.contracts.length, 1);
  assert.equal(after.commercial.reservations.length, 0);
  assert.deepEqual(commercialInvariants(after), []);
});

test('a rejected instruction reserves nothing and releases capacity for a later valid instruction', () => {
  const authority = makeAuthority();
  const snapshot = authority.emitSnapshot();
  const bid = firstSaleableBid(snapshot);
  const before = snapshot.commercial.limits.usage;
  const rejected = authority.submitCommand({
    ...saleCommand('instr-bad', bid),
    bidVersion: 999,
  });
  assert.equal(rejected.outcome, 'rejected');
  assert.equal(rejected.blockCode, 'bid-not-found');
  const afterRejected = authority.emitSnapshot();
  assert.deepEqual(afterRejected.commercial.limits.usage.agreedSaleValueUsd, before.agreedSaleValueUsd);
  assert.equal(afterRejected.commercial.reservations.length, 0);
  assert.equal(afterRejected.commercial.commitments[bid.cargoId].state, 'uncommitted');
  assert.equal(
    afterRejected.commercial.instructions.find((i) => i.id === 'instr-bad').reason.length > 0,
    true,
  );

  const accepted = authority.submitCommand(saleCommand('instr-good', bid));
  assert.equal(accepted.outcome, 'accepted');
  assert.equal(authority.emitSnapshot().commercial.reservations.length, 1);
});

test('expired, withdrawn and superseded bids are rejected with visible reasons', () => {
  const expiredAuthority = makeAuthority();
  expiredAuthority.emitSnapshot();
  const stable = [...expiredAuthority.state.trackedCargos.values()].find(
    (tracked) => tracked.hasBid && tracked.schedule.length === 0,
  );
  assert.ok(stable, 'the scenario contains a bid with no revision or withdrawal');
  const bid = expiredAuthority.state.latestBidByCargo.get(stable.cargoId);
  expiredAuthority.advanceTo(bid.expiresAtMs + 1);
  const expiredSnapshot = expiredAuthority.emitSnapshot();
  const expiredBid = expiredSnapshot.commercial.bids.find((candidate) => candidate.id === bid.id);
  assert.equal(expiredBid.status, 'expired');
  const expired = expiredAuthority.submitCommand(saleCommand('instr-expired', bid));
  assert.equal(expired.outcome, 'rejected');
  assert.equal(expired.blockCode, 'bid-expired');
  assert.ok(expired.reason.length > 0);

  const withdrawnAuthority = makeAuthority();
  let withdrawnSnapshot = withdrawnAuthority.emitSnapshot();
  const withdrawal = [...withdrawnAuthority.state.trackedCargos.values()].find(
    (tracked) => tracked.hasBid && tracked.schedule.some((event) => event.kind === 'withdraw'),
  );
  const withdrawalEvent = withdrawal.schedule.find((event) => event.kind === 'withdraw');
  withdrawnAuthority.advanceTo(withdrawalEvent.atMs + 1);
  withdrawnSnapshot = withdrawnAuthority.emitSnapshot();
  const withdrawnBid = withdrawnSnapshot.commercial.bids
    .filter((candidate) => candidate.cargoId === withdrawal.cargoId)
    .sort((a, b) => b.version - a.version)[0];
  assert.equal(withdrawnBid.status, 'withdrawn');
  const withdrawn = withdrawnAuthority.submitCommand(
    saleCommand('instr-withdrawn', withdrawnBid),
  );
  assert.equal(withdrawn.outcome, 'rejected');
  assert.equal(withdrawn.blockCode, 'bid-withdrawn');

  const revisedAuthority = makeAuthority();
  let revisedSnapshot = revisedAuthority.emitSnapshot();
  const revision = [...revisedAuthority.state.trackedCargos.values()].find(
    (tracked) => tracked.hasBid && tracked.schedule.some((event) => event.kind === 'revise'),
  );
  const revisionEvent = revision.schedule.find((event) => event.kind === 'revise');
  revisedAuthority.advanceTo(revisionEvent.atMs + 1);
  revisedSnapshot = revisedAuthority.emitSnapshot();
  const revisedBids = revisedSnapshot.commercial.bids
    .filter((candidate) => candidate.cargoId === revision.cargoId)
    .sort((a, b) => b.version - a.version);
  assert.equal(revisedBids[0].version, 2);
  assert.equal(revisedBids[0].status, 'current');
  assert.equal(revisedBids[1].status, 'revised');
  const superseded = revisedAuthority.submitCommand(
    saleCommand('instr-superseded', revisedBids[1]),
  );
  assert.equal(superseded.outcome, 'rejected');
  assert.equal(superseded.blockCode, 'bid-revised');

  const history = historyView(revisedSnapshot, liveConnection(revisedSnapshot), {
    cargoId: revision.cargoId,
  });
  assert.ok(history.some((entry) => entry.type === 'bid-revised'));
});

test('risk limits reject proposals that exceed them using reservations and commitments only', () => {
  const initial = makeAuthority().emitSnapshot();
  const bid = firstSaleableBid(initial);
  const tightScenario = structuredClone(scenario);
  tightScenario.commercial.limits.maxBuyerConcentrationUsd = bid.totalContractValueUsd - 1;
  const authority = makeAuthority(tightScenario);
  const snapshot = authority.emitSnapshot();
  const tightBid = firstSaleableBid(snapshot);
  const rejected = authority.submitCommand(saleCommand('instr-limit', tightBid));
  assert.equal(rejected.outcome, 'rejected');
  assert.equal(rejected.blockCode, 'risk-limit');
  assert.ok(rejected.failures.some((failure) => failure.code === 'limit-buyer-concentration'));
  const after = authority.emitSnapshot();
  assert.equal(after.commercial.reservations.length, 0);
  assert.equal(after.commercial.limits.usage.agreedSaleValueUsd, 0);

  const tightDiversionScenario = structuredClone(scenario);
  tightDiversionScenario.commercial.limits.maxDiversionCostUsd =
    tightDiversionScenario.commercial.diversionTerms.chargeUsd - 1;
  const diversionAuthority = makeAuthority(tightDiversionScenario);
  const diversionSnapshot = diversionAuthority.emitSnapshot();
  const right = diversionSnapshot.commercial.diversions.find(
    (candidate) =>
      candidate.status === 'open' &&
      diversionSnapshot.commercial.commitments[candidate.cargoId]?.state === 'uncommitted',
  );
  const diversionRejected = diversionAuthority.submitCommand({
    id: 'instr-div-limit',
    type: 'submitDiversion',
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    diversionId: right.id,
    destinationPortId: right.eligibleDestinations[0].portId,
  });
  assert.equal(diversionRejected.outcome, 'rejected');
  assert.equal(diversionRejected.blockCode, 'risk-limit');
  assert.ok(diversionRejected.failures.some((failure) => failure.code === 'limit-diversion-cost'));
});

test('a diversion submission moves nothing until operational acceptance makes it effective', () => {
  const authority = makeAuthority();
  const before = authority.emitSnapshot();
  const right = before.commercial.diversions.find(
    (candidate) => candidate.cargoId === 'lng-zubarah-cargo-0',
  );
  assert.ok(right);
  const vesselBefore = before.vessels.find((vessel) => vessel.id === 'lng-zubarah');
  const cargoBefore = before.cargos['lng-zubarah-cargo-0'];
  const command = {
    id: 'instr-divert-accepted',
    type: 'submitDiversion',
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    diversionId: right.id,
    destinationPortId: 'barcelona',
  };
  const ack = authority.submitCommand(command);
  assert.equal(ack.outcome, 'accepted');
  const requested = authority.emitSnapshot();
  assert.equal(requested.commercial.diversionRequests[0].state, 'requested');
  const vesselRequested = requested.vessels.find((vessel) => vessel.id === 'lng-zubarah');
  assert.equal(vesselRequested.navigation.destinationPort, vesselBefore.navigation.destinationPort);
  assert.equal(vesselRequested.route.destinationPort, vesselBefore.route.destinationPort);
  assert.deepEqual(vesselRequested.route.coordinates, vesselBefore.route.coordinates);

  const workflow = scenario.commercial.workflow;
  authority.advanceTo(authority.simTimeMs + workflow.diversionDispatchDelayMs + 1);
  const awaiting = authority.emitSnapshot();
  assert.equal(awaiting.commercial.diversionRequests[0].state, 'awaiting_acceptance');
  const vesselAwaiting = awaiting.vessels.find((vessel) => vessel.id === 'lng-zubarah');
  assert.equal(vesselAwaiting.navigation.destinationPort, vesselBefore.navigation.destinationPort);
  assert.equal(vesselAwaiting.route.destinationPort, vesselBefore.route.destinationPort);

  authority.advanceTo(authority.simTimeMs + workflow.diversionAcceptanceDelayMs);
  const effective = authority.emitSnapshot();
  const request = effective.commercial.diversionRequests[0];
  assert.equal(request.state, 'effective');
  assert.ok(Number.isFinite(request.effectiveAtMs));
  const vesselEffective = effective.vessels.find((vessel) => vessel.id === 'lng-zubarah');
  assert.equal(vesselEffective.navigation.destinationPort, 'barcelona');
  assert.equal(vesselEffective.route.destinationPort, 'barcelona');
  assert.notDeepEqual(vesselEffective.route.coordinates, vesselBefore.route.coordinates);
  assert.equal(effective.cargos['lng-zubarah-cargo-0'].destinationPort, 'barcelona');
  assert.equal(effective.cargos['lng-zubarah-cargo-0'].optionality.open, false);
  assert.equal(effective.commercial.diversions.find((r) => r.id === right.id).status, 'exercised');
  assert.deepEqual(commercialInvariants(effective), []);
  assert.equal(cargoBefore.destinationPort, 'rotterdam');
});

test('a refused diversion changes nothing and releases the diversion charge', () => {
  const authority = makeAuthority();
  const before = authority.emitSnapshot();
  const right = before.commercial.diversions.find(
    (candidate) => candidate.cargoId === 'lng-aurora-cargo-0',
  );
  const vesselBefore = before.vessels.find((vessel) => vessel.id === 'lng-aurora');
  const command = {
    id: 'instr-divert-refused',
    type: 'submitDiversion',
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    diversionId: right.id,
    destinationPortId: 'kochi',
  };
  assert.equal(authority.submitCommand(command).outcome, 'accepted');
  const requested = authority.emitSnapshot();
  assert.equal(requested.commercial.limits.usage.diversionCostUsd, right.chargeUsd);
  const workflow = scenario.commercial.workflow;
  authority.advanceTo(authority.simTimeMs + workflow.diversionAcceptanceDelayMs);
  const after = authority.emitSnapshot();
  const request = after.commercial.diversionRequests[0];
  assert.equal(request.state, 'refused');
  assert.match(request.reason, /did not accept/i);
  const vesselAfter = after.vessels.find((vessel) => vessel.id === 'lng-aurora');
  assert.equal(vesselAfter.navigation.destinationPort, vesselBefore.navigation.destinationPort);
  assert.equal(vesselAfter.route.destinationPort, vesselBefore.route.destinationPort);
  assert.equal(after.cargos[right.cargoId].destinationPort, 'dahej');
  assert.equal(after.commercial.limits.usage.diversionCostUsd, 0);
  assert.equal(after.commercial.commitments[right.cargoId].state, 'uncommitted');
  assert.equal(after.cargos[right.cargoId].status, 'available');
  assert.deepEqual(commercialInvariants(after), []);
});

test('a diversion cannot be submitted after the window closes or on a committed cargo', () => {
  const authority = makeAuthority();
  const initial = authority.emitSnapshot();
  const right = initial.commercial.diversions.find(
    (candidate) => candidate.cargoId === 'lng-tropic-cargo-0',
  );
  authority.advanceTo(right.closesAtMs + 1);
  const closed = authority.emitSnapshot();
  assert.equal(closed.commercial.diversions.find((r) => r.id === right.id).status, 'closed');
  const rejected = authority.submitCommand({
    id: 'instr-divert-closed',
    type: 'submitDiversion',
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    diversionId: right.id,
    destinationPortId: right.eligibleDestinations[0].portId,
  });
  assert.equal(rejected.outcome, 'rejected');
  assert.equal(rejected.blockCode, 'diversion-window-closed');

  const committedAuthority = makeAuthority();
  const snapshot = committedAuthority.emitSnapshot();
  const bid = firstSaleableBid(snapshot);
  committedAuthority.submitCommand(saleCommand('instr-commit-first', bid));
  committedAuthority.advanceTo(
    committedAuthority.simTimeMs + scenario.commercial.workflow.agreementDelayMs + 1,
  );
  const committed = committedAuthority.emitSnapshot();
  const committedRight = committed.commercial.diversions.find(
    (candidate) => candidate.cargoId === bid.cargoId,
  );
  if (committedRight) {
    const blocked = committedAuthority.submitCommand({
      id: 'instr-divert-committed',
      type: 'submitDiversion',
      cargoId: committedRight.cargoId,
      cargoRevision: committedRight.cargoRevision,
      diversionId: committedRight.id,
      destinationPortId: committedRight.eligibleDestinations[0].portId,
    });
    assert.equal(blocked.outcome, 'rejected');
    assert.equal(blocked.blockCode, 'cargo-committed');
  }
});

test('buyer requirements are deterministic and independent of quotes and the desk model', () => {
  const cargo = makeCargo();
  const commercial = scenario.commercial;
  const first = createBuyerRequirement({
    cargo,
    firstSeenMs: 1_000,
    commercial,
    seed: 7,
  });
  const quoted = createBuyerRequirement({
    cargo: {
      ...cargo,
      quote: { ...cargo.quote, unitPriceUsdPerGj: 99, cargoValueUsd: 1 },
    },
    firstSeenMs: 1_000,
    commercial,
    seed: 7,
  });
  assert.deepEqual(first, quoted);
  const otherSeed = createBuyerRequirement({
    cargo,
    firstSeenMs: 1_000,
    commercial,
    seed: 8,
  });
  assert.notDeepEqual(first.priceUsdPerGj, otherSeed.priceUsdPerGj);
  const buyersSource = readFileSync(new URL('../app/sim/buyers.js', import.meta.url), 'utf8');
  assert.equal(/import\s+[^;]*valuation/.test(buyersSource), false);
  assert.equal(/import\s+[^;]*engine/.test(buyersSource), false);
});

test('commercial views mask amounts and block actions when stale, expired or ineligible', () => {
  const bid = makeBid();
  const snapshot = makeSnapshot({
    commercial: makeCommercial({
      bids: [bid],
      commitments: {
        'cargo-1': {
          cargoId: 'cargo-1',
          vesselId: 'ship-1',
          vesselName: 'Test Carrier',
          state: 'uncommitted',
          reservationInstructionId: null,
          agreementId: null,
          contractId: null,
          updatedAtMs: 0,
        },
      },
    }),
  });
  const live = liveConnection(snapshot);
  const liveView = bidView(snapshot, live, bid);
  assert.equal(liveView.actionable, true);
  assert.equal(liveView.amountVisible, true);
  assert.equal(liveView.priceUsdPerGj, 12.4);

  const staleView = bidView(snapshot, { ...live, status: 'stale' }, bid);
  assert.equal(staleView.validity, 'current', 'stale connection does not pretend the bid expired');
  assert.equal(staleView.actionable, false);
  assert.equal(staleView.amountVisible, false);
  assert.equal(staleView.priceUsdPerGj, null);
  assert.equal(staleView.blockCode, 'connection-not-live');

  const expiredSnapshot = { ...snapshot, simTimeMs: bid.expiresAtMs };
  const expiredView = bidView(expiredSnapshot, live, bid);
  assert.equal(expiredView.validity, 'expired');
  assert.equal(expiredView.actionable, false);
  assert.equal(expiredView.priceUsdPerGj, null);
  assert.equal(expiredView.totalContractValueUsd, null);

  const withdrawn = makeBid({ withdrawnAtMs: snapshot.simTimeMs - 1, withdrawalReason: 'Withdrawn' });
  const withdrawnView = bidView(snapshot, live, withdrawn);
  assert.equal(withdrawnView.validity, 'withdrawn');
  assert.equal(withdrawnView.actionable, false);
  assert.equal(withdrawnView.priceUsdPerGj, null);

  const committedSnapshot = makeSnapshot({
    commercial: makeCommercial({
      bids: [bid],
      commitments: {
        'cargo-1': {
          cargoId: 'cargo-1',
          vesselId: 'ship-1',
          vesselName: 'Test Carrier',
          state: 'committed',
          reservationInstructionId: null,
          agreementId: 'agr-1',
          contractId: null,
          updatedAtMs: 0,
        },
      },
    }),
  });
  const committedView = bidView(committedSnapshot, live, bid);
  assert.equal(committedView.actionable, false);
  assert.equal(committedView.blockCode, 'cargo-committed');
  assert.equal(committedView.amountVisible, false);
  assert.equal(committedView.priceUsdPerGj, null);

  const firm = firmBidsView(committedSnapshot, live, 'cargo-1');
  assert.equal(firm.current.length, 1);
  assert.equal(firm.current[0].actionable, false);
});

test('the work queue is ordered by simulation deadline and includes each unresolved commitment', () => {
  const snapshot = makeSnapshot({
    commercial: makeCommercial({
      bids: [
        makeBid(),
        makeBid({
          id: 'bid-cargo-2-v1',
          bidId: 'bid-cargo-2',
          cargoId: 'cargo-2',
          issuedAtMs: T0 - 10_000,
          expiresAtMs: T0 + 600_000,
          buyerId: 'buyer-harbour',
          buyerName: 'Harbour Gate Energy (simulated)',
        }),
      ],
      diversions: [
        {
          id: 'div-cargo-1',
          diversionId: 'div-cargo-1',
          cargoId: 'cargo-1',
          cargoRevision: 1,
          junctionId: 'junction',
          closesAtMs: T0 + 1_800_000,
          chargeUsd: 350_000,
          chargeBasis: 'Demo charge',
          eligibleDestinations: [{ portId: 'alt', chargeUsd: 350_000, chargeBasis: 'Demo charge' }],
          termsTemplateId: 'demo',
          termsTemplateVersion: 1,
          status: 'open',
        },
      ],
      agreements: [
        {
          id: 'agr-1',
          instructionId: 'instr-1',
          type: 'cargoSale',
          cargoId: 'cargo-1',
          cargoRevision: 1,
          bidId: 'bid-cargo-1',
          bidVersion: 1,
          buyerId: 'buyer-northstar',
          buyerName: 'Northstar LNG Marketing (simulated)',
          destinationPortId: 'dest',
          priceUsdPerGj: 12.4,
          currency: 'USD',
          priceUnit: 'USD/GJ',
          priceBasis: 'basis',
          quantityBasis: 'whole cargo',
          energyGJ: 3472000,
          totalContractValueUsd: 43_000_000,
          deliveryTerms: 'DES',
          conditions: [],
          termsTemplateId: 'demo',
          termsTemplateVersion: 1,
          status: 'agreed',
          agreedAtMs: T0 - 1_000,
          confirmationDueAtMs: T0 + 120_000,
          confirmedAtMs: null,
          failedAtMs: null,
          failureReason: null,
          contractId: null,
        },
      ],
      instructions: [
        {
          id: 'instr-processing',
          type: 'submitCargoSale',
          status: 'processing',
          order: 1,
          cargoId: 'cargo-1',
          cargoRevision: 1,
          bidId: 'bid-cargo-1',
          bidVersion: 1,
          receivedAtMs: T0 - 5_000,
          processingDueAtMs: T0 - 1_000,
          agreementDueAtMs: T0 + 60_000,
        },
      ],
    }),
  });
  const queue = workQueueView(snapshot, liveConnection(snapshot), []);
  assert.ok(queue.some((item) => item.kind === 'instruction'));
  assert.ok(queue.some((item) => item.kind === 'agreement-confirmation'));
  assert.ok(queue.some((item) => item.kind === 'bid-expiry'));
  assert.ok(queue.some((item) => item.kind === 'diversion-deadline'));
  for (let i = 1; i < queue.length; i += 1) {
    assert.ok(queue[i - 1].deadlineMs <= queue[i].deadlineMs, 'queue ordered by deadline');
  }
  const localSnapshot = makeSnapshot();
  const localQueue = workQueueView(localSnapshot, staleConnectionFor(localSnapshot), [
    {
      id: 'instr-local',
      type: 'submitCargoSale',
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      ack: null,
      ackError: null,
    },
  ]);
  assert.equal(localQueue[0].kind, 'instruction-sending');
  assert.equal(localQueue[0].retryable, false, 'retry is blocked while the connection is stale');
  const liveQueue = workQueueView(localSnapshot, liveConnection(localSnapshot), [
    {
      id: 'instr-local',
      type: 'submitCargoSale',
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      ack: null,
      ackError: null,
    },
  ]);
  assert.equal(liveQueue[0].retryable, true);
});

function staleConnectionFor(snapshot) {
  return {
    status: 'stale',
    updatedAtMs: Date.now() - 10_000,
    lastSequence: snapshot.sequence,
  };
}

test('the trade book masks amounts when the connection is not live', () => {
  const snapshot = makeSnapshot({ commercial: makeCommercial({ bids: [] }) });
  const agreement = {
    id: 'agr-1',
    instructionId: 'instr-1',
    type: 'cargoSale',
    cargoId: 'cargo-1',
    cargoRevision: 1,
    bidId: 'bid-cargo-1',
    bidVersion: 1,
    buyerId: 'buyer-northstar',
    buyerName: 'Northstar LNG Marketing (simulated)',
    destinationPortId: 'dest',
    priceUsdPerGj: 12.4,
    currency: 'USD',
    priceUnit: 'USD/GJ',
    priceBasis: 'basis',
    quantityBasis: 'whole cargo',
    energyGJ: 3472000,
    totalContractValueUsd: 43_000_000,
    deliveryTerms: 'DES',
    conditions: [],
    termsTemplateId: 'demo',
    termsTemplateVersion: 1,
    status: 'agreed',
    agreedAtMs: T0 - 1_000,
    confirmationDueAtMs: T0 + 100_000,
    confirmedAtMs: null,
    failedAtMs: null,
    failureReason: null,
    contractId: null,
  };
  const tradeSnapshot = makeSnapshot({
    commercial: makeCommercial({
      agreements: [agreement],
      commitments: {
        'cargo-1': {
          cargoId: 'cargo-1',
          vesselId: 'ship-1',
          vesselName: 'Test Carrier',
          state: 'committed',
          reservationInstructionId: null,
          agreementId: 'agr-1',
          contractId: null,
          updatedAtMs: T0 - 1_000,
        },
      },
    }),
  });
  const live = tradeBookView(tradeSnapshot, liveConnection(tradeSnapshot));
  assert.equal(live.agreements[0].amountVisible, true);
  assert.equal(live.agreements[0].totalContractValueUsd, 43_000_000);
  const stale = tradeBookView(tradeSnapshot, staleConnectionFor(tradeSnapshot));
  assert.equal(stale.agreements[0].amountVisible, false);
  assert.equal(stale.agreements[0].totalContractValueUsd, null);
  assert.equal(stale.obligations[0].amountVisible, false);
});

test('diversion view blocks requests while stale or pending and preserves state without amounts', () => {
  const right = {
    id: 'div-cargo-1',
    diversionId: 'div-cargo-1',
    cargoId: 'cargo-1',
    cargoRevision: 1,
    junctionId: 'junction',
    closesAtMs: T0 + 3_600_000,
    chargeUsd: 350_000,
    chargeBasis: 'Demo charge',
    eligibleDestinations: [{ portId: 'alt', chargeUsd: 350_000, chargeBasis: 'Demo charge' }],
    termsTemplateId: 'demo',
    termsTemplateVersion: 1,
    status: 'open',
  };
  const snapshot = makeSnapshot({
    commercial: makeCommercial({
      diversions: [right],
      diversionRequests: [
        {
          id: 'dreq-1',
          instructionId: 'instr-div',
          diversionId: 'div-cargo-1',
          cargoId: 'cargo-1',
          cargoRevision: 1,
          destinationPortId: 'alt',
          chargeUsd: 350_000,
          chargeBasis: 'Demo charge',
          requestedAtMs: T0,
          state: 'awaiting_acceptance',
          stateChangedAtMs: T0 + 1_000,
          dispatchDueAtMs: T0 + 5_000,
          acceptanceDueAtMs: T0 + 90_000,
          effectiveAtMs: null,
          refusedAtMs: null,
          reason: null,
        },
      ],
    }),
  });
  const view = diversionView(snapshot, liveConnection(snapshot), right);
  assert.equal(view.activeRequest.state, 'awaiting_acceptance');
  assert.equal(view.actionable, false);
  assert.equal(view.destinations[0].actionable, false);
  assert.equal(view.destinations[0].blockCode, 'diversion-pending');
  const staleView = diversionView(snapshot, staleConnectionFor(snapshot), right);
  assert.equal(staleView.destinations[0].actionable, false);
  assert.equal(staleView.destinations[0].chargeUsd, null);
  assert.equal(staleView.requests[0].chargeUsd, null);
  assert.equal(staleView.requests[0].state, 'awaiting_acceptance');
});
