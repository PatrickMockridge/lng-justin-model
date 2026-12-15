/**
 * Pure builders for the commercial workspace.
 *
 * Everything here reads an accepted snapshot and optional local command
 * bookkeeping. It never mutates a snapshot, never derives a price or route and
 * never calls the valuation model. Amounts are exposed only when the
 * authority says the instrument is current, the cargo is eligible and the
 * connection is live; otherwise the view returns an explicit reason.
 */

import { CONNECTION } from '../feed/contract.js';
import {
  destinationBlockedByNomination,
  isLiveNomination,
  liveNominationFor,
} from '../sim/contracts.js';

const BID_VALIDITY_LABELS = {
  current: 'Current',
  pending: 'Pending',
  revised: 'Superseded',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
};

const INSTRUCTION_STATUS_LABELS = {
  sending: 'Sending',
  received: 'Received by authority',
  processing: 'Processing',
  rejected: 'Rejected',
  completed: 'Completed',
};

const DIVERSION_STATE_LABELS = {
  requested: 'Requested',
  awaiting_acceptance: 'Awaiting operational acceptance',
  effective: 'Effective',
  refused: 'Refused',
};

const COMMITMENT_LABELS = {
  uncommitted: 'Uncommitted',
  reserved: 'Reserved',
  committed: 'Committed',
};

export const BLOCK_LABELS = {
  'connection-not-live': 'Feed not live',
  'bid-expired': 'Expired',
  'bid-superseded': 'Superseded',
  'bid-withdrawn': 'Withdrawn',
  'bid-pending': 'Pending',
  'cargo-missing': 'Cargo unavailable',
  'cargo-locked': 'Cargo locked',
  'cargo-revision-changed': 'Cargo revision changed',
  'destination-changed': 'Destination changed',
  'cargo-reserved': 'Cargo reserved',
  'cargo-committed': 'Cargo committed',
  'delivery-nominated': 'Delivery already nominated',
  'sale-contract-destination-locked': 'Blocked by a live contract',
  'diversion-pending': 'Diversion pending',
  'diversion-effective': 'Diversion effective',
  'diversion-window-closed': 'Diversion window closed',
  'destination-not-eligible': 'Destination not eligible',
  'diversion-contract-locked': 'Blocked by a live contract',
  'risk-limit': 'Risk limit',
};

function portName(snapshot, portId) {
  return snapshot.ports?.[portId]?.name ?? portId ?? 'Unknown port';
}

function isLive(connection) {
  return connection?.status === CONNECTION.live;
}

export function bidValidityState(bid, simTimeMs) {
  if (bid.supersededAtMs != null && simTimeMs >= bid.supersededAtMs) return 'revised';
  if (bid.withdrawnAtMs != null && simTimeMs >= bid.withdrawnAtMs) return 'withdrawn';
  if (simTimeMs >= bid.expiresAtMs) return 'expired';
  if (simTimeMs < bid.issuedAtMs) return 'pending';
  return 'current';
}

function cargoIneligibility(snapshot, bid) {
  const cargo = snapshot.cargos?.[bid.cargoId];
  if (!cargo) return { code: 'cargo-missing', detail: 'The cargo is not in the accepted snapshot.' };
  if (cargo.revision !== bid.cargoRevision) {
    return {
      code: 'cargo-revision-changed',
      detail: `The bid names cargo revision ${bid.cargoRevision}; the snapshot carries revision ${cargo.revision}.`,
    };
  }
  if (cargo.status !== 'available') {
    return { code: 'cargo-locked', detail: 'Cargo is locked to its planned discharge.' };
  }
  if (cargo.destinationPort !== bid.destinationPortId) {
    return {
      code: 'destination-changed',
      detail: 'The cargo destination has changed since the bid was issued.',
    };
  }
  const commitment = snapshot.commercial?.commitments?.[bid.cargoId];
  if (commitment?.state === 'reserved') {
    return { code: 'cargo-reserved', detail: 'Cargo already has a sale instruction in progress.' };
  }
  if (commitment?.state === 'committed') {
    return { code: 'cargo-committed', detail: 'Cargo is already committed under an agreement.' };
  }
  if (
    liveNominationFor(
      snapshot.commercial?.nominations ?? [],
      bid.cargoId,
      'delivery',
    )
  ) {
    return {
      code: 'delivery-nominated',
      detail: 'Cargo delivery is already nominated to another contract.',
    };
  }
  const contractDestinationBlock = destinationBlockedByNomination({
    contractsById: new Map(
      (snapshot.commercial?.contracts ?? []).map((contract) => [contract.id, contract]),
    ),
    nominations: snapshot.commercial?.nominations ?? [],
    cargoId: bid.cargoId,
    destinationPortId: bid.destinationPortId,
  });
  if (contractDestinationBlock) {
    return {
      code: 'sale-contract-destination-locked',
      detail: contractDestinationBlock.reason,
    };
  }
  const activeRequest = (snapshot.commercial?.diversionRequests ?? []).find(
    (request) =>
      request.cargoId === bid.cargoId &&
      (request.state === 'requested' ||
        request.state === 'awaiting_acceptance' ||
        request.state === 'effective'),
  );
  if (activeRequest) {
    if (activeRequest.state === 'effective') {
      return {
        code: 'diversion-effective',
        detail: 'An effective diversion has changed the cargo destination.',
      };
    }
    return {
      code: 'diversion-pending',
      detail: 'A diversion request is already in progress for this cargo.',
    };
  }
  return null;
}

function validityBlock(bid, validity) {
  if (validity === 'current') return null;
  if (validity === 'expired') {
    return { code: 'bid-expired', detail: 'The bid version has expired by simulation time.' };
  }
  if (validity === 'revised') {
    return {
      code: 'bid-superseded',
      detail: `Superseded by revision ${bid.supersededByVersion ?? 'later'}.`,
    };
  }
  if (validity === 'withdrawn') {
    return {
      code: 'bid-withdrawn',
      detail: bid.withdrawalReason ?? 'The buyer withdrew this bid.',
    };
  }
  return { code: 'bid-pending', detail: 'The bid version is not yet valid at this simulation time.' };
}

