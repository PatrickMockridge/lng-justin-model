/**
 * The trading-house book: counterparty offers, contracts of each kind,
 * cargo nominations, physical delivery settlement and the bounded contract
 * ledger. Everything here is deterministic authority state; the page only
 * reads the snapshot derived from it.
 */

import {
  CONTRACT_KIND,
  CONTRACT_SIDE,
  NOMINATION_ROLE,
  NOMINATION_STATE,
  POLICY_CHOOSER,
  coveredEnergyGJ,
  fixedPolicy,
  impairmentForNomination,
  isCountedNomination,
  isLiveNomination,
  liveNominationFor,
  maximumContractEnergyGJ,
  nominationsForContract,
  policyAllows,
  remainingContractEnergyGJ,
  roleForContract,
} from './contracts.js';

export const OFFER_STATUS = Object.freeze({
  pending: 'pending',
  open: 'open',
  accepted: 'accepted',
  withdrawn: 'withdrawn',
  expired: 'expired',
});

const CONSTRAINT_BLOCK_CODES = new Set([
  'origin-not-allowed',
  'destination-not-allowed',
  'destination-not-planned',
  'voyage-vessel-mismatch',
  'quantity-exceeded',
  'role-occupied',
  'delivery-reserved',
  'diversion-contract-locked',
]);

function clonePolicy(policy) {
  return {
    mode: policy.mode,
    portIds: [...policy.portIds],
    chooser: policy.chooser,
  };
}

function cloneWindow(window) {
  return { ...window };
}

function recordAudit(state, entry) {
  state.auditSeq += 1;
  state.audit.push({ seq: state.auditSeq, ...entry });
}

export function campaignTrack(state) {
  const campaign = state.config.campaign ?? {};
  const tracks = campaign.tracks ?? [];
  return tracks.find((track) => track.id === state.campaign.trackId) ?? tracks[0] ?? null;
}

export function campaignCheckpoints(state) {
  const track = campaignTrack(state);
  if (!track) return [];
  const start = state.scenarioData.startTimeMs;
  const offsets = track.checkpointsMs ?? state.config.campaign?.checkpointsMs ?? [];
  return [...offsets]
    .map((offset) => start + offset)
    .sort((a, b) => a - b);
}

export function campaignHorizonMs(state) {
  const track = campaignTrack(state);
  if (!track) return null;
  return state.scenarioData.startTimeMs + (track.horizonMs ?? 0);
}

export function normaliseOffer(offer, startTimeMs) {
  return {
    id: offer.id,
    offerId: offer.offerId ?? offer.id,
    version: offer.version ?? 1,
    title: offer.title,
    kind: offer.kind,
    side: offer.side,
    counterpartyId: offer.counterpartyId,
    counterpartyName: offer.counterpartyName,
    quantityGJ: offer.quantityGJ ?? null,
    tolerancePct: offer.tolerancePct ?? 0,
    quantityBasis: offer.quantityBasis ?? null,
    priceUsdPerGj: offer.priceUsdPerGj ?? null,
    chargeUsd: offer.chargeUsd ?? null,
    currency: offer.currency ?? 'USD',
    priceUnit: offer.priceUnit ?? (offer.chargeUsd != null ? 'USD per voyage' : 'USD/GJ'),
    priceBasis: offer.priceBasis ?? '',
    originPolicy: clonePolicy(offer.originPolicy),
    destinationPolicy: clonePolicy(offer.destinationPolicy),
    vesselId: offer.vesselId ?? null,
    vesselName: offer.vesselName ?? null,
    loadPortId: offer.loadPortId ?? null,
    dischargePortId: offer.dischargePortId ?? null,
    publishedAtMs: startTimeMs + (offer.publishedOffsetMs ?? 0),
    expiresAtMs: startTimeMs + (offer.expiresOffsetMs ?? 0),
    window: {
      fromMs: startTimeMs + (offer.windowFromOffsetMs ?? 0),
      toMs: startTimeMs + (offer.windowToOffsetMs ?? 0),
    },
    conditions: [...(offer.conditions ?? [])],
    acceptedAtMs: null,
    contractId: null,
    withdrawnAtMs: null,
    withdrawalReason: null,
  };
}

