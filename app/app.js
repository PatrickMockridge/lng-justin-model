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
import {
  diversionViewsForCargo,
  firmBidsView,
  latestFirmBid,
  workQueueView,
} from './model/commercial-view.js';
import {
  DEFAULT_ASSUMPTIONS,
  REQUIRED_ASSUMPTIONS,
  assumptionStatus,
  summarizeValuation,
  valuationRequestKey,
  valuationWorkerRequest,
} from './model/valuation.js';
import { createFleetMap } from './map/fleet-map.js';
import { createFleetList } from './components/fleet-list.js';
import { renderCargoBoard } from './components/cargo-board.js';
import { renderCargoInspector } from './components/cargo-inspector.js';
import { renderWorkQueue } from './components/work-queue.js';
import { renderTradeBook, renderTradeLoading } from './components/trade-book.js';
import { renderReviewSheet } from './components/review-sheet.js';
import { renderPositionTab } from './components/position-lanes.js';
import { morphHtml } from './components/morph.js';
import { contractCoverageView, offerReviewView } from './model/portfolio-view.js';
import { formatAge, formatUtc } from './components/format.js';
import { renderShipLoading, renderShipPanel } from './pages/ship-page.js';

function defaultAssumptionInputs() {
  return {
    forwardPriceUsdPerGj: String(DEFAULT_ASSUMPTIONS.forwardPriceUsdPerGj),
    fuelPriceUsdPerGj: String(DEFAULT_ASSUMPTIONS.fuelPriceUsdPerGj),
    discountFactor: String(DEFAULT_ASSUMPTIONS.discountFactor),
    seaTemperatureK: String(DEFAULT_ASSUMPTIONS.seaTemperatureK),
  };
}

function parseAssumptionInput(text) {
  if (typeof text !== 'string') return text;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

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
  localInstructions: [],
  review: null,
  assumptionInputs: defaultAssumptionInputs(),
  valuations: new Map(),
  clockPaused: false,
  clockSpeed: 1,
  runs: [],
  activeRunId: null,
  comparison: null,
  comparisonError: null,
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
  positionPanel: document.getElementById('position-panel'),
  positionWorkspace: document.getElementById('position-workspace'),
  tradePanel: document.getElementById('trade-panel'),
  fleetTabPanel: document.getElementById('fleet-tab-panel'),
  marketSearch: document.getElementById('market-search'),
  marketSort: document.getElementById('market-sort'),
  marketCount: document.getElementById('market-count'),
  cargoBoard: document.getElementById('cargo-board'),
  marketEmpty: document.getElementById('market-empty'),
  tradeBook: document.getElementById('trade-book'),
  workQueue: document.getElementById('work-queue'),
  workQueueCount: document.getElementById('work-queue-count'),
  workQueueEmpty: document.getElementById('work-queue-empty'),
  inspectorPanel: document.getElementById('inspector-panel'),
  inspectorContent: document.getElementById('inspector-content'),
  inspectorClose: document.getElementById('inspector-close'),
  feedPill: document.getElementById('feed-pill'),
  feedLabel: document.getElementById('feed-label'),
  feedClock: document.getElementById('feed-clock'),
  feedRate: document.getElementById('feed-rate'),
  feedAge: document.getElementById('feed-age'),
  feedSequence: document.getElementById('feed-sequence'),
  simPause: document.getElementById('sim-pause'),
  simSpeed: document.getElementById('sim-speed'),
  mapState: document.getElementById('map-state'),
  reviewOverlay: document.getElementById('review-overlay'),
  reviewSheet: document.getElementById('review-sheet'),
};

let map = null;
let feed = null;
let valuationClient = null;
let valuationRequestSeq = 0;

function createValuationClient() {
  if (typeof window !== 'undefined' && typeof window.__lngValuationFactory === 'function') {
    return window.__lngValuationFactory();
  }
  const worker = new Worker(new URL('./model/valuation-worker.js', import.meta.url), {
    type: 'module',
  });
  const pending = new Map();
  let nextId = 1;
  worker.onmessage = (event) => {
    const message = event.data;
    if (message?.type !== 'result') return;
    const waiter = pending.get(message.requestId);
    if (!waiter) return;
    pending.delete(message.requestId);
    waiter.resolve(message.result);
  };
  worker.onerror = () => {
    for (const waiter of pending.values()) {
      waiter.resolve({ status: 'error', error: 'valuation worker failed' });
    }
    pending.clear();
  };
  return {
    request(request) {
      return new Promise((resolve) => {
        const requestId = nextId;
        nextId += 1;
        pending.set(requestId, { resolve });
        worker.postMessage({ type: 'value', requestId, request });
      });
    },
    stop() {
      worker.terminate();
      pending.clear();
    },
  };
}

