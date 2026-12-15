/**
 * Command ingress for the commercial authority.
 *
 * Commands are ordered by authority receipt. Each carries a stable id; a
 * duplicate delivery returns the original result and has no second effect.
 * Validation, reservation and committing happen here, against authoritative
 * snapshot records rather than the page's disabled controls. A rejected
 * instruction releases any capacity it would otherwise have reserved.
 */

import {
  COMMITMENT,
  activeDiversionRequestFor,
  checkProposalLimits,
  commitmentFor,
  deriveBidStatus,
} from './commercial.js';
import {
  NOMINATION_ROLE,
  destinationBlockedByNomination,
  liveNominationFor,
  nominationEligibility,
  roleForContract,
} from './contracts.js';
import {
  OFFER_STATUS,
  acceptOffer,
  contractsByIdMap,
  createNomination,
  deliveryReservedForCargo,
  deriveOfferStatus,
  offerLimitValueUsd,
  releaseNomination,
} from './portfolio.js';

export const COMMAND_TYPES = Object.freeze({
  submitCargoSale: 'submitCargoSale',
  submitDiversion: 'submitDiversion',
  acceptContractOffer: 'acceptContractOffer',
  nominateCargoToContract: 'nominateCargoToContract',
  releaseNomination: 'releaseNomination',
});

const REASON_TEXT = {
  'bid-expired': 'The named bid version has expired.',
  'bid-withdrawn': 'The named bid version was withdrawn by the buyer.',
  'bid-revised': 'The named bid version has been superseded by a newer revision.',
  'bid-pending': 'The named bid version is not yet valid at simulation time.',
  'bid-not-found': 'The named bid version was not found.',
  'bid-cargo-mismatch': 'The bid does not name this cargo.',
  'cargo-missing': 'The cargo is not in the accepted snapshot.',
  'cargo-locked': 'The cargo is locked and not available for sale.',
  'cargo-revision-changed': 'The cargo revision has changed since the instrument was issued.',
  'destination-changed': 'The cargo destination no longer matches the named bid.',
  'cargo-reserved': 'The cargo already has a sale instruction in progress.',
  'cargo-committed': 'The cargo is already committed.',
  'diversion-pending': 'A diversion request is already in progress for this cargo.',
  'diversion-effective': 'The cargo destination has already changed after an effective diversion.',
  'diversion-not-found': 'The named diversion right was not found.',
  'diversion-window-closed': 'The diversion window is closed at simulation time.',
  'destination-not-eligible': 'The destination is not eligible for this diversion right.',
  'risk-limit': 'The instruction would exceed a risk limit.',
  'offer-not-found': 'The named offer version was not found.',
  'offer-pending': 'The offer is not yet published at simulation time.',
  'offer-expired': 'The offer has expired.',
  'offer-withdrawn': 'The offer was withdrawn.',
  'offer-already-accepted': 'The offer has already been accepted.',
  'contract-not-found': 'The named contract was not found.',
  'contract-not-active': 'The contract is not active.',
  'contract-window-closed': 'The contract performance window is closed at simulation time.',
  'contract-kind-not-nominatable': 'This contract kind is not nominated by hand.',
  'contract-cargo-mismatch': 'The contract names another cargo.',
  'role-mismatch': 'The nomination role does not match the contract side.',
  'role-occupied': 'The cargo already has a live nomination in this role.',
  'delivery-reserved': 'The cargo delivery capacity is already reserved.',
  'delivery-nominated': 'The cargo delivery is already nominated to a contract.',
  'origin-not-allowed': 'The cargo origin is outside the contract origin policy.',
  'destination-not-allowed':
    'The cargo destination is outside the contract destination policy.',
  'destination-not-planned':
    'The cargo is not physically planned for that contract destination.',
  'voyage-vessel-mismatch': 'The cargo is not on the vessel named by the voyage contract.',
  'quantity-exceeded': 'The cargo would exceed the remaining contract quantity.',
  'nomination-not-found': 'The named nomination was not found.',
  'nomination-not-releasable': 'Only an active or impaired nomination can be released.',
  'diversion-contract-locked':
    'A live contract does not permit that destination for this cargo.',
  'sale-contract-destination-locked':
    'A live contract does not permit that sale destination for this cargo.',
  'invalid-command': 'The command is malformed.',
  'unsupported-command': 'The command type is not supported.',
};

function reasonText(code, fallback) {
  return fallback ?? REASON_TEXT[code] ?? 'The instruction was rejected.';
}

