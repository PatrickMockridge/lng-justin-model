/**
 * The deterministic commercial authority.
 *
 * It owns instruments (firm bids and diversion rights), instructions,
 * reservations, agreements, contracts, limits and the commercial state
 * machine. It never reads wall-clock time: callers advance an explicit
 * simulation clock and deliver ordered commands. The physical engine is
 * consulted for vessel and cargo state and is told about a diversion only once
 * operational acceptance makes that diversion effective.
 */

import { SNAPSHOT_SCHEMA_VERSION } from '../feed/contract.js';
import { buildBidRecord, buyerCatalog, createBuyerRequirement } from './buyers.js';
import { processCommand } from './commands.js';
import { scenario } from './scenario.js';

export const COMMERCIAL_SCHEMA_VERSION = 1;

export const COMMITMENT = Object.freeze({
  uncommitted: 'uncommitted',
  reserved: 'reserved',
  committed: 'committed',
});

export const BID_STATUS = Object.freeze({
  current: 'current',
  pending: 'pending',
  revised: 'revised',
  withdrawn: 'withdrawn',
  expired: 'expired',
});

function recordAudit(state, entry) {
  state.auditSeq += 1;
  state.audit.push({ seq: state.auditSeq, ...entry });
}

export function createCommercialState({
  scenarioData = scenario,
  seed = scenarioData.seed ?? 0,
} = {}) {
  const commercial = scenarioData.commercial;
  if (!commercial) throw new Error('the scenario has no commercial configuration');
  return {
    seed,
    scenarioData,
    config: commercial,
    template: commercial.template,
    buyers: buyerCatalog(commercial),
    trackedCargos: new Map(),
    bids: [],
    bidsByKey: new Map(),
    latestBidByCargo: new Map(),
    diversions: new Map(),
    closedDiversionAudited: new Set(),
    diversionRequests: [],
    instructions: [],
    instructionsById: new Map(),
    agreements: [],
    agreementsById: new Map(),
    contracts: [],
    reservations: [],
    commitments: new Map(),
    expiryAudited: new Set(),
    audit: [],
    auditSeq: 0,
  };
}

export function commitmentFor(state, cargoId) {
  return (
    state.commitments.get(cargoId) ?? {
      cargoId,
      vesselId: null,
      vesselName: null,
      state: COMMITMENT.uncommitted,
      reservationInstructionId: null,
      agreementId: null,
      contractId: null,
      updatedAtMs: null,
    }
  );
}

export function deriveBidStatus(bid, simTimeMs) {
  if (!bid) return 'missing';
  if (bid.supersededAtMs != null && simTimeMs >= bid.supersededAtMs) return BID_STATUS.revised;
  if (bid.withdrawnAtMs != null && simTimeMs >= bid.withdrawnAtMs) return BID_STATUS.withdrawn;
  if (simTimeMs >= bid.expiresAtMs) return BID_STATUS.expired;
  if (simTimeMs < bid.issuedAtMs) return BID_STATUS.pending;
  return BID_STATUS.current;
}

export function activeDiversionRequestFor(state, cargoId) {
  return (
    state.diversionRequests.find(
      (request) =>
        request.cargoId === cargoId &&
        (request.state === 'requested' ||
          request.state === 'awaiting_acceptance' ||
          request.state === 'effective'),
    ) ?? null
  );
}

export function deriveDiversionRightStatus(right, state, simTimeMs) {
  const effective = state.diversionRequests.some(
    (request) => request.diversionId === right.id && request.state === 'effective',
  );
  if (effective) return 'exercised';
  if (simTimeMs >= right.closesAtMs) return 'closed';
  return 'open';
}

export function effectiveDiversionsForEngine(state, simTimeMs) {
  const map = {};
  for (const request of state.diversionRequests) {
    if (request.state === 'effective' && request.effectiveAtMs <= simTimeMs) {
      map[request.cargoId] = {
        destinationPortId: request.destinationPortId,
        effectiveAtMs: request.effectiveAtMs,
        requestId: request.id,
      };
    }
  }
  return map;
}

