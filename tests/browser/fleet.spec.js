import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createSimulator } from '../../app/sim/engine.js';
import {
  T0,
  makeCargo,
  makeSnapshot,
  makeVessel,
  ports,
} from '../fixtures.mjs';

const BASE = `http://127.0.0.1:${process.env.LNG_TEST_PORT || 4173}/lng-justin-model/`;
const routeData = JSON.parse(
  readFileSync(new URL('../../app/data/routes.json', import.meta.url)),
);
const canalsData = JSON.parse(
  readFileSync(new URL('../../app/data/canals.json', import.meta.url)),
);
const simulatedStart = createSimulator({
  routeData,
  canalsData,
  startedAtRealMs: 0,
}).snapshotAt(0, 0);

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    errors.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`response ${response.status()}: ${response.url()}`);
  });
  return errors;
}

async function installScriptedFeed(page) {
  await page.addInitScript(() => {
    window.__lngTestFeed = null;
    window.__pendingFeedMessage = null;
    window.__lngFeedFactory = () => {
      let listener = null;
      window.__lngTestFeed = {
        emit(message) {
          if (listener) listener(message);
          else window.__pendingFeedMessage = message;
        },
      };
      return {
        start(nextListener) {
          listener = nextListener;
          if (window.__pendingFeedMessage) {
            const message = window.__pendingFeedMessage;
            window.__pendingFeedMessage = null;
            nextListener(message);
          }
        },
        stop() {},
      };
    };
  });
}

async function emit(page, snapshot, status = 'live') {
  await page.evaluate(
    ({ snapshot: nextSnapshot, status: nextStatus }) => {
      window.__lngTestFeed.emit({
        snapshot: nextSnapshot,
        connection: {
          status: nextStatus,
          updatedAtMs: Date.now(),
          lastSequence: nextSnapshot.sequence,
        },
      });
    },
    { snapshot, status },
  );
}

async function openWith(page, snapshot, hash = '') {
  await installScriptedFeed(page);
  await page.goto(`${BASE}${hash}`);
  await page.waitForFunction(() => Boolean(window.__lngTestFeed));
  await emit(page, snapshot);
}

async function showFleetTab(page) {
  await page.locator('#tab-fleet').click();
  await expect(page.locator('#tab-fleet')).toHaveAttribute('aria-selected', 'true');
}

async function assertShipMarkersPinned(page, label) {
  const markers = await page.evaluate(() => {
    const mapRect = document.getElementById('map').getBoundingClientRect();
    return [...document.querySelectorAll('.maplibregl-marker')]
      .filter((root) => root.querySelector('.ship-marker'))
      .map((root) => {
        const style = getComputedStyle(root);
        const matrix = new DOMMatrixReadOnly(style.transform);
        const rect = root.getBoundingClientRect();
        return {
          id: root.querySelector('.ship-marker').dataset.shipId,
          position: style.position,
          actualX: rect.left + rect.width / 2,
          actualY: rect.top + rect.height / 2,
          expectedX: mapRect.left + matrix.m41 + rect.width / 2,
          expectedY: mapRect.top + matrix.m42 + rect.height / 2,
        };
      });
  });
  expect(markers.length, `${label}: ship markers present`).toBeGreaterThan(0);
  for (const marker of markers) {
    expect(marker.position, `${label}: ${marker.id} positioned by MapLibre`).toBe('absolute');
    expect(
      Math.abs(marker.actualX - marker.expectedX),
      `${label}: ${marker.id} x offset`,
    ).toBeLessThan(1.5);
    expect(
      Math.abs(marker.actualY - marker.expectedY),
      `${label}: ${marker.id} y offset`,
    ).toBeLessThan(1.5);
  }
}

function withTwoShips() {
  const snapshot = makeSnapshot({ cargo: makeCargo({ status: 'locked' }) });
  const empty = makeVessel({
    id: 'ship-2',
    name: 'Empty Carrier',
    imo: '9700998',
    cargoId: null,
    position: { coordinates: [52, 24], headingDeg: 45, speedKnots: 15, observedAtMs: T0 },
  });
  snapshot.vessels.push(empty);
  return snapshot;
}

