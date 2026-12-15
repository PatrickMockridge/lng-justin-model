import { DEFAULT_CARGO_PHYSICAL, scenario } from './scenario.js';
import {
  concatenateLines,
  distanceAtHours,
  haversineKm,
  hoursAtDistance,
  pointAt,
  positionAtHours,
  remainingHours,
  slicePath,
} from './paths.js';
import { createRouter } from './routing.js';

const HOUR_MS = 3_600_000;
const QUOTE_LIFETIME_MS = 5 * 60 * 1000;

function portPrice(scenarioData, portId, simTimeMs) {
  const base = scenarioData.market.basePriceUsdPerGj[portId] ?? 12.0;
  let seed = 0;
  for (const character of portId) seed += character.charCodeAt(0);
  const phase = simTimeMs / 86_400_000;
  return base + 0.28 * Math.sin(phase * 0.8 + seed * 0.07);
}

function roundMoney(value) {
  return Math.round(value / 10_000) * 10_000;
}

function cargoId(ship, cycleIndex) {
  return `${ship.id}-cargo-${cycleIndex}`;
}

function buildQuote(plan, cargo, simTimeMs, scenarioData) {
  const issueMs = Math.floor(simTimeMs / 60_000) * 60_000;
  const currentPrice = portPrice(scenarioData, plan.route.to, simTimeMs);
  const currentValue = cargo.energyGJ * currentPrice;
  const destinationValues = [
    { portId: plan.route.to, valueUsd: roundMoney(currentValue) },
    ...plan.alternatives.map((portId) => ({
      portId,
      valueUsd: roundMoney(cargo.energyGJ * portPrice(scenarioData, portId, simTimeMs)),
    })),
  ];
  let best = destinationValues[0];
  for (const destination of destinationValues) {
    if (destination.valueUsd > best.valueUsd) best = destination;
  }
  const current = destinationValues[0];
  return {
    id: `quote-${cargo.id}-${cargo.revision}-${issueMs}`,
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    issuedAtMs: issueMs,
    expiresAtMs: issueMs + QUOTE_LIFETIME_MS,
    currency: 'USD',
    unit: 'USD/GJ',
    unitPriceUsdPerGj: Math.round(currentPrice * 100) / 100,
    cargoValueUsd: current.valueUsd,
    optionValueUsd: roundMoney(Math.max(0, best.valueUsd - current.valueUsd)),
    bestDestinationPort: best.portId,
    destinations: destinationValues.map((destination) => ({
      ...destination,
      deltaVsCurrentUsd: destination.valueUsd - current.valueUsd,
    })),
  };
}

function buildCargo(plan, ship, segment, simTimeMs, scenarioData) {
  if (segment.type !== 'laden' || ship.cargoPolicy === 'none' || !ship.cargo) return null;
  const physicalSpec = ship.cargoPhysical ?? DEFAULT_CARGO_PHYSICAL;
  const baseEnergyGJ = Math.round(ship.cargo.volumeM3 * 21.7);
  const elapsedDays = Math.max(0, (simTimeMs - plan.ladenStartedMs) / 86_400_000);
  const remainingFraction = Math.max(0.5, 1 - physicalSpec.boilOffRatePerDay * elapsedDays);
  const initialTotalMoles = Math.round((baseEnergyGJ * 1_000_000_000) / physicalSpec.molarCalorificJPerMol);
  const totalMoles = Math.round(initialTotalMoles * remainingFraction);
  const cargo = {
    id: cargoId(ship, plan.cycleIndex),
    vesselId: ship.id,
    revision: 1,
    status: 'available',
    product: ship.cargo.grade,
    volumeM3: ship.cargo.volumeM3,
    energyGJ: Math.round(baseEnergyGJ * remainingFraction),
    loadPort: plan.route.from,
    loadedAtMs: plan.ladenStartedMs,
    destinationPort: plan.route.to,
    physical: {
      composition: [...physicalSpec.composition],
      pressurePa: physicalSpec.pressurePa,
      initialTotalMoles,
      totalMoles,
      boilOffMoles: initialTotalMoles - totalMoles,
      boilOffRatePerDay: physicalSpec.boilOffRatePerDay,
      elapsedDays,
    },
    optionality: null,
    quote: null,
  };
  if (ship.cargoPolicy === 'locked') {
    cargo.status = 'locked';
    return cargo;
  }
  if (ship.cargoPolicy === 'locking' && plan.distanceKm >= plan.lockAtKm) {
    cargo.status = 'locked';
    cargo.revision = 2;
    return cargo;
  }
  if (plan.diverted) {
    cargo.optionality = { open: false, exercised: true, effectiveDestinationPort: plan.divertedDestinationPortId };
  } else if (plan.junction) {
    if (plan.distanceKm < plan.junction.atKm) {
      const remaining =
        plan.junction.atHours - hoursAtDistance(plan.outbound, plan.distanceKm);
      const stem = slicePath(plan.outbound, plan.distanceKm, plan.junction.atKm);
      const alternatives = plan.alternativePorts.map((portId) => {
        const branch = plan.alternativeBranches[portId];
        return {
          portId,
          coordinates: concatenateLines(stem, branch.coordinates),
          canals: branch.canals,
        };
      });
      cargo.optionality = {
        open: true,
        junctionId: plan.junction.nodeId,
        closesAtMs: simTimeMs + remaining * HOUR_MS,
        alternatives,
      };
    } else {
      cargo.optionality = { open: false };
    }
  }
  cargo.quote = buildQuote(plan, cargo, simTimeMs, scenarioData);
  return cargo;
}

