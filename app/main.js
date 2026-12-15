import { WORLD_PATH } from './world-path.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_W = 1000;
const MAP_H = 500;
const SECONDS_PER_DAY = 86400;

const PLACES = {
  origin: {
    name: 'Ras Laffan',
    kind: 'production',
    lon: 51.54,
    lat: 25.93,
    dx: -11,
    dy: -8,
    anchor: 'end',
  },
  junction: {
    name: 'Diversion point',
    kind: 'junction',
    lon: 55.5,
    lat: 16.6,
    dx: -11,
    dy: 15,
    anchor: 'end',
  },
  hub_a: {
    name: 'Dahej',
    kind: 'consumer',
    lon: 72.2,
    lat: 21.7,
    dx: 11,
    dy: -7,
    anchor: 'start',
  },
  hub_b: {
    name: 'Kochi',
    kind: 'consumer',
    lon: 76.2,
    lat: 9.9,
    dx: 11,
    dy: 12,
    anchor: 'start',
  },
};

const VIEWS = {
  route: { x: 591.7, y: 152.8, w: 177.8, h: 88.9 },
  world: { x: 0, y: 0, w: 1000, h: 500 },
};

const state = {
  template: null,
  controls: { spread: 3, probability: 50, fuel: 10 },
  seed: 0,
  view: 'route',
  snapshot: null,
  busy: true,
  playing: false,
  timer: null,
  speed: 2,
  error: null,
  runId: 0,
};

let worker;
let mapParts;
let nextRequest = 1;
const pending = new Map();

const $ = (id) => document.getElementById(id);

function svg(tag, attrs = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

function project(place) {
  return {
    x: ((place.lon + 180) / 360) * MAP_W,
    y: ((90 - place.lat) / 180) * MAP_H,
  };
}

function svgMapInit() {
  const map = $('map');
  map.innerHTML = '';
  map.setAttribute('viewBox', '0 0 1000 500');

  const graticule = svg('path', { class: 'graticule' });
  const parts = [];
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = ((lon + 180) / 360) * MAP_W;
    parts.push(`M${x.toFixed(2)} 0 L${x.toFixed(2)} ${MAP_H}`);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * MAP_H;
    parts.push(`M0 ${y.toFixed(2)} L${MAP_W} ${y.toFixed(2)}`);
  }
  graticule.setAttribute('d', parts.join(' '));
  map.appendChild(graticule);

  map.appendChild(svg('path', { class: 'land', d: WORLD_PATH, 'fill-rule': 'evenodd' }));

  const routes = svg('g', { id: 'map-routes' });
  const markers = svg('g', { id: 'map-markers' });
  const labels = svg('g', { id: 'map-labels' });
  map.append(routes, markers, labels);
  mapParts = { routes, markers, labels };
}

function formatMoney(value) {
  if (!Number.isFinite(value)) return '—';
  const sign = value < 0 ? '-' : '';
  const amount = Math.abs(value);
  if (amount >= 1e9) return `${sign}$${(amount / 1e9).toFixed(2)}b`;
  if (amount >= 1e6) return `${sign}$${(amount / 1e6).toFixed(1)}m`;
  if (amount >= 1e3) return `${sign}$${(amount / 1e3).toFixed(0)}k`;
  return `${sign}$${amount.toFixed(0)}`;
}

function formatPrice(perJ) {
  return `$${(perJ * 1e9).toFixed(2)}/GJ`;
}

function formatKmol(mol) {
  if (!Number.isFinite(mol)) return '—';
  return `${(mol / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} kmol`;
}

function formatGJ(joules) {
  if (!Number.isFinite(joules)) return '—';
  return `${(joules / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 })} GJ`;
}

function formatElapsed(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const days = seconds / SECONDS_PER_DAY;
  if (days < 0.1) return `${(seconds / 3600).toFixed(1)} h`;
  return `${days.toFixed(2)} d`;
}

function placeName(id) {
  return PLACES[id]?.name ?? id;
}

function toLabel(id) {
  return id === 'junction' ? 'diversion point' : placeName(id);
}