function withTwoAvailableCargos() {
  const snapshot = makeSnapshot();
  const secondCargo = makeCargo({
    id: 'cargo-2',
    vesselId: 'ship-2',
  });
  secondCargo.quote = {
    ...secondCargo.quote,
    id: 'quote-2',
    cargoId: 'cargo-2',
    unitPriceUsdPerGj: 14.2,
    cargoValueUsd: 50_000_000,
    optionValueUsd: 3_000_000,
    destinations: [
      { portId: 'dest', valueUsd: 50_000_000, deltaVsCurrentUsd: 0 },
      { portId: 'alt', valueUsd: 53_000_000, deltaVsCurrentUsd: 3_000_000 },
    ],
  };
  const second = makeVessel({
    id: 'ship-2',
    name: 'Second Carrier',
    imo: '9700998',
    cargoId: 'cargo-2',
    position: { coordinates: [52, 24], headingDeg: 45, speedKnots: 15, observedAtMs: T0 },
  });
  snapshot.vessels.push(second);
  snapshot.cargos['cargo-2'] = secondCargo;
  return snapshot;
}

test('fleet updates without reload and ship links survive reload', async ({ page }) => {
  const errors = trackErrors(page);
  const first = makeSnapshot({ sequence: 1 });
  await openWith(page, first);
  await showFleetTab(page);
  await expect(page.locator('.ship-row')).toHaveCount(1);
  await expect(page.locator('.ship-row')).toContainText('Destination Port');

  const marker = page.locator('.ship-marker[data-ship-id="ship-1"]');
  await expect(marker).toHaveAttribute('data-lon', '51');
  await expect(marker).toHaveAttribute('data-lat', '25.5');

  const moved = structuredClone(first);
  moved.id = 'test-2';
  moved.sequence = 2;
  moved.simTimeMs = T0 + 60_000;
  moved.vessels[0].position.coordinates = [51.2, 25.7];
  moved.vessels[0].navigation.destinationPort = 'alt';
  moved.vessels[0].route.destinationPort = 'alt';
  await emit(page, moved);

  await expect(page.locator('.ship-row')).toContainText('to Alternative Port');
  await expect(marker).toHaveAttribute('data-lon', '51.2');
  await expect(marker).toHaveAttribute('data-lat', '25.7');

  await page.locator('.ship-row').click();
  await expect(page).toHaveURL(/#\/ships\/ship-1$/);
  await expect(page.locator('#ship-panel h1')).toHaveText('Test Carrier');
  const storage = await page.evaluate(() => ({
    local: localStorage.length,
    session: sessionStorage.length,
  }));
  expect(storage).toEqual({ local: 0, session: 0 });

  await page.reload();
  await page.waitForFunction(() => Boolean(window.__lngTestFeed));
  await emit(page, moved);
  await expect(page.locator('#ship-panel h1')).toHaveText('Test Carrier');
  expect(errors).toEqual([]);
});

test('available cargo shows current pricing and open optionality', async ({ page }) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot();
  await openWith(page, snapshot, '#/ships/ship-1');
  await expect(page.locator('#ship-panel h1')).toHaveText('Test Carrier');

  const economics = page.locator('[data-testid="economics"]');
  await expect(economics).toBeVisible();
  await expect(economics).toContainText('Indicative pricing');
  await expect(economics).toContainText('$43.0m');
  await expect(economics).toContainText('$2.0m');
  await expect(economics).toContainText('$12.40');

  const optionality = page.locator('[data-testid="optionality"]');
  await expect(optionality).toBeVisible();
  await expect(optionality).toContainText('Diversion window');
  await expect(optionality).toContainText('Alternative Port');
  await expect(optionality).toContainText('+$2.0m');
  expect(errors).toEqual([]);
});

test('locking a cargo removes its price and optionality', async ({ page }) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot({ sequence: 1 });
  await openWith(page, snapshot, '#/ships/ship-1');
  await expect(page.locator('[data-testid="economics"]')).toBeVisible();

  const locked = structuredClone(snapshot);
  locked.id = 'test-2';
  locked.sequence = 2;
  locked.simTimeMs = T0 + 30_000;
  locked.cargos['cargo-1'].status = 'locked';
  locked.cargos['cargo-1'].revision = 2;
  // Contradictory quote and optionality remain on purpose.
  await emit(page, locked);

  await expect(page.locator('[data-testid="cargo-section"]')).toHaveAttribute(
    'data-cargo-kind',
    'locked',
  );
  await expect(page.locator('[data-testid="economics"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="optionality"]')).toHaveCount(0);
  await expect(page.locator('#ship-panel')).not.toContainText('$43.0m');
  expect(errors).toEqual([]);
});