export function bidView(snapshot, connection, bid) {
  const simTimeMs = snapshot.simTimeMs;
  const live = isLive(connection);
  const validity = bidValidityState(bid, simTimeMs);
  const cargoIssue = cargoIneligibility(snapshot, bid);
  const validityIssue = validityBlock(bid, validity);
  let blockCode = validityIssue?.code ?? cargoIssue?.code ?? null;
  let blockDetail = validityIssue?.detail ?? cargoIssue?.detail ?? null;
  if (!blockCode && !live) {
    blockCode = 'connection-not-live';
    blockDetail =
      'The feed is not live. The bid is not treated as expired; amounts are withheld until the connection returns.';
  }
  const actionable = live && validity === 'current' && !cargoIssue;
  const amountVisible = actionable;
  const remainingMs = Math.max(0, bid.expiresAtMs - simTimeMs);
  let statusLabel = BID_VALIDITY_LABELS[validity] ?? validity;
  if (validity === 'current' && cargoIssue) statusLabel = BLOCK_LABELS[cargoIssue.code] ?? cargoIssue.code;
  if (validity === 'current' && !cargoIssue && !live) statusLabel = 'Current · feed not live';
  return {
    id: bid.id,
    bidId: bid.bidId,
    version: bid.version,
    cargoId: bid.cargoId,
    cargoRevision: bid.cargoRevision,
    buyerId: bid.buyerId,
    buyerName: bid.buyerName,
    destinationPortId: bid.destinationPortId,
    destinationPortName: portName(snapshot, bid.destinationPortId),
    currency: bid.currency,
    priceUnit: bid.priceUnit,
    priceBasis: bid.priceBasis,
    quantityBasis: bid.quantityBasis,
    energyGJ: bid.energyGJ,
    deliveryTerms: bid.deliveryTerms,
    conditions: [...(bid.conditions ?? [])],
    termsTemplateId: bid.termsTemplateId,
    termsTemplateVersion: bid.termsTemplateVersion,
    issuedAtMs: bid.issuedAtMs,
    expiresAtMs: bid.expiresAtMs,
    supersededAtMs: bid.supersededAtMs ?? null,
    supersededByVersion: bid.supersededByVersion ?? null,
    withdrawnAtMs: bid.withdrawnAtMs ?? null,
    withdrawalReason: bid.withdrawalReason ?? null,
    remainingMs,
    validity,
    validityLabel: BID_VALIDITY_LABELS[validity] ?? validity,
    statusLabel,
    cargoEligible: !cargoIssue,
    blockCode,
    blockLabel: blockCode ? BLOCK_LABELS[blockCode] ?? blockCode : null,
    blockDetail,
    actionable,
    amountVisible,
    priceUsdPerGj: amountVisible ? bid.priceUsdPerGj : null,
    totalContractValueUsd: amountVisible ? bid.totalContractValueUsd : null,
  };
}

export function latestBidsByCargo(commercial) {
  const latest = new Map();
  for (const bid of commercial.bids ?? []) {
    const current = latest.get(bid.cargoId);
    if (!current || bid.version > current.version) latest.set(bid.cargoId, bid);
  }
  return latest;
}

export function firmBidsView(snapshot, connection, cargoId) {
  const bids = (snapshot.commercial?.bids ?? [])
    .filter((bid) => bid.cargoId === cargoId)
    .map((bid) => bidView(snapshot, connection, bid))
    .sort((a, b) => b.version - a.version);
  const current = bids.filter((bid) => bid.validity === 'current');
  const history = bids.filter((bid) => bid.validity !== 'current');
  return { current, history, all: bids };
}

export function latestFirmBid(snapshot, connection, cargoId) {
  const { current, history } = firmBidsView(snapshot, connection, cargoId);
  return current[0] ?? history[0] ?? null;
}

export function commitmentView(snapshot, cargoId) {
  const commercial = snapshot.commercial ?? {};
  const raw = commercial.commitments?.[cargoId] ?? {
    cargoId,
    state: 'uncommitted',
    reservationInstructionId: null,
    agreementId: null,
    contractId: null,
  };
  const agreement = (commercial.agreements ?? []).find(
    (candidate) => candidate.id === raw.agreementId,
  ) ?? null;
  const contract = (commercial.contracts ?? []).find(
    (candidate) => candidate.id === raw.contractId,
  ) ?? null;
  const reservation = (commercial.reservations ?? []).find(
    (candidate) => candidate.instructionId === raw.reservationInstructionId,
  ) ?? null;
  return {
    ...raw,
    stateLabel: COMMITMENT_LABELS[raw.state] ?? raw.state,
    agreement,
    contract,
    reservation,
  };
}

export function diversionViewsForCargo(snapshot, connection, cargoId) {
  const commercial = snapshot.commercial ?? {};
  const rights = (commercial.diversions ?? []).filter((right) => right.cargoId === cargoId);
  return rights.map((right) => diversionView(snapshot, connection, right));
}

