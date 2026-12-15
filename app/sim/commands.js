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

export const COMMAND_TYPES = Object.freeze({
  submitCargoSale: 'submitCargoSale',
  submitDiversion: 'submitDiversion',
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
  return rejectInstruction(state, command, now, 'unsupported-command');
}
