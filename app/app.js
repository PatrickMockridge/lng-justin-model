import { createFeed } from './feed/create-feed.js';
import { CONNECTION } from './feed/contract.js';
import {
  cargoBoardView,
  fleetView,
  filterFleet,
  shipView,
  sortCargoBoard,
} from './model/view.js';
import { acceptFeedUpdate as acceptSnapshotFeed } from './model/feed.js';
import { createFleetMap } from './map/fleet-map.js';
import { createFleetList } from './components/fleet-list.js';
import { renderCargoBoard } from './components/cargo-board.js';
import { renderCargoInspector } from './components/cargo-inspector.js';
import { formatAge, formatUtc } from './components/format.js';
import { renderShipLoading, renderShipPanel } from './pages/ship-page.js';

const state = {
  snapshot: null,
  connection: null,
  shipId: null,
  cargoId: null,
  tab: 'market',
  view: 'fleet',
  filters: { search: '', status: 'all', cargo: 'all' },
  marketFilters: { search: '', sort: 'window' },
  mapError: null,
  inspectorShown: false,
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
  workspaceEyebrow: document.getElementById('workspace-eyebrow'),
  workspaceHeading: document.getElementById('workspace-heading'),
  workspaceLede: document.getElementById('workspace-lede'),
  tabs: [...document.querySelectorAll('.panel-tabs [role="tab"]')],
  marketPanel: document.getElementById('market-panel'),
  fleetTabPanel: document.getElementById('fleet-tab-panel'),
  marketSearch: document.getElementById('market-search'),
  marketSort: document.getElementById('market-sort'),
  marketCount: document.getElementById('market-count'),
  cargoBoard: document.getElementById('cargo-board'),
  marketEmpty: document.getElementById('market-empty'),
  inspectorPanel: document.getElementById('inspector-panel'),
  inspectorContent: document.getElementById('inspector-content'),
  inspectorClose: document.getElementById('inspector-close'),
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

function selectedCargoContext(snapshot, connection) {
  if (!state.cargoId) return null;
  const vessel = snapshot.vessels.find((candidate) => candidate.cargoId === state.cargoId);
  if (!vessel) return null;
  const view = shipView(snapshot, vessel.id, connection);
  return view ? { vessel, view } : null;
}

function syncRoute({ animateMap = false } = {}) {
  const previousShip = state.shipId;
  state.shipId = routeFromLocation();
  state.view = state.shipId ? 'ship' : 'fleet';
  if (state.view === 'ship') state.cargoId = null;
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

function renderTabs() {
  const market = state.tab === 'market';
  for (const tab of elements.tabs) {
    const selected = tab.dataset.tab === state.tab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  elements.marketPanel.hidden = !market;
  elements.fleetTabPanel.hidden = market;
  elements.workspaceEyebrow.textContent = market ? 'Simulated cargo book' : 'Simulated fleet';
  elements.workspaceHeading.textContent = market ? 'LNG cargo market' : 'Fleet operations';
  elements.workspaceLede.textContent = market
    ? 'Compare indicative prices, diversion value and deadlines across available cargos. Select a cargo to see its route and terms.'
    : 'Positions, next ports and cargo state update as the fleet moves. Open a ship for its full record.';
}

function renderFleetView(fleet) {
  const visible = filterFleet(fleet.ships, state.filters);
  fleetList.update(visible);
  elements.fleetCount.textContent = `Showing ${visible.length} of ${fleet.ships.length} vessels`;
  elements.fleetEmpty.hidden = visible.length > 0;
}

function renderMarketView(snapshot, connection) {
  const rows = sortCargoBoard(
    cargoBoardView(snapshot, connection),
    state.marketFilters,
  );
  renderCargoBoard(elements.cargoBoard, rows, state.cargoId);
  elements.marketCount.textContent = `Showing ${rows.length} available cargo${rows.length === 1 ? '' : 's'}`;
  elements.marketEmpty.hidden = rows.length > 0;

  const selected = selectedCargoContext(snapshot, connection);
  if (!selected) state.cargoId = null;
  renderCargoInspector(elements.inspectorContent, selected?.view ?? null, snapshot);
  return selected;
}

function render() {
  const hasSnapshot = Boolean(state.snapshot);
  const shipViewMode = state.view === 'ship';
  elements.workspace.dataset.view = state.view;
  elements.fleetPanel.hidden = shipViewMode;
  elements.shipPanel.hidden = !shipViewMode;
  if (!shipViewMode) renderTabs();

  updateHeader();
  updateMapState();

  if (!hasSnapshot) {
    elements.fleetCount.textContent = 'Waiting for fleet snapshot';
    elements.marketCount.textContent = 'Waiting for fleet snapshot';
    elements.fleetEmpty.hidden = true;
    elements.marketEmpty.hidden = true;
    if (shipViewMode) renderShipLoading(elements.shipPanel);
    return;
  }

  const fleet = fleetView(state.snapshot, state.connection);
  const live = state.connection?.status === CONNECTION.live;
  const showInspector = !shipViewMode && state.tab === 'market' && Boolean(state.cargoId);
  const inspectorOpen = showInspector && Boolean(selectedCargoContext(state.snapshot, state.connection));
  elements.inspectorPanel.hidden = !inspectorOpen;
  elements.workspace.dataset.inspector = inspectorOpen ? 'open' : 'closed';
  if (state.inspectorShown !== inspectorOpen) {
    state.inspectorShown = inspectorOpen;
    map?.resize();
  }

  if (shipViewMode) {
    const view = shipView(state.snapshot, state.shipId, state.connection);
    document.title = view ? `${view.vessel.name} · LNG fleet` : 'Vessel not found · LNG fleet';
    renderShipPanel(elements.shipPanel, view, state.snapshot, state.connection);
    map?.update(state.snapshot, fleet.ships, state.shipId, {
      fit: true,
      live,
    });
    return;
  }

  if (state.tab === 'market') {
    document.title = 'LNG cargo market · Justin model';
    const selected = renderMarketView(state.snapshot, state.connection);
    map?.update(state.snapshot, fleet.ships, selected?.vessel.id ?? null, {
      fit: true,
      live,
    });
    return;
  }

  document.title = 'Fleet operations · Justin model';
  renderFleetView(fleet);
  map?.update(state.snapshot, filterFleet(fleet.ships, state.filters), null, {
    live,
  });
}

function acceptFeedUpdate(message) {
  const current = { snapshot: state.snapshot, connection: state.connection };
  const next = acceptSnapshotFeed(current, message);
  if (next === current) return;
  state.snapshot = next.snapshot;
  state.connection = next.connection;
  render();
}

function setTab(tab) {
  if (state.tab === tab) return;
  state.tab = tab;
  state.cargoId = null;
  state.inspectorShown = false;
  if (tab === 'fleet') map?.showFleetView();
  render();
}

function bindControls() {
  for (const tab of elements.tabs) {
    tab.addEventListener('click', () => setTab(tab.dataset.tab));
  }
  elements.marketSearch.addEventListener('input', (event) => {
    state.marketFilters.search = event.target.value;
    render();
  });
  elements.marketSort.addEventListener('change', (event) => {
    state.marketFilters.sort = event.target.value;
    render();
  });
  elements.cargoBoard.addEventListener('click', (event) => {
    const row = event.target.closest('.cargo-row');
    if (!row) return;
    state.cargoId = state.cargoId === row.dataset.cargoId ? null : row.dataset.cargoId;
    render();
  });
  elements.inspectorClose.addEventListener('click', () => {
    state.cargoId = null;
    render();
  });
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
