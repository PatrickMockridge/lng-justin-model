/**
 * Advisory valuation presentation.
 *
 * The Rust core supplies conditional estimates for a cargo and a versioned
 * assumption set. This module builds the core case from the accepted
 * snapshot's physical state and the feed's diversion terms, and formats the
 * result as estimates under stated assumptions. It never writes a bid, a
 * limit, a route or an instruction, and missing inputs yield no value rather
 * than a default.
 */

export const MODEL_VERSION = 'justin-core-0.1.0';

export const DEFAULT_ASSUMPTIONS = Object.freeze({
  id: 'demo-advisory-assumptions-2026-12',
  version: 1,
  forwardPriceUsdPerGj: 9.0,
  fuelPriceUsdPerGj: 10.0,
  discountFactor: 0.9997,
  seaTemperatureK: 288.0,
});

export const REQUIRED_ASSUMPTIONS = Object.freeze([
  {
    key: 'forwardPriceUsdPerGj',
    label: 'Forward price',
    unit: 'USD/GJ',
    validate: (value) => Number.isFinite(value) && value >= 0,
    requirement: 'non-negative number',
  },
  {
    key: 'fuelPriceUsdPerGj',
    label: 'Bought fuel price',
    unit: 'USD/GJ',
    validate: (value) => Number.isFinite(value) && value >= 0,
    requirement: 'non-negative number',
  },
  {
    key: 'discountFactor',
    label: 'Discount factor per leg',
    unit: '',
    validate: (value) => Number.isFinite(value) && value > 0 && value <= 1,
    requirement: 'number in (0, 1]',
  },
  {
    key: 'seaTemperatureK',
    label: 'Sea temperature',
    unit: 'K',
    validate: (value) => Number.isFinite(value) && value > 0,
    requirement: 'positive number',
  },
]);

export function assumptionStatus(assumptions) {
  const missing = [];
  const normalized = {
    id: typeof assumptions?.id === 'string' && assumptions.id ? assumptions.id : 'custom',
    version:
      assumptions?.version != null && assumptions.version !== ''
        ? assumptions.version
        : 'unversioned',
  };
  for (const definition of REQUIRED_ASSUMPTIONS) {
    const raw = assumptions?.[definition.key];
    const value = typeof raw === 'number' ? raw : raw === '' || raw == null ? null : Number(raw);
    if (value == null || !Number.isFinite(value) || !definition.validate(value)) {
      missing.push({
        key: definition.key,
        label: definition.label,
        requirement: definition.requirement,
      });
    } else {
      normalized[definition.key] = value;
    }
  }
  return { complete: missing.length === 0, missing, normalized };
}

function cargoPhysicalComplete(physical) {
  return Boolean(
    physical &&
      Array.isArray(physical.composition) &&
      physical.composition.length === 4 &&
      physical.composition.every((value) => Number.isFinite(value) && value >= 0) &&
      Number.isFinite(physical.totalMoles) &&
      physical.totalMoles > 0 &&
      Number.isFinite(physical.pressurePa) &&
      physical.pressurePa > 0,
  );
}

function vesselPhysicalComplete(physical) {
  return Boolean(
    physical &&
      Number.isFinite(physical.tankUaWPerK) &&
      physical.tankUaWPerK >= 0 &&
      Number.isFinite(physical.propulsionPowerW) &&
      physical.propulsionPowerW >= 0 &&
      Number.isInteger(physical.substeps) &&
      physical.substeps > 0 &&
      Number.isFinite(physical.reliquefactionCapacityMolPerS) &&
      physical.reliquefactionCapacityMolPerS >= 0 &&
      Number.isFinite(physical.reliquefactionWorkJPerMol) &&
      physical.reliquefactionWorkJPerMol >= 0 &&
      Number.isFinite(physical.reliquefactionEfficiency) &&
      physical.reliquefactionEfficiency >= 0 &&
      physical.reliquefactionEfficiency <= 1,
  );
}

export function advisoryHubs(snapshot, cargo) {
  const hubs = [cargo.destinationPort];
  const commercial = snapshot.commercial ?? {};
  const right = (commercial.diversions ?? []).find(
    (candidate) => candidate.cargoId === cargo.id,
  );
  const exercised = (commercial.diversionRequests ?? []).some(
    (request) => request.cargoId === cargo.id && request.state === 'effective',
  );
  if (
    right &&
    !exercised &&
    snapshot.simTimeMs < right.closesAtMs &&
    cargo.revision === right.cargoRevision
  ) {
    for (const destination of right.eligibleDestinations ?? []) {
      if (!hubs.includes(destination.portId)) hubs.push(destination.portId);
    }
  }
  return hubs;
}