function pushAudit(state, entry) {
  state.auditSeq += 1;
  state.audit.push({ seq: state.auditSeq, ...entry });
}

function instructionBase(command, now) {
  return {
    id: command.id,
    type: command.type,
    status: 'received',
    order: null,
    cargoId: command.cargoId ?? null,
    cargoRevision: command.cargoRevision ?? null,
    bidId: command.bidId ?? null,
    bidVersion: command.bidVersion ?? null,
    diversionId: command.diversionId ?? null,
    destinationPortId: command.destinationPortId ?? null,
    offerId: command.offerId ?? null,
    offerVersion: command.offerVersion ?? null,
    contractId: command.contractId ?? null,
    role: command.role ?? null,
    nominationId: command.nominationId ?? null,
    receivedAtMs: now,
    processedAtMs: null,
    rejectedAtMs: null,
    completedAtMs: null,
    processingDueAtMs: null,
    agreementDueAtMs: null,
    agreementId: null,
    requestId: null,
    blockCode: null,
    reason: null,
    failures: null,
  };
}

function recordInstruction(state, instruction) {
  instruction.order = state.instructions.length + 1;
  state.instructions.push(instruction);
  state.instructionsById.set(instruction.id, instruction);
}

function rejectInstruction(state, command, now, blockCode, reason, failures = null) {
  const instruction = {
    ...instructionBase(command, now),
    status: 'rejected',
    rejectedAtMs: now,
    blockCode,
    reason: reasonText(blockCode, reason),
    failures,
  };
  recordInstruction(state, instruction);
  pushAudit(state, {
    atMs: now,
    type: 'instruction-rejected',
    cargoId: instruction.cargoId,
    instructionId: instruction.id,
    instructionType: instruction.type,
    blockCode,
    reason: instruction.reason,
    failures: failures ?? null,
  });
  return {
    instructionId: instruction.id,
    instructionType: instruction.type,
    outcome: 'rejected',
    status: 'rejected',
    blockCode,
    reason: instruction.reason,
    failures,
  };
}

function ackFromInstruction(instruction, outcome = 'accepted') {
  return {
    instructionId: instruction.id,
    instructionType: instruction.type,
    outcome,
    status: instruction.status,
    blockCode: instruction.blockCode ?? null,
    reason: instruction.reason ?? null,
    failures: instruction.failures ?? null,
  };
}

function validateCargo(state, command, engineSnapshot, now, cargoId, expectedRevision) {
  const cargo = engineSnapshot.cargos?.[cargoId];
  if (!cargo) return { code: 'cargo-missing' };
  if (command.cargoRevision != null && command.cargoRevision !== cargo.revision) {
    return { code: 'cargo-revision-changed' };
  }
  if (expectedRevision != null && expectedRevision !== cargo.revision) {
    return { code: 'cargo-revision-changed' };
  }
  if (cargo.status !== 'available') return { code: 'cargo-locked', cargo };
  const commitment = commitmentFor(state, cargoId);
  if (commitment.state === COMMITMENT.reserved) return { code: 'cargo-reserved', cargo };
  if (commitment.state === COMMITMENT.committed) return { code: 'cargo-committed', cargo };
  const pending = activeDiversionRequestFor(state, cargoId);
  if (pending) {
    return {
      code: pending.state === 'effective' ? 'diversion-effective' : 'diversion-pending',
      cargo,
    };
  }
  return { cargo, code: null };
}

