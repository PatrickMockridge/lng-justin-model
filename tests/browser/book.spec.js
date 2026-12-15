import { expect, test } from '@playwright/test';

const ORIGIN = `http://127.0.0.1:${process.env.LNG_TEST_PORT || 4173}`;
const BASE = `${ORIGIN}/lng-justin-model/`;

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    // mdBook's theme registers an empty unload handler for back-forward cache support.
    // Chrome reports that default policy violation even though the book works normally.
    if (message.text().includes('Permissions policy violation: unload is not allowed')) return;
    errors.push(`console: ${message.text()}`);
  });
  page.on('requestfailed', (request) => {
    errors.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`response ${response.status()}: ${response.url()}`);
  });
  return errors;
}

test('the book is served at /book and navigates between its parts without external assets', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const externalRequests = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(ORIGIN)) externalRequests.push(request.url());
  });

  await page.goto(`${BASE}book`);
  await expect(page).toHaveURL(new RegExp(`${BASE}book/$`));
  await expect(page.locator('h1.menu-title')).toContainText('LNG, cargo and optionality');
  await expect(page.locator('main h1')).toContainText('Introduction');

  await page
    .locator('#mdbook-sidebar')
    .getByRole('link', { name: 'How a cargo is priced', exact: true })
    .click();
  await expect(page).toHaveURL(/\/book\/fundamentals\/pricing\.html$/);
  await expect(page.locator('main h1')).toContainText('How a cargo is priced');

  await page.goto(`${BASE}book/manual/position.html`);
  await expect(page.locator('main h1')).toContainText('Position');
  await expect(page.locator('main')).toContainText('Route-locked voyages');

  await page.goto(`${BASE}book/`);
  await page.getByRole('link', { name: 'Open the simulated desk' }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}$`));
  await expect(page.locator('#workspace')).toBeVisible();

  expect(externalRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('the app header opens the manual and the app resumes normally after returning', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto(BASE);
  await expect(page.locator('.ship-marker')).not.toHaveCount(0);
  await page.getByRole('link', { name: 'Manual', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${BASE}book/$`));
  await expect(page.locator('main h1')).toContainText('Introduction');

  await page.goto(BASE);
  await expect(page.locator('.ship-marker')).not.toHaveCount(0);
  await expect(page.locator('#feed-pill')).toHaveAttribute('data-status', /live|stale/);
  expect(errors).toEqual([]);
});