function trackedEnergy(state, engineSnapshot, cargoId) {
  const cargo = engineSnapshot.cargos?.[cargoId];
  if (cargo) return cargo.energyGJ;
  return state.trackedCargos.get(cargoId)?.lastEnergyGJ ?? 0;
}

export function ingestMarket(state, engineSnapshot, simTimeMs) {
  const terms = state.config;
  for (const vessel of engineSnapshot.vessels ?? []) {
    if (!vessel.cargoId) continue;
    const cargo = engineSnapshot.cargos?.[vessel.cargoId];
    if (!cargo) continue;
    let tracked = state.trackedCargos.get(cargo.id);
    if (!tracked) {
      const requirement = createBuyerRequirement({
        cargo,
        firstSeenMs: simTimeMs,
        commercial: terms,
        seed: state.seed,
      });
      tracked = {
        cargoId: cargo.id,
        vesselId: vessel.id,
        vesselName: vessel.name,
        firstSeenMs: simTimeMs,
        requirement,
        schedule: requirement.schedule,
        scheduleApplied: 0,
        version: 1,
        hasBid: false,
        lastRevision: cargo.revision,
        lastEnergyGJ: cargo.energyGJ,
        lastDestinationPort: cargo.destinationPort,
        missingAudited: false,
      };
      state.trackedCargos.set(cargo.id, tracked);
      state.commitments.set(cargo.id, {
        cargoId: cargo.id,
        vesselId: vessel.id,
        vesselName: vessel.name,
        state: COMMITMENT.uncommitted,
        reservationInstructionId: null,
        agreementId: null,
        contractId: null,
        updatedAtMs: simTimeMs,
      });
      if (cargo.status === 'available') {
        const bid = buildBidRecord({
          cargo,
          requirement,
          version: 1,
          issuedAtMs: simTimeMs,
          template: state.template,
        });
        tracked.hasBid = true;
        state.bids.push(bid);
        state.bidsByKey.set(`${bid.bidId}@${bid.version}`, bid);
        state.latestBidByCargo.set(cargo.id, bid);
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'bid-issued',
          cargoId: cargo.id,
          bidId: bid.bidId,
          bidVersion: bid.version,
          buyerId: bid.buyerId,
          buyerName: bid.buyerName,
          expiresAtMs: bid.expiresAtMs,
        });
      }
    } else {
      tracked.vesselName = vessel.name;
      if (cargo.revision !== tracked.lastRevision) {
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'cargo-revision-changed',
          cargoId: cargo.id,
          fromRevision: tracked.lastRevision,
          toRevision: cargo.revision,
        });
        tracked.lastRevision = cargo.revision;
      }
      if (cargo.destinationPort !== tracked.lastDestinationPort) {
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'cargo-destination-changed',
          cargoId: cargo.id,
          fromPortId: tracked.lastDestinationPort,
          toPortId: cargo.destinationPort,
        });
        tracked.lastDestinationPort = cargo.destinationPort;
      }
      tracked.lastEnergyGJ = cargo.energyGJ;
    }

    const optionality = cargo.optionality;
    if (optionality?.open && optionality.alternatives?.length) {
      const rightId = `div-${cargo.id}`;
      let right = state.diversions.get(rightId);
      if (!right) {
        const diversionTerms = terms.diversionTerms;
        right = {
          id: rightId,
          diversionId: rightId,
          cargoId: cargo.id,
          cargoRevision: cargo.revision,
          junctionId: optionality.junctionId,
          closesAtMs: optionality.closesAtMs,
          chargeUsd: diversionTerms.chargeUsd,
          chargeBasis: diversionTerms.chargeBasis,
          eligibleDestinations: optionality.alternatives.map((alternative) => ({
            portId: alternative.portId,
            chargeUsd: diversionTerms.chargeUsd,
            chargeBasis: diversionTerms.chargeBasis,
          })),
          termsTemplateId: state.template.id,
          termsTemplateVersion: state.template.version,
        };
        state.diversions.set(rightId, right);
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'diversion-window-created',
          cargoId: cargo.id,
          diversionId: rightId,
          junctionId: optionality.junctionId,
          closesAtMs: right.closesAtMs,
          destinations: right.eligibleDestinations.map((destination) => destination.portId),
        });
      } else if (Math.abs(right.closesAtMs - optionality.closesAtMs) > 1) {
        right.closesAtMs = optionality.closesAtMs;
      }
    }
  }

  for (const tracked of state.trackedCargos.values()) {
    if (!engineSnapshot.cargos?.[tracked.cargoId] && !tracked.missingAudited) {
      tracked.missingAudited = true;
      const latest = state.latestBidByCargo.get(tracked.cargoId);
      if (latest) {
        recordAudit(state, {
          atMs: simTimeMs,
          type: 'bid-ineligible',
          cargoId: tracked.cargoId,
          bidId: latest.bidId,
          bidVersion: latest.version,
          reason: 'cargo-missing',
        });
      }
    }
  }

  for (const tracked of state.trackedCargos.values()) {
    while (
      tracked.scheduleApplied < tracked.schedule.length &&
      tracked.schedule[tracked.scheduleApplied].atMs <= simTimeMs
    ) {
      const event = tracked.schedule[tracked.scheduleApplied];
      const latest = state.latestBidByCargo.get(tracked.cargoId);
      if (!tracked.hasBid) {
        tracked.scheduleApplied += 1;
        continue;
      }
      if (event.kind === 'revise') {
        const nextVersion = tracked.version + 1;
        if (latest) {
          latest.supersededAtMs = event.atMs;
          latest.supersededByVersion = nextVersion;
        }
        const cargo =
          engineSnapshot.cargos?.[tracked.cargoId] ?? {
            id: tracked.cargoId,
            revision: tracked.lastRevision,
            destinationPort: tracked.lastDestinationPort,
            energyGJ: trackedEnergy(state, engineSnapshot, tracked.cargoId),
          };
        const revised = buildBidRecord({
          cargo,
          requirement: tracked.requirement,
          version: nextVersion,
          issuedAtMs: event.atMs,
          priceUsdPerGj: event.priceUsdPerGj,
          validityMs: event.validityMs,
          template: state.template,
        });
        tracked.version = nextVersion;
        state.bids.push(revised);
        state.bidsByKey.set(`${revised.bidId}@${revised.version}`, revised);
        state.latestBidByCargo.set(tracked.cargoId, revised);
        recordAudit(state, {
          atMs: event.atMs,
          type: 'bid-revised',
          cargoId: tracked.cargoId,
          bidId: revised.bidId,
          fromVersion: nextVersion - 1,
          toVersion: nextVersion,
          buyerId: revised.buyerId,
          buyerName: revised.buyerName,
          expiresAtMs: revised.expiresAtMs,
        });
      } else if (event.kind === 'withdraw') {
        if (latest && latest.withdrawnAtMs == null) {
          latest.withdrawnAtMs = event.atMs;
          latest.withdrawalReason = event.reason;
          recordAudit(state, {
            atMs: event.atMs,
            type: 'bid-withdrawn',
            cargoId: tracked.cargoId,
            bidId: latest.bidId,
            bidVersion: latest.version,
            buyerId: latest.buyerId,
            buyerName: latest.buyerName,
            reason: event.reason,
          });
        }
      }
      tracked.scheduleApplied += 1;
    }

    const latest = state.latestBidByCargo.get(tracked.cargoId);
    if (
      latest &&
      !state.expiryAudited.has(latest.id) &&
      latest.withdrawnAtMs == null &&
      latest.supersededAtMs == null &&
      simTimeMs >= latest.expiresAtMs
    ) {
      state.expiryAudited.add(latest.id);
      recordAudit(state, {
        atMs: latest.expiresAtMs,
        type: 'bid-expired',
        cargoId: tracked.cargoId,
        bidId: latest.bidId,
        bidVersion: latest.version,
        buyerId: latest.buyerId,
        buyerName: latest.buyerName,
      });
    }
  }

  for (const right of state.diversions.values()) {
    if (state.closedDiversionAudited.has(right.id)) continue;
    const exercised = state.diversionRequests.some(
      (request) => request.diversionId === right.id && request.state === 'effective',
    );
    if (!exercised && simTimeMs >= right.closesAtMs) {
      state.closedDiversionAudited.add(right.id);
      recordAudit(state, {
        atMs: right.closesAtMs,
        type: 'diversion-window-closed',
        cargoId: right.cargoId,
        diversionId: right.id,
      });
    }
  }
}