export function diversionView(snapshot, connection, right) {
  const simTimeMs = snapshot.simTimeMs;
  const live = isLive(connection);
  const cargo = snapshot.cargos?.[right.cargoId] ?? null;
  const commitment = snapshot.commercial?.commitments?.[right.cargoId] ?? {
    state: 'uncommitted',
  };
  const requests = (snapshot.commercial?.diversionRequests ?? [])
    .filter((request) => request.diversionId === right.id)
    .sort((a, b) => b.requestedAtMs - a.requestedAtMs)
    .map((request) => {
      const chargeVisible = live;
      return {
        ...request,
        destinationPortName: portName(snapshot, request.destinationPortId),
        stateLabel: DIVERSION_STATE_LABELS[request.state] ?? request.state,
        remainingMs: Math.max(0, request.acceptanceDueAtMs - simTimeMs),
        chargeUsd: chargeVisible ? request.chargeUsd : null,
        chargeApplied:
          request.state === 'requested' ||
          request.state === 'awaiting_acceptance' ||
          request.state === 'effective',
      };
    });
  const activeRequest = requests.find((request) =>
    ['requested', 'awaiting_acceptance', 'effective'].includes(request.state),
  ) ?? null;
  const exercised = Boolean(
    requests.find((request) => request.state === 'effective'),
  );
  let status = 'open';
  let statusDetail = null;
  if (exercised) {
    status = 'exercised';
    statusDetail = 'The diversion right has been exercised and is effective.';
  } else if (simTimeMs >= right.closesAtMs) {
    status = 'closed';
    statusDetail = 'The diversion window is closed at simulation time.';
  } else if (!cargo) {
    status = 'ineligible';
    statusDetail = 'The cargo is not in the accepted snapshot.';
  } else if (cargo.revision !== right.cargoRevision) {
    status = 'ineligible';
    statusDetail = 'The cargo revision has changed since the right was issued.';
  } else if (cargo.status !== 'available') {
    status = 'ineligible';
    statusDetail = 'The cargo is locked and cannot be diverted.';
  }
  const chargeVisible = live && (status === 'open' || Boolean(activeRequest));
  let baseBlock = null;
  if (!live) {
    baseBlock = {
      code: 'connection-not-live',
      detail: 'The feed is not live. Amounts are withheld and no diversion can be requested.',
    };
  } else if (status !== 'open') {
    baseBlock = {
      code: status === 'closed' ? 'diversion-window-closed' : 'destination-not-eligible',
      detail: statusDetail,
    };
  } else if (commitment.state === 'reserved') {
    baseBlock = { code: 'cargo-reserved', detail: 'Cargo already has a sale instruction in progress.' };
  } else if (commitment.state === 'committed') {
    baseBlock = { code: 'cargo-committed', detail: 'Cargo is already committed under an agreement.' };
  } else if (activeRequest) {
    baseBlock = {
      code: activeRequest.state === 'effective' ? 'diversion-effective' : 'diversion-pending',
      detail: `A diversion request is already ${activeRequest.stateLabel.toLowerCase()}.`,
    };
  }
  const contractsById = new Map(
    (snapshot.commercial?.contracts ?? []).map((contract) => [contract.id, contract]),
  );
  const destinations = (right.eligibleDestinations ?? []).map((destination) => {
    const contractBlock =
      baseBlock || !live || status !== 'open'
        ? null
        : destinationBlockedByNomination({
            contractsById,
            nominations: snapshot.commercial?.nominations ?? [],
            cargoId: right.cargoId,
            destinationPortId: destination.portId,
          });
    const actionable = live && status === 'open' && !baseBlock && !contractBlock;
    const blockCode = baseBlock?.code ?? contractBlock?.code ?? null;
    return {
      ...destination,
      portName: portName(snapshot, destination.portId),
      chargeUsd: chargeVisible ? destination.chargeUsd : null,
      chargeBasis: destination.chargeBasis,
      actionable,
      blockCode,
      blockLabel: blockCode ? BLOCK_LABELS[blockCode] ?? blockCode : null,
      blockDetail: baseBlock?.detail ?? contractBlock?.reason ?? null,
    };
  });
  return {
    id: right.id,
    diversionId: right.diversionId ?? right.id,
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    junctionId: right.junctionId,
    junctionName: portName(snapshot, right.junctionId),
    closesAtMs: right.closesAtMs,
    remainingMs: Math.max(0, right.closesAtMs - simTimeMs),
    chargeUsd: chargeVisible ? right.chargeUsd : null,
    chargeBasis: right.chargeBasis,
    status,
    statusLabel: status === 'open' ? 'Open' : status === 'closed' ? 'Closed' : status === 'exercised' ? 'Exercised' : 'Ineligible',
    statusDetail,
    destinations,
    requests,
    activeRequest,
    actionable: destinations.some((destination) => destination.actionable),
    blockCode: baseBlock?.code ?? null,
    blockLabel: baseBlock ? BLOCK_LABELS[baseBlock.code] ?? baseBlock.code : null,
    blockDetail: baseBlock?.detail ?? null,
    termsTemplateId: right.termsTemplateId,
  };
}

export function limitsView(snapshot) {
  const commercial = snapshot.commercial ?? {};
  const limits = commercial.limits ?? {};
  const usage = limits.usage ?? {};
  const buyerValues = Object.entries(usage.buyerConcentrationUsd ?? {});
  const highestBuyer = buyerValues.sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const rows = [
    {
      key: 'uncommitted-cargo-energy',
      label: 'Uncommitted cargo energy',
      unit: 'GJ',
      used: usage.uncommittedCargoEnergyGJ ?? 0,
      limit: limits.maxUncommittedCargoEnergyGJ ?? null,
      description: 'Available cargo energy that is not reserved or committed.',
    },
    {
      key: 'agreed-sale-value',
      label: 'Aggregate agreed sale value',
      unit: 'USD',
      used: usage.agreedSaleValueUsd ?? 0,
      limit: limits.maxAgreedSaleValueUsd ?? null,
      description: 'Agreed contracts plus sale reservations awaiting agreement.',
    },
    {
      key: 'buyer-concentration',
      label: 'Buyer concentration (largest buyer)',
      unit: 'USD',
      used: highestBuyer[1],
      limit: limits.maxBuyerConcentrationUsd ?? null,
      buyerId: highestBuyer[0],
      description: 'Largest single-buyer agreed value plus reservations.',
    },
    {
      key: 'diversion-cost',
      label: 'Diversion cost',
      unit: 'USD',
      used: usage.diversionCostUsd ?? 0,
      limit: limits.maxDiversionCostUsd ?? null,
      description: 'Charges for pending and effective diversions.',
    },
  ].map((row) => ({
    ...row,
    remaining:
      Number.isFinite(row.limit) ? Math.max(0, row.limit - row.used) : null,
  }));
  return {
    rows,
    usage,
    byBuyer: buyerValues.map(([buyerId, value]) => ({ buyerId, value })),
  };
}

function vesselNameForCargo(snapshot, cargoId) {
  const vessel = (snapshot.vessels ?? []).find((candidate) => candidate.cargoId === cargoId);
  return (
    vessel?.name ??
    snapshot.commercial?.commitments?.[cargoId]?.vesselName ??
    cargoId ??
    'Unknown cargo'
  );
}