function handlingLabel(handling) {
  const engine =
    handling.bog_use === 'AsFuel' ? 'engines on cargo vapour' : 'engines on bought fuel';
  const reliq =
    handling.reliquefaction === 'AsAvailable' ? 'reliquefaction on' : 'no reliquefaction';
  return `${engine} · ${reliq}`;
}

function scenarioName(node) {
  if (node === 1) return 'A tight';
  if (node === 2) return 'B tight';
  return `market state ${node}`;
}

function sameAction(a, b) {
  return (
    a?.next_location === b?.next_location &&
    a?.handling?.bog_use === b?.handling?.bog_use &&
    a?.handling?.reliquefaction === b?.handling?.reliquefaction
  );
}

function currentValuation() {
  return state.snapshot?.valuation ?? null;
}

function currentOption() {
  return currentValuation()?.option ?? null;
}

function setBusy(busy, text = 'Valuing cargo…') {
  state.busy = busy;
  $('map-loading').hidden = !busy;
  $('map-loading-text').textContent = text;
  $('status').textContent = busy ? 'Valuing…' : '';
  for (const id of ['spread', 'prob', 'fuel-price', 'speed']) {
    const input = $(id);
    if (input) input.disabled = busy;
  }
  render();
}

function setError(error) {
  state.error = String(error?.message ?? error);
  state.busy = false;
  $('map-loading').hidden = true;
  $('status').textContent = '';
  render();
}

function command(cmd, payload) {
  return new Promise((resolve, reject) => {
    const id = nextRequest;
    nextRequest += 1;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, cmd, payload });
  });
}

function readControlsFromTemplate(template) {
  const controls = template.market_controls;
  state.controls.spread = Math.min(
    4,
    Math.max(0, Math.round(controls.spread_per_j * 1e9 * 4) / 4),
  );
  state.controls.probability = Math.round((controls.probability_a_tight * 100) / 5) * 5;
  state.controls.fuel = Math.round(controls.fuel_price_per_j * 1e9);
  state.seed = template.seed ?? 0;

  $('spread').value = String(state.controls.spread);
  $('prob').value = String(state.controls.probability);
  $('fuel-price').value = String(state.controls.fuel);
  updateControlOutputs();
}

function updateControlOutputs() {
  $('spread-out').textContent = `±$${state.controls.spread.toFixed(2)}/GJ`;
  $('prob-out').textContent = `${state.controls.probability}%`;
  $('fuel-out').textContent = `$${state.controls.fuel.toFixed(0)}/GJ`;
  $('seed-out').textContent = `Seed ${state.seed}.`;
}

function startDocument() {
  const document = structuredClone(state.template);
  document.seed = state.seed;
  document.market_controls.spread_per_j = state.controls.spread * 1e-9;
  document.market_controls.probability_a_tight = state.controls.probability / 100;
  document.market_controls.fuel_price_per_j = state.controls.fuel * 1e-9;
  return document;
}

function stopPlayback() {
  state.playing = false;
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
}

async function startNewVoyage() {
  stopPlayback();
  state.runId += 1;
  const run = state.runId;
  state.error = null;
  state.snapshot = null;
  setBusy(true, 'Starting the voyage…');

  try {
    const started = await command('start', JSON.stringify(startDocument()));
    if (run !== state.runId) return;
    state.snapshot = started;
    const valued = await command('value');
    if (run !== state.runId) return;
    state.snapshot = valued;
    setBusy(false);
    render();
  } catch (error) {
    if (run === state.runId) setError(error);
  }
}

async function refreshValue() {
  if (!state.snapshot) return;
  stopPlayback();
  const run = state.runId;
  setBusy(true, 'Valuing cargo…');
  try {
    const valued = await command('value');
    if (run !== state.runId) return;
    state.snapshot = valued;
    setBusy(false);
    render();
  } catch (error) {
    if (run === state.runId) setError(error);
  }
}

async function chooseAction(action) {
  if (state.busy || state.snapshot?.phase !== 'decision') return;
  stopPlayback();
  const run = state.runId;
  setBusy(true, 'Casting off…');
  try {
    const chosen = await command('choose', { action });
    if (run !== state.runId) return;
    state.snapshot = chosen;
    const valued = await command('value');
    if (run !== state.runId) return;
    state.snapshot = valued;
    setBusy(false);
    render();
    startPlayback();
  } catch (error) {
    if (run === state.runId) setError(error);
  }
}