function submitCargoSale(state, command, context, now) {
  if (
    typeof command.cargoId !== 'string' ||
    typeof command.bidId !== 'string' ||
    !Number.isInteger(command.bidVersion)
  ) {
    return rejectInstruction(state, command, now, 'invalid-command');
  }
  const bid = state.bidsByKey.get(`${command.bidId}@${command.bidVersion}`);
  if (!bid) return rejectInstruction(state, command, now, 'bid-not-found');
  if (bid.cargoId !== command.cargoId) {
    return rejectInstruction(state, command, now, 'bid-cargo-mismatch');
  }
  const bidStatus = deriveBidStatus(bid, now);
  if (bidStatus !== 'current') {
    const code = {
      expired: 'bid-expired',
      withdrawn: 'bid-withdrawn',
      revised: 'bid-revised',
      pending: 'bid-pending',
    }[bidStatus] ?? 'bid-not-found';
    return rejectInstruction(state, command, now, code);
  }
  const cargoCheck = validateCargo(
    state,
    command,
    context.engineSnapshot,
    now,
    bid.cargoId,
    bid.cargoRevision,
  );
  if (cargoCheck.code) return rejectInstruction(state, command, now, cargoCheck.code);
  const { cargo } = cargoCheck;
  if (cargo.destinationPort !== bid.destinationPortId) {
    return rejectInstruction(state, command, now, 'destination-changed');
  }
  if (liveNominationFor(state.nominations, cargo.id, NOMINATION_ROLE.delivery)) {
    return rejectInstruction(state, command, now, 'delivery-nominated');
  }
  const destinationBlock = destinationBlockedByNomination({
    contractsById: contractsByIdMap(state),
    nominations: state.nominations,
    cargoId: cargo.id,
    destinationPortId: bid.destinationPortId,
  });
  if (destinationBlock) {
    return rejectInstruction(
      state,
      command,
      now,
      'sale-contract-destination-locked',
      destinationBlock.reason,
    );
  }
  const proposal = {
    type: 'submitCargoSale',
    cargoId: cargo.id,
    buyerId: bid.buyerId,
    totalContractValueUsd: bid.totalContractValueUsd,
  };
  const limits = checkProposalLimits(state, proposal, context.engineSnapshot, now);
  if (!limits.ok) {
    const reason = limits.failures.map((failure) => failure.message).join('; ');
    return rejectInstruction(state, command, now, 'risk-limit', reason, limits.failures);
  }

  const workflow = state.config.workflow;
  const instruction = {
    ...instructionBase(command, now),
    status: 'received',
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    processingDueAtMs: now + workflow.processingDelayMs,
    agreementDueAtMs: now + workflow.agreementDelayMs,
  };
  recordInstruction(state, instruction);
  state.reservations.push({
    instructionId: instruction.id,
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    loadPortId: cargo.loadPort,
    bidId: bid.bidId,
    bidVersion: bid.version,
    buyerId: bid.buyerId,
    buyerName: bid.buyerName,
    destinationPortId: bid.destinationPortId,
    energyGJ: bid.energyGJ,
    saleValueUsd: bid.totalContractValueUsd,
    priceUsdPerGj: bid.priceUsdPerGj,
    currency: bid.currency,
    priceUnit: bid.priceUnit,
    priceBasis: bid.priceBasis,
    quantityBasis: bid.quantityBasis,
    deliveryTerms: bid.deliveryTerms,
    conditions: [...bid.conditions],
    termsTemplateId: bid.termsTemplateId,
    termsTemplateVersion: bid.termsTemplateVersion,
    reservedAtMs: now,
  });
  const commitment = commitmentFor(state, cargo.id);
  state.commitments.set(cargo.id, {
    ...commitment,
    state: COMMITMENT.reserved,
    reservationInstructionId: instruction.id,
    updatedAtMs: now,
  });
  pushAudit(state, {
    atMs: now,
    type: 'instruction-received',
    cargoId: cargo.id,
    instructionId: instruction.id,
    instructionType: instruction.type,
    bidId: bid.bidId,
    bidVersion: bid.version,
    buyerName: bid.buyerName,
  });
  pushAudit(state, {
    atMs: now,
    type: 'cargo-reserved',
    cargoId: cargo.id,
    instructionId: instruction.id,
  });
  return ackFromInstruction(instruction);
}