function segmentAt(plan, simSeconds) {
  const cycleSeconds = plan.cycleSeconds;
  const position = (((plan.ship.phase * cycleSeconds + simSeconds) % cycleSeconds) + cycleSeconds) % cycleSeconds;
  let remaining = position;
  for (let i = 0; i < plan.segments.length; i += 1) {
    const segment = plan.segments[i];
    if (remaining < segment.durationSeconds) {
      return {
        index: i,
        segment,
        localSeconds: remaining,
        cycleSecondsPosition: position,
        cycleIndex: Math.floor((plan.ship.phase * cycleSeconds + simSeconds) / cycleSeconds),
      };
    }
    remaining -= segment.durationSeconds;
  }
  const segment = plan.segments[plan.segments.length - 1];
  return {
    index: plan.segments.length - 1,
    segment,
    localSeconds: segment.durationSeconds,
    cycleSecondsPosition: position,
    cycleIndex: Math.floor((plan.ship.phase * cycleSeconds + simSeconds) / cycleSeconds),
  };
}

function createPlan(ship, router, scenarioData) {
  const via = ship.route.via ?? null;
  const outbound = router.plan({
    from: ship.route.from,
    to: ship.route.to,
    via,
    vessel: ship,
    condition: 'laden',
    dateMs: scenarioData.startTimeMs,
    speedKnots: ship.speedKnots,
  });
  const inbound = router.plan({
    from: ship.route.to,
    to: ship.route.from,
    vessel: ship,
    condition: 'ballast',
    dateMs: scenarioData.startTimeMs,
    speedKnots: ship.speedKnots,
  });
  const loadSeconds = scenarioData.dwellHours.load * 3600;
  const dischargeSeconds = scenarioData.dwellHours.discharge * 3600;
  const outboundSeconds = outbound.totalHours * 3600;
  const inboundSeconds = inbound.totalHours * 3600;
  const junction = via
    ? { nodeId: via, atKm: outbound.viaAtKm, atHours: outbound.viaAtHours }
    : null;
  const alternativeBranches = {};
  if (via) {
    for (const portId of ship.alternatives ?? []) {
      alternativeBranches[portId] = router.plan({
        from: via,
        to: portId,
        vessel: ship,
        condition: 'laden',
        dateMs: scenarioData.startTimeMs,
        speedKnots: ship.speedKnots,
      });
    }
  }
  const segments = [
    { type: 'load', durationSeconds: loadSeconds, path: outbound },
    { type: 'laden', durationSeconds: outboundSeconds, path: outbound },
    { type: 'discharge', durationSeconds: dischargeSeconds, path: inbound },
    { type: 'ballast', durationSeconds: inboundSeconds, path: inbound },
  ];
  return {
    ship,
    route: ship.route,
    outbound,
    inbound,
    junction,
    segments,
    alternatives: ship.alternatives ?? [],
    alternativePorts: ship.alternatives ?? [],
    alternativeBranches,
    cycleSeconds: loadSeconds + outboundSeconds + dischargeSeconds + inboundSeconds,
    loadSeconds,
    dischargeSeconds,
    outboundSeconds,
    inboundSeconds,
    hasCargo: Boolean(ship.cargo) && ship.cargoPolicy !== 'none',
    lockAtKm:
      ship.cargoPolicy === 'locking'
        ? Math.max(0, Math.min(1, ship.lockAtFraction ?? 0.2)) * outbound.totalKm
        : Infinity,
    ladenStartedMs: 0,
  };
}

