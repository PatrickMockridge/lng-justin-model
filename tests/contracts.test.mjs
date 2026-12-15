import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimulator } from '../app/sim/engine.js';
import { createCommercialAuthority } from '../app/sim/commercial.js';
import {
  CONTRACT_KIND,
  CONTRACT_SIDE,
  destinationBlockedByNomination,
  fixedPolicy,
  flexiblePolicy,
  nominationEligibility,
  remainingContractEnergyGJ,
} from '../app/sim/contracts.js';
import { commercialInvariants } from '../app/model/commercial-view.js';
import {
  contractCoverageView,
  positionView,
} from '../app/model/portfolio-view.js';
import { validateSnapshot } from '../app/feed/contract.js';
import { scenario } from '../app/sim/scenario.js';

const routeData = JSON.parse(readFileSync(new URL('../app/data/routes.json', import.meta.url)));
const canalsData = JSON.parse(readFileSync(new URL('../app/data/canals.json', import.meta.url)));
const T0 = scenario.startTimeMs;

function makeAuthority(trackId = null) {
  const simulator = createSimulator({ routeData, canalsData, scenarioData: scenario });
  return createCommercialAuthority({ simulator, scenarioData: scenario, trackId });
}

function accept(authority, id, offerId) {
  return authority.submitCommand({
    id,
    type: 'acceptContractOffer',
    offerId,
    offerVersion: 1,
  });
}

function nominate(authority, id, contractId, cargoId, role, cargoRevision = null) {
  return authority.submitCommand({
    id,
    type: 'nominateCargoToContract',
    contractId,
    cargoId,
    cargoRevision,
    role,
  });
}

function snapshotCargo(snapshot, cargoId) {
  return snapshot.cargos[cargoId];
}

function currentBid(snapshot, cargoId) {
  return snapshot.commercial.bids.find(
    (bid) => bid.cargoId === cargoId && bid.status === 'current',
  );
}

test('a route-locked voyage fixes its vessel and both ports; volume clauses allow only their sets', () => {
  const cargo = {
    id: 'cargo-1',
    revision: 1,
    status: 'available',
    vesselId: 'v-1',
    loadPort: 'ras_laffan',
    destinationPort: 'rotterdam',
    energyGJ: 100,
  };
  const voyage = {
    id: 'voy-1',
    kind: CONTRACT_KIND.voyage,
    side: CONTRACT_SIDE.movement,
    status: 'active',
    vesselId: 'v-1',
    loadPortId: 'ras_laffan',
    dischargePortId: 'rotterdam',
    originPolicy: fixedPolicy(['ras_laffan']),
    destinationPolicy: fixedPolicy(['rotterdam']),
    window: { fromMs: 0, toMs: 1_000 },
  };
  assert.equal(
    nominationEligibility({
      contract: voyage,
      cargo,
      role: 'movement',
      nominations: [],
      simTimeMs: 100,
    }).ok,
    true,
  );
  assert.equal(
    nominationEligibility({
      contract: voyage,
      cargo: { ...cargo, loadPort: 'sabine_pass' },
      role: 'movement',
      nominations: [],
      simTimeMs: 100,
    }).code,
    'origin-not-allowed',
  );
  assert.equal(
    nominationEligibility({
      contract: voyage,
      cargo: { ...cargo, destinationPort: 'barcelona' },
      role: 'movement',
      nominations: [],
      simTimeMs: 100,
    }).code,
    'destination-not-allowed',
  );
  assert.equal(
    nominationEligibility({
      contract: voyage,
      cargo: { ...cargo, vesselId: 'v-2' },
      role: 'movement',
      nominations: [],
      simTimeMs: 100,
    }).code,
    'voyage-vessel-mismatch',
  );
  const blocked = destinationBlockedByNomination({
    contractsById: new Map([[voyage.id, voyage]]),
    nominations: [
      {
        id: 'nom-1',
        cargoId: cargo.id,
        contractId: voyage.id,
        role: 'movement',
        state: 'active',
      },
    ],
    cargoId: cargo.id,
    destinationPortId: 'barcelona',
  });
  assert.equal(blocked.code, 'diversion-contract-locked');
});

