import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createSimulator } from '../../app/sim/engine.js';
import {
  T0,
  makeCargo,
  makeSnapshot,
  makeVessel,
} from '../fixtures.mjs';

const BASE = 'http://127.0.0.1:4173/lng-justin-model/';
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

test('fleet updates without reload and ship links survive reload', async ({ page }) => {
  const errors = trackErrors(page);
  const first = makeSnapshot({ sequence: 1 });
  await openWith(page, first);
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
  await expect(economics).toContainText('Simulated pricing');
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
  await expect(page.locator('.ship-row')).toHaveCount(26, { timeout: 30_000 });
  await expect(page.locator('.ship-marker')).toHaveCount(26);
  await expect(page.locator('.canal-label')).toHaveCount(2);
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
});