function trackFor(plan, segment, distanceKm) {
  if (segment.type === 'laden' || segment.type === 'ballast') {
    return slicePath(segment.path, Math.max(0, distanceKm - 600), distanceKm);
  }
  const path = segment.type === 'load' ? plan.inbound : plan.outbound;
  return slicePath(path, Math.max(0, path.totalKm - 500), path.totalKm);
}

function navigationFor(plan, activeSegment, simTimeMs, remainingSeconds) {
  const { segment } = activeSegment;
  if (segment.type === 'laden') {
    return {
      status: 'underway',
      destinationPort: plan.route.to,
      etaMs: simTimeMs + Math.max(0, remainingSeconds) * 1000,
    };
  }
  if (segment.type === 'ballast') {
    return {
      status: 'underway',
      destinationPort: plan.route.from,
      etaMs: simTimeMs + Math.max(0, remainingSeconds) * 1000,
    };
  }
  if (segment.type === 'load') {
    return {
      status: plan.hasCargo ? 'loading' : 'moored',
      destinationPort: plan.route.to,
      etaMs: simTimeMs + (remainingSeconds + plan.outboundSeconds) * 1000,
    };
  }
  return {
    status: plan.hasCargo ? 'discharging' : 'moored',
    destinationPort: plan.route.from,
    etaMs: simTimeMs + (remainingSeconds + plan.inboundSeconds) * 1000,
  };
}

function remainingCanalTransits(path, distanceKm) {
  const remaining = [];
  for (const stage of path.stages ?? []) {
    if (stage.kind !== 'canal' || stage.endKm <= distanceKm) continue;
    const metadata = (path.canals ?? []).find((canal) => canal.canalId === stage.canalId);
    const coordinates = slicePath(
      path,
      Math.max(distanceKm, stage.startKm),
      stage.endKm,
    );
    remaining.push({
      ...(metadata ?? { canalId: stage.canalId, name: stage.canalId }),
      coordinates,
    });
  }
  return remaining;
}