export function initPortfolio(state, { trackId = null } = {}) {
  const startTimeMs = state.scenarioData.startTimeMs;
  const config = state.config;
  const tracks = config.campaign?.tracks ?? [];
  const selectedTrack =
    tracks.find((track) => track.id === trackId) ?? tracks[0] ?? null;
  state.offers = (config.offers ?? []).map((offer) => normaliseOffer(offer, startTimeMs));
  state.nominations = [];
  state.nominationSeq = 0;
  state.deliveries = [];
  state.ledger = [];
  state.campaign = {
    trackId: selectedTrack?.id ?? null,
    appliedEventIds: [],
    priceFactorsByPort: {},
    terminalOutages: {},
    eventLog: [],
  };
  state.offersByKey = new Map();
  for (const offer of state.offers) {
    state.offersByKey.set(`${offer.offerId}@${offer.version}`, offer);
  }
}

export function deriveOfferStatus(offer, simTimeMs) {
  if (!offer) return 'missing';
  if (offer.acceptedAtMs != null) return OFFER_STATUS.accepted;
  if (offer.withdrawnAtMs != null && simTimeMs >= offer.withdrawnAtMs) {
    return OFFER_STATUS.withdrawn;
  }
  if (simTimeMs >= offer.expiresAtMs) return OFFER_STATUS.expired;
  if (simTimeMs < offer.publishedAtMs) return OFFER_STATUS.pending;
  return OFFER_STATUS.open;
}

export function applyCampaignEvents(state, simTimeMs) {
  const track = campaignTrack(state);
  if (!track) return;
  const start = state.scenarioData.startTimeMs;
  for (const event of track.events ?? []) {
    if (state.campaign.appliedEventIds.includes(event.id)) continue;
    const eventAtMs = start + event.atOffsetMs;
    if (simTimeMs < eventAtMs) continue;
    state.campaign.appliedEventIds.push(event.id);
    if (event.type === 'market-shift') {
      for (const [portId, factor] of Object.entries(event.portPriceFactors ?? {})) {
        state.campaign.priceFactorsByPort[portId] =
          (state.campaign.priceFactorsByPort[portId] ?? 1) * factor;
      }
    } else if (event.type === 'terminal-outage') {
      state.campaign.terminalOutages[event.portId] = {
        reason: event.reason ?? 'Simulated terminal outage',
        eventId: event.id,
      };
    }
    state.campaign.eventLog.push({
      id: event.id,
      atMs: eventAtMs,
      type: event.type,
      label: event.label,
      portId: event.portId ?? null,
      portPriceFactors: event.portPriceFactors ? { ...event.portPriceFactors } : null,
    });
    recordAudit(state, {
      atMs: eventAtMs,
      type: 'scenario-event',
      eventId: event.id,
      eventType: event.type,
      label: event.label,
    });
  }
}

export function marketPriceFactor(state, portId) {
  return state.campaign?.priceFactorsByPort?.[portId] ?? 1;
}

export function terminalOutcomeFor(state, destinationPortId) {
  const outage = state.campaign?.terminalOutages?.[destinationPortId];
  if (outage) return { outcome: 'refused', reason: outage.reason };
  const acceptance = state.config.diversionTerms;
  return (
    acceptance.operationalAcceptance?.[destinationPortId] ??
    acceptance.defaultOutcome ??
    { outcome: 'accepted' }
  );
}

export function offerLimitValueUsd(offer) {
  if (offer.kind === CONTRACT_KIND.volume && offer.side === CONTRACT_SIDE.demand) {
    return Math.max(0, offer.quantityGJ * (1 + (offer.tolerancePct ?? 0) / 100)) * offer.priceUsdPerGj;
  }
  return 0;
}