test('volume capacity is derived, whole-cargo nominations fit it, and a role takes one live cargo', () => {
  const contract = {
    id: 'vol-1',
    kind: CONTRACT_KIND.volume,
    side: CONTRACT_SIDE.demand,
    status: 'active',
    quantityGJ: 200,
    tolerancePct: 10,
    originPolicy: flexiblePolicy(['ras_laffan', 'sabine_pass']),
    destinationPolicy: fixedPolicy(['rotterdam']),
    window: { fromMs: 0, toMs: 1_000 },
  };
  const cargo = {
    id: 'cargo-1',
    revision: 1,
    status: 'available',
    vesselId: 'v-1',
    loadPort: 'sabine_pass',
    destinationPort: 'rotterdam',
    energyGJ: 120,
  };
  const first = {
    id: 'nom-1',
    cargoId: cargo.id,
    contractId: contract.id,
    role: 'delivery',
    state: 'active',
    energyGJ: 120,
  };
  assert.ok(Math.abs(remainingContractEnergyGJ(contract, [first]) - 100) < 1e-9);
  assert.equal(
    nominationEligibility({
      contract,
      cargo: { ...cargo, id: 'cargo-2' },
      role: 'delivery',
      nominations: [first],
      simTimeMs: 100,
    }).code,
    'quantity-exceeded',
  );
  assert.equal(
    nominationEligibility({
      contract,
      cargo: { ...cargo, energyGJ: 90, id: 'cargo-3' },
      role: 'delivery',
      nominations: [first],
      simTimeMs: 100,
    }).ok,
    true,
  );
  assert.equal(
    nominationEligibility({
      contract,
      cargo,
      role: 'delivery',
      nominations: [first],
      simTimeMs: 100,
    }).code,
    'role-occupied',
  );
  assert.equal(
    nominationEligibility({
      contract,
      cargo: { ...cargo, id: 'cargo-4' },
      role: 'source',
      nominations: [first],
      simTimeMs: 100,
    }).code,
    'role-mismatch',
  );
});

test('one cargo can perform source, movement and delivery contracts at once', () => {
  const authority = makeAuthority();
  authority.emitSnapshot();
  assert.equal(accept(authority, 'instr-supply', 'offer-qatar-production').outcome, 'accepted');
  assert.equal(accept(authority, 'instr-sale', 'offer-europe-term-sale').outcome, 'accepted');
  assert.equal(accept(authority, 'instr-voyage', 'offer-qatar-rotterdam-voyage').outcome, 'accepted');
  let snapshot = authority.emitSnapshot();
  const cargo = snapshotCargo(snapshot, 'lng-levant-cargo-0');
  assert.equal(cargo.loadPort, 'ras_laffan');
  assert.equal(cargo.destinationPort, 'rotterdam');

  const supply = nominate(
    authority,
    'instr-nom-source',
    'ctr-offer-offer-qatar-production-v1',
    cargo.id,
    'source',
    cargo.revision,
  );
  const movement = nominate(
    authority,
    'instr-nom-movement',
    'ctr-offer-offer-qatar-rotterdam-voyage-v1',
    cargo.id,
    'movement',
    cargo.revision,
  );
  const delivery = nominate(
    authority,
    'instr-nom-delivery',
    'ctr-offer-offer-europe-term-sale-v1',
    cargo.id,
    'delivery',
    cargo.revision,
  );
  assert.equal(supply.outcome, 'accepted');
  assert.equal(movement.outcome, 'accepted');
  assert.equal(delivery.outcome, 'accepted');
  snapshot = authority.emitSnapshot();
  assert.deepEqual(
    snapshot.commercial.nominations.map((item) => item.role).sort(),
    ['delivery', 'movement', 'source'],
  );
  assert.equal(validateSnapshot(snapshot).ok, true);
  assert.deepEqual(commercialInvariants(snapshot), []);
});

test('a live route-locked nomination blocks an off-route diversion until it is released', () => {
  const authority = makeAuthority();
  authority.emitSnapshot();
  assert.equal(accept(authority, 'instr-voyage', 'offer-qatar-rotterdam-voyage').outcome, 'accepted');
  const snapshot = authority.emitSnapshot();
  const cargo = snapshotCargo(snapshot, 'lng-levant-cargo-0');
  assert.ok(cargo.optionality?.alternatives.some((item) => item.portId === 'barcelona'));
  assert.equal(
    nominate(
      authority,
      'instr-movement',
      'ctr-offer-offer-qatar-rotterdam-voyage-v1',
      cargo.id,
      'movement',
      cargo.revision,
    ).outcome,
    'accepted',
  );
  const blocked = authority.submitCommand({
    id: 'instr-divert-blocked',
    type: 'submitDiversion',
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    diversionId: `div-${cargo.id}`,
    destinationPortId: 'barcelona',
  });
  assert.equal(blocked.outcome, 'rejected');
  assert.equal(blocked.blockCode, 'diversion-contract-locked');
  assert.match(blocked.reason, /Route-locked voyage/);

  const nomination = authority.emitSnapshot().commercial.nominations.find(
    (item) => item.cargoId === cargo.id && item.role === 'movement',
  );
  const released = authority.submitCommand({
    id: 'instr-release',
    type: 'releaseNomination',
    nominationId: nomination.id,
  });
  assert.equal(released.outcome, 'accepted');
  const allowed = authority.submitCommand({
    id: 'instr-divert-allowed',
    type: 'submitDiversion',
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    diversionId: `div-${cargo.id}`,
    destinationPortId: 'barcelona',
  });
  assert.equal(allowed.outcome, 'accepted');
});