async function advanceOnce() {
  if (state.busy || state.snapshot?.phase !== 'sailing') return;
  const run = state.runId;
  try {
    const snap = await command('advance', { ticks: 1 });
    if (run !== state.runId) return;
    state.snapshot = snap;
    render();
    if (snap.phase !== 'sailing') {
      stopPlayback();
      await refreshValue();
    }
  } catch (error) {
    if (run === state.runId) setError(error);
  }
}

async function playLoop() {
  if (!state.playing || state.busy) return;
  if (state.snapshot?.phase !== 'sailing') {
    stopPlayback();
    renderPlayback();
    return;
  }
  await advanceOnce();
  if (!state.playing) return;
  if (state.snapshot?.phase !== 'sailing') return;
  const delay = Math.max(120, 900 / state.speed);
  state.timer = setTimeout(playLoop, delay);
}

function startPlayback() {
  if (state.busy || state.snapshot?.phase !== 'sailing') return;
  if (state.playing) return;
  state.playing = true;
  renderPlayback();
  playLoop();
}

function togglePlayback() {
  if (state.playing) {
    stopPlayback();
    renderPlayback();
  } else {
    startPlayback();
  }
}

function render() {
  renderState();
  renderPlayback();
  renderDecision();
  renderScenarios();
  renderLedger();
  renderBoilOffValues();
  renderAlternatives();
  renderHubValues();
  renderMap();
  renderMapSub();
}

function renderState() {
  const snap = state.snapshot;
  if (!snap) {
    $('state-sub').textContent = state.busy
      ? 'Starting the model…'
      : state.error || 'No voyage loaded.';
    for (const id of ['value', 'flex', 'bog', 'fuel']) $(id).textContent = '—';
    $('selected-line').textContent = state.error || '—';
    $('value-asof').textContent = '';
    $('commit-note').textContent = '';
    $('clock').textContent = '—';
    return;
  }

  const valuation = currentValuation();
  const option = valuation?.option ?? null;
  const current = snap.valuation_is_current;
  const stale = Boolean(valuation) && !current;
  $('state-heading').closest('.state-card').classList.toggle('stale', stale);

  if (state.error) {
    $('state-sub').textContent = 'The last command failed.';
    $('selected-line').textContent = state.error;
  } else if (snap.phase === 'decision') {
    $('state-sub').textContent = snap.revealed
      ? `At the diversion point. The market has revealed ${scenarioName(snap.revealed.node)}.`
      : 'At Ras Laffan, before the spread is known.';
  } else if (snap.phase === 'sailing') {
    $('state-sub').textContent = `Under way from ${placeName(snap.position.from)} to ${toLabel(snap.position.to)}.`;
  } else {
    $('state-sub').textContent = `Delivered to ${placeName(snap.location)}.`;
  }

  const cargoValue = option ? option.full : valuation?.boil_off?.current_value;
  $('value').textContent = formatMoney(cargoValue);
  $('value-note').textContent = valuation
    ? stale
      ? 'last valued before the cargo moved'
      : snap.phase === 'delivered'
        ? 'terminal sale at this hub'
        : 'sail flexibly under the information available now'
    : 'not yet valued';

  $('flex-label').textContent = 'Option value';
  if (option) {
    $('flex').textContent = formatMoney(option.flexibility);
    const commits = Object.entries(option.by_hub)
      .map(([hub, value]) => `${placeName(hub)} ${formatMoney(value)}`)
      .join(' · ');
    $('flex-note').textContent = commits ? `commit: ${commits}` : 'no fixed destination available';
  } else if (snap.phase === 'delivered') {
    $('flex').textContent = '—';
    $('flex-note').textContent = 'the cargo is sold; no route choice remains';
  } else {
    $('flex').textContent = '—';
    $('flex-note').textContent = 'value this position to compare';
  }

  const ledger = snap.ledger;
  $('bog').textContent = formatKmol(ledger?.bog_generated_moles ?? 0);
  $('fuel').textContent = formatGJ(ledger?.propulsion_energy_purchased_j ?? 0);

  if (snap.phase === 'decision') {
    const selected = current ? valuation?.decision?.selected : null;
    $('selected-line').textContent = selected
      ? `Model recommends: sail to ${toLabel(selected.action.next_location)} · ${handlingLabel(selected.action.handling)}.`
      : current
        ? 'Choose the next voyage below.'
        : 'Valuing the decision at this point…';
  } else if (snap.phase === 'sailing') {
    const handling = snap.position.handling
      ? ` · ${handlingLabel(snap.position.handling)}`
      : '';
    $('selected-line').textContent = `Under way to ${toLabel(snap.position.to)}${handling}.`;
  } else if (snap.delivery) {
    $('selected-line').textContent = `Delivered to ${placeName(snap.delivery.hub)}. Sale value ${formatMoney(snap.delivery.sale_value)}.`;
  }

  if (valuation) {
    const at = formatElapsed(valuation.elapsed_s);
    const info = valuation.revealed
      ? `${scenarioName(valuation.revealed.node)} is known`
      : 'before the spread is known';
    $('value-asof').textContent = current
      ? `Valued at ${at}, ${info}.`
      : `Last valued at ${at}, ${info}. The ship and cargo have moved since; use Value now for this position.`;
  } else {
    $('value-asof').textContent = '';
  }

  if (snap.phase === 'decision' && snap.revealed === null) {
    const selected = valuation?.decision?.selected;
    if (selected?.action.next_location === 'junction') {
      $('commit-note').textContent =
        'Sailing to the diversion point keeps the choice between hubs. Option value is the difference between that flexible plan and committing to the best single hub now.';
    } else if (selected) {
      $('commit-note').textContent =
        'The model commits directly to a hub at the loading-port price. The later spread no longer changes this cargo.';
    } else {
      $('commit-note').textContent = '';
    }
  } else if (snap.phase === 'decision') {
    $('commit-note').textContent =
      'The spread is now known. The choice of hub uses this branch; with no uncertainty left, the flexible plan equals the best single-hub commitment and option value is zero.';
  } else if (snap.phase === 'sailing') {
    $('commit-note').textContent =
      'Handling is fixed for this leg. The next choice opens when the ship reaches the diversion point or the hub.';
  } else {
    $('commit-note').textContent = 'No further decisions remain in this voyage.';
  }

  const days = snap.elapsed_s / SECONDS_PER_DAY;
  const phase = snap.phase === 'sailing'
    ? `tick ${snap.position.ticks_done}/${snap.position.ticks_total} of this leg`
    : snap.phase;
  $('clock').textContent = `Elapsed ${days.toFixed(2)} days · ${phase}`;
}