export function resolveTimeEvents(state, simTimeMs) {
  const workflow = state.config.workflow;
  for (const instruction of state.instructions) {
    if (instruction.type === 'submitCargoSale') {
      if (instruction.status === 'received') {
        if (
          instruction.processingDueAtMs < instruction.agreementDueAtMs &&
          simTimeMs >= instruction.processingDueAtMs
        ) {
          instruction.status = 'processing';
          instruction.processedAtMs = instruction.processingDueAtMs;
          recordAudit(state, {
            atMs: instruction.processingDueAtMs,
            type: 'instruction-processing',
            cargoId: instruction.cargoId,
            instructionId: instruction.id,
            instructionType: instruction.type,
          });
        }
      }
      if (
        (instruction.status === 'received' || instruction.status === 'processing') &&
        simTimeMs >= instruction.agreementDueAtMs
      ) {
        const reservation = state.reservations.find(
          (candidate) => candidate.instructionId === instruction.id,
        );
        if (!reservation) continue;
        const agreedAtMs = instruction.agreementDueAtMs;
        const agreement = {
          id: `agr-${instruction.id}`,
          instructionId: instruction.id,
          type: 'cargoSale',
          cargoId: reservation.cargoId,
          cargoRevision: reservation.cargoRevision,
          bidId: reservation.bidId,
          bidVersion: reservation.bidVersion,
          buyerId: reservation.buyerId,
          buyerName: reservation.buyerName,
          destinationPortId: reservation.destinationPortId,
          priceUsdPerGj: reservation.priceUsdPerGj,
          currency: reservation.currency,
          priceUnit: reservation.priceUnit,
          priceBasis: reservation.priceBasis,
          quantityBasis: reservation.quantityBasis,
          energyGJ: reservation.energyGJ,
          totalContractValueUsd: reservation.saleValueUsd,
          deliveryTerms: reservation.deliveryTerms,
          conditions: [...reservation.conditions],
          termsTemplateId: reservation.termsTemplateId,
          termsTemplateVersion: reservation.termsTemplateVersion,
          status: 'agreed',
          agreedAtMs,
          confirmationDueAtMs: agreedAtMs + workflow.confirmationDelayMs,
          confirmedAtMs: null,
          failedAtMs: null,
          failureReason: null,
          contractId: null,
        };
        state.agreements.push(agreement);
        state.agreementsById.set(agreement.id, agreement);
        state.reservations = state.reservations.filter(
          (candidate) => candidate.instructionId !== instruction.id,
        );
        instruction.status = 'completed';
        instruction.completedAtMs = agreedAtMs;
        instruction.agreementId = agreement.id;
        const commitment = commitmentFor(state, reservation.cargoId);
        state.commitments.set(reservation.cargoId, {
          ...commitment,
          state: COMMITMENT.committed,
          reservationInstructionId: null,
          agreementId: agreement.id,
          updatedAtMs: agreedAtMs,
        });
        recordAudit(state, {
          atMs: agreedAtMs,
          type: 'agreement-agreed',
          cargoId: reservation.cargoId,
          instructionId: instruction.id,
          agreementId: agreement.id,
          buyerId: agreement.buyerId,
          buyerName: agreement.buyerName,
          bidId: agreement.bidId,
          bidVersion: agreement.bidVersion,
        });
        recordAudit(state, {
          atMs: agreedAtMs,
          type: 'cargo-committed',
          cargoId: reservation.cargoId,
          instructionId: instruction.id,
          agreementId: agreement.id,
        });
      }
    } else if (instruction.type === 'submitDiversion') {
      const request = state.diversionRequests.find(
        (candidate) => candidate.instructionId === instruction.id,
      );
      if (!request) continue;
      if (
        request.state === 'requested' &&
        request.dispatchDueAtMs < request.acceptanceDueAtMs &&
        simTimeMs >= request.dispatchDueAtMs
      ) {
        request.state = 'awaiting_acceptance';
        request.stateChangedAtMs = request.dispatchDueAtMs;
        instruction.status = 'processing';
        instruction.processedAtMs = request.dispatchDueAtMs;
        recordAudit(state, {
          atMs: request.dispatchDueAtMs,
          type: 'diversion-awaiting-acceptance',
          cargoId: request.cargoId,
          instructionId: instruction.id,
          requestId: request.id,
          diversionId: request.diversionId,
          destinationPortId: request.destinationPortId,
        });
      }
      if (
        (request.state === 'requested' || request.state === 'awaiting_acceptance') &&
        simTimeMs >= request.acceptanceDueAtMs
      ) {
        const acceptance = state.config.diversionTerms;
        const outcome =
          acceptance.operationalAcceptance?.[request.destinationPortId] ??
          acceptance.defaultOutcome ??
          { outcome: 'accepted' };
        if (outcome.outcome === 'accepted') {
          request.state = 'effective';
          request.effectiveAtMs = request.acceptanceDueAtMs;
          request.stateChangedAtMs = request.acceptanceDueAtMs;
          request.reason = null;
          instruction.status = 'completed';
          instruction.completedAtMs = request.acceptanceDueAtMs;
          recordAudit(state, {
            atMs: request.acceptanceDueAtMs,
            type: 'diversion-effective',
            cargoId: request.cargoId,
            instructionId: instruction.id,
            requestId: request.id,
            diversionId: request.diversionId,
            destinationPortId: request.destinationPortId,
          });
        } else {
          request.state = 'refused';
          request.refusedAtMs = request.acceptanceDueAtMs;
          request.stateChangedAtMs = request.acceptanceDueAtMs;
          request.reason = outcome.reason ?? 'Operational acceptance refused (simulated)';
          instruction.status = 'completed';
          instruction.completedAtMs = request.acceptanceDueAtMs;
          recordAudit(state, {
            atMs: request.acceptanceDueAtMs,
            type: 'diversion-refused',
            cargoId: request.cargoId,
            instructionId: instruction.id,
            requestId: request.id,
            diversionId: request.diversionId,
            destinationPortId: request.destinationPortId,
            reason: request.reason,
          });
        }
      }
    }
  }

  for (const agreement of state.agreements) {
    if (agreement.status !== 'agreed' || simTimeMs < agreement.confirmationDueAtMs) continue;
    const confirmedAtMs = agreement.confirmationDueAtMs;
    agreement.status = 'confirmed';
    agreement.confirmedAtMs = confirmedAtMs;
    const contract = {
      id: `ctr-${agreement.instructionId}`,
      agreementId: agreement.id,
      instructionId: agreement.instructionId,
      cargoId: agreement.cargoId,
      cargoRevision: agreement.cargoRevision,
      buyerId: agreement.buyerId,
      buyerName: agreement.buyerName,
      destinationPortId: agreement.destinationPortId,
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
      confirmedAtMs,
      obligations: {
        deliverWholeCargoTo: agreement.destinationPortId,
        quantityBasis: agreement.quantityBasis,
        deliveryWindow: state.template.deliveryWindow,
        titleTransfer: state.template.titleTransfer,
        documentaryConfirmation: 'Recorded when the contract was confirmed',
      },
    };
    state.contracts.push(contract);
    agreement.contractId = contract.id;
    const commitment = commitmentFor(state, agreement.cargoId);
    state.commitments.set(agreement.cargoId, {
      ...commitment,
      contractId: contract.id,
      updatedAtMs: confirmedAtMs,
    });
    recordAudit(state, {
      atMs: confirmedAtMs,
      type: 'contract-confirmed',
      cargoId: agreement.cargoId,
      instructionId: agreement.instructionId,
      agreementId: agreement.id,
      contractId: contract.id,
    });
  }
}