export function acceptOffer(state, offer, instructionId, now) {
  const id = `ctr-offer-${offer.offerId}-v${offer.version}`;
  const contract = {
    id,
    agreementId: null,
    instructionId,
    offerId: offer.offerId,
    offerVersion: offer.version,
    source: 'offer',
    kind: offer.kind,
    side: offer.side,
    title: offer.title,
    counterpartyId: offer.counterpartyId,
    counterpartyName: offer.counterpartyName,
    signedAtMs: now,
    window: cloneWindow(offer.window),
    originPolicy: clonePolicy(offer.originPolicy),
    destinationPolicy: clonePolicy(offer.destinationPolicy),
    quantityGJ: offer.quantityGJ,
    tolerancePct: offer.tolerancePct,
    quantityBasis: offer.quantityBasis,
    priceUsdPerGj: offer.priceUsdPerGj,
    chargeUsd: offer.chargeUsd,
    currency: offer.currency,
    priceUnit: offer.priceUnit,
    priceBasis: offer.priceBasis,
    vesselId: offer.vesselId,
    vesselName: offer.vesselName,
    loadPortId: offer.loadPortId,
    dischargePortId: offer.dischargePortId,
    conditions: [...offer.conditions],
    termsTemplateId: offer.offerId,
    termsTemplateVersion: offer.version,
    status: 'active',
    signedByInstructionId: instructionId,
    obligations: {
      kindStatement:
        offer.kind === CONTRACT_KIND.volume
          ? 'Cover the named energy with whole-cargo nominations inside the origin and destination clauses.'
          : 'Perform the named vessel and route; the cargo must load and discharge at the named ports.',
    },
    confirmedAtMs: now,
  };
  state.contracts.push(contract);
  offer.acceptedAtMs = now;
  offer.contractId = id;
  recordAudit(state, {
    atMs: now,
    type: 'offer-accepted',
    offerId: offer.offerId,
    offerVersion: offer.version,
    contractId: id,
    kind: offer.kind,
    side: offer.side,
  });
  recordAudit(state, {
    atMs: now,
    type: 'contract-signed',
    contractId: id,
    kind: offer.kind,
    side: offer.side,
    instructionId,
  });
  return contract;
}

export function contractsByIdMap(state) {
  return new Map(state.contracts.map((contract) => [contract.id, contract]));
}

export function createNomination(state, { contract, cargo, now, source = 'nomination' }) {
  const role = roleForContract(contract);
  state.nominationSeq += 1;
  const nomination = {
    id: `nom-${state.nominationSeq}`,
    contractId: contract.id,
    contractVersion: contract.version ?? contract.offerVersion ?? 1,
    contractKind: contract.kind,
    contractSide: contract.side,
    role,
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    vesselId: cargo.vesselId,
    originPortId: cargo.loadPort,
    destinationPortId: cargo.destinationPort,
    energyGJ: contract.kind === CONTRACT_KIND.voyage ? null : cargo.energyGJ,
    state: NOMINATION_STATE.active,
    source,
    nominatedAtMs: now,
    impairedAtMs: null,
    impairReason: null,
    fulfilledAtMs: null,
    releasedAtMs: null,
    releasedReason: null,
    deliveredEnergyGJ: null,
  };
  state.nominations.push(nomination);
  recordAudit(state, {
    atMs: now,
    type: 'cargo-nominated',
    nominationId: nomination.id,
    contractId: contract.id,
    cargoId: cargo.id,
    role,
    originPortId: nomination.originPortId,
    destinationPortId: nomination.destinationPortId,
    energyGJ: nomination.energyGJ,
    source,
  });
  return nomination;
}

export function createSpotContractAndNomination(state, agreement, cargo, now) {
  const originPolicy = fixedPolicy([cargo?.loadPort ?? agreement.loadPortId ?? 'unknown']);
  const destinationPolicy = fixedPolicy([agreement.destinationPortId]);
  const contract = {
    id: `ctr-${agreement.instructionId}`,
    agreementId: agreement.id,
    instructionId: agreement.instructionId,
    source: 'spot-sale',
    kind: CONTRACT_KIND.spot,
    side: CONTRACT_SIDE.demand,
    title: `Spot cargo sale to ${agreement.buyerName}`,
    counterpartyId: agreement.buyerId,
    counterpartyName: agreement.buyerName,
    buyerId: agreement.buyerId,
    buyerName: agreement.buyerName,
    cargoId: agreement.cargoId,
    cargoRevision: agreement.cargoRevision,
    destinationPortId: agreement.destinationPortId,
    loadPortId: cargo?.loadPort ?? agreement.loadPortId ?? 'unknown',
    originPolicy,
    destinationPolicy,
    energyGJ: agreement.energyGJ,
    priceUsdPerGj: agreement.priceUsdPerGj,
    currency: agreement.currency,
    priceUnit: agreement.priceUnit,
    priceBasis: agreement.priceBasis,
    quantityBasis: agreement.quantityBasis,
    totalContractValueUsd: agreement.totalContractValueUsd,
    deliveryTerms: agreement.deliveryTerms,
    conditions: [...agreement.conditions],
    termsTemplateId: agreement.termsTemplateId,
    termsTemplateVersion: agreement.termsTemplateVersion,
    confirmedAtMs: agreement.confirmedAtMs ?? now,
    signedAtMs: agreement.confirmedAtMs ?? now,
    window: {
      fromMs: agreement.agreedAtMs,
      toMs: agreement.confirmedAtMs ?? now,
    },
    status: 'active',
    obligations: {
      deliverWholeCargoTo: agreement.destinationPortId,
      quantityBasis: agreement.quantityBasis,
      deliveryWindow: state.template.deliveryWindow,
      titleTransfer: state.template.titleTransfer,
      documentaryConfirmation: 'Recorded when the contract was confirmed',
    },
  };
  state.contracts.push(contract);
  const nomination = createNomination(state, {
    contract,
    cargo: cargo ?? {
      id: agreement.cargoId,
      revision: agreement.cargoRevision,
      vesselId: null,
      loadPort: agreement.loadPortId ?? 'unknown',
      destinationPort: agreement.destinationPortId,
      energyGJ: agreement.energyGJ,
    },
    now,
    source: 'spot-confirmation',
  });
  return { contract, nomination };
}