export function createSimulator({
  routeData,
  canalsData,
  scenarioData = scenario,
  startedAtRealMs = Date.now(),
}) {
  if (!canalsData) throw new Error('canalsData is required');
  const router = createRouter(routeData, canalsData);
  const plans = scenarioData.ships.map((ship) => createPlan(ship, router, scenarioData));
  const ports = {};
  for (const [id, node] of Object.entries(routeData.nodes)) {
    if (node.kind === 'port' || node.kind === 'junction') {
      ports[id] = {
        id,
        name: node.name,
        country: node.country,
        coordinates: node.coordinates,
      };
    }
  }

  const divertedPlans = new Map();

  function segmentAtOffset(plan, offsetSeconds) {
    let remaining = offsetSeconds;
    for (let i = 0; i < plan.segments.length; i += 1) {
      const segment = plan.segments[i];
      if (remaining < segment.durationSeconds) {
        return {
          index: i,
          segment,
          localSeconds: remaining,
          cycleSecondsPosition: offsetSeconds,
        };
      }
      remaining -= segment.durationSeconds;
    }
    const segment = plan.segments[plan.segments.length - 1];
    return {
      index: plan.segments.length - 1,
      segment,
      localSeconds: segment.durationSeconds,
      cycleSecondsPosition: offsetSeconds,
    };
  }

  function divertedPlanFor(plan, destinationPortId) {
    if (!plan.route.via) return null;
    const key = `${plan.ship.id}>${destinationPortId}`;
    if (divertedPlans.has(key)) return divertedPlans.get(key);
    try {
      const outbound = router.plan({
        from: plan.route.from,
        to: destinationPortId,
        via: plan.route.via,
        vessel: plan.ship,
        condition: 'laden',
        dateMs: scenarioData.startTimeMs,
        speedKnots: plan.ship.speedKnots,
      });
      const inbound = router.plan({
        from: destinationPortId,
        to: plan.route.from,
        vessel: plan.ship,
        condition: 'ballast',
        dateMs: scenarioData.startTimeMs,
        speedKnots: plan.ship.speedKnots,
      });
      const loadSeconds = scenarioData.dwellHours.load * 3600;
      const dischargeSeconds = scenarioData.dwellHours.discharge * 3600;
      const outboundSeconds = outbound.totalHours * 3600;
      const inboundSeconds = inbound.totalHours * 3600;
      const derived = {
        ...plan,
        route: { ...plan.route, to: destinationPortId },
        outbound,
        inbound,
        junction: {
          nodeId: plan.route.via,
          atKm: outbound.viaAtKm,
          atHours: outbound.viaAtHours,
        },
        alternativePorts: [],
        alternativeBranches: {},
        cycleSeconds: loadSeconds + outboundSeconds + dischargeSeconds + inboundSeconds,
        loadSeconds,
        dischargeSeconds,
        outboundSeconds,
        inboundSeconds,
        diverted: true,
        divertedDestinationPortId: destinationPortId,
        lockAtKm:
          plan.ship.cargoPolicy === 'locking'
            ? Math.max(0, Math.min(1, plan.ship.lockAtFraction ?? 0.2)) * outbound.totalKm
            : Infinity,
      };
      divertedPlans.set(key, derived);
      return derived;
    } catch {
      return null;
    }
  }

  function buildSnapshot(simSeconds, simTimeMs, sequence, options = {}) {
    const effectiveDiversions = options.diversions ?? {};
    const vessels = [];
    const cargos = {};
    for (const basePlan of plans) {
      const { ship } = basePlan;
      const originalActive = segmentAt(basePlan, simSeconds);
      const originalCargoId =
        originalActive.segment.type === 'laden'
          ? cargoId(ship, originalActive.cycleIndex)
          : null;
      const diversion = originalCargoId ? effectiveDiversions[originalCargoId] : null;
      let plan = basePlan;
      let active = originalActive;
      if (
        diversion &&
        diversion.effectiveAtMs <= simTimeMs &&
        typeof diversion.destinationPortId === 'string'
      ) {
        const diverted = divertedPlanFor(basePlan, diversion.destinationPortId);
        if (diverted) {
          const offset = originalActive.cycleSecondsPosition % diverted.cycleSeconds;
          plan = diverted;
          active = {
            ...segmentAtOffset(diverted, offset),
            cycleIndex: originalActive.cycleIndex,
          };
        }
      }
      const { segment, localSeconds, cycleSecondsPosition, cycleIndex } = active;
      const remainingSeconds = Math.max(0, segment.durationSeconds - localSeconds);
      const loadedPlan = {
        ...plan,
        cycleIndex,
        ladenStartedMs: simTimeMs - (cycleSecondsPosition - plan.loadSeconds) * 1000,
      };
      let distanceKm = 0;
      let position;
      let routePath = null;
      if (segment.type === 'laden') {
        const hours = localSeconds / 3600;
        distanceKm = distanceAtHours(plan.outbound, hours);
        position = positionAtHours(plan.outbound, hours);
        routePath = plan.outbound;
      } else if (segment.type === 'ballast') {
        const hours = localSeconds / 3600;
        distanceKm = distanceAtHours(plan.inbound, hours);
        position = positionAtHours(plan.inbound, hours);
        routePath = plan.inbound;
      } else if (segment.type === 'load') {
        position = pointAt(plan.outbound, 0);
        routePath = plan.outbound;
      } else {
        position = pointAt(plan.outbound, plan.outbound.totalKm);
      }
      const cargo = buildCargo(
        { ...loadedPlan, distanceKm },
        ship,
        segment,
        simTimeMs,
        scenarioData,
      );
      if (cargo) cargos[cargo.id] = cargo;
      let route = null;
      if (segment.type === 'load') {
        const canalTransits = remainingCanalTransits(plan.outbound, 0);
        route = {
          destinationPort: plan.route.to,
          coordinates: plan.outbound.coordinates,
          distanceKm: plan.outbound.totalKm,
          durationHours: plan.outbound.totalHours,
          etaMs: simTimeMs + (remainingSeconds + plan.outboundSeconds) * 1000,
          canals: canalTransits.map(({ coordinates, ...canal }) => canal),
          canalSegments: canalTransits.map((canal) => ({
            canalId: canal.canalId,
            coordinates: canal.coordinates,
          })),
          denied: plan.outbound.denied,
        };
      } else if (segment.type === 'laden' || segment.type === 'ballast') {
        const path = routePath;
        const remainHours = remainingHours(path, distanceKm);
        const canalTransits = remainingCanalTransits(path, distanceKm);
        route = {
          destinationPort: segment.type === 'laden' ? plan.route.to : plan.route.from,
          coordinates: slicePath(path, distanceKm, path.totalKm),
          distanceKm: Math.max(0, path.totalKm - distanceKm),
          durationHours: remainHours,
          etaMs: simTimeMs + remainHours * HOUR_MS,
          canals: canalTransits.map(({ coordinates, ...canal }) => canal),
          canalSegments: canalTransits.map((canal) => ({
            canalId: canal.canalId,
            coordinates: canal.coordinates,
          })),
          denied: path.denied,
        };
      }
      const navigation = navigationFor(plan, active, simTimeMs, remainingSeconds);
      const condition = segment.type === 'ballast' ? 'ballast' : 'laden';
      const canalAccess =
        condition === 'ballast' ? plan.inbound.access : plan.outbound.access;
      vessels.push({
        id: ship.id,
        name: ship.name,
        imo: ship.imo,
        mmsi: ship.mmsi,
        flag: ship.flag,
        vesselType: ship.vesselType,
        vesselClass: ship.vesselClass,
        capacityM3: ship.capacityM3,
        dimensions: ship.dimensions,
        physical: ship.physical ? { ...ship.physical } : null,
        condition,
        canalAccess,
        position: {
          coordinates: position.coordinates,
          headingDeg: segment.type === 'laden' || segment.type === 'ballast' ? position.headingDeg : 0,
          speedKnots:
            segment.type === 'laden' || segment.type === 'ballast' ? ship.speedKnots : 0,
          observedAtMs: simTimeMs,
        },
        navigation,
        route,
        track: trackFor(plan, segment, distanceKm),
        cargoId: cargo?.id ?? null,
      });
    }
    return {
      id: `sim-${sequence}`,
      sequence,
      simTimeMs,
      scenario: scenarioData.name,
      rate: scenarioData.rate,
      ports,
      vessels,
      cargos,
    };
  }

  function snapshotAt(elapsedRealSeconds, sequence = Math.floor(elapsedRealSeconds), options = {}) {
    const simSeconds = elapsedRealSeconds * scenarioData.rate;
    const simTimeMs = scenarioData.startTimeMs + simSeconds * 1000;
    return buildSnapshot(simSeconds, simTimeMs, sequence, options);
  }

  function snapshotAtSimulationTime(simTimeMs, sequence = 0, options = {}) {
    const simSeconds = (simTimeMs - scenarioData.startTimeMs) / 1000;
    return buildSnapshot(simSeconds, simTimeMs, sequence, options);
  }

  return {
    scenario: scenarioData,
    startedAtRealMs,
    snapshotAt,
    snapshotAtSimulationTime,
    snapshotAfter(elapsedRealSeconds) {
      return snapshotAt(elapsedRealSeconds, Math.floor(elapsedRealSeconds));
    },
  };
}

export { haversineKm };