export function nextEventTime(state, simTimeMs) {
  let next = Infinity;
  const consider = (time) => {
    if (Number.isFinite(time) && time > simTimeMs && time < next) next = time;
  };
  for (const tracked of state.trackedCargos.values()) {
    if (tracked.hasBid && tracked.scheduleApplied < tracked.schedule.length) {
      consider(tracked.schedule[tracked.scheduleApplied].atMs);
    }
    const latest = state.latestBidByCargo.get(tracked.cargoId);
    if (
      latest &&
      !state.expiryAudited.has(latest.id) &&
      latest.withdrawnAtMs == null &&
      latest.supersededAtMs == null
    ) {
      consider(latest.expiresAtMs);
    }
  }
  for (const right of state.diversions.values()) {
    if (state.closedDiversionAudited.has(right.id)) continue;
    const exercised = state.diversionRequests.some(
      (request) => request.diversionId === right.id && request.state === 'effective',
    );
    if (!exercised) consider(right.closesAtMs);
  }
  for (const instruction of state.instructions) {
    if (instruction.type === 'submitCargoSale') {
      if (
        instruction.status === 'received' &&
        instruction.processingDueAtMs < instruction.agreementDueAtMs
      ) {
        consider(instruction.processingDueAtMs);
      }
      if (instruction.status === 'received' || instruction.status === 'processing') {
        consider(instruction.agreementDueAtMs);
      }
    } else if (instruction.type === 'submitDiversion') {
      const request = state.diversionRequests.find(
        (candidate) => candidate.instructionId === instruction.id,
      );
      if (!request) continue;
      if (request.state === 'requested' && request.dispatchDueAtMs < request.acceptanceDueAtMs) {
        consider(request.dispatchDueAtMs);
      }
      if (request.state === 'requested' || request.state === 'awaiting_acceptance') {
        consider(request.acceptanceDueAtMs);
      }
    }
  }
  for (const agreement of state.agreements) {
    if (agreement.status === 'agreed') consider(agreement.confirmationDueAtMs);
  }
  return Number.isFinite(next) ? next : null;
}