test('locked and empty cargo show no economics', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, withTwoShips());
  await expect(page.locator('.cargo-row')).toHaveCount(0);
  await expect(page.locator('#market-empty')).toBeVisible();
  await showFleetTab(page);
  await expect(page.locator('.ship-row')).toHaveCount(2);

  await page.locator('.ship-row').filter({ hasText: 'Test Carrier' }).click();
  await expect(page.locator('[data-testid="cargo-section"]')).toHaveAttribute(
    'data-cargo-kind',
    'locked',
  );
  await expect(page.locator('[data-testid="economics"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="optionality"]')).toHaveCount(0);

  await page.evaluate(() => {
    location.hash = '#/ships/ship-2';
  });
  await expect(page.locator('#ship-panel h1')).toHaveText('Empty Carrier');
  await expect(page.locator('[data-testid="cargo-section"]')).toContainText('No cargo');
  await expect(page.locator('[data-testid="economics"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a stale connection marks last-known positions and removes economics', async ({ page }) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot({ sequence: 1 });
  await openWith(page, snapshot, '#/ships/ship-1');
  await expect(page.locator('[data-testid="economics"]')).toBeVisible();

  await emit(page, snapshot, 'stale');
  await expect(page.locator('#map-state')).toContainText('Feed not live');
  await expect(page.locator('#ship-panel')).toContainText('Last known');
  await expect(page.locator('#ship-panel')).toContainText('25.50°N, 51.00°E');
  await expect(page.locator('[data-testid="economics"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="optionality"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="price-unavailable"]')).toContainText('withheld');

  const recovered = structuredClone(snapshot);
  recovered.id = 'test-2';
  recovered.sequence = 2;
  recovered.simTimeMs = T0 + 60_000;
  await emit(page, recovered);
  await expect(page.locator('[data-testid="economics"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the ship page supplies route geometry without a straight-line fallback', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot({ sequence: 1 });
  await openWith(page, snapshot, '#/ships/ship-1');
  await expect(page.locator('#ship-panel')).toContainText('420 km');
  await expect(page.locator('#ship-panel')).toContainText('Projected route');

  const unrouted = structuredClone(snapshot);
  unrouted.id = 'test-2';
  unrouted.sequence = 2;
  unrouted.simTimeMs = T0 + 60_000;
  unrouted.vessels[0].route = null;
  await emit(page, unrouted);
  await expect(page.locator('#ship-panel')).toContainText('Not supplied');
  await expect(page.locator('#ship-panel')).not.toContainText('420 km');
  expect(errors).toEqual([]);
});

test('an unknown ship link has an explicit not-found state', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, makeSnapshot(), '#/ships/not-a-ship');
  await expect(page.locator('#ship-panel h1')).toHaveText(
    'This ship is not in the current feed.',
  );
  await expect(page.locator('[data-testid="economics"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('fleet search and cargo filters hide non-matching vessels', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, withTwoShips());
  await showFleetTab(page);
  await expect(page.locator('.ship-row')).toHaveCount(2);

  await page.locator('#fleet-search').fill('empty');
  await expect(page.locator('.ship-row')).toHaveCount(1);
  await expect(page.locator('.ship-row')).toContainText('Empty Carrier');

  await page.locator('#fleet-search').fill('zzz');
  await expect(page.locator('#fleet-empty')).toBeVisible();

  await page.locator('#fleet-search').fill('');
  await page.locator('#filter-cargo').selectOption('locked');
  await expect(page.locator('.ship-row')).toHaveCount(1);
  await expect(page.locator('.ship-row')).toContainText('Test Carrier');
  expect(errors).toEqual([]);
});

test('the built page makes no cross-origin requests and the worker feed moves', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(BASE);
  await expect(page.locator('.ship-marker')).toHaveCount(26, { timeout: 30_000 });
  await expect(page.locator('.canal-label')).toHaveCount(2);
  await showFleetTab(page);
  await expect(page.locator('.ship-row')).toHaveCount(26);
  await expect(page.locator('#feed-age')).toContainText('Updated');

  const before = await page.locator('#feed-clock').textContent();
  await expect(page.locator('#feed-clock')).not.toHaveText(before, { timeout: 10_000 });

  for (const url of requests) {
    if (url.startsWith('http')) {
      expect(url.startsWith(BASE), `unexpected origin: ${url}`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});

test('the map uses its same-origin worker and renders ships before geometry resolves', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  let releaseLand;
  const landGate = new Promise((resolve) => {
    releaseLand = resolve;
  });
  let landRequested;
  const requested = new Promise((resolve) => {
    landRequested = resolve;
  });
  await page.route('**/data/land.geojson', async (route) => {
    landRequested();
    await landGate;
    await route.continue();
  });
  await openWith(page, withTwoShips());
  await expect(page.locator('#map')).toHaveAttribute('data-map-engine', 'maplibre');
  await expect(page.locator('.ship-marker')).toHaveCount(2);
  await requested;
  await expect(page.locator('#map')).not.toHaveAttribute('data-map-data', 'ready');
  expect(requests.some((url) => url.includes('vendor/maplibre-gl-csp-worker.js'))).toBe(true);
  expect(requests.some((url) => url.startsWith('blob:'))).toBe(false);
  releaseLand();
  await expect(page.locator('#map')).toHaveAttribute('data-map-data', 'ready');
  await expect(page.locator('.canal-label')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('the map retries geometry that fails to load', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('503')) {
      errors.push(`console: ${message.text()}`);
    }
  });
  let landAttempts = 0;
  await page.route('**/data/land.geojson', async (route) => {
    landAttempts += 1;
    if (landAttempts === 1) {
      await route.fulfill({ status: 503, contentType: 'text/plain', body: 'unavailable' });
      return;
    }
    await route.continue();
  });
  await openWith(page, withTwoShips());
  await expect(page.locator('.ship-marker')).toHaveCount(2);
  await expect(page.locator('#map')).toHaveAttribute('data-map-data', 'ready');
  expect(landAttempts).toBe(2);
  expect(errors).toEqual([]);
});

test('the map falls back to a canvas renderer when WebGL is unavailable', async ({ page }) => {
  const errors = trackErrors(page);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContext(type, ...args) {
      if (String(type).includes('webgl')) return null;
      return original.call(this, type, ...args);
    };
  });
  const snapshot = withTwoShips();
  snapshot.vessels[1].position.coordinates = [100, 10];
  await openWith(page, snapshot);
  await expect(page.locator('#map')).toHaveAttribute('data-map-engine', 'canvas');
  await expect(page.locator('.ship-marker')).toHaveCount(2);
  await expect(page.locator('#map')).toHaveAttribute('data-map-data', 'ready');
  const landPixels = await page.locator('.fallback-map-canvas').evaluate((canvas) => {
    const context = canvas.getContext('2d');
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] === 0x17 && pixels[index + 1] === 0x33 && pixels[index + 2] === 0x3c) {
        count += 1;
      }
    }
    return count;
  });
  expect(landPixels).toBeGreaterThan(1_000);
  const before = await page.locator('.ship-marker').evaluateAll((markers) =>
    markers.map((marker) => marker.parentElement.style.transform),
  );
  await page.locator('.fallback-map-controls [data-action="zoom-out"]').click();
  const after = await page.locator('.ship-marker').evaluateAll((markers) =>
    markers.map((marker) => marker.parentElement.style.transform),
  );
  expect(after).not.toEqual(before);
  await page.locator('.ship-marker[data-ship-id="ship-2"]').click();
  await expect(page).toHaveURL(/#\/ships\/ship-2$/);
  await expect(page.locator('#ship-panel h1')).toHaveText('Empty Carrier');
  expect(errors).toEqual([]);
});

