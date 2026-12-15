import { expect, test } from '@playwright/test';

const BASE = `http://127.0.0.1:${process.env.LNG_TEST_PORT || 4173}/lng-justin-model/`;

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

async function openPaused(page) {
  await page.addInitScript(() => {
    window.localStorage.clear();
  });
  await page.goto(BASE);
  await expect(page.locator('.ship-marker')).toHaveCount(26, { timeout: 30_000 });
  await page.locator('#sim-pause').click();
  await expect(page.locator('#sim-pause')).toHaveText('Resume');
}

async function acceptOffer(page, offerId) {
  await page.locator(`[data-testid="contract-offer"][data-offer-id="${offerId}"] [data-action="review-offer"]`).click();
  const sheet = page.locator('[data-testid="review-sheet"]');
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute('data-review-kind', 'offer');
  await sheet.locator('[data-testid="review-submit"]').click();
  await expect(sheet).toBeHidden();
}

async function nominateRole(page, role) {
  const roleRow = page.locator(`[data-testid="coverage-role"][data-role="${role}"]`);
  await roleRow.locator('[data-action="review-nomination"]').first().click();
  const sheet = page.locator('[data-testid="review-sheet"]');
  await expect(sheet).toHaveAttribute('data-review-kind', 'nomination');
  await sheet.locator('[data-testid="review-submit"]').click();
  await expect(sheet).toBeHidden();
  await expect(roleRow.locator('[data-testid="coverage-current"]')).toBeVisible();
}

test('position distinguishes volume contracts, route-locked voyages and spot cargoes and accepts an offer', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openPaused(page);
  await page.locator('#tab-position').click();
  await expect(page.locator('[data-testid="offer-inbox"]')).toBeVisible();
  await expect(page.locator('[data-testid="contract-offer"]')).toHaveCount(4);
  await expect(page.locator('[data-testid="volume-lane"]')).toContainText('Fixes energy');
  await expect(page.locator('[data-testid="voyage-lane"]')).toContainText('Fixes a route and a ship');
  await expect(page.locator('[data-testid="spot-lane"]')).toContainText('Fixes the cargo');
  await expect(page.locator('[data-testid="volume-lane"] [data-testid="volume-contract"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="spot-cargo"]').first()).toBeVisible();

  await acceptOffer(page, 'offer-qatar-production');
  const volume = page.locator('[data-testid="volume-contract"]').first();
  await expect(volume).toContainText('Qatar train production offtake');
  await expect(volume.locator('[data-clause="origin"]')).toHaveAttribute('data-policy-mode', 'fixed');
  await expect(volume.locator('[data-clause="destination"]')).toHaveAttribute('data-policy-mode', 'flexible');
  await expect(volume.locator('[data-clause="destination"]')).toContainText('House chooses');

  await acceptOffer(page, 'offer-qatar-rotterdam-voyage');
  const voyage = page.locator('[data-testid="voyage-contract"]').first();
  await expect(voyage.locator('[data-testid="voyage-route"]')).toContainText('Ras Laffan');
  await expect(voyage.locator('[data-testid="voyage-route"]')).toContainText('Rotterdam');
  await expect(voyage).toContainText('Origin locked by the voyage');
  await expect(errors).toEqual([]);
});

test('one cargo serves source, route-locked movement and delivery; the route lock blocks an off-route diversion', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openPaused(page);
  await page.locator('#tab-position').click();
  await acceptOffer(page, 'offer-qatar-production');
  await acceptOffer(page, 'offer-europe-term-sale');
  await acceptOffer(page, 'offer-qatar-rotterdam-voyage');

  await page.locator('#tab-market').click();
  await page.locator('.cargo-row[data-cargo-id="lng-levant-cargo-0"]').click();
  await expect(page.locator('[data-testid="contract-coverage"]')).toBeVisible();
  await nominateRole(page, 'source');
  await nominateRole(page, 'movement');
  await nominateRole(page, 'delivery');

  await expect(page.locator('[data-testid="coverage-role"][data-role="source"]')).toContainText('Qatar train production offtake');
  await expect(page.locator('[data-testid="coverage-role"][data-role="movement"]')).toContainText('Route-locked fixture');
  await expect(page.locator('[data-testid="coverage-role"][data-role="delivery"]')).toContainText('European winter supply');

  const destination = page.locator(
    '[data-testid="diversion-destination"][data-port-id="barcelona"]',
  );
  await expect(destination).toHaveAttribute('data-actionable', 'false');
  await expect(destination.locator('[data-testid="diversion-action-block"]')).toHaveAttribute(
    'data-block-code',
    'diversion-contract-locked',
  );
  const bidAction = page.locator('[data-testid="firm-bids"]');
  await expect(bidAction).toContainText('Delivery already nominated');
  await expect(errors).toEqual([]);
});

test('a checkpoint branch replays the prefix and compares the same book against another future', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openPaused(page);
  await page.locator('#tab-position').click();
  await acceptOffer(page, 'offer-qatar-production');
  await page.locator('[data-action="advance-checkpoint"]').click();
  await expect(page.locator('[data-action="fork-checkpoint"]')).toBeVisible({ timeout: 30_000 });
  await page.locator('[data-role="fork-track"]').selectOption('mild-winter');
  await page.locator('[data-action="fork-checkpoint"]').click();
  await expect(page.locator('[data-testid="run-switcher"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid="run-switcher"] .run-button')).toHaveCount(2);
  await page.locator('[data-action="compare-runs"]').click();
  const panel = page.locator('[data-testid="comparison-panel"]');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await expect(panel.locator('[data-testid="comparison-branch"]')).toHaveCount(2);
  await expect(panel).toContainText('Winter squeeze');
  await expect(panel).toContainText('Mild winter');
  await expect(panel).toContainText('Simulated contract contribution');
  await expect(errors).toEqual([]);
});
