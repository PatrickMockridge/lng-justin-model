/**
 * Pure contract-kind, flexibility and nomination rules.
 *
 * The authority asks these functions before mutating state; the page asks the
 * same functions to explain a disabled control. A contract fixes one thing —
 * energy over a period (volume), a route on a vessel (voyage) or a named cargo
 * (spot) — and states explicitly what may still change through its origin and
 * destination policies.
 */

export const CONTRACT_KIND = Object.freeze({
  volume: 'volume',
  voyage: 'voyage',
  spot: 'spot',
});

export const CONTRACT_SIDE = Object.freeze({
  supply: 'supply',
  demand: 'demand',
  movement: 'movement',
});

export const NOMINATION_ROLE = Object.freeze({
  source: 'source',
  movement: 'movement',
  delivery: 'delivery',
});

export const NOMINATION_STATE = Object.freeze({
  active: 'active',
  impaired: 'impaired',
  fulfilled: 'fulfilled',
  released: 'released',
  expired: 'expired',
});

export const POLICY_CHOOSER = Object.freeze({
  none: 'none',
  house: 'house',
  counterparty: 'counterparty',
});

export const ROLE_FOR_SIDE = Object.freeze({
  [CONTRACT_SIDE.supply]: NOMINATION_ROLE.source,
  [CONTRACT_SIDE.demand]: NOMINATION_ROLE.delivery,
  [CONTRACT_SIDE.movement]: NOMINATION_ROLE.movement,
});

export function fixedPolicy(portIds) {
  const ports = [...new Set(portIds)];
  return Object.freeze({
    mode: 'fixed',
    portIds: Object.freeze(ports),
    chooser: POLICY_CHOOSER.none,
  });
}

export function flexiblePolicy(portIds, chooser = POLICY_CHOOSER.house) {
  const ports = [...new Set(portIds)];
  return Object.freeze({
    mode: 'flexible',
    portIds: Object.freeze(ports),
    chooser,
  });
}

export function isPolicy(value) {
  return Boolean(
    value &&
      (value.mode === 'fixed' || value.mode === 'flexible') &&
      Array.isArray(value.portIds) &&
      value.portIds.length > 0 &&
      value.portIds.every((portId) => typeof portId === 'string' && portId.length > 0) &&
      Object.values(POLICY_CHOOSER).includes(value.chooser),
  );
}

export function policyAllows(policy, portId) {
  return Boolean(policy && Array.isArray(policy.portIds) && policy.portIds.includes(portId));
}

export function roleForContract(contract) {
  return ROLE_FOR_SIDE[contract.side] ?? null;
}

export function isLiveNomination(nomination) {
  return (
    nomination.state === NOMINATION_STATE.active ||
    nomination.state === NOMINATION_STATE.impaired
  );
}

export function isCountedNomination(nomination) {
  return isLiveNomination(nomination) || nomination.state === NOMINATION_STATE.fulfilled;
}

export function nominationsForCargo(nominations, cargoId, role = null) {
  return nominations.filter(
    (nomination) =>
      nomination.cargoId === cargoId && (role == null || nomination.role === role),
  );
}

export function liveNominationFor(nominations, cargoId, role) {
  return (
    nominations.find(
      (nomination) =>
        nomination.cargoId === cargoId &&
        nomination.role === role &&
        isLiveNomination(nomination),
    ) ?? null
  );
}

export function nominationsForContract(nominations, contractId) {
  return nominations.filter((nomination) => nomination.contractId === contractId);
}

export function coveredEnergyGJ(contract, nominations) {
  if (contract.kind !== CONTRACT_KIND.volume) return 0;
  const role = roleForContract(contract);
  return nominationsForContract(nominations, contract.id)
    .filter((nomination) => nomination.role === role && isCountedNomination(nomination))
    .reduce((sum, nomination) => sum + (nomination.energyGJ ?? 0), 0);
}

export function maximumContractEnergyGJ(contract) {
  const tolerance = Math.max(0, contract.tolerancePct ?? 0);
  return contract.quantityGJ * (1 + tolerance / 100);
}

export function remainingContractEnergyGJ(contract, nominations) {
  if (contract.kind !== CONTRACT_KIND.volume) return null;
  return maximumContractEnergyGJ(contract) - coveredEnergyGJ(contract, nominations);
}