test('a lost WebGL context switches the live map to the canvas renderer', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, withTwoShips());
  await expect(page.locator('#map')).toHaveAttribute('data-map-engine', 'maplibre');
  await expect(page.locator('.ship-marker')).toHaveCount(2);
  await page.evaluate(() => {
    const canvas = document.querySelector('#map canvas');
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  });
  await expect(page.locator('#map')).toHaveAttribute('data-map-engine', 'canvas');
  await expect(page.locator('.ship-marker')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('canal access shows the limiting dimension and the chosen route', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, simulatedStart, '#/ships/lng-titan');
  await expect(page.locator('#ship-panel h1')).toHaveText('LNG Titan');
  const canalAccess = page.locator('[data-testid="canal-access"]');
  await expect(canalAccess).toBeVisible();
  await expect(page.locator('[data-testid="ship-dimensions"]')).toContainText('beam 55.0 m');
  const panama = page.locator('[data-canal-id="panama"]');
  await expect(panama).toHaveAttribute('data-eligible', 'false');
  await expect(panama).toContainText('Beam 55.0 m exceeds 51.25 m');
  await expect(panama).toContainText('snapshot 2026-12-15');
  await expect(page.locator('#ship-panel')).toContainText('via Suez Canal');
  await expect(page.locator('#ship-panel')).not.toContainText('via Panama Canal');

  await page.evaluate(() => {
    location.hash = '#/ships/lng-panama';
  });
  await expect(page.locator('#ship-panel h1')).toHaveText('LNG Panama Star');
  const panamaFit = page.locator('[data-canal-id="panama"]');
  await expect(panamaFit).toHaveAttribute('data-eligible', 'true');
  await expect(panamaFit).toContainText('Neopanamax locks');
  await expect(page.locator('#ship-panel')).toContainText('via Panama Canal');
  expect(errors).toEqual([]);
});

