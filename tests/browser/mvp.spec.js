import { expect, test } from '@playwright/test';

const SOURCE = 'https://github.com/PatrickMockridge/lng-justin-model';
const LICENCE = 'https://github.com/PatrickMockridge/lng-justin-model/blob/main/LICENSE';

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
    if (response.status() >= 400) {
      errors.push(`response ${response.status()}: ${response.url()}`);
    }
  });
  return errors;
}

async function open(page) {
  const errors = trackErrors(page);
  await page.goto('/lng-justin-model/');
  await expect(page.locator('#value')).not.toHaveText('—');
  await expect(page.locator('.decision-choice').first()).toBeVisible();
  return errors;
}

test('plays the default reference voyage through reveal and delivery', async ({ page }) => {
  const errors = await open(page);

  await expect(page.locator('#value')).toHaveText('$45.1m');
  await expect(page.locator('#flex')).toHaveText('$11.2m');
  await expect(page.locator('#flex-note')).toContainText('Dahej $33.9m');
  await expect(page.locator('#flex-note')).toContainText('Kochi $33.9m');
  await expect(page.locator('#state-sub')).toContainText('before the spread is known');
  await expect(page.locator('#selected-line')).toContainText('Model recommends');

  const footer = page.locator('footer');
  await expect(footer.getByRole('link', { name: 'Source' })).toHaveAttribute('href', SOURCE);
  await expect(footer.getByRole('link', { name: 'AGPL-3.0-only' })).toHaveAttribute(
    'href',
    LICENCE,
  );

  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#selected-line')).toContainText('Under way');
  await expect(page.locator('#play')).toHaveText('Play');
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Pause');
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Play');

  const pausedClock = await page.locator('#clock').textContent();
  await page.waitForTimeout(700);
  await expect(page.locator('#clock')).toHaveText(pausedClock);

  await page.locator('#value-now').click();
  await expect(page.locator('#value-asof')).toContainText('Valued at');
  await expect(page.locator('#play')).toHaveText('Play');
  await expect(page.locator('#clock')).toHaveText(pausedClock);

  await page.locator('#play').click();
  await expect(page.locator('#state-sub')).toContainText('diversion point', {
    timeout: 120_000,
  });
  await expect(page.locator('#decision-panel')).toBeVisible();
  await expect(page.locator('#value-asof')).toContainText('Valued at');
  await expect(page.locator('.scenario.active h3')).toHaveText('A tight');
  await expect(page.locator('#flex')).toHaveText('$0');

  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#selected-line')).toContainText('Delivered to Dahej', {
    timeout: 120_000,
  });
  await expect(page.locator('#state-sub')).toContainText('Delivered to Dahej');

  expect(errors).toEqual([]);
});

test('steps, resets, changes the outcome and restarts on a market control', async ({ page }) => {
  const errors = await open(page);

  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#play')).toHaveText('Play');
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Pause');
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Play');

  const beforeStep = await page.locator('#clock').textContent();
  await page.locator('#step').click();
  await expect(page.locator('#clock')).not.toHaveText(beforeStep);
  await expect(page.locator('#value')).toHaveText('—');
  await expect(page.locator('#flex')).toHaveText('—');

  await page.locator('#reset').click();
  await expect(page.locator('#state-sub')).toContainText('before the spread');
  await expect(page.locator('#value')).toHaveText('$45.1m');
  await expect(page.locator('.decision-choice').first()).toBeVisible();

  await page.locator('#new-outcome').click();
  await expect(page.locator('#seed-out')).toContainText('Seed 1');
  await expect(page.locator('#state-sub')).toContainText('before the spread');
  await expect(page.locator('#value')).toHaveText('$45.1m');
  await page.locator('#speed').selectOption('4');
  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect(page.locator('#state-sub')).toContainText('diversion point', {
    timeout: 120_000,
  });
  await expect(page.locator('#decision-panel')).toBeVisible();
  await expect(page.locator('#value-asof')).toContainText('Valued at');
  await expect(page.locator('.scenario.active h3')).toHaveText('B tight');
  await expect(page.locator('#selected-line')).toContainText('Kochi');

  await page.locator('#spread').evaluate((input) => {
    input.value = '0';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#spread-out')).toHaveText('±$0.00/GJ');
  await expect(page.locator('#state-sub')).toContainText('before the spread');
  await expect(page.locator('#value')).toHaveText('$33.9m');
  await expect(page.locator('#flex')).toHaveText('$0');
  await expect(page.locator('#selected-line')).toContainText('Dahej');
  await expect(page.locator('#commit-note')).toContainText('commits directly');

  expect(errors).toEqual([]);
});

async function injectWorkerFaults(page) {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.__fault = null;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        this.__handler = null;
        this.__failId = null;
      }

      get onmessage() {
        return this.__handler;
      }

      set onmessage(handler) {
        this.__handler = handler;
        super.onmessage = (event) => {
          if (event.data.id === this.__failId) {
            this.__failId = null;
            handler({ data: { id: event.data.id, error: 'injected command failure' } });
            return;
          }
          handler(event);
        };
      }

      postMessage(message) {
        if (window.__fault === message.cmd) this.__failId = message.id;
        return super.postMessage(message);
      }
    };
  });
}