function withinWindow(contract, simTimeMs) {
  if (!contract.window) return true;
  if (contract.window.fromMs != null && simTimeMs < contract.window.fromMs) return false;
  if (contract.window.toMs != null && simTimeMs > contract.window.toMs) return false;
  return true;
}

export function contractWindowOpen(contract, simTimeMs) {
  return withinWindow(contract, simTimeMs);
}

function geographyForRole(contract, cargo) {
  if (contract.kind === CONTRACT_KIND.spot) {
    if (cargo.id !== contract.cargoId) return { code: 'contract-cargo-mismatch' };
    if (policyAllows(contract.originPolicy, cargo.loadPort) === false) {
      return { code: 'origin-not-allowed' };
    }
    if (
      contract.destinationPortId &&
      cargo.destinationPort !== contract.destinationPortId
    ) {
      return { code: 'destination-not-planned' };
    }
    return { code: null };
  }
  if (!policyAllows(contract.originPolicy, cargo.loadPort)) {
    return { code: 'origin-not-allowed' };
  }
  if (!policyAllows(contract.destinationPolicy, cargo.destinationPort)) {
    return { code: 'destination-not-allowed' };
  }
  if (contract.kind === CONTRACT_KIND.voyage) {
    if (contract.vesselId && contract.vesselId !== cargo.vesselId) {
      return { code: 'voyage-vessel-mismatch' };
    }
    if (contract.loadPortId && contract.loadPortId !== cargo.loadPort) {
      return { code: 'origin-not-allowed' };
    }
    if (contract.dischargePortId && contract.dischargePortId !== cargo.destinationPort) {
      return { code: 'destination-not-planned' };
    }
  }
  return { code: null };
}

export function nominationEligibility({
  contract,
  cargo,
  role,
  nominations,
  simTimeMs,
  deliveryReserved = false,
}) {
  if (!contract) return { ok: false, code: 'contract-not-found' };
  if (!cargo) return { ok: false, code: 'cargo-missing' };
  if (!Object.values(CONTRACT_KIND).includes(contract.kind)) {
    return { ok: false, code: 'contract-kind-unknown' };
  }
  if (contract.status && contract.status !== 'active') {
    return { ok: false, code: 'contract-not-active' };
  }
  if (role !== roleForContract(contract)) return { ok: false, code: 'role-mismatch' };
  if (!withinWindow(contract, simTimeMs)) return { ok: false, code: 'contract-window-closed' };
  if (cargo.status !== 'available' && contract.kind !== CONTRACT_KIND.spot) {
    return { ok: false, code: 'cargo-locked' };
  }
  if (liveNominationFor(nominations, cargo.id, role)) {
    return { ok: false, code: 'role-occupied' };
  }
  if (role === NOMINATION_ROLE.delivery && deliveryReserved) {
    return { ok: false, code: 'delivery-reserved' };
  }
  const geography = geographyForRole(contract, cargo);
  if (geography.code) return { ok: false, code: geography.code };
  if (contract.kind === CONTRACT_KIND.volume) {
    const remaining = remainingContractEnergyGJ(contract, nominations);
    if (cargo.energyGJ > remaining) {
      return { ok: false, code: 'quantity-exceeded' };
    }
  }
  return { ok: true, code: null };
}

/**
 * The destination policies of every live contract a cargo serves must admit
 * the destination. A route-locked voyage is simply the strictest such policy.
 */
export function destinationBlockedByNomination({
  contractsById,
  nominations,
  cargoId,
  destinationPortId,
}) {
  for (const nomination of nominationsForCargo(nominations, cargoId)) {
    if (!isLiveNomination(nomination)) continue;
    const contract = contractsById.get(nomination.contractId);
    if (!contract) continue;
    if (!policyAllows(contract.destinationPolicy, destinationPortId)) {
      return {
        code: 'diversion-contract-locked',
        contractId: contract.id,
        contractKind: contract.kind,
        reason: `${contract.kind === CONTRACT_KIND.voyage ? 'Route-locked voyage' : 'Contract'} ${contract.id} does not permit destination ${destinationPortId}`,
      };
    }
  }
  return null;
}

export function impairmentForNomination(nomination, contract, cargo) {
  if (!contract) return 'contract-missing';
  if (!cargo) return null;
  if (nomination.cargoRevision !== cargo.revision) return 'cargo-revision-changed';
  const geography = geographyForRole(contract, cargo);
  if (geography.code) return geography.code;
  return null;
}

export function nominationEnergyForCargo(cargo) {
  return cargo.energyGJ;
}
