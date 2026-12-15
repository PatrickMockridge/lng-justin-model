import { CARGO_STATUS, CONNECTION } from '../feed/contract.js';

const NAVIGATION_LABELS = {
  underway: 'Under way',
  loading: 'Loading',
  discharging: 'Discharging',
  moored: 'Moored',
};

const CARGO_LABELS = {
  available: 'Available',
  locked: 'Locked',
};

export function navigationLabel(status) {
  return NAVIGATION_LABELS[status] ?? 'Status unavailable';
}

export function cargoStatusLabel(status) {
  return CARGO_LABELS[status] ?? 'No cargo';
}

function portName(snapshot, portId) {
  return snapshot.ports?.[portId]?.name ?? portId ?? 'Unknown port';
}

export function quoteStatus(cargo, quote, snapshot, connection) {
  if (cargo.status !== CARGO_STATUS.available) return 'locked';
  if (connection?.status !== CONNECTION.live) return 'stale-connection';
  if (!quote) return 'missing';
  if (quote.cargoId !== cargo.id || quote.cargoRevision !== cargo.revision) {
    return 'superseded';
  }
  if (snapshot.simTimeMs < quote.issuedAtMs) return 'not-yet-valid';
  if (snapshot.simTimeMs >= quote.expiresAtMs) return 'expired';
  return 'ok';
}

export function optionalityStatus(cargo, connection) {
  if (cargo.status !== CARGO_STATUS.available) return 'locked';
  if (connection?.status !== CONNECTION.live) return 'stale-connection';
  if (!cargo.optionality) return 'none';
  return cargo.optionality.open ? 'open' : 'closed';
}

function cargoDetails(cargo, snapshot) {
  return {
    id: cargo.id,
    status: cargo.status,
    statusLabel: cargoStatusLabel(cargo.status),
    product: cargo.product,
    volumeM3: cargo.volumeM3,
    energyGJ: cargo.energyGJ,
    loadPort: cargo.loadPort,
    loadPortName: portName(snapshot, cargo.loadPort),
    loadedAtMs: cargo.loadedAtMs,
    destinationPort: cargo.destinationPort,
    destinationPortName: portName(snapshot, cargo.destinationPort),
  };
}

export function buildCargoView(cargo, snapshot, connection) {
  if (!cargo) {
    return {
      kind: 'none',
      statusLabel: 'No cargo',
      note: 'No cargo record is attached to this vessel.',
      price: null,
      priceReason: null,
      optionality: null,
      optionalityReason: null,
      details: null,
    };
  }

  const details = cargoDetails(cargo, snapshot);
  if (cargo.status === CARGO_STATUS.locked) {
    return {
      kind: 'locked',
      statusLabel: 'Locked',
      note: `This cargo is locked to ${details.destinationPortName}. No optionality or live price is offered.`,
      price: null,
      priceReason: 'locked',
      optionality: null,
      optionalityReason: 'locked',
      details,
    };
  }

  const quoteState = quoteStatus(cargo, cargo.quote, snapshot, connection);
  const optionState = optionalityStatus(cargo, connection);
  const destinationValues = new Map(
    (cargo.quote?.destinations ?? []).map((destination) => [destination.portId, destination]),
  );

  let optionality = null;
  if (optionState === 'open') {
    optionality = {
      open: true,
      junctionId: cargo.optionality.junctionId,
      junctionName: portName(snapshot, cargo.optionality.junctionId),
      closesAtMs: cargo.optionality.closesAtMs,
      alternatives: cargo.optionality.alternatives.map((alternative) => {
        const value = destinationValues.get(alternative.portId);
        return {
          portId: alternative.portId,
          portName: portName(snapshot, alternative.portId),
          coordinates: alternative.coordinates,
          canals: alternative.canals ?? [],
          valueUsd: quoteState === 'ok' ? value?.valueUsd ?? null : null,
          deltaVsCurrentUsd: quoteState === 'ok' ? value?.deltaVsCurrentUsd ?? null : null,
        };
      }),
    };
  }

  const price =
    quoteState === 'ok'
      ? {
          quoteId: cargo.quote.id,
          issuedAtMs: cargo.quote.issuedAtMs,
          expiresAtMs: cargo.quote.expiresAtMs,
          currency: cargo.quote.currency,
          unit: cargo.quote.unit,
          unitPriceUsdPerGj: cargo.quote.unitPriceUsdPerGj,
          cargoValueUsd: cargo.quote.cargoValueUsd,
          optionValueUsd: optionState === 'open' ? cargo.quote.optionValueUsd : null,
          bestDestinationPort: cargo.quote.bestDestinationPort,
          bestDestinationName: portName(snapshot, cargo.quote.bestDestinationPort),
          destinations: cargo.quote.destinations.map((destination) => ({
            portId: destination.portId,
            portName: portName(snapshot, destination.portId),
            valueUsd: destination.valueUsd,
            deltaVsCurrentUsd: destination.deltaVsCurrentUsd,
          })),
        }
      : null;

  return {
    kind: 'available',
    statusLabel: 'Available',
    note: 'Cargo is available and not locked.',
    price,
    priceReason: quoteState,
    optionality,
    optionalityReason: optionState,
    details,
  };
}

export function shipView(snapshot, shipId, connection) {
  const vessel = snapshot.vessels.find((candidate) => candidate.id === shipId);
  if (!vessel) return null;
  const cargo = vessel.cargoId ? snapshot.cargos[vessel.cargoId] ?? null : null;
  return {
    vessel: {
      ...vessel,
      navigationStatusLabel: navigationLabel(vessel.navigation.status),
      destinationName: portName(snapshot, vessel.navigation.destinationPort),
    },
    cargo: buildCargoView(cargo, snapshot, connection),
    portFor: (portId) => portName(snapshot, portId),
  };
}

export function fleetView(snapshot, connection) {
  const ships = snapshot.vessels
    .map((vessel) => {
      const cargo = vessel.cargoId ? snapshot.cargos[vessel.cargoId] ?? null : null;
      return {
        id: vessel.id,
        name: vessel.name,
        imo: vessel.imo,
        flag: vessel.flag,
        coordinates: vessel.position.coordinates,
        headingDeg: vessel.position.headingDeg,
        speedKnots: vessel.position.speedKnots,
        navigationStatus: vessel.navigation.status,
        navigationStatusLabel: navigationLabel(vessel.navigation.status),
        destinationName: portName(snapshot, vessel.navigation.destinationPort),
        etaMs: vessel.navigation.etaMs,
        cargoStatus: cargo?.status ?? 'none',
        cargoStatusLabel: cargoStatusLabel(cargo?.status),
        cargoId: cargo?.id ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    ships,
    live: connection?.status === CONNECTION.live,
    connectionStatus: connection?.status ?? 'stale',
  };
}

export function filterFleet(ships, { search = '', status = 'all', cargo = 'all' } = {}) {
  const term = search.trim().toLowerCase();
  return ships.filter((ship) => {
    if (status !== 'all' && ship.navigationStatus !== status) return false;
    if (cargo !== 'all' && ship.cargoStatus !== cargo) return false;
    if (!term) return true;
    return `${ship.name} ${ship.imo} ${ship.flag}`.toLowerCase().includes(term);
  });
}