export function computeLimitUsage(state, engineSnapshot, simTimeMs) {
  let uncommittedCargoEnergyGJ = 0;
  for (const cargo of Object.values(engineSnapshot?.cargos ?? {})) {
    if (cargo.status !== 'available') continue;
    const commitment = commitmentFor(state, cargo.id);
    if (commitment.state === COMMITMENT.uncommitted) {
      uncommittedCargoEnergyGJ += cargo.energyGJ;
    }
  }
  let agreedSaleValueUsd = 0;
  const buyerConcentrationUsd = {};
  for (const agreement of state.agreements) {
    if (agreement.status === 'failed') continue;
    agreedSaleValueUsd += agreement.totalContractValueUsd;
    buyerConcentrationUsd[agreement.buyerId] =
      (buyerConcentrationUsd[agreement.buyerId] ?? 0) + agreement.totalContractValueUsd;
  }
  for (const reservation of state.reservations) {
    agreedSaleValueUsd += reservation.saleValueUsd;
    buyerConcentrationUsd[reservation.buyerId] =
      (buyerConcentrationUsd[reservation.buyerId] ?? 0) + reservation.saleValueUsd;
  }
  let diversionCostUsd = 0;
  for (const request of state.diversionRequests) {
    if (
      request.state === 'requested' ||
      request.state === 'awaiting_acceptance' ||
      request.state === 'effective'
    ) {
      diversionCostUsd += request.chargeUsd;
    }
  }
  return {
    uncommittedCargoEnergyGJ,
    agreedSaleValueUsd,
    buyerConcentrationUsd,
    diversionCostUsd,
    computedAtMs: simTimeMs,
  };
}