function renderPlayback() {
  const snap = state.snapshot;
  const sailing = snap?.phase === 'sailing';
  const play = $('play');
  play.textContent = state.playing ? 'Pause' : 'Play';
  play.disabled = state.busy || (!sailing && !state.playing);
  $('step').disabled = state.busy || !sailing || state.playing;
  $('value-now').disabled = state.busy || !snap;
  $('reset').disabled = state.busy || !snap;
  $('new-outcome').disabled = state.busy;
  $('speed').disabled = state.busy;
  $('play').setAttribute('aria-pressed', String(state.playing));
}

function renderDecision() {
  const panel = $('decision-panel');
  const snap = state.snapshot;
  const valuation = currentValuation();
  const decision = valuation?.decision;
  if (
    !snap ||
    snap.phase !== 'decision' ||
    !snap.valuation_is_current ||
    !decision ||
    decision.at_hub
  ) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  $('decision-note').textContent =
    'Choose a voyage. The model recommendation is highlighted; choosing a different action records your choice without rewriting the past.';
  const container = $('decision-choices');
  container.innerHTML = '';

  const alternatives = [...decision.alternatives].sort((a, b) => b.value - a.value);
  for (const alternative of alternatives) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'decision-choice';
    if (decision.selected && sameAction(alternative.action, decision.selected.action)) {
      button.classList.add('selected');
    }
    const label = document.createElement('span');
    label.textContent = `Sail to ${toLabel(alternative.action.next_location)} · ${handlingLabel(alternative.action.handling)}`;
    const value = document.createElement('strong');
    value.textContent = formatMoney(alternative.value);
    button.append(label, value);
    button.disabled = state.busy;
    button.addEventListener('click', () => chooseAction(alternative.action));
    container.appendChild(button);
  }
}