test('a nomination cannot use an origin or destination outside the contract clauses', () => {
  const authority = makeAuthority();
  authority.emitSnapshot();
  assert.equal(accept(authority, 'instr-sale', 'offer-europe-term-sale').outcome, 'accepted');
  const snapshot = authority.emitSnapshot();
  const wrongDestination = snapshotCargo(snapshot, 'lng-aurora-cargo-0');
  const rejected = nominate(
    authority,
    'instr-wrong-dest',
    'ctr-offer-offer-europe-term-sale-v1',
    wrongDestination.id,
    'delivery',
    wrongDestination.revision,
  );
  assert.equal(rejected.outcome, 'rejected');
  assert.equal(rejected.blockCode, 'destination-not-allowed');

  const right = snapshotCargo(snapshot, 'lng-levant-cargo-0');
  const accepted = nominate(
    authority,
    'instr-right',
    'ctr-offer-offer-europe-term-sale-v1',
    right.id,
    'delivery',
    right.revision,
  );
  assert.equal(accepted.outcome, 'accepted');

  assert.equal(
    accept(authority, 'instr-voyage', 'offer-qatar-rotterdam-voyage').outcome,
    'accepted',
  );
  const wrongVesselCargo = snapshotCargo(snapshot, 'lng-zubarah-cargo-0');
  const wrongVessel = nominate(
    authority,
    'instr-wrong-vessel',
    'ctr-offer-offer-qatar-rotterdam-voyage-v1',
    wrongVesselCargo.id,
    'movement',
    wrongVesselCargo.revision,
  );
  assert.equal(wrongVessel.outcome, 'rejected');
  assert.equal(
    ['origin-not-allowed', 'destination-not-planned', 'voyage-vessel-mismatch'].includes(
      wrongVessel.blockCode,
    ),
    true,
  );
});

test('confirming a spot sale creates the spot contract and delivery nomination atomically', () => {
  const authority = makeAuthority();
  authority.emitSnapshot();
  assert.equal(accept(authority, 'instr-supply', 'offer-qatar-production').outcome, 'accepted');
  const snapshot = authority.emitSnapshot();
  const cargo = snapshotCargo(snapshot, 'lng-aurora-cargo-0');
  assert.equal(
    nominate(
      authority,
      'instr-source',
      'ctr-offer-offer-qatar-production-v1',
      cargo.id,
      'source',
      cargo.revision,
    ).outcome,
    'accepted',
  );
  const bid = currentBid(authority.emitSnapshot(), cargo.id);
  assert.ok(bid);
  const sale = authority.submitCommand({
    id: 'instr-sale',
    type: 'submitCargoSale',
    cargoId: cargo.id,
    cargoRevision: bid.cargoRevision,
    bidId: bid.bidId,
    bidVersion: bid.version,
  });
  assert.equal(sale.outcome, 'accepted');
  authority.advanceTo(T0 + 360_000);
  const final = authority.emitSnapshot();
  const contract = final.commercial.contracts.find((item) => item.kind === 'spot');
  assert.ok(contract);
  assert.equal(contract.originPolicy.portIds[0], 'ras_laffan');
  const delivery = final.commercial.nominations.find(
    (item) => item.contractId === contract.id && item.role === 'delivery',
  );
  assert.ok(delivery);
  assert.equal(
    final.commercial.nominations.some(
      (item) => item.cargoId === cargo.id && item.role === 'source' && item.state === 'active',
    ),
    true,
  );
  assert.equal(delivery.source, 'spot-confirmation');
});