export function checkProposalLimits(state, proposal, engineSnapshot, simTimeMs) {
  const usage = computeLimitUsage(state, engineSnapshot, simTimeMs);
  const limits = state.config.limits;
  const failures = [];
  const check = (key, resulting, limit, code, label) => {
    if (!Number.isFinite(limit) || resulting <= limit) return;
    failures.push({
      key,
      code,
      resulting,
      limit,
      message: `${label} ${resulting} would exceed the limit ${limit}`,
    });
  };
  if (proposal.type === 'submitCargoSale') {
    const cargo = engineSnapshot.cargos?.[proposal.cargoId];
    const commitment = commitmentFor(state, proposal.cargoId);
    let resultingEnergy = usage.uncommittedCargoEnergyGJ;
    if (cargo && cargo.status === 'available' && commitment.state === COMMITMENT.uncommitted) {
      resultingEnergy = Math.max(0, resultingEnergy - cargo.energyGJ);
    }
    check(
      'maxUncommittedCargoEnergyGJ',
      resultingEnergy,
      limits.maxUncommittedCargoEnergyGJ,
      'limit-uncommitted-cargo-energy',
      'Uncommitted cargo energy (GJ)',
    );
    check(
      'maxAgreedSaleValueUsd',
      usage.agreedSaleValueUsd + proposal.totalContractValueUsd,
      limits.maxAgreedSaleValueUsd,
      'limit-agreed-sale-value',
      'Aggregate agreed sale value (USD)',
    );
    const buyerExisting = usage.buyerConcentrationUsd[proposal.buyerId] ?? 0;
    check(
      'maxBuyerConcentrationUsd',
      buyerExisting + proposal.totalContractValueUsd,
      limits.maxBuyerConcentrationUsd,
      'limit-buyer-concentration',
      `Buyer concentration for ${proposal.buyerId} (USD)`,
    );
  } else if (proposal.type === 'submitDiversion') {
    check(
      'maxDiversionCostUsd',
      usage.diversionCostUsd + proposal.chargeUsd,
      limits.maxDiversionCostUsd,
      'limit-diversion-cost',
      'Diversion cost (USD)',
    );
  }
  return { ok: failures.length === 0, failures, usage };
}

