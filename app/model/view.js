import { CARGO_STATUS, CONNECTION } from '../feed/contract.js';
import { commitmentView, latestFirmBid } from './commercial-view.js';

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
  const lastKnown = connection?.status !== CONNECTION.live;
  if (!cargo) {
    return {
      kind: 'none',
      statusLabel: 'No cargo',
      lastKnown,
      note: lastKnown
        ? 'No cargo was attached to this vessel in the last accepted snapshot.'
        : 'No cargo record is attached to this vessel.',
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
      statusLabel: lastKnown ? 'Last known · locked' : 'Locked',
      lastKnown,
      note: lastKnown
        ? `This cargo was locked to ${details.destinationPortName} in the last accepted snapshot. No optionality or live price is offered.`
        : `This cargo is locked to ${details.destinationPortName}. No optionality or live price is offered.`,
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
      remainingMs: Math.max(0, cargo.optionality.closesAtMs - snapshot.simTimeMs),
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
          remainingMs: Math.max(0, cargo.quote.expiresAtMs - snapshot.simTimeMs),
          currency: cargo.quote.currency,
          unit: cargo.quote.unit,
          unitPriceUsdPerGj: cargo.quote.unitPriceUsdPerGj,
          cargoValueUsd: cargo.quote.cargoValueUsd,
          optionValueUsd: optionState === 'open' ? cargo.quote.optionValueUsd : null,
          diversionValueUsd: optionState === 'open' ? cargo.quote.optionValueUsd : null,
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
    statusLabel: lastKnown ? 'Last known' : 'Available',
    lastKnown,
    note: lastKnown
      ? 'Cargo state from the last accepted snapshot. Prices and diversion terms are withheld while the feed is not live.'
      : 'Cargo is available and not locked.',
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

export function cargoBoardView(snapshot, connection) {
  const rows = [];
  for (const vessel of snapshot.vessels) {
    if (!vessel.cargoId) continue;
    const cargo = snapshot.cargos[vessel.cargoId];
    if (!cargo) continue;
    const view = buildCargoView(cargo, snapshot, connection);
    if (view.kind !== 'available') continue;
    const price = view.price;
    const diversionOpen = view.optionalityReason === 'open' && Boolean(view.optionality);
    const bid = latestFirmBid(snapshot, connection, cargo.id);
    const commitment = commitmentView(snapshot, cargo.id);
    rows.push({
      cargoId: cargo.id,
      vesselId: vessel.id,
      vesselName: vessel.name,
      imo: vessel.imo,
      loadPortName: view.details.loadPortName,
      destinationPortName: view.details.destinationPortName,
      energyGJ: cargo.energyGJ,
      volumeM3: cargo.volumeM3,
      statusLabel: view.statusLabel,
      lastKnown: view.lastKnown,
      price,
      priceReason: view.priceReason,
      optionalityOpen: diversionOpen,
      optionalityReason: view.optionalityReason,
      quoteRemainingMs: price?.remainingMs ?? null,
      windowRemainingMs: diversionOpen ? view.optionality.remainingMs : null,
      diversionValueUsd:
        price && diversionOpen ? price.diversionValueUsd : null,
      bestDestinationName: price?.bestDestinationName ?? null,
      canals: (vessel.route?.canals ?? []).map((canal) => canal.name),
      commitmentState: commitment.state,
      commitmentStateLabel: commitment.stateLabel,
      firmBid: bid
        ? {
            bidId: bid.bidId,
            version: bid.version,
            buyerName: bid.buyerName,
            statusLabel: bid.statusLabel,
            validity: bid.validity,
            blockCode: bid.blockCode,
            blockDetail: bid.blockDetail,
            actionable: bid.actionable,
            amountVisible: bid.amountVisible,
            priceUsdPerGj: bid.priceUsdPerGj,
            totalContractValueUsd: bid.totalContractValueUsd,
            remainingMs: bid.remainingMs,
            expiresAtMs: bid.expiresAtMs,
            destinationPortName: bid.destinationPortName,
          }
        : null,
    });
  }
  return rows;
}

function descending(value) {
  return Number.isFinite(value) ? value : -Infinity;
}

function compareNames(a, b) {
  return a.vesselName.localeCompare(b.vesselName) || a.cargoId.localeCompare(b.cargoId);
}

function byWindow(a, b) {
  const aOpen = a.optionalityOpen && a.windowRemainingMs != null;
  const bOpen = b.optionalityOpen && b.windowRemainingMs != null;
  if (aOpen !== bOpen) return aOpen ? -1 : 1;
  if (aOpen && bOpen && a.windowRemainingMs !== b.windowRemainingMs) {
    return a.windowRemainingMs - b.windowRemainingMs;
  }
  return (
    descending(b.price?.cargoValueUsd) - descending(a.price?.cargoValueUsd) ||
    compareNames(a, b)
  );
}

export function sortCargoBoard(rows, { search = '', sort = 'window' } = {}) {
  const term = search.trim().toLowerCase();
  const visible = rows.filter((row) => {
    if (!term) return true;
    return [
      row.vesselName,
      row.imo,
      row.loadPortName,
      row.destinationPortName,
      row.bestDestinationName ?? '',
      row.canals.join(' '),
    ]
      .join(' ')
      .toLowerCase()
      .includes(term);
  });
  const comparators = {
    window: byWindow,
    value: (a, b) =>
      descending(b.price?.cargoValueUsd) - descending(a.price?.cargoValueUsd) ||
      compareNames(a, b),
    diversion: (a, b) =>
      descending(b.diversionValueUsd) - descending(a.diversionValueUsd) ||
      compareNames(a, b),
    price: (a, b) =>
      descending(b.price?.unitPriceUsdPerGj) -
        descending(a.price?.unitPriceUsdPerGj) || compareNames(a, b),
    vessel: compareNames,
  };
  return visible.sort(comparators[sort] ?? byWindow);
}