function instructionDeadline(snapshot, instruction) {
  if (instruction.type === 'submitCargoSale') {
    if (instruction.status === 'received') {
      return instruction.agreementDueAtMs ?? instruction.processingDueAtMs ?? null;
    }
    if (instruction.status === 'processing') return instruction.agreementDueAtMs ?? null;
    return null;
  }
  const request = (snapshot.commercial?.diversionRequests ?? []).find(
    (candidate) => candidate.instructionId === instruction.id,
  );
  if (!request) return null;
  if (request.state === 'requested') return request.dispatchDueAtMs;
  if (request.state === 'awaiting_acceptance') return request.acceptanceDueAtMs;
  return null;
}

function authorityInstructionView(snapshot, instruction) {
  const commercial = snapshot.commercial ?? {};
  const request = (commercial.diversionRequests ?? []).find(
    (candidate) => candidate.instructionId === instruction.id,
  );
  const bid = instruction.bidId
    ? (commercial.bids ?? []).find(
        (candidate) =>
          candidate.bidId === instruction.bidId && candidate.version === instruction.bidVersion,
      )
    : null;
  const nextDeadlineMs = instructionDeadline(snapshot, instruction);
  let detail = '';
  if (instruction.type === 'submitCargoSale') {
    detail = bid
      ? `Sale of ${vesselNameForCargo(snapshot, instruction.cargoId)} to ${bid.buyerName} at ${portName(snapshot, bid.destinationPortId)} (${bid.bidId} v${bid.version})`
      : `Sale instruction for ${vesselNameForCargo(snapshot, instruction.cargoId)}`;
  } else if (instruction.type === 'submitDiversion') {
    const port = request?.destinationPortId ?? instruction.destinationPortId;
    detail = request
      ? `Diversion to ${portName(snapshot, port)} — ${DIVERSION_STATE_LABELS[request.state] ?? request.state}`
      : `Diversion instruction for ${vesselNameForCargo(snapshot, instruction.cargoId)}`;
  } else if (instruction.type === 'acceptContractOffer') {
    const offer = (commercial.offers ?? []).find(
      (candidate) =>
        candidate.offerId === instruction.offerId &&
        candidate.version === instruction.offerVersion,
    );
    detail = offer
      ? `Accept ${offer.kind} offer “${offer.title}” (${offer.offerId} v${offer.version})`
      : `Accept contract offer ${instruction.offerId ?? ''} v${instruction.offerVersion ?? ''}`;
  } else if (instruction.type === 'nominateCargoToContract') {
    const contract = (commercial.contracts ?? []).find(
      (candidate) => candidate.id === instruction.contractId,
    );
    detail = `Nominate ${vesselNameForCargo(snapshot, instruction.cargoId)} as ${instruction.role ?? 'contract cargo'} for ${contract?.title ?? instruction.contractId}`;
  } else if (instruction.type === 'releaseNomination') {
    detail = `Release nomination ${instruction.nominationId ?? ''}`;
  }
  const typeLabel = {
    submitCargoSale: 'Cargo sale',
    submitDiversion: 'Diversion',
    acceptContractOffer: 'Contract offer',
    nominateCargoToContract: 'Cargo nomination',
    releaseNomination: 'Nomination release',
  }[instruction.type] ?? instruction.type;
  return {
    id: instruction.id,
    type: instruction.type,
    typeLabel,
    status: instruction.status,
    statusLabel: INSTRUCTION_STATUS_LABELS[instruction.status] ?? instruction.status,
    cargoId: instruction.cargoId,
    cargoRevision: instruction.cargoRevision,
    vesselName: vesselNameForCargo(snapshot, instruction.cargoId),
    bidId: instruction.bidId,
    bidVersion: instruction.bidVersion,
    bid,
    diversionId: instruction.diversionId,
    destinationPortId: request?.destinationPortId ?? instruction.destinationPortId,
    destinationPortName: portName(snapshot, request?.destinationPortId ?? instruction.destinationPortId),
    request: request ?? null,
    agreementId: instruction.agreementId ?? null,
    receivedAtMs: instruction.receivedAtMs,
    processedAtMs: instruction.processedAtMs ?? null,
    rejectedAtMs: instruction.rejectedAtMs ?? null,
    completedAtMs: instruction.completedAtMs ?? null,
    nextDeadlineMs,
    blockCode: instruction.blockCode ?? null,
    reason: instruction.reason ?? null,
    failures: instruction.failures ?? null,
    detail,
    localPending: false,
    acknowledgementMissing: false,
  };
}

function localInstructionView(snapshot, local) {
  let status = 'sending';
  let statusLabel = INSTRUCTION_STATUS_LABELS.sending;
  let reason = null;
  let blockCode = null;
  if (local.ack?.outcome === 'rejected') {
    status = 'rejected';
    statusLabel = INSTRUCTION_STATUS_LABELS.rejected;
    reason = local.ack.reason ?? 'The authority rejected the instruction.';
    blockCode = local.ack.blockCode ?? null;
  } else if (local.ack?.outcome === 'accepted' || local.ack?.outcome === 'duplicate') {
    status = 'received';
    statusLabel = 'Acknowledged · awaiting snapshot';
  } else if (local.ackError) {
    statusLabel = 'Acknowledgement missing · retry with the same id';
  }
  const bid = local.bidId
    ? (snapshot.commercial?.bids ?? []).find(
        (candidate) =>
          candidate.bidId === local.bidId && candidate.version === local.bidVersion,
      )
    : null;
  const localTypeLabel = {
    submitCargoSale: 'Cargo sale',
    submitDiversion: 'Diversion',
    acceptContractOffer: 'Contract offer',
    nominateCargoToContract: 'Cargo nomination',
    releaseNomination: 'Nomination release',
  }[local.type] ?? local.type;
  let localDetail = `Instruction ${local.type}`;
  if (local.type === 'submitCargoSale') {
    localDetail = `Sale instruction for ${vesselNameForCargo(snapshot, local.cargoId)}${bid ? ` to ${bid.buyerName}` : ''}`;
  } else if (local.type === 'submitDiversion') {
    localDetail = `Diversion instruction for ${vesselNameForCargo(snapshot, local.cargoId)} to ${local.destinationPortId ? portName(snapshot, local.destinationPortId) : 'destination'}`;
  } else if (local.type === 'acceptContractOffer') {
    localDetail = `Accept contract offer ${local.offerId ?? ''} v${local.offerVersion ?? ''}`;
  } else if (local.type === 'nominateCargoToContract') {
    localDetail = `Nominate ${vesselNameForCargo(snapshot, local.cargoId)} to ${local.contractId ?? 'contract'} as ${local.role ?? 'cargo'}`;
  } else if (local.type === 'releaseNomination') {
    localDetail = `Release nomination ${local.nominationId ?? ''}`;
  }
  return {
    id: local.id,
    type: local.type,
    typeLabel: localTypeLabel,
    status,
    statusLabel,
    cargoId: local.cargoId ?? null,
    cargoRevision: local.cargoRevision ?? null,
    vesselName: vesselNameForCargo(snapshot, local.cargoId),
    bidId: local.bidId ?? null,
    bidVersion: local.bidVersion ?? null,
    bid: bid ?? null,
    diversionId: local.diversionId ?? null,
    destinationPortId: local.destinationPortId ?? null,
    destinationPortName: local.destinationPortId
      ? portName(snapshot, local.destinationPortId)
      : null,
    request: null,
    agreementId: null,
    receivedAtMs: null,
    processedAtMs: null,
    rejectedAtMs: null,
    completedAtMs: null,
    nextDeadlineMs: null,
    blockCode,
    reason,
    failures: local.ack?.failures ?? null,
    detail: localDetail,
    localPending: true,
    acknowledgementMissing: Boolean(local.ackError),
    ackError: local.ackError ?? null,
  };
}