export function releaseNomination(state, nomination, now, reason = null) {
  nomination.state = NOMINATION_STATE.released;
  nomination.releasedAtMs = now;
  nomination.releasedReason = reason;
  recordAudit(state, {
    atMs: now,
    type: 'nomination-released',
    nominationId: nomination.id,
    contractId: nomination.contractId,
    cargoId: nomination.cargoId,
    role: nomination.role,
    reason,
  });
}

function ledgerCategory(nomination) {
  if (nomination.role === NOMINATION_ROLE.source) return 'term-supply';
  if (nomination.role === NOMINATION_ROLE.movement) return 'voyage-fixture';
  return nomination.contractKind === CONTRACT_KIND.spot ? 'spot-sale' : 'term-sale';
}

export function postLedgerForNomination(state, nomination, contract, delivery) {
  const id = `ledger-${nomination.id}`;
  if (state.ledger.some((entry) => entry.id === id)) return null;
  let amountUsd = 0;
  let direction = 'credit';
  if (nomination.role === NOMINATION_ROLE.movement) {
    amountUsd = contract.chargeUsd ?? 0;
    direction = 'debit';
  } else if (nomination.role === NOMINATION_ROLE.source) {
    amountUsd = (contract.priceUsdPerGj ?? 0) * delivery.energyGJ;
    direction = 'debit';
  } else if (contract.kind === CONTRACT_KIND.spot) {
    amountUsd = contract.totalContractValueUsd ?? 0;
    direction = 'credit';
  } else {
    amountUsd = (contract.priceUsdPerGj ?? 0) * delivery.energyGJ;
    direction = 'credit';
  }
  const entry = {
    id,
    atMs: delivery.deliveredAtMs,
    contractId: contract.id,
    nominationId: nomination.id,
    cargoId: delivery.cargoId,
    category: ledgerCategory(nomination),
    kind: contract.kind,
    side: contract.side,
    direction,
    amountUsd: Math.round(amountUsd),
    signedUsd: Math.round(direction === 'credit' ? amountUsd : -amountUsd),
    energyGJ: nomination.role === NOMINATION_ROLE.movement ? null : delivery.energyGJ,
  };
  state.ledger.push(entry);
  recordAudit(state, {
    atMs: delivery.deliveredAtMs,
    type: 'ledger-recognised',
    ledgerEntryId: id,
    contractId: contract.id,
    nominationId: nomination.id,
    category: entry.category,
    signedUsd: entry.signedUsd,
  });
  return entry;
}

export function postDiversionLedger(state, request, contractId = null) {
  const id = `ledger-diversion-${request.id}`;
  if (state.ledger.some((entry) => entry.id === id)) return null;
  const entry = {
    id,
    atMs: request.effectiveAtMs,
    contractId,
    nominationId: null,
    cargoId: request.cargoId,
    category: 'diversion',
    kind: null,
    side: null,
    direction: 'debit',
    amountUsd: Math.round(request.chargeUsd ?? 0),
    signedUsd: -Math.round(request.chargeUsd ?? 0),
    energyGJ: null,
  };
  state.ledger.push(entry);
  recordAudit(state, {
    atMs: request.effectiveAtMs,
    type: 'ledger-recognised',
    ledgerEntryId: id,
    cargoId: request.cargoId,
    category: entry.category,
    signedUsd: entry.signedUsd,
  });
  return entry;
}

