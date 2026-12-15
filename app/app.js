import { createFeed } from './feed/create-feed.js';
import { CONNECTION } from './feed/contract.js';
import { fleetView, filterFleet, shipView } from './model/view.js';
import { acceptFeedUpdate as acceptSnapshotFeed } from './model/feed.js';
import { createFleetMap } from './map/fleet-map.js';
import { createFleetList } from './components/fleet-list.js';
import { formatAge, formatUtc } from './components/format.js';
import { renderShipLoading, renderShipPanel } from './pages/ship-page.js';

const state = {
  snapshot: null,
  connection: null,
  shipId: null,
  view: 'fleet',
  filters: { search: '', status: 'all', cargo: 'all' },
  mapError: null,
};

const elements = {
  workspace: document.getElementById('workspace'),
  fleetPanel: document.getElementById('fleet-panel'),
  shipPanel: document.getElementById('ship-panel'),
  fleetList: document.getElementById('fleet-list'),
  fleetCount: document.getElementById('fleet-count'),
  fleetEmpty: document.getElementById('fleet-empty'),
  search: document.getElementById('fleet-search'),
  statusFilter: document.getElementById('filter-status'),
  cargoFilter: document.getElementById('filter-cargo'),
  feedPill: document.getElementById('feed-pill'),
  feedLabel: document.getElementById('feed-label'),
  feedClock: document.getElementById('feed-clock'),
  feedRate: document.getElementById('feed-rate'),
  feedAge: document.getElementById('feed-age'),
  mapState: document.getElementById('map-state'),
};

let map = null;

function routeFromLocation() {
  const match = location.hash.match(/^#\/ships\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function navigateToShip(shipId) {
  location.hash = shipId ? `#/ships/${encodeURIComponent(shipId)}` : '#/';
}

function syncRoute({ animateMap = false } = {}) {
  const previousShip = state.shipId;
  state.shipId = routeFromLocation();
  state.view = state.shipId ? 'ship' : 'fleet';
  if (state.view === 'fleet' && map && previousShip) map.showFleetView();
  if (state.view === 'ship' && map && previousShip !== state.shipId) {
    map.resize();
  }
  if (animateMap) map?.resize();
  render();
}

function updateHeader() {
  const connection = state.connection;
  const snapshot = state.snapshot;
  let status = 'waiting';
  if (connection?.status) status = connection.status;
  elements.feedPill.dataset.status = status;
  elements.feedLabel.textContent =
    status === CONNECTION.closed ? 'Simulated feed closed' : 'Simulated feed';
  elements.feedClock.textContent = snapshot
    ? `SIM ${formatUtc(snapshot.simTimeMs)}`
    : 'Waiting for feed';
  elements.feedRate.textContent = snapshot?.rate ? `×${snapshot.rate}` : '—';
  if (!connection) {
    elements.feedAge.textContent = 'Waiting for data';
  } else if (connection.status === CONNECTION.live) {
    elements.feedAge.textContent = `Updated ${formatAge(Date.now() - connection.updatedAtMs)}`;
  } else if (connection.status === CONNECTION.stale) {
    elements.feedAge.textContent = `Not live · last ${formatAge(Date.now() - connection.updatedAtMs)}`;
  } else {
    elements.feedAge.textContent = 'No live feed';
  }
}

function updateMapState() {
  if (state.mapError) {
    elements.mapState.hidden = false;
    elements.mapState.textContent = 'Map unavailable · the fleet list still works';
    return;
  }
  if (state.snapshot && state.connection?.status !== CONNECTION.live) {
    elements.mapState.hidden = false;
    elements.mapState.textContent = 'Feed not live · showing last known positions';
    return;
  }
  elements.mapState.hidden = true;
}

const fleetList = createFleetList(elements.fleetList, {
  onSelect: navigateToShip,
});

function renderFleetView(fleet) {
  const visible = filterFleet(fleet.ships, state.filters);
  fleetList.update(visible);
  elements.fleetCount.textContent = `Showing ${visible.length} of ${fleet.ships.length} vessels`;
  elements.fleetEmpty.hidden = visible.length > 0;
}

function render() {
  const hasSnapshot = Boolean(state.snapshot);
  elements.workspace.dataset.view = state.view;
  elements.fleetPanel.hidden = state.view !== 'fleet';
  elements.shipPanel.hidden = state.view !== 'ship';

  updateHeader();
  updateMapState();

  if (!hasSnapshot) {
    elements.fleetCount.textContent = 'Waiting for fleet snapshot';
    elements.fleetEmpty.hidden = true;
    if (state.view === 'ship') renderShipLoading(elements.shipPanel);
    return;
  }

  const fleet = fleetView(state.snapshot, state.connection);
  if (state.view === 'fleet') {
    document.title = 'LNG fleet · Justin model';
    renderFleetView(fleet);
    map?.update(state.snapshot, filterFleet(fleet.ships, state.filters), null, {
      live: state.connection?.status === CONNECTION.live,
    });
  } else {
    const view = shipView(state.snapshot, state.shipId, state.connection);
    document.title = view ? `${view.vessel.name} · LNG fleet` : 'Vessel not found · LNG fleet';
    renderShipPanel(elements.shipPanel, view, state.snapshot, state.connection);
    map?.update(state.snapshot, fleet.ships, state.shipId, {
      fit: true,
      live: state.connection?.status === CONNECTION.live,
    });
  }
}

function acceptFeedUpdate(message) {
  const current = { snapshot: state.snapshot, connection: state.connection };
  const next = acceptSnapshotFeed(current, message);
  if (next === current) return;
  state.snapshot = next.snapshot;
  state.connection = next.connection;
  render();
}

function bindControls() {
  elements.search.addEventListener('input', (event) => {
    state.filters.search = event.target.value;
    render();
  });
  elements.statusFilter.addEventListener('change', (event) => {
    state.filters.status = event.target.value;
    render();
  });
  elements.cargoFilter.addEventListener('change', (event) => {
    state.filters.cargo = event.target.value;
    render();
  });
  window.addEventListener('hashchange', () => syncRoute({ animateMap: true }));
}

async function startMap() {
  try {
    map = await createFleetMap(document.getElementById('map'), {
      onSelectShip: navigateToShip,
    });
    render();
  } catch (error) {
    state.mapError = error;
    updateMapState();
  }
}

async function init() {
  state.shipId = routeFromLocation();
  state.view = state.shipId ? 'ship' : 'fleet';
  bindControls();
  render();
  void startMap();
  const feed = createFeed();
  feed.start(acceptFeedUpdate);
  setInterval(() => {
    updateHeader();
    updateMapState();
  }, 1_000);
}

void init();