function submitDiversion(state, command, context, now) {
  if (
    typeof command.cargoId !== 'string' ||
    typeof command.diversionId !== 'string' ||
    typeof command.destinationPortId !== 'string'
  ) {
    return rejectInstruction(state, command, now, 'invalid-command');
  }
  const right = state.diversions.get(command.diversionId);
  if (!right) return rejectInstruction(state, command, now, 'diversion-not-found');
  if (right.cargoId !== command.cargoId) {
    return rejectInstruction(state, command, now, 'diversion-not-found');
  }
  const cargoCheck = validateCargo(
    state,
    command,
    context.engineSnapshot,
    now,
    right.cargoId,
    right.cargoRevision,
  );
  if (cargoCheck.code) return rejectInstruction(state, command, now, cargoCheck.code);
  if (now >= right.closesAtMs) {
    return rejectInstruction(state, command, now, 'diversion-window-closed');
  }
  const destination = right.eligibleDestinations.find(
    (candidate) => candidate.portId === command.destinationPortId,
  );
  if (!destination) {
    return rejectInstruction(state, command, now, 'destination-not-eligible');
  }
  const destinationBlock = destinationBlockedByNomination({
    contractsById: contractsByIdMap(state),
    nominations: state.nominations,
    cargoId: right.cargoId,
    destinationPortId: destination.portId,
  });
  if (destinationBlock) {
    return rejectInstruction(
      state,
      command,
      now,
      'diversion-contract-locked',
      destinationBlock.reason,
    );
  }
  const proposal = {
    type: 'submitDiversion',
    cargoId: right.cargoId,
    chargeUsd: destination.chargeUsd ?? right.chargeUsd,
  };
  const limits = checkProposalLimits(state, proposal, context.engineSnapshot, now);
  if (!limits.ok) {
    const reason = limits.failures.map((failure) => failure.message).join('; ');
    return rejectInstruction(state, command, now, 'risk-limit', reason, limits.failures);
  }

  const workflow = state.config.workflow;
  const dispatchDueAtMs = now + workflow.diversionDispatchDelayMs;
  const acceptanceDueAtMs = now + workflow.diversionAcceptanceDelayMs;
  const instruction = {
    ...instructionBase(command, now),
    status: 'received',
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    processingDueAtMs: dispatchDueAtMs,
    requestId: `dreq-${command.id}`,
  };
  recordInstruction(state, instruction);
  state.diversionRequests.push({
    id: instruction.requestId,
    instructionId: instruction.id,
    diversionId: right.id,
    cargoId: right.cargoId,
    cargoRevision: right.cargoRevision,
    destinationPortId: destination.portId,
    chargeUsd: destination.chargeUsd ?? right.chargeUsd,
    chargeBasis: destination.chargeBasis ?? right.chargeBasis,
    requestedAtMs: now,
    state: 'requested',
    stateChangedAtMs: now,
    dispatchDueAtMs,
    acceptanceDueAtMs,
    effectiveAtMs: null,
    refusedAtMs: null,
    reason: null,
  });
  pushAudit(state, {
    atMs: now,
    type: 'instruction-received',
    cargoId: right.cargoId,
    instructionId: instruction.id,
    instructionType: instruction.type,
    diversionId: right.id,
    destinationPortId: destination.portId,
  });
  pushAudit(state, {
    atMs: now,
    type: 'diversion-requested',
    cargoId: right.cargoId,
    instructionId: instruction.id,
    requestId: instruction.requestId,
    diversionId: right.id,
    destinationPortId: destination.portId,
  });
  return ackFromInstruction(instruction);
}

function acceptContractOffer(state, command, context, now) {
  if (
    typeof command.offerId !== 'string' ||
    !Number.isInteger(command.offerVersion)
  ) {
    return rejectInstruction(state, command, now, 'invalid-command');
  }
  const offer = state.offersByKey.get(`${command.offerId}@${command.offerVersion}`);
  if (!offer) return rejectInstruction(state, command, now, 'offer-not-found');
  const status = deriveOfferStatus(offer, now);
  if (status !== OFFER_STATUS.open) {
    const code = {
      [OFFER_STATUS.accepted]: 'offer-already-accepted',
      [OFFER_STATUS.pending]: 'offer-pending',
      [OFFER_STATUS.expired]: 'offer-expired',
      [OFFER_STATUS.withdrawn]: 'offer-withdrawn',
    }[status] ?? 'offer-not-found';
    return rejectInstruction(state, command, now, code);
  }
  const proposal = {
    type: 'acceptContractOffer',
    valueUsd: offerLimitValueUsd(offer),
    counterpartyId: offer.counterpartyId,
  };
  const limits = checkProposalLimits(state, proposal, context.engineSnapshot, now);
  if (!limits.ok) {
    const reason = limits.failures.map((failure) => failure.message).join('; ');
    return rejectInstruction(state, command, now, 'risk-limit', reason, limits.failures);
  }
  const instruction = {
    ...instructionBase(command, now),
    status: 'received',
    offerId: offer.offerId,
    offerVersion: offer.version,
  };
  recordInstruction(state, instruction);
  pushAudit(state, {
    atMs: now,
    type: 'instruction-received',
    instructionId: instruction.id,
    instructionType: instruction.type,
    offerId: offer.offerId,
    offerVersion: offer.version,
  });
  const contract = acceptOffer(state, offer, instruction.id, now);
  instruction.status = 'completed';
  instruction.completedAtMs = now;
  instruction.contractId = contract.id;
  return ackFromInstruction(instruction);
}