export function commercialSnapshot(state, engineSnapshot, simTimeMs) {
  const bids = state.bids.map((bid) => ({
    ...bid,
    conditions: [...bid.conditions],
    status: deriveBidStatus(bid, simTimeMs),
  }));
  const diversions = [...state.diversions.values()].map((right) => ({
    ...right,
    eligibleDestinations: right.eligibleDestinations.map((destination) => ({ ...destination })),
    status: deriveDiversionRightStatus(right, state, simTimeMs),
  }));
  const instructions = state.instructions.map((instruction) => ({ ...instruction }));
  const agreements = state.agreements.map((agreement) => ({
    ...agreement,
    conditions: [...agreement.conditions],
  }));
  const contracts = state.contracts.map((contract) => ({
    ...contract,
    conditions: [...contract.conditions],
    obligations: { ...contract.obligations },
  }));
  const reservationRecords = state.reservations.map((reservation) => ({
    ...reservation,
    conditions: [...reservation.conditions],
  }));
  const commitments = {};
  for (const [cargoId, commitment] of state.commitments) {
    commitments[cargoId] = { ...commitment };
  }
  const usage = computeLimitUsage(state, engineSnapshot, simTimeMs);
  return {
    schemaVersion: COMMERCIAL_SCHEMA_VERSION,
    template: { ...state.template, conditions: [...state.template.conditions] },
    buyers: state.buyers.map((buyer) => ({ ...buyer })),
    bids,
    diversions,
    diversionRequests: state.diversionRequests.map((request) => ({ ...request })),
    instructions,
    agreements,
    contracts,
    reservations: reservationRecords,
    commitments,
    limits: { ...state.config.limits, usage },
    audit: state.audit.map((entry) => ({ ...entry })),
  };
}