export function reconcileNominations(state, engineSnapshot, simTimeMs) {
  const contracts = contractsByIdMap(state);
  for (const nomination of state.nominations) {
    if (!isLiveNomination(nomination)) continue;
    const contract = contracts.get(nomination.contractId);
    const cargo = engineSnapshot.cargos?.[nomination.cargoId];
    if (!cargo) {
      const tracked = state.trackedCargos.get(nomination.cargoId);
      if (!tracked) {
        continue;
      }
      const deliveredEnergyGJ =
        tracked.lastEnergyGJ ?? nomination.energyGJ ?? 0;
      const delivery = {
        id: `del-${nomination.cargoId}`,
        cargoId: nomination.cargoId,
        cargoRevision: tracked.lastRevision ?? nomination.cargoRevision,
        destinationPortId: tracked.lastDestinationPort ?? nomination.destinationPortId,
        energyGJ: deliveredEnergyGJ,
        deliveredAtMs: simTimeMs,
        contractIds: [...new Set(state.nominations
          .filter((candidate) => candidate.cargoId === nomination.cargoId && isLiveNomination(candidate))
          .map((candidate) => candidate.contractId))],
      };
      if (!state.deliveries.some((existing) => existing.cargoId === delivery.cargoId)) {
        state.deliveries.push(delivery);
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'cargo-delivered',
          cargoId: delivery.cargoId,
          destinationPortId: delivery.destinationPortId,
          energyGJ: delivery.energyGJ,
        });
      }
      nomination.state = NOMINATION_STATE.fulfilled;
      nomination.fulfilledAtMs = simTimeMs;
      nomination.deliveredEnergyGJ = deliveredEnergyGJ;
      nomination.impairReason = null;
      recordAudit(state, {
        atMs: simTimeMs,
        type: 'nomination-fulfilled',
        nominationId: nomination.id,
        contractId: nomination.contractId,
        cargoId: nomination.cargoId,
        role: nomination.role,
      });
      if (contract) postLedgerForNomination(state, nomination, contract, delivery);
      continue;
    }
    const impairment = impairmentForNomination(nomination, contract, cargo);
    if (impairment) {
      if (nomination.state !== NOMINATION_STATE.impaired) {
        nomination.state = NOMINATION_STATE.impaired;
        nomination.impairedAtMs = simTimeMs;
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'nomination-impaired',
          nominationId: nomination.id,
          contractId: nomination.contractId,
          cargoId: nomination.cargoId,
          reason: impairment,
        });
      }
      nomination.impairReason = impairment;
    } else if (nomination.state === NOMINATION_STATE.impaired) {
      nomination.state = NOMINATION_STATE.active;
      nomination.impairedAtMs = null;
      nomination.impairReason = null;
      recordAudit(state, {
        atMs: simTimeMs,
        type: 'nomination-restored',
        nominationId: nomination.id,
        contractId: nomination.contractId,
        cargoId: nomination.cargoId,
      });
    }
  }
}

export function deliveryReservedForCargo(state, cargoId) {
  if (liveNominationFor(state.nominations, cargoId, NOMINATION_ROLE.delivery)) return true;
  if (state.reservations.some((reservation) => reservation.cargoId === cargoId)) return true;
  const commitment = state.commitments.get(cargoId);
  return Boolean(commitment && commitment.state !== 'uncommitted');
}