function nominateCargoToContract(state, command, context, now) {
  if (typeof command.contractId !== 'string' || typeof command.cargoId !== 'string') {
    return rejectInstruction(state, command, now, 'invalid-command');
  }
  const contract = state.contracts.find((candidate) => candidate.id === command.contractId);
  if (!contract) return rejectInstruction(state, command, now, 'contract-not-found');
  if (contract.kind === 'spot') {
    return rejectInstruction(state, command, now, 'contract-kind-not-nominatable');
  }
  const role = roleForContract(contract);
  if (command.role != null && command.role !== role) {
    return rejectInstruction(state, command, now, 'role-mismatch');
  }
  const cargo = context.engineSnapshot.cargos?.[command.cargoId];
  if (!cargo) return rejectInstruction(state, command, now, 'cargo-missing');
  if (
    command.cargoRevision != null &&
    command.cargoRevision !== cargo.revision
  ) {
    return rejectInstruction(state, command, now, 'cargo-revision-changed');
  }
  const deliveryReserved =
    role === NOMINATION_ROLE.delivery
      ? deliveryReservedForCargo(state, cargo.id)
      : false;
  const eligibility = nominationEligibility({
    contract,
    cargo,
    role,
    nominations: state.nominations,
    simTimeMs: now,
    deliveryReserved,
  });
  if (!eligibility.ok) {
    return rejectInstruction(state, command, now, eligibility.code);
  }
  const instruction = {
    ...instructionBase(command, now),
    status: 'received',
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    contractId: contract.id,
    role,
  };
  recordInstruction(state, instruction);
  pushAudit(state, {
    atMs: now,
    type: 'instruction-received',
    cargoId: cargo.id,
    instructionId: instruction.id,
    instructionType: instruction.type,
    contractId: contract.id,
    role,
  });
  const nomination = createNomination(state, {
    contract,
    cargo,
    now,
    source: 'nomination',
  });
  instruction.status = 'completed';
  instruction.completedAtMs = now;
  instruction.nominationId = nomination.id;
  return ackFromInstruction(instruction);
}

function releaseNominationCommand(state, command, context, now) {
  if (typeof command.nominationId !== 'string') {
    return rejectInstruction(state, command, now, 'invalid-command');
  }
  const nomination = state.nominations.find(
    (candidate) => candidate.id === command.nominationId,
  );
  if (!nomination) {
    return rejectInstruction(state, command, now, 'nomination-not-found');
  }
  if (nomination.state !== 'active' && nomination.state !== 'impaired') {
    return rejectInstruction(state, command, now, 'nomination-not-releasable');
  }
  const instruction = {
    ...instructionBase(command, now),
    status: 'received',
    cargoId: nomination.cargoId,
    contractId: nomination.contractId,
    nominationId: nomination.id,
    role: nomination.role,
  };
  recordInstruction(state, instruction);
  pushAudit(state, {
    atMs: now,
    type: 'instruction-received',
    cargoId: nomination.cargoId,
    instructionId: instruction.id,
    instructionType: instruction.type,
    nominationId: nomination.id,
  });
  releaseNomination(state, nomination, now, command.reason ?? null);
  instruction.status = 'completed';
  instruction.completedAtMs = now;
  return ackFromInstruction(instruction);
}

export function processCommand(state, command, context) {
  const now = context.simTimeMs;
  if (!command || typeof command !== 'object') {
    return {
      instructionId: null,
      instructionType: null,
      outcome: 'rejected',
      status: 'rejected',
      blockCode: 'invalid-command',
      reason: REASON_TEXT['invalid-command'],
      failures: null,
    };
  }
  if (typeof command.id !== 'string' || !command.id) {
    return {
      instructionId: null,
      instructionType: command.type ?? null,
      outcome: 'rejected',
      status: 'rejected',
      blockCode: 'invalid-command',
      reason: REASON_TEXT['invalid-command'],
      failures: null,
    };
  }
  const existing = state.instructionsById.get(command.id);
  if (existing) {
    return {
      ...ackFromInstruction(existing, 'duplicate'),
      duplicate: true,
    };
  }
  if (command.type === COMMAND_TYPES.submitCargoSale) {
    return submitCargoSale(state, command, context, now);
  }
  if (command.type === COMMAND_TYPES.submitDiversion) {
    return submitDiversion(state, command, context, now);
  }
  if (command.type === COMMAND_TYPES.acceptContractOffer) {
    return acceptContractOffer(state, command, context, now);
  }
  if (command.type === COMMAND_TYPES.nominateCargoToContract) {
    return nominateCargoToContract(state, command, context, now);
  }
  if (command.type === COMMAND_TYPES.releaseNomination) {
    return releaseNominationCommand(state, command, context, now);
  }
  return rejectInstruction(state, command, now, 'unsupported-command');
}