export function instructionViews(snapshot, localInstructions = []) {
  const commercial = snapshot.commercial ?? {};
  const authorityIds = new Set((commercial.instructions ?? []).map((instruction) => instruction.id));
  const views = (commercial.instructions ?? []).map((instruction) =>
    authorityInstructionView(snapshot, instruction),
  );
  for (const local of localInstructions ?? []) {
    if (authorityIds.has(local.id)) continue;
    views.push(localInstructionView(snapshot, local));
  }
  return views;
}

export function instructionViewsForCargo(snapshot, localInstructions, cargoId) {
  return instructionViews(snapshot, localInstructions).filter(
    (instruction) => instruction.cargoId === cargoId,
  );
}

export function workQueueView(snapshot, connection, localInstructions = []) {
  const commercial = snapshot.commercial ?? {};
  const simTimeMs = snapshot.simTimeMs;
  const items = [];
  for (const instruction of instructionViews(snapshot, localInstructions)) {
    if (!['sending', 'received', 'processing'].includes(instruction.status)) continue;
    if (instruction.status === 'rejected' || instruction.status === 'completed') continue;
    const deadlineMs = instruction.nextDeadlineMs ?? simTimeMs;
    items.push({
      id: `instruction-${instruction.id}`,
      kind: instruction.localPending ? 'instruction-sending' : 'instruction',
      deadlineMs,
      cargoId: instruction.cargoId,
      title: `Instruction ${instruction.statusLabel} · ${instruction.vesselName}`,
      detail: instruction.detail,
      statusLabel: instruction.statusLabel,
      acknowledgementMissing: instruction.acknowledgementMissing,
      retryable: isLive(connection) && instruction.localPending,
      instructionId: instruction.id,
    });
  }
  const latest = latestBidsByCargo(commercial);
  for (const bid of latest.values()) {
    const view = bidView(snapshot, connection, bid);
    if (view.validity !== 'current' || !view.cargoEligible) continue;
    items.push({
      id: `bid-expiry-${bid.id}`,
      kind: 'bid-expiry',
      deadlineMs: bid.expiresAtMs,
      cargoId: bid.cargoId,
      title: `Firm bid expires · ${vesselNameForCargo(snapshot, bid.cargoId)}`,
      detail: `${bid.buyerName} · ${portName(snapshot, bid.destinationPortId)} · v${bid.version}`,
      statusLabel: view.statusLabel,
      actionable: view.actionable,
      bidId: bid.bidId,
      bidVersion: bid.version,
    });
  }
  for (const right of commercial.diversions ?? []) {
    const view = diversionView(snapshot, connection, right);
    if (view.status !== 'open' || view.activeRequest) continue;
    const commitment = commitmentView(snapshot, right.cargoId);
    if (commitment.state !== 'uncommitted') continue;
    items.push({
      id: `diversion-deadline-${right.id}`,
      kind: 'diversion-deadline',
      deadlineMs: right.closesAtMs,
      cargoId: right.cargoId,
      title: `Diversion window closes · ${vesselNameForCargo(snapshot, right.cargoId)}`,
      detail: `Eligible: ${view.destinations.map((destination) => destination.portName).join(', ')}`,
      statusLabel: view.statusLabel,
      diversionId: right.id,
    });
  }
  for (const offer of commercial.offers ?? []) {
    if (offer.status !== 'open') continue;
    items.push({
      id: `offer-expiry-${offer.offerId}-v${offer.version}`,
      kind: 'offer-expiry',
      deadlineMs: offer.expiresAtMs,
      cargoId: null,
      title: `Contract offer expires · ${offer.title}`,
      detail: `${offer.kind} · ${offer.side} · ${offer.counterpartyName}`,
      statusLabel: 'Open offer',
      offerId: offer.offerId,
      offerVersion: offer.version,
      actionable: isLive(connection),
    });
  }
  for (const agreement of commercial.agreements ?? []) {
    if (agreement.status !== 'agreed') continue;
    items.push({
      id: `confirmation-${agreement.id}`,
      kind: 'agreement-confirmation',
      deadlineMs: agreement.confirmationDueAtMs,
      cargoId: agreement.cargoId,
      title: `Contract confirmation due · ${vesselNameForCargo(snapshot, agreement.cargoId)}`,
      detail: `${agreement.buyerName} → ${portName(snapshot, agreement.destinationPortId)}`,
      statusLabel: 'Awaiting confirmation',
      agreementId: agreement.id,
    });
  }
  const kindOrder = {
    'instruction-sending': 0,
    instruction: 0,
    'bid-expiry': 1,
    'diversion-deadline': 2,
    'offer-expiry': 2,
    'agreement-confirmation': 3,
  };
  items.sort(
    (a, b) =>
      a.deadlineMs - b.deadlineMs ||
      (kindOrder[a.kind] ?? 9) - (kindOrder[b.kind] ?? 9) ||
      a.id.localeCompare(b.id),
  );
  return items.map((item) => ({
    ...item,
    remainingMs: Math.max(0, item.deadlineMs - simTimeMs),
  }));
}