export function buildCoreCase({ snapshot, cargo, vessel, assumptions }) {
  const status = assumptionStatus(assumptions);
  if (!status.complete) {
    return {
      ok: false,
      reason: 'missing-assumptions',
      missing: status.missing,
    };
  }
  const missingInputs = [];
  if (!cargo) missingInputs.push({ key: 'cargo', label: 'Cargo record' });
  if (!vessel) missingInputs.push({ key: 'vessel', label: 'Vessel record' });
  if (cargo && !cargoPhysicalComplete(cargo.physical)) {
    missingInputs.push({ key: 'cargo.physical', label: 'Cargo physical state' });
  }
  if (vessel && !vesselPhysicalComplete(vessel.physical)) {
    missingInputs.push({ key: 'vessel.physical', label: 'Vessel physical parameters' });
  }
  const durationHours = vessel?.route?.durationHours;
  if (!Number.isFinite(durationHours) || durationHours <= 0) {
    missingInputs.push({ key: 'vessel.route.durationHours', label: 'Remaining route duration' });
  }
  if (missingInputs.length) {
    return { ok: false, reason: 'missing-inputs', missing: missingInputs };
  }
  const normalized = status.normalized;
  const hubs = advisoryHubs(snapshot, cargo);
  const portNames = Object.fromEntries(
    hubs.map((portId) => [portId, snapshot.ports?.[portId]?.name ?? portId]),
  );
  const pricesPerJ = Object.fromEntries(
    hubs.map((portId) => [portId, normalized.forwardPriceUsdPerGj / 1_000_000_000]),
  );
  const fuelPricePerJ = normalized.fuelPriceUsdPerGj / 1_000_000_000;
  const caseDocument = {
    ship: {
      tank_ua_w_per_k: vessel.physical.tankUaWPerK,
      propulsion_power_w: vessel.physical.propulsionPowerW,
      substeps: vessel.physical.substeps,
      reliquefaction_capacity_mol_per_s: vessel.physical.reliquefactionCapacityMolPerS,
      reliquefaction_work_j_per_mol: vessel.physical.reliquefactionWorkJPerMol,
      reliquefaction_efficiency: vessel.physical.reliquefactionEfficiency,
    },
    conditions: {
      duration_s: durationHours * 3600,
      sea_temperature_k: normalized.seaTemperatureK,
    },
    cargo: {
      composition: [...cargo.physical.composition],
      total_moles: cargo.physical.totalMoles,
      pressure_pa: cargo.physical.pressurePa,
    },
    network: {
      locations: ['at_sea', ...hubs],
      hubs,
      edges: { at_sea: hubs },
    },
    market: {
      nodes: [
        {
          prices_per_j: pricesPerJ,
          fuel_price_per_j: fuelPricePerJ,
          discount_factor: normalized.discountFactor,
          branches: [],
        },
      ],
      root: 0,
    },
    location: 'at_sea',
    market_node: 0,
  };
  return {
    ok: true,
    caseDocument,
    assumptions: normalized,
    inputs: {
      modelVersion: MODEL_VERSION,
      cargoId: cargo.id,
      cargoRevision: cargo.revision,
      vesselId: vessel.id,
      energyGJ: cargo.energyGJ,
      volumeM3: cargo.volumeM3,
      composition: [...cargo.physical.composition],
      totalMoles: cargo.physical.totalMoles,
      pressurePa: cargo.physical.pressurePa,
      remainingRouteHours: durationHours,
      hubs: hubs.map((portId) => ({ portId, portName: portNames[portId] })),
      seaTemperatureK: normalized.seaTemperatureK,
    },
  };
}

function bestAlternativeToHub(alternatives, hub) {
  let best = null;
  for (const alternative of alternatives ?? []) {
    if (alternative?.action?.next_location !== hub) continue;
    if (!best || alternative.value > best.value) best = alternative;
  }
  return best;
}