function assumptionsFromInputs() {
  const assumptions = { ...DEFAULT_ASSUMPTIONS };
  for (const definition of REQUIRED_ASSUMPTIONS) {
    assumptions[definition.key] = parseAssumptionInput(
      state.assumptionInputs[definition.key] ?? '',
    );
  }
  return assumptions;
}

function syncAssumptionInputs() {
  for (const input of document.querySelectorAll('[data-assumption-input]')) {
    if (document.activeElement === input) continue;
    const key = input.dataset.assumptionInput;
    const value = state.assumptionInputs[key] ?? '';
    if (input.value !== value) input.value = value;
  }
}

function ensureValuationForCargo(snapshot, cargoId) {
  if (!cargoId || !snapshot) return;
  const assumptions = assumptionsFromInputs();
  const key = valuationRequestKey({ snapshot, cargoId, assumptions });
  const existing = state.valuations.get(cargoId);
  if (existing && existing.key === key) return;
  const status = assumptionStatus(assumptions);
  if (!status.complete) {
    state.valuations.set(cargoId, {
      key,
      status: 'missing-assumptions',
      missing: status.missing,
    });
    return;
  }
  const request = valuationWorkerRequest({ snapshot, cargoId, assumptions });
  if (!request) {
    state.valuations.set(cargoId, { key, status: 'cargo-missing', missing: [] });
    return;
  }
  const requestToken = `${cargoId}:${key}:${valuationRequestSeq}`;
  valuationRequestSeq += 1;
  state.valuations.set(cargoId, {
    key,
    status: 'loading',
    token: requestToken,
    request,
  });
  const client = valuationClient;
  if (!client) return;
  client
    .request(request)
    .then((result) => {
      const current = state.valuations.get(cargoId);
      if (!current || current.token !== requestToken) return;
      if (result?.status === 'ok') {
        state.valuations.set(cargoId, {
          key,
          status: 'ok',
          token: requestToken,
          result,
        });
      } else if (result?.status === 'unavailable') {
        state.valuations.set(cargoId, {
          key,
          status:
            result.reason === 'missing-assumptions'
              ? 'missing-assumptions'
              : result.reason === 'missing-inputs'
                ? 'missing-inputs'
                : 'error',
          token: requestToken,
          missing: result.missing ?? [],
          error: result.reason === 'missing-inputs' ? null : result.reason,
        });
      } else {
        state.valuations.set(cargoId, {
          key,
          status: 'error',
          token: requestToken,
          error: result?.error ?? 'model unavailable',
        });
      }
      render();
    })
    .catch((error) => {
      const current = state.valuations.get(cargoId);
      if (!current || current.token !== requestToken) return;
      state.valuations.set(cargoId, {
        key,
        status: 'error',
        token: requestToken,
        error: error instanceof Error ? error.message : String(error),
      });
      render();
    });
}

function valuationViewForCargo(snapshot, connection, cargoId) {
  if (!cargoId) return { status: 'cargo-missing' };
  ensureValuationForCargo(snapshot, cargoId);
  const entry = state.valuations.get(cargoId);
  if (!entry) return { status: 'idle' };
  if (entry.status !== 'ok') {
    return {
      status: entry.status,
      missing: entry.missing ?? [],
      error: entry.error ?? null,
    };
  }
  const bid = latestFirmBid(snapshot, connection, cargoId);
  const summary = summarizeValuation({
    workerResult: entry.result,
    assumptions: entry.result.assumptions,
    inputs: entry.result.inputs,
    bid: bid && bid.amountVisible ? bid : null,
  });
  return { status: summary.status, summary, missing: [] };
}