function agreementStateLabel(status) {
  if (status === 'agreed') return 'Agreed · awaiting documentary confirmation';
  if (status === 'confirmed') return 'Confirmed · contract recorded';
  if (status === 'failed') return 'Failed';
  return status;
}

export function tradeBookView(snapshot, connection) {
  const commercial = snapshot.commercial ?? {};
  const live = isLive(connection);
  const commitments = Object.values(commercial.commitments ?? {})
    .map((commitment) => {
      const cargo = snapshot.cargos?.[commitment.cargoId] ?? null;
      const agreement = (commercial.agreements ?? []).find(
        (candidate) => candidate.id === commitment.agreementId,
      );
      const contract = (commercial.contracts ?? []).find(
        (candidate) => candidate.id === commitment.contractId,
      );
      const reservation = (commercial.reservations ?? []).find(
        (candidate) => candidate.instructionId === commitment.reservationInstructionId,
      );
      if (!cargo || cargo.status !== 'available') {
        if (commitment.state === 'uncommitted') return null;
      }
      const destinationPortId =
        cargo?.destinationPort ?? agreement?.destinationPortId ?? null;
      return {
        cargoId: commitment.cargoId,
        vesselId: commitment.vesselId ?? cargo?.vesselId ?? null,
        vesselName:
          commitment.vesselName ?? vesselNameForCargo(snapshot, commitment.cargoId),
        state: commitment.state,
        stateLabel: COMMITMENT_LABELS[commitment.state] ?? commitment.state,
        destinationPortId,
        destinationPortName: destinationPortId ? portName(snapshot, destinationPortId) : '—',
        energyGJ: cargo?.energyGJ ?? agreement?.energyGJ ?? reservation?.energyGJ ?? null,
        agreementId: commitment.agreementId,
        contractId: commitment.contractId,
        reservationInstructionId: commitment.reservationInstructionId,
        cargoRevision: cargo?.revision ?? agreement?.cargoRevision ?? null,
        updatedAtMs: commitment.updatedAtMs,
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.vesselName.localeCompare(b.vesselName) ||
        a.cargoId.localeCompare(b.cargoId),
    );

  const agreements = (commercial.agreements ?? []).map((agreement) => ({
    ...agreement,
    conditions: [...agreement.conditions],
    vesselName: vesselNameForCargo(snapshot, agreement.cargoId),
    destinationPortName: portName(snapshot, agreement.destinationPortId),
    stateLabel: agreementStateLabel(agreement.status),
    amountVisible: live,
    totalContractValueUsd: live ? agreement.totalContractValueUsd : null,
    priceUsdPerGj: live ? agreement.priceUsdPerGj : null,
  }));

  const contracts = (commercial.contracts ?? []).map((contract) => {
    const kind = contract.kind ?? 'spot';
    const cargo = contract.cargoId ? snapshot.cargos?.[contract.cargoId] ?? null : null;
    return {
      ...contract,
      kind,
      kindLabel:
        kind === 'volume'
          ? 'Volume contract'
          : kind === 'voyage'
            ? 'Route-locked voyage'
            : 'Spot cargo',
      conditions: [...(contract.conditions ?? [])],
      obligations: { ...(contract.obligations ?? {}) },
      buyerName: contract.buyerName ?? contract.counterpartyName ?? contract.counterpartyId ?? '—',
      vesselName:
        contract.vesselName ??
        (contract.cargoId
          ? cargo
            ? vesselNameForCargo(snapshot, contract.cargoId)
            : contract.vesselId ?? '—'
          : contract.vesselId ?? '—'),
      destinationPortId:
        contract.destinationPortId ?? contract.dischargePortId ?? null,
      destinationPortName:
        contract.destinationPortId || contract.dischargePortId
          ? portName(snapshot, contract.destinationPortId ?? contract.dischargePortId)
          : '—',
      stateLabel: kind === 'spot' ? 'Confirmed contract' : 'Signed contract',
      amountVisible: live,
      totalContractValueUsd: live ? contract.totalContractValueUsd ?? null : null,
      priceUsdPerGj: live ? contract.priceUsdPerGj ?? null : null,
      chargeUsd: live ? contract.chargeUsd ?? null : null,
    };
  });

  const obligations = [];
  for (const agreement of agreements) {
    const contract = contracts.find((candidate) => candidate.agreementId === agreement.id);
    obligations.push({
      id: `obligation-${agreement.id}`,
      agreementId: agreement.id,
      contractId: contract?.id ?? null,
      cargoId: agreement.cargoId,
      vesselName: agreement.vesselName,
      buyerName: agreement.buyerName,
      destinationPortId: agreement.destinationPortId,
      destinationPortName: agreement.destinationPortName,
      state: agreement.status,
      stateLabel:
        agreement.status === 'confirmed'
          ? 'Documentary confirmation recorded'
          : 'Awaiting documentary confirmation',
      confirmationDueAtMs: agreement.confirmationDueAtMs,
      confirmedAtMs: agreement.confirmedAtMs,
      deliverWholeCargoTo: contract?.obligations?.deliverWholeCargoTo ?? agreement.destinationPortId,
      deliveryWindow:
        contract?.obligations?.deliveryWindow ?? commercial.template?.deliveryWindow ?? '—',
      titleTransfer:
        contract?.obligations?.titleTransfer ?? commercial.template?.titleTransfer ?? '—',
      quantityBasis: agreement.quantityBasis,
      amountVisible: live,
      totalContractValueUsd: live ? agreement.totalContractValueUsd : null,
    });
  }

  return {
    commitments,
    agreements,
    contracts,
    obligations,
    limits: limitsView(snapshot),
  };
}

export function historyView(snapshot, connection, { cargoId = null } = {}) {
  const commercial = snapshot.commercial ?? {};
  const entries = [...(commercial.audit ?? [])]
    .sort((a, b) => a.atMs - b.atMs || (a.seq ?? 0) - (b.seq ?? 0))
    .filter((entry) => !cargoId || entry.cargoId === cargoId)
    .map((entry) => {
      let summary = entry.type;
      let detail = '';
      switch (entry.type) {
        case 'bid-issued':
          summary = `${entry.buyerName} issued firm bid v${entry.bidVersion}`;
          detail = `Expires at simulation time ${entry.expiresAtMs}`;
          break;
        case 'bid-revised':
          summary = `${entry.buyerName} revised bid to v${entry.toVersion}`;
          detail = `v${entry.fromVersion} superseded by v${entry.toVersion}`;
          break;
        case 'bid-withdrawn':
          summary = `${entry.buyerName} withdrew bid v${entry.bidVersion}`;
          detail = entry.reason ?? 'Withdrawn';
          break;
        case 'bid-expired':
          summary = `Firm bid v${entry.bidVersion} expired`;
          detail = 'Expiry is exclusive at the supplied simulation time';
          break;
        case 'bid-ineligible':
          summary = `Bid v${entry.bidVersion} no longer eligible`;
          detail = entry.reason ?? '';
          break;
        case 'cargo-revision-changed':
          summary = `Cargo revision changed ${entry.fromRevision} → ${entry.toRevision}`;
          detail = 'Named bid versions become ineligible';
          break;
        case 'cargo-destination-changed':
          summary = `Cargo destination changed to ${portName(snapshot, entry.toPortId)}`;
          detail = `Previously ${portName(snapshot, entry.fromPortId)}`;
          break;
        case 'diversion-window-created':
          summary = `Diversion window opened at ${portName(snapshot, entry.junctionId ?? '')}`;
          detail = `Eligible: ${(entry.destinations ?? []).map((portId) => portName(snapshot, portId)).join(', ')}`;
          break;
        case 'diversion-window-closed':
          summary = 'Diversion window closed';
          detail = 'Deadline reached in simulation time';
          break;
        case 'instruction-received':
          summary = `Instruction ${entry.instructionId} received`;
          detail =
            entry.instructionType === 'submitCargoSale'
              ? `Sale bid ${entry.bidId} v${entry.bidVersion}`
              : entry.instructionType === 'submitDiversion'
                ? `Diversion to ${portName(snapshot, entry.destinationPortId)}`
                : `${entry.instructionType ?? 'Commercial'} instruction`;
          break;
        case 'offer-accepted':
          summary = `Offer ${entry.offerId} v${entry.offerVersion} accepted`;
          detail = `Created ${entry.kind} contract ${entry.contractId}`;
          break;
        case 'contract-signed':
          summary = `${entry.kind} contract ${entry.contractId} signed`;
          detail = `Side ${entry.side} · instruction ${entry.instructionId}`;
          break;
        case 'cargo-nominated':
          summary = `Cargo ${entry.cargoId} nominated as ${entry.role}`;
          detail = `Contract ${entry.contractId} · ${entry.originPortId} → ${entry.destinationPortId}`;
          break;
        case 'nomination-released':
          summary = `Nomination ${entry.nominationId} released`;
          detail = entry.reason ?? `Contract ${entry.contractId} capacity returned`;
          break;
        case 'nomination-impaired':
          summary = `Nomination ${entry.nominationId} impaired`;
          detail = `${entry.reason ?? 'Physical facts changed'} · capacity remains held`;
          break;
        case 'nomination-restored':
          summary = `Nomination ${entry.nominationId} restored`;
          detail = `Contract ${entry.contractId}`;
          break;
        case 'nomination-fulfilled':
          summary = `Nomination ${entry.nominationId} fulfilled on delivery`;
          detail = `Contract ${entry.contractId} · ${entry.role}`;
          break;
        case 'cargo-delivered':
          summary = `Cargo delivered at ${portName(snapshot, entry.destinationPortId)}`;
          detail = `Physical delivery evidence · ${entry.energyGJ != null ? `${entry.energyGJ} GJ` : ''}`;
          break;
        case 'ledger-recognised':
          summary = `Contract ledger recognised ${entry.category}`;
          detail = `Simulated contribution ${entry.signedUsd} USD`;
          break;
        case 'scenario-event':
          summary = entry.label ?? `Scenario event ${entry.eventId}`;
          detail = 'External scenario condition changed; no physical route is changed';
          break;
        case 'instruction-processing':
          summary = `Instruction ${entry.instructionId} processing`;
          detail = 'Authority is processing the instruction';
          break;
        case 'instruction-rejected':
          summary = `Instruction ${entry.instructionId} rejected`;
          detail = entry.reason ?? entry.blockCode ?? '';
          break;
        case 'cargo-reserved':
          summary = 'Cargo reserved';
          detail = `By instruction ${entry.instructionId}`;
          break;
        case 'agreement-agreed':
          summary = `Agreement ${entry.agreementId} recorded with ${entry.buyerName}`;
          detail = `Cargo committed; bid ${entry.bidId} v${entry.bidVersion}`;
          break;
        case 'cargo-committed':
          summary = 'Cargo committed';
          detail = `Under agreement ${entry.agreementId}`;
          break;
        case 'contract-confirmed':
          summary = `Contract ${entry.contractId} confirmed`;
          detail = `Documentary confirmation recorded for agreement ${entry.agreementId}`;
          break;
        case 'diversion-requested':
          summary = `Diversion requested to ${portName(snapshot, entry.destinationPortId)}`;
          detail = `Instruction ${entry.instructionId}`;
          break;
        case 'diversion-awaiting-acceptance':
          summary = `Diversion awaiting operational acceptance at ${portName(snapshot, entry.destinationPortId)}`;
          detail = 'Submission alone does not change the route';
          break;
        case 'diversion-effective':
          summary = `Diversion effective to ${portName(snapshot, entry.destinationPortId)}`;
          detail = 'The physical engine changes course on this snapshot';
          break;
        case 'diversion-refused':
          summary = `Diversion refused at ${portName(snapshot, entry.destinationPortId)}`;
          detail = entry.reason ?? '';
          break;
        default:
          break;
      }
      return { ...entry, summary, detail, cargoId: entry.cargoId ?? null };
    });
  return entries;
}

export function activeAgreements(snapshot) {
  return (snapshot.commercial?.agreements ?? []).filter(
    (agreement) => agreement.status !== 'failed',
  );
}

export function commercialInvariants(snapshot) {
  const errors = [];
  const commercial = snapshot.commercial;
  if (!commercial) return ['snapshot has no commercial record'];
  const activeReservations = commercial.reservations ?? [];
  const reservationsByCargo = new Map();
  for (const reservation of activeReservations) {
    if (reservationsByCargo.has(reservation.cargoId)) {
      errors.push(`cargo ${reservation.cargoId} has more than one active reservation`);
    }
    reservationsByCargo.set(reservation.cargoId, reservation);
  }
  const agreementsByCargo = new Map();
  for (const agreement of activeAgreements(snapshot)) {
    if (agreementsByCargo.has(agreement.cargoId)) {
      errors.push(`cargo ${agreement.cargoId} has more than one live agreement`);
    }
    agreementsByCargo.set(agreement.cargoId, agreement);
  }
  const contractAgreements = new Map();
  for (const contract of commercial.contracts ?? []) {
    if (contract.agreementId == null) continue;
    if (contractAgreements.has(contract.agreementId)) {
      errors.push(`agreement ${contract.agreementId} has more than one contract`);
    }
    contractAgreements.set(contract.agreementId, contract);
  }
  for (const [cargoId, commitment] of Object.entries(commercial.commitments ?? {})) {
    if (commitment.state === 'reserved') {
      const reservation = reservationsByCargo.get(cargoId);
      if (!reservation || reservation.instructionId !== commitment.reservationInstructionId) {
        errors.push(`cargo ${cargoId} is reserved without a matching reservation`);
      }
      if (agreementsByCargo.has(cargoId)) {
        errors.push(`cargo ${cargoId} is both reserved and under an agreement`);
      }
    }
    if (commitment.state === 'committed') {
      const agreement = agreementsByCargo.get(cargoId);
      if (!agreement || agreement.id !== commitment.agreementId) {
        errors.push(`cargo ${cargoId} is committed without a matching agreement`);
      }
      if (reservationsByCargo.has(cargoId)) {
        errors.push(`cargo ${cargoId} is committed while still reserved`);
      }
    }
  }
  let expectedAgreed = 0;
  const expectedByBuyer = {};
  for (const agreement of activeAgreements(snapshot)) {
    expectedAgreed += agreement.totalContractValueUsd;
    expectedByBuyer[agreement.buyerId] =
      (expectedByBuyer[agreement.buyerId] ?? 0) + agreement.totalContractValueUsd;
  }
  for (const reservation of activeReservations) {
    expectedAgreed += reservation.saleValueUsd;
    expectedByBuyer[reservation.buyerId] =
      (expectedByBuyer[reservation.buyerId] ?? 0) + reservation.saleValueUsd;
  }
  for (const contract of commercial.contracts ?? []) {
    if (
      contract.source !== 'offer' ||
      contract.kind !== 'volume' ||
      contract.side !== 'demand'
    ) {
      continue;
    }
    const value =
      contract.quantityGJ *
      (1 + (contract.tolerancePct ?? 0) / 100) *
      contract.priceUsdPerGj;
    expectedAgreed += value;
    expectedByBuyer[contract.counterpartyId] =
      (expectedByBuyer[contract.counterpartyId] ?? 0) + value;
  }
  let expectedDiversion = 0;
  for (const request of commercial.diversionRequests ?? []) {
    if (
      request.state === 'requested' ||
      request.state === 'awaiting_acceptance' ||
      request.state === 'effective'
    ) {
      expectedDiversion += request.chargeUsd;
    }
  }
  const usage = commercial.limits?.usage ?? {};
  if (usage.agreedSaleValueUsd !== expectedAgreed) {
    errors.push(
      `agreed sale value ${usage.agreedSaleValueUsd} does not equal commitments ${expectedAgreed}`,
    );
  }
  if (usage.diversionCostUsd !== expectedDiversion) {
    errors.push(
      `diversion cost ${usage.diversionCostUsd} does not equal diversion commitments ${expectedDiversion}`,
    );
  }
  for (const buyerId of new Set([
    ...Object.keys(expectedByBuyer),
    ...Object.keys(usage.buyerConcentrationUsd ?? {}),
  ])) {
    const actual = usage.buyerConcentrationUsd?.[buyerId] ?? 0;
    const expected = expectedByBuyer[buyerId] ?? 0;
    if (actual !== expected) {
      errors.push(`buyer concentration for ${buyerId} is ${actual}, expected ${expected}`);
    }
  }
  if (commercial.schemaVersion >= 2) {
    const liveRoleKeys = new Set();
    for (const nomination of commercial.nominations ?? []) {
      if (!isLiveNomination(nomination)) continue;
      const key = `${nomination.cargoId}:${nomination.role}`;
      if (liveRoleKeys.has(key)) {
        errors.push(`cargo ${nomination.cargoId} has two live ${nomination.role} nominations`);
      }
      liveRoleKeys.add(key);
    }
    const ledgerIds = new Set();
    let ledgerTotal = 0;
    for (const entry of commercial.ledger ?? []) {
      if (ledgerIds.has(entry.id)) {
        errors.push(`ledger entry ${entry.id} is recorded more than once`);
      }
      ledgerIds.add(entry.id);
      ledgerTotal += entry.signedUsd ?? 0;
    }
    const stated = commercial.portfolio?.result?.ledger?.contributionUsd ?? 0;
    if (stated !== Math.round(ledgerTotal)) {
      errors.push(`ledger contribution ${stated} does not equal entries ${Math.round(ledgerTotal)}`);
    }
    const result = commercial.portfolio?.result;
    if (result && Array.isArray(result.positions) && Array.isArray(result.flexibility)) {
      if (
        result.flexibility.some(
          (item) =>
            !(commercial.contracts ?? []).some((contract) => contract.id === item.contractId),
        )
      ) {
        errors.push('a flexibility use names a contract that does not exist');
      }
    }
  }
  return errors;
}