function scenarioCard(nodeIndex, branchProbability, knownNode) {
  const snap = state.snapshot;
  const prices = snap.market.nodes[nodeIndex].prices_per_j;
  const active = knownNode === nodeIndex;
  const revealed = knownNode !== null && knownNode !== undefined;
  const name = scenarioName(nodeIndex);

  const card = document.createElement('div');
  card.className = `scenario${active ? ' active' : ''}`;

  const title = document.createElement('h3');
  title.textContent = name;
  card.appendChild(title);

  const prob = document.createElement('span');
  prob.className = 'scenario-prob';
  if (active) prob.textContent = 'Revealed';
  else if (revealed) prob.textContent = 'Not realized';
  else prob.textContent = `${Math.round(branchProbability * 100)}% pricing weight`;
  card.appendChild(prob);

  const list = document.createElement('dl');
  list.className = 'scenario-prices';
  for (const hub of ['hub_a', 'hub_b']) {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = placeName(hub);
    const dd = document.createElement('dd');
    dd.textContent = formatPrice(prices[hub]);
    row.append(dt, dd);
    list.appendChild(row);
  }
  card.appendChild(list);
  return card;
}

function renderScenarios() {
  const container = $('scenarios');
  container.innerHTML = '';
  const snap = state.snapshot;
  if (!snap) return;
  const root = snap.market.nodes[snap.market.root];
  const probA = root.branches.find((branch) => branch.to === 1)?.probability ?? 0;
  const knownNode = snap.revealed?.node ?? null;
  container.append(
    scenarioCard(1, probA, knownNode),
    scenarioCard(2, 1 - probA, knownNode),
  );
}

function renderLedger() {
  const ledger = state.snapshot?.ledger;
  const set = (id, value) => {
    $(id).textContent = value;
  };
  if (!ledger) {
    for (const id of ['l-bog', 'l-reliq', 'l-work', 'l-vent', 'l-bought', 'l-arrive']) {
      set(id, '—');
    }
    return;
  }

  const cargo = state.snapshot.cargo;
  set('l-bog', formatKmol(ledger.bog_generated_moles));
  set('l-reliq', formatKmol(ledger.bog_reliquefied_moles));
  set('l-work', formatKmol(ledger.reliquefaction_fuel_moles));
  set('l-vent', formatKmol(ledger.bog_vented_moles));
  set('l-bought', formatGJ(ledger.propulsion_energy_purchased_j));
  set('l-arrive', `${formatKmol(state.snapshot.cargo_moles)} · ${cargo.temperature_k.toFixed(2)} K`);
}

function renderBoilOffValues() {
  const snap = state.snapshot;
  const boil = snap?.valuation_is_current ? currentValuation()?.boil_off : null;
  const set = (id, value) => {
    $(id).textContent = value;
  };
  if (!boil) {
    for (const id of ['b-current', 'b-restored', 'b-diff', 'b-extra']) set(id, '—');
    return;
  }
  set('b-current', formatMoney(boil.current_value));
  set('b-restored', formatMoney(boil.restored_value));
  set('b-diff', formatMoney(boil.difference));
  set('b-extra', formatKmol(boil.restored_extra_moles));
}

function renderAlternatives() {
  const tbody = $('alternatives').querySelector('tbody');
  tbody.innerHTML = '';
  const snap = state.snapshot;
  const valuation = currentValuation();
  const decision = valuation?.decision;
  if (!snap || !snap.valuation_is_current || !decision) return;

  const selected = decision.selected;
  const alternatives = [...decision.alternatives].sort((a, b) => b.value - a.value);
  for (const alternative of alternatives) {
    const row = document.createElement('tr');
    if (selected && sameAction(alternative.action, selected.action)) {
      row.className = 'selected-row';
    }
    const voyage = document.createElement('td');
    voyage.textContent = `Sail to ${toLabel(alternative.action.next_location)}`;
    const handling = document.createElement('td');
    handling.textContent = handlingLabel(alternative.action.handling);
    const value = document.createElement('td');
    value.className = 'num';
    value.textContent = formatMoney(alternative.value);
    row.append(voyage, handling, value);
    tbody.appendChild(row);
  }
}