export function createCommercialAuthority({
  simulator,
  scenarioData = scenario,
  seed = scenarioData.seed ?? 0,
}) {

  const state = createCommercialState({ scenarioData, seed });
  let simTimeMs = scenarioData.startTimeMs;
  let sequence = 0;
  let clock = { paused: false, speed: 1 };

  function engineAt(ms) {
    return simulator.snapshotAtSimulationTime(ms, 0, {
      diversions: effectiveDiversionsForEngine(state, ms),
    });
  }

  function sync() {
    const engine = engineAt(simTimeMs);
    ingestMarket(state, engine, simTimeMs);
    resolveTimeEvents(state, simTimeMs, engine);
  }

  function advanceTo(targetMs) {
    if (!Number.isFinite(targetMs)) throw new Error('simulation time must be finite');
    if (targetMs <= simTimeMs) {
      sync();
      return simTimeMs;
    }
    let guard = 0;
    while (guard < 100_000) {
      guard += 1;
      sync();
      const next = nextEventTime(state, simTimeMs);
      if (next == null || next > targetMs) break;
      simTimeMs = next;
    }
    simTimeMs = targetMs;
    sync();
    return simTimeMs;
  }

  function submitCommand(command) {
    sync();
    const engine = engineAt(simTimeMs);
    return processCommand(state, command, {
      engineSnapshot: engine,
      simTimeMs,
      scenarioData,
    });
  }

  function setClock(update = {}) {
    if (typeof update.paused === 'boolean') {
      clock = { ...clock, paused: update.paused };
    }
    if (update.speed != null) {
      if (!Number.isFinite(update.speed) || update.speed <= 0) {
        throw new Error('clock speed must be positive');
      }
      clock = { ...clock, speed: update.speed };
    }
    return { ...clock };
  }

  function emitSnapshot() {
    sync();
    const engine = engineAt(simTimeMs);
    sequence += 1;
    return {
      ...engine,
      id: `sim-${sequence}`,
      sequence,
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      scenarioVersion: scenarioData.version ?? 1,
      seed: state.seed,
      simTimeMs,
      rate: scenarioData.rate * clock.speed,
      clock: { ...clock, simTimeMs },
      commercial: commercialSnapshot(state, engine, simTimeMs),
    };
  }

  return {
    state,
    scenarioData,
    get simTimeMs() {
      return simTimeMs;
    },
    get clock() {
      return { ...clock };
    },
    advanceTo,
    submitCommand,
    setClock,
    emitSnapshot,
    engineSnapshotAt: engineAt,
  };
}

/**
 * Replay a recorded script of explicit advances and ordered commands.
 * A fresh authority is created from the scenario version, schema version, seed
 * and ordered steps; callers compare the resulting canonical snapshots.
 */
export function replayCommercialScript({
  simulator,
  scenarioData = scenario,
  seed = scenarioData.seed ?? 0,
  steps = [],
}) {
  const authority = createCommercialAuthority({ simulator, scenarioData, seed });
  const snapshots = [];
  for (const step of steps) {
    if (step.advanceMs != null) {
      authority.advanceTo(authority.simTimeMs + step.advanceMs);
    }
    if (step.command) authority.submitCommand(step.command);
    if (step.snapshot) snapshots.push(authority.emitSnapshot());
  }
  return { authority, snapshots };
}