export function positionForContract(contract, nominations) {
  const role = roleForContract(contract);
  const contractNoms = nominationsForContract(nominations, contract.id);
  const counted = contractNoms.filter(
    (nomination) => nomination.role === role && isCountedNomination(nomination),
  );
  const live = contractNoms.filter(
    (nomination) => nomination.role === role && isLiveNomination(nomination),
  );
  const fulfilled = contractNoms.filter(
    (nomination) =>
      nomination.role === role && nomination.state === NOMINATION_STATE.fulfilled,
  );
  const released = contractNoms.filter(
    (nomination) =>
      nomination.role === role && nomination.state === NOMINATION_STATE.released,
  );
  const covered = coveredEnergyGJ(contract, nominations);
  const fulfilledEnergy = fulfilled.reduce(
    (sum, nomination) => sum + (nomination.deliveredEnergyGJ ?? nomination.energyGJ ?? 0),
    0,
  );
  const target =
    contract.kind === CONTRACT_KIND.volume
      ? contract.quantityGJ
      : contract.kind === CONTRACT_KIND.spot
        ? contract.energyGJ
        : null;
  const maxEnergy =
    contract.kind === CONTRACT_KIND.volume
      ? maximumContractEnergyGJ(contract)
      : contract.kind === CONTRACT_KIND.spot
        ? contract.energyGJ
        : null;
  return {
    contractId: contract.id,
    kind: contract.kind,
    side: contract.side,
    role,
    title: contract.title,
    targetEnergyGJ: target,
    maximumEnergyGJ: maxEnergy,
    coveredEnergyGJ: contract.kind === CONTRACT_KIND.volume ? covered : null,
    remainingEnergyGJ:
      contract.kind === CONTRACT_KIND.volume
        ? remainingContractEnergyGJ(contract, nominations)
        : null,
    fulfilledEnergyGJ:
      contract.kind === CONTRACT_KIND.volume ? fulfilledEnergy : null,
    nominatedCargoes: counted.length,
    liveCargoes: live.length,
    fulfilledCargoes: fulfilled.length,
    releasedCargoes: released.length,
    impairedCargoes: contractNoms.filter(
      (nomination) => nomination.state === NOMINATION_STATE.impaired,
    ).length,
    nominatedEnergyGJ: counted.reduce(
      (sum, nomination) => sum + (nomination.energyGJ ?? nomination.deliveredEnergyGJ ?? 0),
      0,
    ),
  };
}

export function portfolioResult(state, engineSnapshot, simTimeMs) {
  const positions = state.contracts.map((contract) =>
    positionForContract(contract, state.nominations),
  );
  const flexibility = [];
  for (const nomination of state.nominations) {
    if (nomination.state === NOMINATION_STATE.released) continue;
    const contract = state.contracts.find((candidate) => candidate.id === nomination.contractId);
    if (!contract) continue;
    if (
      contract.originPolicy.mode === 'flexible' &&
      contract.originPolicy.portIds.length > 1 &&
      policyAllows(contract.originPolicy, nomination.originPortId)
    ) {
      flexibility.push({
        nominationId: nomination.id,
        contractId: contract.id,
        dimension: 'origin',
        chosenPortId: nomination.originPortId,
        allowedPortIds: [...contract.originPolicy.portIds],
        chooser: contract.originPolicy.chooser,
      });
    }
    if (
      contract.destinationPolicy.mode === 'flexible' &&
      contract.destinationPolicy.portIds.length > 1 &&
      policyAllows(contract.destinationPolicy, nomination.destinationPortId)
    ) {
      flexibility.push({
        nominationId: nomination.id,
        contractId: contract.id,
        dimension: 'destination',
        chosenPortId: nomination.destinationPortId,
        allowedPortIds: [...contract.destinationPolicy.portIds],
        chooser: contract.destinationPolicy.chooser,
      });
    }
  }
  const usedByPolicyKey = new Map();
  for (const item of flexibility) {
    const key = `${item.contractId}:${item.dimension}`;
    if (!usedByPolicyKey.has(key)) usedByPolicyKey.set(key, new Set());
    usedByPolicyKey.get(key).add(item.chosenPortId);
  }
  const openFlexibility = [];
  for (const contract of state.contracts) {
    for (const [dimension, policy] of [
      ['origin', contract.originPolicy],
      ['destination', contract.destinationPolicy],
    ]) {
      if (policy.mode !== 'flexible' || policy.portIds.length < 2) continue;
      const used = usedByPolicyKey.get(`${contract.id}:${dimension}`) ?? new Set();
      const openPortIds = policy.portIds.filter((portId) => !used.has(portId));
      if (openPortIds.length) {
        openFlexibility.push({
          contractId: contract.id,
          dimension,
          chooser: policy.chooser,
          unusedPortIds: openPortIds,
          allowedPortIds: [...policy.portIds],
        });
      }
    }
  }
  const constraintCounts = {};
  for (const instruction of state.instructions) {
    if (
      instruction.status === 'rejected' &&
      CONSTRAINT_BLOCK_CODES.has(instruction.blockCode)
    ) {
      constraintCounts[instruction.blockCode] =
        (constraintCounts[instruction.blockCode] ?? 0) + 1;
    }
  }
  const ledgerByCategory = {};
  let contributionUsd = 0;
  for (const entry of state.ledger) {
    contributionUsd += entry.signedUsd;
    const slot = ledgerByCategory[entry.category] ?? { amountUsd: 0, count: 0, signedUsd: 0 };
    slot.amountUsd += entry.amountUsd;
    slot.signedUsd += entry.signedUsd;
    slot.count += 1;
    ledgerByCategory[entry.category] = slot;
  }
  const breaches = {
    releasedCargoes: state.nominations.filter(
      (nomination) => nomination.state === NOMINATION_STATE.released,
    ).length,
    impairedCargoes: state.nominations.filter(
      (nomination) => nomination.state === NOMINATION_STATE.impaired,
    ).length,
    uncoveredEnergyGJ: positions.reduce(
      (sum, position) =>
        sum +
        (position.kind === CONTRACT_KIND.volume && position.fulfilledEnergyGJ != null
          ? Math.max(0, position.targetEnergyGJ - position.fulfilledEnergyGJ)
          : 0),
      0,
    ),
  };
  return {
    computedAtMs: simTimeMs,
    horizonMs: campaignHorizonMs(state),
    positions,
    flexibility,
    openFlexibility,
    constraintCounts,
    ledger: {
      entries: state.ledger.map((entry) => ({ ...entry })),
      byCategory: ledgerByCategory,
      contributionUsd: Math.round(contributionUsd),
    },
    breaches,
    offers: {
      open: state.offers.filter(
        (offer) => deriveOfferStatus(offer, simTimeMs) === OFFER_STATUS.open,
      ).length,
    },
  };
}