function renderHubValues() {
  const tbody = $('hub-values').querySelector('tbody');
  tbody.innerHTML = '';
  const snap = state.snapshot;
  const option = snap?.valuation_is_current ? currentOption() : null;
  if (!option) return;

  const addRow = (label, value, bold = false) => {
    const row = document.createElement('tr');
    if (bold) row.className = 'selected-row';
    const name = document.createElement('td');
    name.textContent = label;
    const amount = document.createElement('td');
    amount.className = 'num';
    amount.textContent = formatMoney(value);
    row.append(name, amount);
    tbody.appendChild(row);
  };

  addRow('Sail flexibly', option.full);
  for (const [hub, value] of Object.entries(option.by_hub)) {
    addRow(`Commit to ${placeName(hub)}`, value);
  }
  addRow('Option value', option.flexibility, true);
}

function renderMapSub() {
  const snap = state.snapshot;
  if (!snap) {
    $('map-sub').textContent = 'Loading the simulated voyage…';
    return;
  }
  if (snap.phase === 'decision') {
    $('map-sub').textContent = snap.revealed
      ? `At the diversion point after ${scenarioName(snap.revealed.node)} was revealed. The selected next leg is drawn in bold.`
      : 'At Ras Laffan. Choose a direct hub or sail to the diversion point.';
  } else if (snap.phase === 'sailing') {
    const progress = Math.round(snap.position.progress * 100);
    $('map-sub').textContent = `Under way from ${placeName(snap.position.from)} to ${toLabel(snap.position.to)} · ${progress}% of the leg.`;
  } else {
    $('map-sub').textContent = `Delivered to ${placeName(snap.location)}.`;
  }
}