test('nomination is idempotent, capacity is released explicitly, and delivery is recognised once', () => {
  const authority = makeAuthority();
  authority.emitSnapshot();
  accept(authority, 'instr-supply', 'offer-qatar-production');
  const cargo = snapshotCargo(authority.emitSnapshot(), 'lng-aurora-cargo-0');
  const command = {
    id: 'instr-source',
    type: 'nominateCargoToContract',
    contractId: 'ctr-offer-offer-qatar-production-v1',
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    role: 'source',
  };
  assert.equal(authority.submitCommand(command).outcome, 'accepted');
  const duplicate = authority.submitCommand(command);
  assert.equal(duplicate.duplicate, true);
  assert.equal(
    authority.emitSnapshot().commercial.nominations.filter((item) => item.cargoId === cargo.id)
      .length,
    1,
  );
  const nomination = authority.emitSnapshot().commercial.nominations[0];
  assert.equal(
    authority.submitCommand({
      id: 'instr-release',
      type: 'releaseNomination',
      nominationId: nomination.id,
    }).outcome,
    'accepted',
  );
  const afterRelease = authority.emitSnapshot();
  assert.equal(
    afterRelease.commercial.nominations.find((item) => item.id === nomination.id).state,
    'released',
  );
  assert.equal(
    afterRelease.commercial.portfolio.result.positions.find(
      (position) => position.contractId === 'ctr-offer-offer-qatar-production-v1',
    ).nominatedEnergyGJ,
    0,
  );

  const again = makeAuthority();
  again.emitSnapshot();
  accept(again, 'instr-supply', 'offer-qatar-production');
  const cargo2 = snapshotCargo(again.emitSnapshot(), 'lng-aurora-cargo-0');
  nominate(
    again,
    'instr-source',
    'ctr-offer-offer-qatar-production-v1',
    cargo2.id,
    'source',
    cargo2.revision,
  );
  again.advanceTo(T0 + 5 * 86_400_000);
  const ended = again.emitSnapshot();
  const fulfilled = ended.commercial.nominations.find((item) => item.source === 'nomination');
  assert.equal(fulfilled.state, 'fulfilled');
  assert.equal(ended.commercial.deliveries.length, 1);
  assert.equal(
    ended.commercial.ledger.filter((entry) => entry.nominationId === fulfilled.id).length,
    1,
  );
  again.advanceTo(T0 + 5 * 86_400_000 + 60_000);
  assert.equal(
    again.emitSnapshot().commercial.ledger.filter((entry) => entry.nominationId === fulfilled.id)
      .length,
    1,
  );
});

test('scenario events apply at their simulation time and later tenders use the shifted price', () => {
  const quiet = makeAuthority('mild-winter');
  const squeezed = makeAuthority('winter-squeeze');
  quiet.emitSnapshot();
  squeezed.emitSnapshot();
  squeezed.advanceTo(T0 + 86_400_000);
  const snapshot = squeezed.emitSnapshot();
  assert.equal(
    snapshot.commercial.portfolio.campaign.events.some(
      (event) => event.id === 'evt-winter-squeeze',
    ),
    true,
  );
  assert.equal(snapshot.commercial.portfolio.campaign.priceFactorsByPort.tokyo, 1.3);
  const laterBids = snapshot.commercial.bids.filter(
    (bid) =>
      bid.issuedAtMs >= T0 + 86_400_000 &&
      snapshot.commercial.portfolio.campaign.priceFactorsByPort[bid.destinationPortId] > 1,
  );
  assert.ok(laterBids.length > 0);
  const later = laterBids[0];
  const baseBuyer = scenario.commercial.buyers.find((buyer) => buyer.id === later.buyerId);
  const factor =
    snapshot.commercial.portfolio.campaign.priceFactorsByPort[later.destinationPortId];
  assert.ok(later.issuedAtMs >= T0 + 86_400_000);
  assert.ok(factor > 1);
  assert.ok(later.priceUsdPerGj > baseBuyer.basePriceUsdPerGj);
});

test('position and coverage views withhold amounts and block actions while the feed is stale', () => {
  const authority = makeAuthority();
  authority.emitSnapshot();
  accept(authority, 'instr-supply', 'offer-qatar-production');
  const snapshot = authority.emitSnapshot();
  const live = { status: 'live' };
  const stale = { status: 'stale' };
  const liveView = positionView(snapshot, live);
  const staleView = positionView(snapshot, stale);
  assert.equal(liveView.volumeContracts[0].amountVisible, true);
  assert.equal(staleView.volumeContracts[0].priceUsdPerGj, null);
  assert.equal(staleView.strip.amountVisible, false);
  assert.equal(staleView.strip.contributionUsd, null);
  const openOffer = liveView.offerInbox[0];
  assert.ok(openOffer);
  assert.equal(openOffer.actionable, true);
  const staleOffer = staleView.offerInbox.find((offer) => offer.offerId === openOffer.offerId);
  assert.equal(staleOffer.actionable, false);
  assert.equal(staleOffer.blockCode, 'connection-not-live');
  assert.equal(staleOffer.priceUsdPerGj, null);

  const liveCoverage = contractCoverageView(snapshot, live, 'lng-levant-cargo-0');
  const staleCoverage = contractCoverageView(snapshot, stale, 'lng-levant-cargo-0');
  const liveSource = liveCoverage.roles.find((role) => role.role === 'source');
  const staleSource = staleCoverage.roles.find((role) => role.role === 'source');
  assert.equal(liveSource.candidates[0].actionable, true);
  assert.equal(staleSource.candidates[0].actionable, false);
  assert.equal(staleSource.candidates[0].blockCode, 'connection-not-live');
});