test('ship markers stay pinned through zoom, pan and viewport resize', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, withTwoShips());
  await expect(page.locator('.ship-marker')).toHaveCount(2);
  await assertShipMarkersPinned(page, 'initial');

  await page.locator('.maplibregl-ctrl-zoom-in').click();
  await page.waitForTimeout(600);
  await assertShipMarkersPinned(page, 'zoomed in');

  const mapBox = await page.locator('#map').boundingBox();
  await page.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    mapBox.x + mapBox.width / 2 + 140,
    mapBox.y + mapBox.height / 2 + 70,
    { steps: 8 },
  );
  await page.mouse.up();
  await page.waitForTimeout(500);
  await assertShipMarkersPinned(page, 'panned');

  await page.setViewportSize({ width: 1000, height: 680 });
  await page.waitForTimeout(500);
  await assertShipMarkersPinned(page, 'resized');

  await page.locator('.maplibregl-ctrl-zoom-out').click();
  await page.waitForTimeout(600);
  await assertShipMarkersPinned(page, 'zoomed out');
  expect(errors).toEqual([]);
});

test('a trans-Pacific route fits its true span rather than the whole world', async ({ page }) => {
  const errors = trackErrors(page);
  const datelinePorts = {
    ...ports,
    origin: { ...ports.origin, coordinates: [170, 10] },
    dest: { ...ports.dest, coordinates: [-170, 10] },
  };
  const cargo = makeCargo({
    status: 'locked',
    loadPort: 'origin',
    destinationPort: 'dest',
    optionality: null,
    quote: null,
  });
  const vessel = makeVessel({
    cargoId: 'cargo-1',
    position: {
      coordinates: [175, 10],
      headingDeg: 90,
      speedKnots: 15,
      observedAtMs: T0,
    },
    navigation: { status: 'underway', destinationPort: 'dest', etaMs: T0 + 7_200_000 },
    route: {
      destinationPort: 'dest',
      coordinates: [[170, 10], [179, 10], [-179, 10], [-170, 10]],
      distanceKm: 2_100,
      durationHours: 72,
      etaMs: T0 + 7_200_000,
      canals: [],
      canalSegments: [],
      denied: [],
    },
    track: [[170, 10], [175, 10]],
  });
  const snapshot = makeSnapshot({ vessel, cargo });
  snapshot.ports = datelinePorts;
  await openWith(page, snapshot, '#/ships/ship-1');
  await expect(page.locator('.port-dot')).toHaveCount(2);
  await page.waitForTimeout(500);
  const spread = await page.locator('.port-dot').evaluateAll((dots) =>
    dots.map((dot) => {
      const rect = dot.getBoundingClientRect();
      return rect.left + rect.width / 2;
    }),
  );
  expect(Math.abs(spread[1] - spread[0])).toBeGreaterThan(120);
  expect(errors).toEqual([]);
});