function interpolate(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function renderMap() {
  if (!mapParts) return;
  const view = VIEWS[state.view];
  const scale = view.w / MAP_W;
  const map = $('map');
  map.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  $('view-route').setAttribute('aria-pressed', String(state.view === 'route'));
  $('view-world').setAttribute('aria-pressed', String(state.view === 'world'));

  mapParts.routes.innerHTML = '';
  mapParts.markers.innerHTML = '';
  mapParts.labels.innerHTML = '';

  const snap = state.snapshot;
  if (!snap) return;

  for (const [from, tos] of Object.entries(state.template.network.edges)) {
    for (const to of tos) {
      if (!PLACES[from] || !PLACES[to]) continue;
      const a = project(PLACES[from]);
      const b = project(PLACES[to]);
      mapParts.routes.appendChild(
        svg('line', {
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          class: 'route available',
        }),
      );
    }
  }

  let selectedLeg = null;
  if (snap.position.to) {
    selectedLeg = [snap.position.from, snap.position.to];
  } else if (
    snap.phase === 'decision' &&
    snap.valuation_is_current &&
    snap.valuation?.decision?.selected
  ) {
    selectedLeg = [snap.location, snap.valuation.decision.selected.action.next_location];
  }
  if (selectedLeg && PLACES[selectedLeg[0]] && PLACES[selectedLeg[1]]) {
    const a = project(PLACES[selectedLeg[0]]);
    const b = project(PLACES[selectedLeg[1]]);
    mapParts.routes.appendChild(
      svg('line', {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        class: 'route selected',
      }),
    );
  }

  const radius = 5 * scale;
  for (const [id, place] of Object.entries(PLACES)) {
    const { x, y } = project(place);

    if (place.kind === 'production') {
      mapParts.markers.appendChild(
        svg('circle', { cx: x, cy: y, r: radius, class: 'marker-production' }),
      );
    } else if (place.kind === 'consumer') {
      const d = radius * 1.25;
      mapParts.markers.appendChild(
        svg('path', {
          d: `M${x} ${y - d} L${x + d} ${y} L${x} ${y + d} L${x - d} ${y} Z`,
          class: 'marker-consumer',
        }),
      );
    } else {
      mapParts.markers.appendChild(
        svg('circle', {
          cx: x,
          cy: y,
          r: radius * 0.9,
          class: 'marker-junction',
        }),
      );
    }

    const labelX = x + place.dx * scale;
    const labelY = y + place.dy * scale;
    const fontSize = 12 * scale;
    const halo = 3 * scale;

    const label = svg('text', {
      x: labelX,
      y: labelY,
      class: 'map-label',
      'text-anchor': place.anchor,
      'font-size': fontSize,
      'stroke-width': halo,
    });
    label.textContent = place.name;
    mapParts.labels.appendChild(label);

    if (place.kind === 'consumer') {
      const node = snap.market.nodes[snap.market_node];
      const price = node?.prices_per_j?.[id];
      if (price !== undefined) {
        const sub = svg('text', {
          x: labelX,
          y: labelY + fontSize * 1.15,
          class: 'map-label-sub',
          'text-anchor': place.anchor,
          'font-size': fontSize * 0.9,
          'stroke-width': halo,
        });
        sub.textContent = formatPrice(price);
        mapParts.labels.appendChild(sub);
      }
    }
  }

  const from = project(PLACES[snap.position.from] ?? PLACES[snap.location]);
  const to = snap.position.to
    ? project(PLACES[snap.position.to] ?? PLACES[snap.location])
    : from;
  const shipAt = interpolate(from, to, snap.position.to ? snap.position.progress : 0);
  const angle = snap.position.to
    ? (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 90
    : 0;
  const shipSize = 4.5 * scale;

  const ring = svg('circle', {
    cx: shipAt.x,
    cy: shipAt.y,
    r: radius * 2.2,
    class: 'current-ring',
  });
  mapParts.markers.appendChild(ring);

  const ship = svg('g', {
    transform: `translate(${shipAt.x} ${shipAt.y}) rotate(${angle})`,
  });
  ship.appendChild(
    svg('path', {
      d: `M0 ${-shipSize * 1.5} L${shipSize} ${shipSize} L0 ${shipSize * 0.45} L${-shipSize} ${shipSize} Z`,
      class: 'ship',
    }),
  );
  mapParts.markers.appendChild(ship);

  const shipLabel = svg('text', {
    x: shipAt.x + 8 * scale,
    y: shipAt.y - 8 * scale,
    class: 'ship-label',
    'font-size': 10 * scale,
    'stroke-width': 3 * scale,
  });
  shipLabel.textContent = 'Ship';
  mapParts.labels.appendChild(shipLabel);
}

function wireControls() {
  $('spread').addEventListener('change', (event) => {
    state.controls.spread = Number(event.target.value);
    updateControlOutputs();
    startNewVoyage();
  });
  $('prob').addEventListener('change', (event) => {
    state.controls.probability = Number(event.target.value);
    updateControlOutputs();
    startNewVoyage();
  });
  $('fuel-price').addEventListener('change', (event) => {
    state.controls.fuel = Number(event.target.value);
    updateControlOutputs();
    startNewVoyage();
  });
  $('play').addEventListener('click', togglePlayback);
  $('step').addEventListener('click', async () => {
    if (state.playing) {
      stopPlayback();
      renderPlayback();
    }
    await advanceOnce();
  });
  $('value-now').addEventListener('click', () => refreshValue());
  $('reset').addEventListener('click', () => startNewVoyage());
  $('new-outcome').addEventListener('click', () => {
    state.seed = (state.seed + 1) % 1000000;
    updateControlOutputs();
    startNewVoyage();
  });
  $('speed').addEventListener('change', (event) => {
    state.speed = Number(event.target.value);
  });
  $('view-route').addEventListener('click', () => {
    state.view = 'route';
    renderMap();
  });
  $('view-world').addEventListener('click', () => {
    state.view = 'world';
    renderMap();
  });
}

function startWorker() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (event) => {
    const { id, result, error } = event.data;
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'browser worker failed');
    for (const request of pending.values()) request.reject(error);
    pending.clear();
    setError(error);
  };
}

async function main() {
  svgMapInit();
  wireControls();
  setBusy(true, 'Loading the simulated voyage…');

  const response = await fetch(new URL('./cases/demo.json', import.meta.url));
  if (!response.ok) {
    throw new Error(`Could not load the case: ${response.status}`);
  }
  state.template = await response.json();
  readControlsFromTemplate(state.template);
  startWorker();
  await startNewVoyage();
}

main().catch((error) => setError(error));