export function summarizeValuation({
  workerResult,
  assumptions,
  inputs,
  bid = null,
}) {
  const evaluation = workerResult?.evaluation;
  if (!evaluation?.option || !evaluation?.decision) {
    return { status: 'unavailable', reason: 'model-error' };
  }
  const option = evaluation.option;
  const decision = evaluation.decision;
  const fuelPricePerJ = (assumptionStatus(assumptions).normalized.fuelPriceUsdPerGj ?? 0) / 1_000_000_000;
  const forwardPricePerJ =
    (assumptionStatus(assumptions).normalized.forwardPriceUsdPerGj ?? 0) / 1_000_000_000;
  const byHub = Object.entries(option.by_hub ?? {})
    .map(([portId, valueUsd]) => {
      const portName =
        inputs?.hubs?.find((hub) => hub.portId === portId)?.portName ?? portId;
      const alternative = bestAlternativeToHub(decision.alternatives, portId);
      const costUsd = alternative
        ? alternative.ledger.propulsion_energy_purchased_j * fuelPricePerJ
        : null;
      return {
        portId,
        portName,
        valueUsd,
        costUsd,
        selected: decision.selected?.action?.next_location === portId,
      };
    })
    .sort((a, b) => b.valueUsd - a.valueUsd);
  const values = byHub.map((hub) => hub.valueUsd);
  const range = values.length
    ? { lowUsd: Math.min(...values), highUsd: Math.max(...values) }
    : null;
  let breakEven = null;
  let bidComparison = null;
  if (bid && bid.totalContractValueUsd != null && bid.priceUsdPerGj != null) {
    const targetHub = bid.destinationPortId;
    const hub = byHub.find((candidate) => candidate.portId === targetHub) ?? null;
    const alternative = bestAlternativeToHub(decision.alternatives, targetHub);
    if (hub && alternative && forwardPricePerJ > 0) {
      const costUsd = alternative.ledger.propulsion_energy_purchased_j * fuelPricePerJ;
      const denominator = alternative.value + costUsd;
      if (denominator > 0) {
        const breakEvenPerJ =
          (forwardPricePerJ * (bid.totalContractValueUsd + costUsd)) / denominator;
        breakEven = {
          destinationPortId: targetHub,
          destinationPortName: hub.portName,
          forwardPriceUsdPerGj: breakEvenPerJ * 1_000_000_000,
          bidTotalValueUsd: bid.totalContractValueUsd,
          modelValueUsd: alternative.value,
        };
        bidComparison = {
          destinationPortId: targetHub,
          destinationPortName: hub.portName,
          bidTotalValueUsd: bid.totalContractValueUsd,
          modelValueUsd: alternative.value,
          differenceUsd: alternative.value - bid.totalContractValueUsd,
        };
      }
    }
  }
  return {
    status: 'ok',
    estimate: {
      flexibleValueUsd: option.full,
      bestSingleHubValueUsd: option.best_single_hub,
      destinationFlexibilityUsd: option.flexibility,
      byHub,
      range,
      marginalBogValueUsdPerMol: workerResult.marginalBogValueUsdPerMol,
      breakEven,
      bidComparison,
    },
    modelVersion: workerResult.modelVersion ?? MODEL_VERSION,
    assumptionSetId: assumptions?.id ?? 'custom',
    assumptionSetVersion: assumptions?.version ?? 'unversioned',
    assumptions: assumptionStatus(assumptions).normalized,
    inputs,
    calculatedAtSimTimeMs: workerResult.calculatedAtSimTimeMs ?? null,
    calculatedAtRealMs: workerResult.calculatedAtRealMs ?? null,
  };
}

export function valuationWorkerRequest({
  snapshot,
  cargoId,
  assumptions,
}) {
  const vessel = snapshot.vessels.find((candidate) => candidate.cargoId === cargoId) ?? null;
  const cargo = cargoId ? snapshot.cargos?.[cargoId] ?? null : null;
  if (!cargo || !vessel) return null;
  return {
    cargoId,
    cargoRevision: cargo.revision,
    modelVersion: MODEL_VERSION,
    assumptions,
    snapshot: {
      simTimeMs: snapshot.simTimeMs,
      ports: snapshot.ports,
      commercial: snapshot.commercial,
    },
    cargo,
    vessel,
  };
}

export function valuationRequest({
  snapshot,
  cargoId,
  assumptions,
}) {
  const vessel = snapshot.vessels.find((candidate) => candidate.cargoId === cargoId) ?? null;
  const cargo = cargoId ? snapshot.cargos?.[cargoId] ?? null : null;
  if (!cargo || !vessel) {
    return { ok: false, reason: 'cargo-missing', missing: [] };
  }
  const built = buildCoreCase({ snapshot, cargo, vessel, assumptions });
  if (!built.ok) return built;
  return {
    ok: true,
    request: {
      cargoId,
      cargoRevision: cargo.revision,
      simTimeMs: snapshot.simTimeMs,
      caseDocument: built.caseDocument,
      assumptions: built.assumptions,
      inputs: built.inputs,
      modelVersion: MODEL_VERSION,
    },
  };
}

export function valuationRequestKey({ snapshot, cargoId, assumptions }) {
  const status = assumptionStatus(assumptions);
  const cargo = cargoId ? snapshot.cargos?.[cargoId] : null;
  const right = (snapshot.commercial?.diversions ?? []).find(
    (candidate) => candidate.cargoId === cargoId,
  );
  const exercised = (snapshot.commercial?.diversionRequests ?? []).some(
    (request) => request.cargoId === cargoId && request.state === 'effective',
  );
  return JSON.stringify({
    cargoId,
    cargoRevision: cargo?.revision ?? null,
    destinationPort: cargo?.destinationPort ?? null,
    routeHoursBucket: Math.round(
      (snapshot.vessels.find((vessel) => vessel.cargoId === cargoId)?.route?.durationHours ??
        0) / 6,
    ),
    diversionOpen: Boolean(right && !exercised && snapshot.simTimeMs < right.closesAtMs),
    diversionDestinations: right?.eligibleDestinations?.map((destination) => destination.portId) ?? [],
    assumptions: status.normalized,
    missing: status.missing.map((item) => item.key),
    timeBucket: Math.floor((snapshot.simTimeMs ?? 0) / (6 * 3_600_000)),
  });
}