test('cargo market shows validated opportunities and selects one without leaving the board', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openWith(page, makeSnapshot());
  const row = page.locator('.cargo-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Test Carrier');
  await expect(row).toContainText('$12.40');
  await expect(row).toContainText('$43.0m');
  await expect(row).toContainText('$2.0m');
  await expect(page.locator('#market-count')).toContainText('1 available cargo');

  await row.click();
  await expect(page).not.toHaveURL(/#\/ships\//);
  await expect(page.locator('#inspector-panel')).toBeVisible();
  const inspector = page.locator('[data-testid="cargo-inspector"]');
  await expect(inspector).toContainText('Indicative pricing');
  await expect(inspector).toContainText('$12.40');
  await expect(inspector).toContainText('Destination Port');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ship-marker.is-selected')).toHaveCount(1);

  await page.locator('#inspector-close').click();
  await expect(page.locator('#inspector-panel')).toBeHidden();
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('cargo market sorts and searches supplied values', async ({ page }) => {
  const errors = trackErrors(page);
  await openWith(page, withTwoAvailableCargos());
  await expect(page.locator('.cargo-row')).toHaveCount(2);
  await page.locator('#market-sort').selectOption('value');
  await expect(page.locator('.cargo-row').first()).toContainText('Second Carrier');
  await expect(page.locator('.cargo-row').first()).toContainText('$50.0m');

  await page.locator('#market-search').fill('Test Carrier');
  await expect(page.locator('.cargo-row')).toHaveCount(1);
  await expect(page.locator('.cargo-row')).toContainText('Test Carrier');
  expect(errors).toEqual([]);
});

test('an expired quote removes amounts from the board and open inspector', async ({ page }) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot({ sequence: 1 });
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  await expect(page.locator('#inspector-panel [data-testid="economics"]')).toBeVisible();

  const expired = structuredClone(snapshot);
  expired.id = 'test-2';
  expired.sequence = 2;
  expired.simTimeMs = T0 + 300_000;
  await emit(page, expired);

  const row = page.locator('.cargo-row');
  await expect(row).toHaveAttribute('data-price-state', 'expired');
  await expect(row).toContainText('No live price');
  await expect(row).toContainText('Quote expired');
  await expect(row).not.toContainText('$12.40');
  await expect(page.locator('#inspector-panel [data-testid="economics"]')).toHaveCount(0);
  await expect(page.locator('#inspector-panel')).not.toContainText('$43.0m');
  await expect(page.locator('#inspector-panel')).toContainText('expired');
  expect(errors).toEqual([]);
});

test('a stale feed masks board and inspector amounts as last known', async ({ page }) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot({ sequence: 1 });
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  await emit(page, snapshot, 'stale');

  const row = page.locator('.cargo-row');
  await expect(row).toHaveAttribute('data-last-known', 'true');
  await expect(row).toContainText('Feed not live');
  await expect(row).not.toContainText('$12.40');
  await expect(page.locator('#inspector-panel [data-testid="economics"]')).toHaveCount(0);
  await expect(page.locator('#inspector-panel')).toContainText('last accepted snapshot');
  await expect(page.locator('#inspector-panel')).not.toContainText('$43.0m');
  expect(errors).toEqual([]);
});

test('a snapshot tick keeps an open disclosure and keyboard focus stable', async ({ page }) => {
  const errors = trackErrors(page);
  const snapshot = makeSnapshot({ sequence: 1 });
  await openWith(page, snapshot, '#/ships/ship-1');
  const details = page.locator('[data-testid="canal-access"] details').first();
  await details.locator('summary').click();
  await expect(details).toHaveAttribute('open', '');
  await details.locator('summary').focus();
  const before = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    open: document.activeElement?.closest('details')?.open,
  }));

  const moved = structuredClone(snapshot);
  moved.id = 'test-2';
  moved.sequence = 2;
  moved.simTimeMs = T0 + 60_000;
  await emit(page, moved);

  await expect(details).toHaveAttribute('open', '');
  const after = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    open: document.activeElement?.closest('details')?.open,
  }));
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

test.describe('mobile dark layout', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    colorScheme: 'dark',
  });

  test('a ship page has no horizontal overflow', async ({ page }) => {
    const errors = trackErrors(page);
    await openWith(page, makeSnapshot(), '#/ships/ship-1');
    await expect(page.locator('#ship-panel h1')).toHaveText('Test Carrier');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    await expect(page.locator('[data-testid="economics"]')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the cargo market and inspector have no horizontal overflow', async ({ page }) => {
    const errors = trackErrors(page);
    await openWith(page, makeSnapshot());
    await page.locator('.cargo-row').click();
    await expect(page.locator('#inspector-panel')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });
});