export function campaignSnapshot(state, simTimeMs) {
  const track = campaignTrack(state);
  const checkpoints = campaignCheckpoints(state);
  const currentCheckpointMs =
    [...checkpoints].reverse().find((time) => time <= simTimeMs) ?? null;
  const nextCheckpointMs = checkpoints.find((time) => time > simTimeMs) ?? null;
  return {
    trackId: state.campaign.trackId,
    trackLabel: track?.label ?? 'Unscoped simulation',
    trackDescription: track?.description ?? '',
    tracks: (state.config.campaign?.tracks ?? []).map((candidate) => ({
      id: candidate.id,
      label: candidate.label,
      description: candidate.description ?? '',
      horizonMs: state.scenarioData.startTimeMs + (candidate.horizonMs ?? 0),
    })),
    horizonMs: campaignHorizonMs(state),
    checkpoints,
    currentCheckpointMs,
    nextCheckpointMs,
    atCheckpoint:
      currentCheckpointMs != null && Math.abs(simTimeMs - currentCheckpointMs) < 1_000,
    events: state.campaign.eventLog.map((event) => ({ ...event })),
    priceFactorsByPort: { ...state.campaign.priceFactorsByPort },
    terminalOutages: Object.fromEntries(
      Object.entries(state.campaign.terminalOutages).map(([portId, outage]) => [
        portId,
        { ...outage },
      ]),
    ),
  };
}

export function portfolioSnapshot(state, engineSnapshot, simTimeMs) {
  const offers = state.offers.map((offer) => ({
    ...offer,
    originPolicy: clonePolicy(offer.originPolicy),
    destinationPolicy: clonePolicy(offer.destinationPolicy),
    window: cloneWindow(offer.window),
    conditions: [...offer.conditions],
    status: deriveOfferStatus(offer, simTimeMs),
  }));
  const contracts = state.contracts.map((contract) => ({
    ...contract,
    originPolicy: clonePolicy(contract.originPolicy),
    destinationPolicy: clonePolicy(contract.destinationPolicy),
    window: contract.window ? cloneWindow(contract.window) : null,
    conditions: [...(contract.conditions ?? [])],
    obligations: { ...(contract.obligations ?? {}) },
  }));
  return {
    offers,
    contracts,
    nominations: state.nominations.map((nomination) => ({ ...nomination })),
    deliveries: state.deliveries.map((delivery) => ({
      ...delivery,
      contractIds: [...delivery.contractIds],
    })),
    ledger: state.ledger.map((entry) => ({ ...entry })),
    campaign: campaignSnapshot(state, simTimeMs),
    result: portfolioResult(state, engineSnapshot, simTimeMs),
  };
}

export function policySummary(policy) {
  if (!policy) return 'Not stated';
  if (policy.mode === 'fixed') return `Fixed: ${policy.portIds.join(', ')}`;
  const chooser =
    policy.chooser === POLICY_CHOOSER.house
      ? 'house chooses'
      : policy.chooser === POLICY_CHOOSER.counterparty
        ? 'counterparty chooses'
        : 'no chooser';
  return `Flexible: ${policy.portIds.join(', ')} (${chooser})`;
}