test('a failed mutation is read back and a failed start waits for replacement', async ({
  page,
}) => {
  await injectWorkerFaults(page);
  const errors = await open(page);

  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#play')).toBeEnabled();
  const before = await page.locator('#clock').textContent();

  await page.evaluate(() => {
    window.__fault = 'advance';
  });
  await page.locator('#step').click();
  await expect(page.locator('#state-sub')).toContainText('read back from the core');
  await expect(page.locator('#clock')).not.toHaveText(before);
  await expect(page.locator('#value')).toHaveText('—');
  await expect(page.locator('#step')).toBeEnabled();

  await page.evaluate(() => {
    window.__fault = 'value';
  });
  await page.locator('#value-now').click();
  await expect(page.locator('#state-sub')).toContainText('injected command failure');
  await expect(page.locator('#value')).toHaveText('—');
  await expect(page.locator('#value-now')).toBeEnabled();
  await expect(page.locator('#step')).toBeEnabled();

  await page.evaluate(() => {
    window.__fault = 'start';
  });
  await page.locator('#reset').click();
  await expect(page.locator('#state-sub')).toContainText('unconfirmed');
  await expect(page.locator('#value')).toHaveText('—');
  await expect(page.locator('#reset')).toBeEnabled();

  await page.evaluate(() => {
    window.__fault = null;
  });
  await page.locator('#reset').click();
  await expect(page.locator('#value')).toHaveText('$45.1m');
  await expect(page.locator('.decision-choice').first()).toBeVisible();
  expect(errors).toEqual([]);
});

async function trackCommands(page) {
  await page.addInitScript(() => {
    window.__workerCommands = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message) {
      window.__workerCommands.push(message.cmd);
      return post.call(this, message);
    };
  });
}

test('rapid steps issue one advance', async ({ page }) => {
  await trackCommands(page);
  const errors = await open(page);

  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#play')).toBeEnabled();

  const before = await page.locator('#clock').textContent();
  await page.evaluate(() => {
    const step = document.getElementById('step');
    step.click();
    step.click();
  });

  await expect
    .poll(() => page.evaluate(() => window.__workerCommands.filter((cmd) => cmd === 'advance').length))
    .toBe(1);
  await expect(page.locator('#clock')).not.toHaveText(before);
  await expect(page.locator('#play')).toBeEnabled();
  await page.waitForTimeout(250);
  expect(
    await page.evaluate(() => window.__workerCommands.filter((cmd) => cmd === 'advance').length),
  ).toBe(1);
  expect(errors).toEqual([]);
});

test('a market control replaces the voyage and stops playback', async ({ page }) => {
  const errors = await open(page);

  await page.locator('.decision-choice.selected').click();
  await expect(page.locator('#play')).toBeEnabled();
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText('Pause');

  const immediate = await page.evaluate(() => {
    const input = document.getElementById('spread');
    input.value = '0';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      value: document.getElementById('value').textContent,
      clock: document.getElementById('clock').textContent,
      play: document.getElementById('play').textContent,
    };
  });
  expect(immediate).toEqual({ value: '—', clock: '—', play: 'Play' });

  await expect(page.locator('#value')).toHaveText('$33.9m');
  await expect(page.locator('#flex')).toHaveText('$0');
  await expect(page.locator('#state-sub')).toContainText('before the spread');
  await expect(page.locator('#play')).toHaveText('Play');
  expect(errors).toEqual([]);
});

test('reload restores no voyage or presentation state', async ({ page }) => {
  const errors = await open(page);

  await page.evaluate(() => {
    const input = document.getElementById('spread');
    input.value = '0';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#value')).toHaveText('$33.9m');
  await page.locator('#new-outcome').click();
  await expect(page.locator('#seed-out')).toContainText('Seed 1');
  await page.locator('#speed').selectOption('4');
  await page.locator('#view-world').click();
  await expect(page.locator('#view-world')).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.locator('#value')).toHaveText('$45.1m');
  await expect(page.locator('.decision-choice').first()).toBeVisible();
  await expect(page.locator('#spread')).toHaveValue('3');
  await expect(page.locator('#seed-out')).toContainText('Seed 0');
  await expect(page.locator('#speed')).toHaveValue('2');
  await expect(page.locator('#view-route')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test.describe('mobile dark layout', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    colorScheme: 'dark',
  });

  test('has no horizontal overflow and keeps the source links visible', async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator('#value')).toHaveText('$45.1m');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    await expect(page.locator('footer').getByRole('link', { name: 'Source' })).toBeVisible();
    await expect(page.locator('footer').getByRole('link', { name: 'AGPL-3.0-only' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
