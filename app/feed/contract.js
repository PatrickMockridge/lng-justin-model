/**
 * The page reads complete, ordered fleet snapshots. A snapshot is the only
 * source of vessel positions, navigation status, routes, cargo state, firm
 * instruments and calculated amounts; the page never derives those from older
 * observations or from its own valuation model.
 *
 * Snapshot (schemaVersion 2):
 *   {
 *     schemaVersion, id, sequence, simTimeMs, scenario, scenarioVersion, seed,
 *     rate, clock, ports, vessels, cargos, commercial
 *   }
 *
 * Connection state is supplied separately:
 *   { status: 'live' | 'stale' | 'closed', updatedAtMs, lastSequence }
 *
 * Time fields in a snapshot are simulation-time epoch milliseconds. They are
 * used for ETAs, bid validity, instruction deadlines, diversion windows and
 * agreement confirmation. Connection state is knowledge about the feed, not
 * commercial state: losing it never changes what the authority did.
 */

export const SNAPSHOT_SCHEMA_VERSION = 2;
export const COMMERCIAL_SCHEMA_VERSION = 1;

export const CONNECTION = Object.freeze({
  live: 'live',
  stale: 'stale',
  closed: 'closed',
});

export const CARGO_STATUS = Object.freeze({
  available: 'available',
  locked: 'locked',
});

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeNumber(value) {
  return isFiniteNumber(value) && value >= 0;
}

function isString(value) {
  return typeof value === 'string' && value.length > 0;
}

export function isBidRecord(value) {
  return Boolean(
    isObject(value) &&
      isString(value.id) &&
      isString(value.bidId) &&
      Number.isInteger(value.version) &&
      value.version >= 1 &&
      isString(value.cargoId) &&
      Number.isInteger(value.cargoRevision) &&
      isString(value.buyerId) &&
      isString(value.buyerName) &&
      isString(value.destinationPortId) &&
      isFiniteNumber(value.priceUsdPerGj) &&
      isString(value.currency) &&
      isString(value.priceUnit) &&
      isString(value.priceBasis) &&
      isString(value.quantityBasis) &&
      isNonNegativeNumber(value.energyGJ) &&
      isNonNegativeNumber(value.totalContractValueUsd) &&
      isFiniteNumber(value.issuedAtMs) &&
      isFiniteNumber(value.expiresAtMs) &&
      value.expiresAtMs > value.issuedAtMs &&
      isString(value.deliveryTerms) &&
      Array.isArray(value.conditions) &&
      value.conditions.every((condition) => typeof condition === 'string') &&
      isString(value.status),
  );
}

export function isDiversionRight(value) {
  return Boolean(
    isObject(value) &&
      isString(value.id) &&
      isString(value.cargoId) &&
      Number.isInteger(value.cargoRevision) &&
      isString(value.junctionId) &&
      isFiniteNumber(value.closesAtMs) &&
      isNonNegativeNumber(value.chargeUsd) &&
      Array.isArray(value.eligibleDestinations) &&
      value.eligibleDestinations.length > 0 &&
      value.eligibleDestinations.every(
        (destination) =>
          isObject(destination) &&
          isString(destination.portId) &&
          isNonNegativeNumber(destination.chargeUsd),
      ) &&
      isString(value.status),
  );
}

export function isDiversionRequest(value) {
  return Boolean(
    isObject(value) &&
      isString(value.id) &&
      isString(value.instructionId) &&
      isString(value.cargoId) &&
      isString(value.destinationPortId) &&
      isFiniteNumber(value.requestedAtMs) &&
      isNonNegativeNumber(value.chargeUsd) &&
      ['requested', 'awaiting_acceptance', 'effective', 'refused'].includes(value.state),
  );
}

export function isInstructionRecord(value) {
  return Boolean(
    isObject(value) &&
      isString(value.id) &&
      ['submitCargoSale', 'submitDiversion'].includes(value.type) &&
      ['received', 'processing', 'rejected', 'completed'].includes(value.status) &&
      isFiniteNumber(value.receivedAtMs),
  );
}

export function isAgreementRecord(value) {
  return Boolean(
    isObject(value) &&
      isString(value.id) &&
      isString(value.instructionId) &&
      isString(value.cargoId) &&
      isString(value.buyerId) &&
      isString(value.destinationPortId) &&
      isFiniteNumber(value.totalContractValueUsd) &&
      isFiniteNumber(value.agreedAtMs) &&
      ['agreed', 'confirmed', 'failed'].includes(value.status),
  );
}

export function isContractRecord(value) {
  return Boolean(
    isObject(value) &&
      isString(value.id) &&
      isString(value.agreementId) &&
      isString(value.cargoId) &&
      isString(value.buyerId) &&
      isFiniteNumber(value.totalContractValueUsd) &&
      isFiniteNumber(value.confirmedAtMs) &&
      isObject(value.obligations),
  );
}

export function isCommercialSnapshot(value) {
  if (!isObject(value)) return false;
  if (value.schemaVersion !== COMMERCIAL_SCHEMA_VERSION) return false;
  if (!isObject(value.template) || !isString(value.template.id)) return false;
  if (!Array.isArray(value.buyers)) return false;
  if (!Array.isArray(value.bids) || !value.bids.every(isBidRecord)) return false;
  if (!Array.isArray(value.diversions) || !value.diversions.every(isDiversionRight)) {
    return false;
  }
  if (
    !Array.isArray(value.diversionRequests) ||
    !value.diversionRequests.every(isDiversionRequest)
  ) {
    return false;
  }
  if (!Array.isArray(value.instructions) || !value.instructions.every(isInstructionRecord)) {
    return false;
  }
  if (!Array.isArray(value.agreements) || !value.agreements.every(isAgreementRecord)) {
    return false;
  }
  if (!Array.isArray(value.contracts) || !value.contracts.every(isContractRecord)) {
    return false;
  }
  if (!Array.isArray(value.reservations)) return false;
  if (!isObject(value.commitments)) return false;
  if (!isObject(value.limits) || !isObject(value.limits.usage)) return false;
  if (!Array.isArray(value.audit)) return false;
  return true;
}

export function validateSnapshot(value) {
  const errors = [];
  if (!isObject(value)) return { ok: false, errors: ['snapshot is not an object'] };
  if (value.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${SNAPSHOT_SCHEMA_VERSION}`);
  }
  if (typeof value.id !== 'string') errors.push('id must be a string');
  if (!Number.isInteger(value.sequence)) errors.push('sequence must be an integer');
  if (!isFiniteNumber(value.simTimeMs)) errors.push('simTimeMs must be finite');
  if (!Array.isArray(value.vessels)) errors.push('vessels must be an array');
  if (!isObject(value.ports)) errors.push('ports must be an object');
  if (!isObject(value.cargos)) errors.push('cargos must be an object');
  if (!isCommercialSnapshot(value.commercial)) {
    errors.push('commercial must be a valid versioned commercial snapshot');
  }
  return { ok: errors.length === 0, errors };
}

export function isSnapshot(value) {
  return Boolean(
    isObject(value) &&
      value.schemaVersion === SNAPSHOT_SCHEMA_VERSION &&
      typeof value.id === 'string' &&
      Number.isInteger(value.sequence) &&
      typeof value.simTimeMs === 'number' &&
      Array.isArray(value.vessels) &&
      isObject(value.ports) &&
      isObject(value.cargos) &&
      isCommercialSnapshot(value.commercial),
  );
}