function extrasForCargo(snapshot, connection, cargoId) {
  return {
    valuation: valuationViewForCargo(snapshot, connection, cargoId),
    assumptions: {
      ...DEFAULT_ASSUMPTIONS,
      ...assumptionsFromInputs(),
    },
    assumptionInputs: state.assumptionInputs,
    localInstructions: state.localInstructions,
  };
}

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
  elements.feedSequence.textContent = `SEQ ${connection?.lastSequence ?? snapshot?.sequence ?? '—'}`;
  if (!connection) {
    elements.feedAge.textContent = 'Waiting for data';
  } else if (connection.status === CONNECTION.live) {
    elements.feedAge.textContent = `Updated ${formatAge(Date.now() - connection.updatedAtMs)}`;
  } else if (connection.status === CONNECTION.stale) {
    elements.feedAge.textContent = `Not live · last ${formatAge(Date.now() - connection.updatedAtMs)}`;
  } else {
    elements.feedAge.textContent = 'No live feed';
  }
  const paused = snapshot?.clock?.paused ?? state.clockPaused;
  if (elements.simPause) {
    elements.simPause.textContent = paused ? 'Resume' : 'Pause';
    elements.simPause.setAttribute('aria-pressed', String(Boolean(paused)));
    elements.simPause.dataset.paused = String(Boolean(paused));
  }
  if (elements.simSpeed && document.activeElement !== elements.simSpeed) {
    const speed = snapshot?.clock?.speed ?? state.clockSpeed;
    if (String(speed) !== elements.simSpeed.value) elements.simSpeed.value = String(speed);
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
  for (const tab of elements.tabs) {
    const selected = tab.dataset.tab === state.tab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  elements.marketPanel.hidden = state.tab !== 'market';
  elements.positionPanel.hidden = state.tab !== 'position';
  elements.tradePanel.hidden = state.tab !== 'trade';
  elements.fleetTabPanel.hidden = state.tab !== 'fleet';
  if (state.tab === 'market') {
    elements.workspaceEyebrow.textContent = 'Simulated cargo book';
    elements.workspaceHeading.textContent = 'LNG cargo market';
    elements.workspaceLede.textContent =
      'Firm bids and clearly labelled reference observations across available cargos. Select a cargo to see its route, terms and advisory estimates.';
  } else if (state.tab === 'position') {
    elements.workspaceEyebrow.textContent = 'Trading-house book and scenario';
    elements.workspaceHeading.textContent = 'Position';
    elements.workspaceLede.textContent =
      'Volume contracts fix energy, route-locked voyages fix A → B, and spot cargoes fix the cargo. Originate a book, nominate cargoes within its clauses, and compare futures.';
  } else if (state.tab === 'trade') {
    elements.workspaceEyebrow.textContent = 'Simulated commitments';
    elements.workspaceHeading.textContent = 'Trade book';
    elements.workspaceLede.textContent =
      'Agreements, confirmed contracts, obligations and cargo commitment states from accepted snapshots.';
  } else {
    elements.workspaceEyebrow.textContent = 'Simulated fleet';
    elements.workspaceHeading.textContent = 'Fleet operations';
    elements.workspaceLede.textContent =
      'Positions, next ports and cargo state update as the fleet moves. Open a ship for its full record.';
  }
}

function renderWorkQueueSection() {
  if (!state.snapshot) {
    elements.workQueueCount.textContent = 'Waiting for snapshot';
    elements.workQueueEmpty.hidden = true;
    renderWorkQueue(elements.workQueue, []);
    return;
  }
  const items = workQueueView(state.snapshot, state.connection, state.localInstructions);
  renderWorkQueue(elements.workQueue, items);
  elements.workQueueCount.textContent = `${items.length} open item${items.length === 1 ? '' : 's'}`;
  elements.workQueueEmpty.hidden = items.length > 0;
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
  const cargoId = selected?.view?.cargo?.details?.id ?? null;
  renderCargoInspector(
    elements.inspectorContent,
    selected?.view ?? null,
    snapshot,
    connection,
    cargoId ? extrasForCargo(snapshot, connection, cargoId) : {},
  );
  return selected;
}

function renderReviewOverlay() {
  elements.reviewOverlay.hidden = !state.review || !state.snapshot;
  if (state.review && state.snapshot) {
    renderReviewSheet(elements.reviewSheet, state.review, state.snapshot, state.connection);
  }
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
  renderWorkQueueSection();
  renderReviewOverlay();

  if (!hasSnapshot) {
    elements.fleetCount.textContent = 'Waiting for fleet snapshot';
    elements.marketCount.textContent = 'Waiting for fleet snapshot';
    elements.fleetEmpty.hidden = true;
    elements.marketEmpty.hidden = true;
    renderTradeLoading(elements.tradeBook);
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
    const cargoId = view?.vessel.cargoId ?? null;
    renderShipPanel(
      elements.shipPanel,
      view,
      state.snapshot,
      state.connection,
      cargoId ? extrasForCargo(state.snapshot, state.connection, cargoId) : {},
    );
    syncAssumptionInputs();
    map?.update(state.snapshot, fleet.ships, state.shipId, {
      fit: true,
      live,
    });
    return;
  }

  if (state.tab === 'market') {
    document.title = 'LNG cargo desk · Justin model';
    const selected = renderMarketView(state.snapshot, state.connection);
    syncAssumptionInputs();
    map?.update(state.snapshot, fleet.ships, selected?.vessel.id ?? null, {
      fit: true,
      live,
    });
    return;
  }

  if (state.tab === 'position') {
    document.title = 'Position · LNG trading desk';
    morphHtml(
      elements.positionWorkspace,
      renderPositionTab(
        state.snapshot,
        state.connection,
        {
          runs: state.runs,
          activeRunId: state.activeRunId,
          comparison: state.comparison,
          comparisonError: state.comparisonError,
        },
      ),
    );
    syncAssumptionInputs();
    map?.update(state.snapshot, fleet.ships, null, { live });
    return;
  }

  if (state.tab === 'trade') {
    document.title = 'Trade book · LNG cargo desk';
    renderTradeBook(elements.tradeBook, state.snapshot, state.connection);
    syncAssumptionInputs();
    map?.update(state.snapshot, fleet.ships, null, { live });
    return;
  }

  document.title = 'Fleet operations · Justin model';
  renderFleetView(fleet);
  syncAssumptionInputs();
  map?.update(state.snapshot, filterFleet(fleet.ships, state.filters), null, {
    live,
  });
}

function acceptFeedUpdate(message) {
  if (Array.isArray(message?.runs)) state.runs = message.runs;
  if (message?.activeRunId) state.activeRunId = message.activeRunId;
  const current = { snapshot: state.snapshot, connection: state.connection };
  const next = acceptSnapshotFeed(current, message);
  if (next === current) return;
  state.snapshot = next.snapshot;
  state.connection = next.connection;
  if (next.snapshot?.clock) {
    state.clockPaused = Boolean(next.snapshot.clock.paused);
    state.clockSpeed = next.snapshot.clock.speed ?? state.clockSpeed;
  }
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

function makeInstructionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `instr-${crypto.randomUUID()}`;
  }
  return `instr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function openReview(kind, details) {
  state.review = {
    kind,
    ...details,
    instructionId: makeInstructionId(),
  };
  render();
  const submit = elements.reviewSheet.querySelector('[data-testid="review-submit"]');
  const cancel = elements.reviewSheet.querySelector('[data-testid="review-cancel"]');
  (submit && !submit.disabled ? submit : cancel)?.focus();
}

function closeReview() {
  state.review = null;
  render();
}

function addLocalInstruction(command) {
  if (!state.localInstructions.some((entry) => entry.id === command.id)) {
    state.localInstructions.push({
      ...command,
      sentAtRealMs: Date.now(),
      ack: null,
      ackError: null,
    });
  }
}

function sendLocalInstruction(command) {
  addLocalInstruction(command);
  if (!feed || typeof feed.sendCommand !== 'function') {
    const entry = state.localInstructions.find((candidate) => candidate.id === command.id);
    if (entry) entry.ackError = 'The feed adapter has no command port.';
    render();
    return Promise.resolve();
  }
  const entry = state.localInstructions.find((candidate) => candidate.id === command.id);
  if (entry) {
    entry.ack = null;
    entry.ackError = null;
  }
  render();
  return feed
    .sendCommand(command)
    .then((ack) => {
      const current = state.localInstructions.find((candidate) => candidate.id === command.id);
      if (current) {
        current.ack = ack;
        current.ackError = null;
      }
      render();
    })
    .catch((error) => {
      const current = state.localInstructions.find((candidate) => candidate.id === command.id);
      if (current) {
        current.ackError = error instanceof Error ? error.message : String(error);
      }
      render();
    });
}

function submitReview() {
  const review = state.review;
  const snapshot = state.snapshot;
  if (!review || !snapshot) return;
  if (review.kind === 'sale') {
    const bids = firmBidsView(snapshot, state.connection, review.cargoId).all;
    const bid = bids.find(
      (candidate) =>
        candidate.bidId === review.bidId && candidate.version === review.bidVersion,
    );
    if (!bid || !bid.actionable) {
      render();
      return;
    }
    state.review = null;
    render();
    sendLocalInstruction({
      id: review.instructionId,
      type: 'submitCargoSale',
      cargoId: review.cargoId,
      cargoRevision: bid.cargoRevision,
      bidId: bid.bidId,
      bidVersion: bid.version,
    });
    return;
  }
  if (review.kind === 'offer') {
    const offer = offerReviewView(
      snapshot,
      state.connection,
      review.offerId,
      review.offerVersion,
    );
    if (!offer || !offer.actionable) {
      render();
      return;
    }
    state.review = null;
    render();
    sendLocalInstruction({
      id: review.instructionId,
      type: 'acceptContractOffer',
      offerId: offer.offerId,
      offerVersion: offer.version,
    });
    return;
  }
  if (review.kind === 'nomination') {
    const coverage = contractCoverageView(snapshot, state.connection, review.cargoId);
    const role = coverage.roles.find((candidate) => candidate.role === review.role);
    const candidate = role?.candidates.find(
      (item) => item.contractId === review.contractId,
    );
    if (!candidate || !candidate.actionable) {
      render();
      return;
    }
    const cargo = snapshot.cargos?.[review.cargoId];
    state.review = null;
    render();
    sendLocalInstruction({
      id: review.instructionId,
      type: 'nominateCargoToContract',
      contractId: candidate.contractId,
      cargoId: review.cargoId,
      cargoRevision: cargo?.revision ?? null,
      role: review.role,
    });
    return;
  }
  if (review.kind === 'release') {
    const nomination = (snapshot.commercial?.nominations ?? []).find(
      (candidate) => candidate.id === review.nominationId,
    );
    if (
      state.connection?.status !== CONNECTION.live ||
      !nomination ||
      (nomination.state !== 'active' && nomination.state !== 'impaired')
    ) {
      render();
      return;
    }
    state.review = null;
    render();
    sendLocalInstruction({
      id: review.instructionId,
      type: 'releaseNomination',
      nominationId: nomination.id,
    });
    return;
  }
  const views = diversionViewsForCargo(snapshot, state.connection, review.cargoId);
  const view = views.find((candidate) => candidate.diversionId === review.diversionId);
  const destination = view?.destinations.find(
    (candidate) => candidate.portId === review.destinationPortId,
  );
  if (!view || !destination || !destination.actionable) {
    render();
    return;
  }
  state.review = null;
  render();
  sendLocalInstruction({
    id: review.instructionId,
    type: 'submitDiversion',
    cargoId: review.cargoId,
    cargoRevision: view.cargoRevision,
    diversionId: view.diversionId,
    destinationPortId: destination.portId,
  });
}

function retryInstruction(instructionId) {
  if (state.connection?.status !== CONNECTION.live) return;
  const entry = state.localInstructions.find((candidate) => candidate.id === instructionId);
  if (!entry) return;
  const { sentAtRealMs: _sent, ack: _ack, ackError: _error, ...command } = entry;
  sendLocalInstruction({ ...command, id: entry.id });
}

function selectCargo(cargoId) {
  if (!cargoId) return;
  state.cargoId = cargoId;
  state.tab = 'market';
  if (state.view === 'ship') location.hash = '#/';
  render();
}

function requestFeed(message) {
  if (!feed || typeof feed.request !== 'function') {
    return Promise.resolve({ ok: false, error: 'The feed does not support campaign requests.' });
  }
  return feed.request(message);
}

function advanceCheckpoint() {
  state.comparison = null;
  state.comparisonError = null;
  requestFeed({ type: 'advanceToCheckpoint' }).then((result) => {
    if (!result?.ok) state.comparisonError = result?.error ?? 'Could not advance the checkpoint.';
    render();
  });
}

function forkCheckpoint(button) {
  const trackId = document.querySelector('[data-role="fork-track"]')?.value ?? null;
  const forkAtMs = Number(button.dataset.forkAt);
  state.comparison = null;
  state.comparisonError = null;
  requestFeed({
    type: 'fork',
    parentRunId: state.activeRunId,
    forkAtMs,
    trackId,
    label: `Branch · ${new Date(forkAtMs).toISOString().slice(0, 16).replace('T', ' ')}`,
  }).then((result) => {
    if (!result?.ok) state.comparisonError = result?.error ?? 'Could not create the branch.';
    render();
  });
}

function switchRun(runId) {
  state.comparison = null;
  state.comparisonError = null;
  requestFeed({ type: 'switchRun', runId }).then((result) => {
    if (!result?.ok) state.comparisonError = result?.error ?? 'Could not switch run.';
    render();
  });
}

function compareRuns() {
  state.comparisonError = null;
  requestFeed({ type: 'compareRuns' }).then((result) => {
    if (!result?.ok) {
      state.comparisonError = result?.error ?? 'Could not compare runs.';
      state.comparison = null;
    } else {
      state.comparison = result.comparison;
    }
    render();
  });
}

function resetAssumptions() {
  state.assumptionInputs = defaultAssumptionInputs();
  state.valuations.clear();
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
  elements.simPause?.addEventListener('click', () => {
    const paused = !(state.snapshot?.clock?.paused ?? state.clockPaused);
    state.clockPaused = paused;
    if (feed && typeof feed.setClock === 'function') {
      feed
        .setClock({ paused, speed: state.clockSpeed })
        .then((clock) => {
          if (clock) {
            state.clockPaused = Boolean(clock.paused);
            state.clockSpeed = clock.speed ?? state.clockSpeed;
          }
          render();
        })
        .catch(() => render());
    }
    render();
  });
  elements.simSpeed?.addEventListener('change', (event) => {
    const speed = Number(event.target.value);
    state.clockSpeed = speed;
    if (feed && typeof feed.setClock === 'function') {
      const paused = state.snapshot?.clock?.paused ?? state.clockPaused;
      feed
        .setClock({ paused, speed })
        .then((clock) => {
          if (clock) {
            state.clockPaused = Boolean(clock.paused);
            state.clockSpeed = clock.speed ?? speed;
          }
          render();
        })
        .catch(() => render());
    }
    render();
  });
  document.addEventListener('click', (event) => {
    const actionElement = event.target.closest?.('[data-action]');
    if (actionElement) {
      const action = actionElement.dataset.action;
      if (action === 'review-sale') {
        openReview('sale', {
          cargoId: actionElement.dataset.cargoId,
          bidId: actionElement.dataset.bidId,
          bidVersion: Number(actionElement.dataset.bidVersion),
        });
        return;
      }
      if (action === 'review-diversion') {
        openReview('diversion', {
          cargoId: actionElement.dataset.cargoId,
          diversionId: actionElement.dataset.diversionId,
          destinationPortId: actionElement.dataset.destinationPort,
        });
        return;
      }
      if (action === 'review-offer') {
        openReview('offer', {
          offerId: actionElement.dataset.offerId,
          offerVersion: Number(actionElement.dataset.offerVersion),
        });
        return;
      }
      if (action === 'review-nomination') {
        openReview('nomination', {
          contractId: actionElement.dataset.contractId,
          cargoId: actionElement.dataset.cargoId,
          role: actionElement.dataset.role,
        });
        return;
      }
      if (action === 'review-release') {
        openReview('release', {
          nominationId: actionElement.dataset.nominationId,
          cargoId: actionElement.dataset.cargoId,
        });
        return;
      }
      if (action === 'advance-checkpoint') {
        advanceCheckpoint();
        return;
      }
      if (action === 'fork-checkpoint') {
        forkCheckpoint(actionElement);
        return;
      }
      if (action === 'switch-run') {
        switchRun(actionElement.dataset.runId);
        return;
      }
      if (action === 'compare-runs') {
        compareRuns();
        return;
      }
      if (action === 'submit-review') {
        submitReview();
        return;
      }
      if (action === 'close-review') {
        closeReview();
        return;
      }
      if (action === 'retry-instruction') {
        retryInstruction(actionElement.dataset.instructionId);
        return;
      }
      if (action === 'select-cargo') {
        selectCargo(actionElement.dataset.cargoId);
        return;
      }
      if (action === 'reset-assumptions') {
        resetAssumptions();
        return;
      }
    }
    if (event.target === elements.reviewOverlay) closeReview();
  });
  document.addEventListener('input', (event) => {
    const input = event.target.closest?.('[data-assumption-input]');
    if (!input) return;
    state.assumptionInputs[input.dataset.assumptionInput] = input.value;
    render();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.review) {
      event.preventDefault();
      closeReview();
    }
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
  valuationClient = createValuationClient();
  bindControls();
  render();
  void startMap();
  feed = createFeed();
  feed.start(acceptFeedUpdate);
  setInterval(() => {
    updateHeader();
    updateMapState();
  }, 1_000);
}

void init();
