import { expect, test } from '@playwright/test';
import {
  T0,
  makeBid,
  makeCargo,
  makeCommercial,
  makeSnapshot,
} from '../fixtures.mjs';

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

async function installScriptedFeed(page) {
  await page.addInitScript(() => {
    window.__lngTestFeed = null;
    window.__lngTestFeedQueue = [];
    window.__lngTestCommands = [];
    window.__lngTestAckMode = 'accept';
    window.__lngFeedFactory = () => {
      let listener = null;
      const api = {
        emit(message) {
          if (listener) listener(message);
          else window.__lngTestFeedQueue.push(message);
        },
        onCommand(command) {
          window.__lngTestCommands.push(structuredClone(command));
          if (window.__lngTestAckMode === 'drop') {
            return Promise.reject(new Error('acknowledgement lost'));
          }
          if (window.__lngTestAckMode === 'never') return new Promise(() => {});
          return Promise.resolve({
            commandId: command.id,
            instructionId: command.id,
            instructionType: command.type,
            outcome: 'accepted',
            status: 'received',
          });
        },
      };
      window.__lngTestFeed = api;
      return {
        start(nextListener) {
          listener = nextListener;
          while (window.__lngTestFeedQueue.length) {
            nextListener(window.__lngTestFeedQueue.shift());
          }
        },
        stop() {},
        sendCommand(command) {
          return api.onCommand(command);
        },
        setClock(update) {
          api.clock = { ...(api.clock ?? { paused: false, speed: 1 }), ...update };
          return Promise.resolve({ ...api.clock });
        },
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

function uncommitted(cargoId = 'cargo-1') {
  return {
    cargoId,
    vesselId: 'ship-1',
    vesselName: 'Test Carrier',
    state: 'uncommitted',
    reservationInstructionId: null,
    agreementId: null,
    contractId: null,
    updatedAtMs: T0,
  };
}

function bidSnapshot({ bid = makeBid(), commercial = {} } = {}) {
  const cargo = makeCargo();
  return makeSnapshot({
    cargo,
    commercial: makeCommercial({
      cargoId: cargo.id,
      energyGJ: cargo.energyGJ,
      bids: [bid],
      commitments: { 'cargo-1': uncommitted() },
      ...commercial,
    }),
  });
}

function nextSnapshot(snapshot, sequence, simTimeMs = snapshot.simTimeMs) {
  const next = structuredClone(snapshot);
  next.id = `test-${sequence}`;
  next.sequence = sequence;
  next.simTimeMs = simTimeMs;
  next.clock = { ...(next.clock ?? {}), simTimeMs };
  return next;
}

async function clickFirstQueueItem(page, kind) {
  const item = page.locator(`[data-testid="queue-item"][data-kind="${kind}"]`).first();
  await expect(item).toBeVisible();
  await item.locator('.queue-item').click();
}

test('real feed: pause freezes simulation time, resume advances, and a sale commits after agreement and confirmation', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto(BASE);
  await expect(page.locator('.ship-marker')).toHaveCount(26, { timeout: 30_000 });
  await expect(page.locator('#feed-sequence')).toContainText('SEQ');
  await page.locator('#sim-pause').click();
  await expect(page.locator('#sim-pause')).toHaveText('Resume');
  await page.waitForTimeout(700);
  const frozenClock = await page.locator('#feed-clock').textContent();
  await page.waitForTimeout(1500);
  await expect(page.locator('#feed-clock')).toHaveText(frozenClock);

  await page.locator('#sim-pause').click();
  await expect(page.locator('#sim-pause')).toHaveText('Pause');
  await expect(page.locator('#feed-clock')).not.toHaveText(frozenClock, { timeout: 10_000 });

  await page.locator('#tab-market').click();
  const row = page.locator('.cargo-row[data-bid-actionable="true"]').first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  await expect(page.locator('#inspector-panel')).toBeVisible();
  const firmBids = page.locator('#inspector-panel [data-testid="firm-bids"]');
  await expect(firmBids).toBeVisible();
  await expect(firmBids.locator('[data-testid="firm-bid"]')).toBeVisible();
  const reviewButton = firmBids.locator('[data-action="review-sale"]').first();
  await expect(reviewButton).toBeVisible();
  await reviewButton.click();
  const sheet = page.locator('[data-testid="review-sheet"]');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('Exact bid version and authoritative terms');
  await expect(sheet).toContainText('What happens on submission');
  await expect(sheet).toContainText('Instruction');
  await sheet.locator('[data-testid="review-submit"]').click();
  await expect(page.locator('#review-overlay')).toBeHidden();

  const commitment = page.locator('#inspector-panel [data-testid="commitment-status"]');
  await expect(commitment).toHaveAttribute('data-commitment-state', /reserved|committed/, {
    timeout: 10_000,
  });
  await expect(page.locator('#inspector-panel [data-testid="instruction-item"]').first()).toBeVisible();
  await expect(commitment).toHaveAttribute('data-commitment-state', 'committed', {
    timeout: 15_000,
  });
  await expect(page.locator('#inspector-panel')).toContainText('Committed under agreement');
  await expect(
    page.locator('#inspector-panel [data-action="review-sale"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('#inspector-panel [data-testid="action-block"][data-block-code="cargo-committed"]'),
  ).toBeVisible();

  await page.locator('#tab-trade').click();
  await expect(page.locator('[data-testid="trade-agreement"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="trade-contract"]').first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('[data-testid="trade-obligations"]')).toBeVisible();
  await expect(page.locator('[data-testid="trade-limits"]')).toContainText('Risk limits');
  expect(errors).toEqual([]);
});

test('work queue orders deadlines, selects a cargo without losing the queue, and survives tick updates', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot({
    commercial: {
      diversions: [
        {
          id: 'div-cargo-1',
          diversionId: 'div-cargo-1',
          cargoId: 'cargo-1',
          cargoRevision: 1,
          junctionId: 'junction',
          closesAtMs: T0 + 5_000_000,
          chargeUsd: 350_000,
          chargeBasis: 'Demo charge',
          eligibleDestinations: [{ portId: 'alt', chargeUsd: 350_000, chargeBasis: 'Demo charge' }],
          termsTemplateId: 'demo',
          termsTemplateVersion: 1,
          status: 'open',
        },
      ],
    },
  });
  await openWith(page, snapshot);
  const items = page.locator('[data-testid="queue-item"]');
  await expect(items).toHaveCount(2);
  const deadlines = await items.evaluateAll((nodes) =>
    nodes.map((node) => Number(node.dataset.deadlineMs)),
  );
  expect(deadlines[0]).toBeLessThanOrEqual(deadlines[1]);
  const bidItem = page.locator('[data-testid="queue-item"][data-kind="bid-expiry"]');
  await expect(bidItem).toContainText('Firm bid expires');
  await bidItem.locator('.queue-item').click();
  await expect(page.locator('#inspector-panel')).toBeVisible();
  await expect(page.locator('.cargo-row')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ship-marker.is-selected')).toHaveCount(1);
  await expect(page.locator('#work-queue')).toBeVisible();

  const moved = nextSnapshot(snapshot, 2, T0 + 60_000);
  await emit(page, moved);
  await expect(page.locator('#inspector-panel')).toBeVisible();
  await expect(page.locator('.cargo-row')).toHaveAttribute('aria-pressed', 'true');
  await expect(items).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('stale knowledge masks bid amounts and blocks actions without pretending the bid expired', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  const firmBid = page.locator('#inspector-panel [data-testid="firm-bid"]');
  await expect(firmBid).toContainText('$12.40');
  await expect(firmBid).toContainText('$43.0m');
  await expect(page.locator('#inspector-panel [data-action="review-sale"]')).toBeVisible();
  await expect(
    page.locator('#inspector-panel [data-testid="valuation-estimate"]'),
  ).toBeVisible({ timeout: 30_000 });

  await emit(page, snapshot, 'stale');
  await expect(
    page.locator('#inspector-panel [data-testid="valuation-unavailable"][data-reason="feed-not-live"]'),
  ).toBeVisible();
  await expect(firmBid).toHaveAttribute('data-bid-state', 'current');
  await expect(firmBid).toHaveAttribute('data-actionable', 'false');
  await expect(firmBid).toHaveAttribute('data-block-code', 'connection-not-live');
  await expect(firmBid).toContainText('Feed not live');
  await expect(firmBid).not.toContainText('$12.40');
  await expect(firmBid).not.toContainText('$43.0m');
  await expect(page.locator('#inspector-panel [data-action="review-sale"]')).toHaveCount(0);
  await expect(
    page.locator('#inspector-panel [data-testid="action-block"][data-block-code="connection-not-live"]'),
  ).toBeVisible();
  await expect(page.locator('#inspector-panel [data-testid="bid-history-item"]')).toHaveCount(0);

  await emit(page, nextSnapshot(snapshot, 2, T0 + 30_000));
  await expect(firmBid).toHaveAttribute('data-actionable', 'true');
  await expect(firmBid).toContainText('$12.40');
  await expect(page.locator('#inspector-panel [data-action="review-sale"]')).toBeVisible();
  await expect(
    page.locator('#inspector-panel [data-testid="valuation-estimate"]'),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('expired and withdrawn bids leave the action area and update an open review sheet', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  await page.locator('[data-action="review-sale"]').click();
  await expect(page.locator('[data-testid="review-sheet"]')).toBeVisible();

  const expired = nextSnapshot(snapshot, 2, T0 + 3_600_000);
  await emit(page, expired);
  const sheet = page.locator('[data-testid="review-sheet"]');
  await expect(sheet.locator('[data-testid="review-block-reason"]')).toBeVisible();
  await expect(sheet.locator('[data-testid="review-submit"]')).toBeDisabled();
  await sheet.locator('[data-testid="review-cancel"]').click();
  await expect(page.locator('#inspector-panel [data-testid="firm-bid"]')).toHaveCount(0);
  await expect(page.locator('#inspector-panel [data-action="review-sale"]')).toHaveCount(0);
  const historyItem = page.locator('#inspector-panel [data-testid="bid-history-item"]');
  await expect(historyItem).toHaveCount(1);
  await expect(historyItem).toHaveAttribute('data-bid-state', 'expired');
  await expect(page.locator('#inspector-panel [data-testid="firm-bids"]')).not.toContainText('$12.40');
  await expect(page.locator('#inspector-panel')).toContainText('Expired');
  expect(errors).toEqual([]);
});

test('a lost acknowledgement is reconciled by snapshot and retried with the same instruction id', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.evaluate(() => {
    window.__lngTestAckMode = 'drop';
  });
  await page.locator('.cargo-row').click();
  await page.locator('[data-action="review-sale"]').click();
  await page.locator('[data-testid="review-submit"]').click();

  const instructionId = await page.evaluate(() => window.__lngTestCommands[0].id);
  expect(instructionId).toBeTruthy();
  await expect(page.locator('[data-testid="instruction-item"]').first()).toContainText(
    'Acknowledgement missing',
  );
  await expect(page.locator('[data-testid="ack-missing"]')).toBeVisible();
  await page.locator('[data-action="retry-instruction"]').first().click();
  await expect
    .poll(() => page.evaluate(() => window.__lngTestCommands.length))
    .toBe(2);
  const ids = await page.evaluate(() => window.__lngTestCommands.map((command) => command.id));
  expect(ids[0]).toBe(instructionId);
  expect(ids[1]).toBe(instructionId);

  const processing = nextSnapshot(snapshot, 2, T0 + 10_000);
  processing.commercial.instructions = [
    {
      id: instructionId,
      type: 'submitCargoSale',
      status: 'processing',
      order: 1,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      receivedAtMs: T0,
      processedAtMs: T0 + 5_000,
      processingDueAtMs: T0 + 5_000,
      agreementDueAtMs: T0 + 60_000,
      agreementId: null,
      requestId: null,
      rejectedAtMs: null,
      completedAtMs: null,
      blockCode: null,
      reason: null,
      failures: null,
    },
  ];
  processing.commercial.reservations = [
    {
      instructionId,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      buyerId: 'buyer-northstar',
      buyerName: 'Northstar LNG Marketing (simulated)',
      destinationPortId: 'dest',
      energyGJ: 3472000,
      saleValueUsd: 43_000_000,
      priceUsdPerGj: 12.4,
      currency: 'USD',
      priceUnit: 'USD/GJ',
      priceBasis: 'Delivered ex-ship at the nominated discharge port',
      quantityBasis: 'Whole cargo, feed-supplied energy at loading',
      deliveryTerms: 'Delivered ex-ship (DES)',
      conditions: ['Whole cargo only'],
      termsTemplateId: 'demo-des-whole-cargo-2026-12',
      termsTemplateVersion: 1,
      reservedAtMs: T0,
    },
  ];
  processing.commercial.commitments['cargo-1'] = {
    ...uncommitted(),
    state: 'reserved',
    reservationInstructionId: instructionId,
    updatedAtMs: T0,
  };
  await emit(page, processing);
  const item = page.locator(`[data-testid="instruction-item"][data-instruction-id="${instructionId}"]`);
  await expect(item).toHaveAttribute('data-status', 'processing');
  await expect(item).toContainText('Processing');
  await expect(page.locator('[data-testid="ack-missing"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="commitment-status"]')).toHaveAttribute(
    'data-commitment-state',
    'reserved',
  );
  await expect(page.locator('[data-action="review-sale"]')).toHaveCount(0);
  const localCount = await page.evaluate(
    () => window.__lngTestCommands.length,
  );
  expect(localCount).toBe(2);
  expect(errors).toEqual([]);
});

test('sale workflow records agreement only from a snapshot and commits before confirmation', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  await page.locator('[data-action="review-sale"]').click();
  await page.locator('[data-testid="review-submit"]').click();
  const command = await page.evaluate(() => window.__lngTestCommands[0]);
  const instructionId = command.id;

  // Authority records an instruction; no agreement yet.
  const reserved = nextSnapshot(snapshot, 2, T0 + 5_000);
  reserved.commercial.instructions = [
    {
      id: instructionId,
      type: 'submitCargoSale',
      status: 'processing',
      order: 1,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      receivedAtMs: T0,
      processedAtMs: T0 + 5_000,
      processingDueAtMs: T0 + 5_000,
      agreementDueAtMs: T0 + 60_000,
      agreementId: null,
      requestId: null,
      rejectedAtMs: null,
      completedAtMs: null,
      blockCode: null,
      reason: null,
      failures: null,
    },
  ];
  reserved.commercial.reservations = [
    {
      instructionId,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      buyerId: 'buyer-northstar',
      buyerName: 'Northstar LNG Marketing (simulated)',
      destinationPortId: 'dest',
      energyGJ: 3472000,
      saleValueUsd: 43_000_000,
      priceUsdPerGj: 12.4,
      currency: 'USD',
      priceUnit: 'USD/GJ',
      priceBasis: 'Delivered ex-ship at the nominated discharge port',
      quantityBasis: 'Whole cargo, feed-supplied energy at loading',
      deliveryTerms: 'Delivered ex-ship (DES)',
      conditions: ['Whole cargo only'],
      termsTemplateId: 'demo-des-whole-cargo-2026-12',
      termsTemplateVersion: 1,
      reservedAtMs: T0,
    },
  ];
  reserved.commercial.commitments['cargo-1'] = {
    ...uncommitted(),
    state: 'reserved',
    reservationInstructionId: instructionId,
    updatedAtMs: T0,
  };
  await emit(page, reserved);
  await expect(page.locator('[data-testid="commitment-status"]')).toHaveAttribute(
    'data-commitment-state',
    'reserved',
  );
  await expect(page.locator('[data-testid="trade-agreement"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="instruction-item"]')).toContainText('Processing');

  const agreed = nextSnapshot(snapshot, 3, T0 + 70_000);
  agreed.commercial.instructions = [
    {
      ...reserved.commercial.instructions[0],
      status: 'completed',
      completedAtMs: T0 + 60_000,
      agreementId: `agr-${instructionId}`,
    },
  ];
  agreed.commercial.reservations = [];
  agreed.commercial.commitments['cargo-1'] = {
    ...uncommitted(),
    state: 'committed',
    agreementId: `agr-${instructionId}`,
    updatedAtMs: T0 + 60_000,
  };
  agreed.commercial.agreements = [
    {
      id: `agr-${instructionId}`,
      instructionId,
      type: 'cargoSale',
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      buyerId: 'buyer-northstar',
      buyerName: 'Northstar LNG Marketing (simulated)',
      destinationPortId: 'dest',
      priceUsdPerGj: 12.4,
      currency: 'USD',
      priceUnit: 'USD/GJ',
      priceBasis: 'Delivered ex-ship at the nominated discharge port',
      quantityBasis: 'Whole cargo, feed-supplied energy at loading',
      energyGJ: 3472000,
      totalContractValueUsd: 43_000_000,
      deliveryTerms: 'Delivered ex-ship (DES)',
      conditions: ['Whole cargo only'],
      termsTemplateId: 'demo-des-whole-cargo-2026-12',
      termsTemplateVersion: 1,
      status: 'agreed',
      agreedAtMs: T0 + 60_000,
      confirmationDueAtMs: T0 + 360_000,
      confirmedAtMs: null,
      failedAtMs: null,
      failureReason: null,
      contractId: null,
    },
  ];
  await emit(page, agreed);
  await expect(page.locator('[data-testid="commitment-status"]')).toHaveAttribute(
    'data-commitment-state',
    'committed',
  );
  await expect(page.locator('[data-testid="commitment-status"]')).toContainText(
    'Documentary confirmation is due',
  );
  await page.locator('#tab-trade').click();
  await expect(page.locator('[data-testid="trade-agreement"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="trade-agreement"]')).toContainText('Agreed');
  await expect(page.locator('[data-testid="trade-contract"]')).toHaveCount(0);

  const confirmed = nextSnapshot(agreed, 4, T0 + 370_000);
  confirmed.commercial.agreements[0] = {
    ...agreed.commercial.agreements[0],
    status: 'confirmed',
    confirmedAtMs: T0 + 360_000,
    contractId: `ctr-${instructionId}`,
  };
  confirmed.commercial.contracts = [
    {
      id: `ctr-${instructionId}`,
      agreementId: `agr-${instructionId}`,
      instructionId,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      buyerId: 'buyer-northstar',
      buyerName: 'Northstar LNG Marketing (simulated)',
      destinationPortId: 'dest',
      energyGJ: 3472000,
      priceUsdPerGj: 12.4,
      currency: 'USD',
      priceUnit: 'USD/GJ',
      priceBasis: 'Delivered ex-ship at the nominated discharge port',
      quantityBasis: 'Whole cargo, feed-supplied energy at loading',
      totalContractValueUsd: 43_000_000,
      deliveryTerms: 'Delivered ex-ship (DES)',
      conditions: ['Whole cargo only'],
      termsTemplateId: 'demo-des-whole-cargo-2026-12',
      termsTemplateVersion: 1,
      confirmedAtMs: T0 + 360_000,
      obligations: {
        deliverWholeCargoTo: 'dest',
        quantityBasis: 'Whole cargo, feed-supplied energy at loading',
        deliveryWindow: 'Within 24 h of arrival',
        titleTransfer: 'On documentary confirmation and discharge (simulated)',
        documentaryConfirmation: 'Recorded when the contract was confirmed',
      },
    },
  ];
  confirmed.commercial.commitments['cargo-1'] = {
    ...confirmed.commercial.commitments['cargo-1'],
    contractId: `ctr-${instructionId}`,
  };
  await emit(page, confirmed);
  await expect(page.locator('[data-testid="trade-contract"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="trade-contract"]')).toContainText('Confirmed contract');
  await expect(page.locator('[data-testid="trade-obligations"]')).toBeVisible();
  await expect(page.locator('[data-testid="trade-commitment"][data-commitment-state="committed"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('diversion submission waits for operational acceptance; refusal does nothing and acceptance moves the destination', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const right = {
    id: 'div-cargo-1',
    diversionId: 'div-cargo-1',
    cargoId: 'cargo-1',
    cargoRevision: 1,
    junctionId: 'junction',
    closesAtMs: T0 + 3_600_000,
    chargeUsd: 350_000,
    chargeBasis: 'Demo charge',
    eligibleDestinations: [
      { portId: 'alt', chargeUsd: 350_000, chargeBasis: 'Demo charge' },
    ],
    termsTemplateId: 'demo-des-whole-cargo-2026-12',
    termsTemplateVersion: 1,
    status: 'open',
  };
  const snapshot = makeSnapshot({
    commercial: makeCommercial({
      bids: [makeBid()],
      diversions: [right],
      commitments: { 'cargo-1': uncommitted() },
    }),
  });
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  const diversionSection = page.locator('#inspector-panel [data-testid="diversion-section"]');
  await expect(diversionSection).toContainText('Diversion rights');
  await expect(diversionSection).toContainText('$350k');
  await diversionSection.locator('[data-action="review-diversion"]').click();
  const sheet = page.locator('[data-testid="review-sheet"]');
  await expect(sheet).toContainText('Review diversion');
  await expect(sheet).toContainText('Submission alone moves nothing');
  await sheet.locator('[data-testid="review-submit"]').click();
  const command = await page.evaluate(() => window.__lngTestCommands[0]);
  expect(command.type).toBe('submitDiversion');
  expect(command.destinationPortId).toBe('alt');

  const requested = nextSnapshot(snapshot, 2, T0 + 1_000);
  requested.commercial.instructions = [
    {
      id: command.id,
      type: 'submitDiversion',
      status: 'received',
      order: 1,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: null,
      bidVersion: null,
      diversionId: 'div-cargo-1',
      destinationPortId: 'alt',
      receivedAtMs: T0,
      processedAtMs: null,
      processingDueAtMs: T0 + 5_000,
      agreementDueAtMs: null,
      agreementId: null,
      requestId: `dreq-${command.id}`,
      rejectedAtMs: null,
      completedAtMs: null,
      blockCode: null,
      reason: null,
      failures: null,
    },
  ];
  requested.commercial.diversionRequests = [
    {
      id: `dreq-${command.id}`,
      instructionId: command.id,
      diversionId: 'div-cargo-1',
      cargoId: 'cargo-1',
      cargoRevision: 1,
      destinationPortId: 'alt',
      chargeUsd: 350_000,
      chargeBasis: 'Demo charge',
      requestedAtMs: T0,
      state: 'requested',
      stateChangedAtMs: T0,
      dispatchDueAtMs: T0 + 5_000,
      acceptanceDueAtMs: T0 + 90_000,
      effectiveAtMs: null,
      refusedAtMs: null,
      reason: null,
    },
  ];
  await emit(page, requested);
  const requestCard = page.locator('#inspector-panel [data-testid="diversion-request"]');
  await expect(requestCard).toHaveAttribute('data-state', 'requested');
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Next port: Destination Port');
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Projected route: 420 km');
  await expect(page.locator('#inspector-panel [data-action="review-diversion"]')).toHaveCount(0);

  const awaiting = nextSnapshot(requested, 3, T0 + 10_000);
  awaiting.commercial.diversionRequests[0] = {
    ...awaiting.commercial.diversionRequests[0],
    state: 'awaiting_acceptance',
    stateChangedAtMs: T0 + 5_000,
  };
  awaiting.commercial.instructions[0] = {
    ...awaiting.commercial.instructions[0],
    status: 'processing',
    processedAtMs: T0 + 5_000,
  };
  await emit(page, awaiting);
  await expect(requestCard).toHaveAttribute('data-state', 'awaiting_acceptance');
  await expect(requestCard).toContainText('Awaiting operational acceptance');
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Next port: Destination Port');
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Projected route: 420 km');

  const refused = nextSnapshot(awaiting, 4, T0 + 100_000);
  refused.commercial.diversionRequests[0] = {
    ...refused.commercial.diversionRequests[0],
    state: 'refused',
    refusedAtMs: T0 + 90_000,
    stateChangedAtMs: T0 + 90_000,
    reason: 'Terminal refused the diversion (simulated)',
  };
  refused.commercial.instructions[0] = {
    ...refused.commercial.instructions[0],
    status: 'completed',
    completedAtMs: T0 + 90_000,
  };
  refused.commercial.audit = [
    {
      seq: 1,
      atMs: T0 + 90_000,
      type: 'diversion-refused',
      cargoId: 'cargo-1',
      instructionId: command.id,
      requestId: `dreq-${command.id}`,
      diversionId: 'div-cargo-1',
      destinationPortId: 'alt',
      reason: 'Terminal refused the diversion (simulated)',
    },
  ];
  await emit(page, refused);
  await expect(requestCard).toHaveAttribute('data-state', 'refused');
  await expect(page.locator('[data-testid="diversion-refusal-reason"]')).toContainText(
    'Terminal refused',
  );
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Next port: Destination Port');
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Projected route: 420 km');
  await expect(page.locator('#inspector-panel [data-testid="cargo-history"]')).toContainText(
    'Diversion refused',
  );

  const effective = nextSnapshot(refused, 5, T0 + 130_000);
  effective.vessels[0].navigation.destinationPort = 'alt';
  effective.vessels[0].route.destinationPort = 'alt';
  effective.vessels[0].route.coordinates = [[51, 25.5], [60, 18]];
  effective.vessels[0].route.distanceKm = 900;
  effective.cargos['cargo-1'].destinationPort = 'alt';
  effective.cargos['cargo-1'].optionality = { open: false, exercised: true };
  effective.commercial.diversionRequests[0] = {
    ...effective.commercial.diversionRequests[0],
    state: 'effective',
    effectiveAtMs: T0 + 120_000,
    refusedAtMs: null,
    stateChangedAtMs: T0 + 120_000,
    reason: null,
  };
  effective.commercial.audit = [
    ...refused.commercial.audit,
    {
      seq: 2,
      atMs: T0 + 130_000,
      type: 'diversion-effective',
      cargoId: 'cargo-1',
      instructionId: command.id,
      requestId: `dreq-${command.id}`,
      diversionId: 'div-cargo-1',
      destinationPortId: 'alt',
    },
  ];
  await emit(page, effective);
  await expect(page.locator('#inspector-panel [data-testid="diversion-request"]')).toHaveAttribute(
    'data-state',
    'effective',
  );
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Next port: Alternative Port');
  await expect(page.locator('[data-testid="voyage-context"]')).toContainText('Projected route: 900 km');
  await expect(page.locator('#inspector-panel [data-testid="cargo-history"]')).toContainText(
    'Diversion effective',
  );
  expect(errors).toEqual([]);
});

test('a double submission sends two ids and the authority records only one reservation', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  await page.locator('[data-action="review-sale"]').click();
  await page.locator('[data-testid="review-submit"]').click();
  await expect(page.locator('[data-testid="instruction-item"]')).toContainText('Acknowledged');
  await page.locator('[data-action="review-sale"]').click();
  await page.locator('[data-testid="review-submit"]').click();
  const commands = await page.evaluate(() => window.__lngTestCommands);
  expect(commands).toHaveLength(2);
  expect(commands[0].id).not.toBe(commands[1].id);

  const reserved = nextSnapshot(snapshot, 2, T0 + 5_000);
  reserved.commercial.instructions = [
    {
      id: commands[0].id,
      type: 'submitCargoSale',
      status: 'processing',
      order: 1,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      receivedAtMs: T0,
      processedAtMs: T0 + 5_000,
      processingDueAtMs: T0 + 5_000,
      agreementDueAtMs: T0 + 60_000,
      agreementId: null,
      requestId: null,
      rejectedAtMs: null,
      completedAtMs: null,
      blockCode: null,
      reason: null,
      failures: null,
    },
    {
      id: commands[1].id,
      type: 'submitCargoSale',
      status: 'rejected',
      order: 2,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      receivedAtMs: T0,
      processedAtMs: null,
      processingDueAtMs: null,
      agreementDueAtMs: null,
      agreementId: null,
      requestId: null,
      rejectedAtMs: T0,
      completedAtMs: null,
      blockCode: 'cargo-reserved',
      reason: 'The cargo already has a sale instruction in progress.',
      failures: null,
    },
  ];
  reserved.commercial.reservations = [
    {
      instructionId: commands[0].id,
      cargoId: 'cargo-1',
      cargoRevision: 1,
      bidId: 'bid-cargo-1',
      bidVersion: 1,
      buyerId: 'buyer-northstar',
      buyerName: 'Northstar LNG Marketing (simulated)',
      destinationPortId: 'dest',
      energyGJ: 3472000,
      saleValueUsd: 43_000_000,
      priceUsdPerGj: 12.4,
      currency: 'USD',
      priceUnit: 'USD/GJ',
      priceBasis: 'Delivered ex-ship at the nominated discharge port',
      quantityBasis: 'Whole cargo, feed-supplied energy at loading',
      deliveryTerms: 'Delivered ex-ship (DES)',
      conditions: ['Whole cargo only'],
      termsTemplateId: 'demo-des-whole-cargo-2026-12',
      termsTemplateVersion: 1,
      reservedAtMs: T0,
    },
  ];
  reserved.commercial.commitments['cargo-1'] = {
    ...uncommitted(),
    state: 'reserved',
    reservationInstructionId: commands[0].id,
    updatedAtMs: T0,
  };
  await emit(page, reserved);
  const items = page.locator('#inspector-panel [data-testid="instruction-item"]');
  await expect(items).toHaveCount(2);
  await expect(
    items.filter({ hasText: 'Processing' }),
  ).toHaveCount(1);
  const rejectedItem = items.filter({ hasText: 'Rejected' });
  await expect(rejectedItem).toHaveCount(1);
  await expect(rejectedItem).toContainText('already has a sale instruction in progress');
  await expect(rejectedItem.locator('[data-testid="instruction-reason"]')).toHaveAttribute(
    'data-block-code',
    'cargo-reserved',
  );
  await expect(page.locator('[data-testid="commitment-status"]')).toHaveAttribute(
    'data-commitment-state',
    'reserved',
  );
  expect(errors).toEqual([]);
});

test('advisory valuation requires complete assumptions and its failure never blocks trading', async ({
  page,
}) => {
  const errors = trackErrors(page);
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  const valuation = page.locator('#inspector-panel [data-testid="advisory-valuation"]');
  await expect(valuation).toBeVisible();
  await expect(valuation).toContainText('Model estimate · not a market fact');
  await expect(valuation.locator('[data-testid="valuation-estimate"]')).toBeVisible({
    timeout: 30_000,
  });
  await expect(valuation.locator('[data-testid="valuation-provenance"]')).toContainText(
    'justin-core-0.1.0',
  );
  await expect(valuation.locator('[data-testid="valuation-provenance"]')).toContainText(
    'demo-advisory-assumptions-2026-12',
  );
  await expect(valuation.locator('[data-testid="valuation-range"]')).toBeVisible();
  await expect(valuation.locator('[data-testid="valuation-break-even"]')).toContainText(
    'Break-even against the firm bid',
  );

  const forwardInput = valuation.locator('[data-assumption-input="forwardPriceUsdPerGj"]');
  await forwardInput.fill('');
  await expect(
    valuation.locator('[data-testid="valuation-unavailable"][data-reason="missing-assumptions"]'),
  ).toBeVisible();
  await expect(valuation.locator('[data-testid="valuation-estimate"]')).toHaveCount(0);
  await expect(valuation).toContainText('Forward price');

  // Focus and draft survive ticks while editing an assumption.
  await forwardInput.fill('9.5');
  await forwardInput.focus();
  const before = await forwardInput.evaluate((element) => ({
    value: element.value,
    focused: document.activeElement === element,
  }));
  await emit(page, nextSnapshot(snapshot, 2, T0 + 30_000));
  const after = await forwardInput.evaluate((element) => ({
    value: element.value,
    focused: document.activeElement === element,
  }));
  expect(after).toEqual(before);
  await expect(valuation.locator('[data-testid="valuation-estimate"]')).toBeVisible({
    timeout: 30_000,
  });

  await valuation.locator('[data-action="reset-assumptions"]').click();
  await expect(forwardInput).toHaveValue('9');
  expect(errors).toEqual([]);
});

test('a scripted valuation failure is visible and does not gate the sale action', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.addInitScript(() => {
    window.__lngValuationFactory = () => ({
      request() {
        return Promise.resolve({ status: 'error', error: 'simulated model failure' });
      },
      stop() {},
    });
  });
  const snapshot = bidSnapshot();
  await openWith(page, snapshot);
  await page.locator('.cargo-row').click();
  const valuation = page.locator('#inspector-panel [data-testid="advisory-valuation"]');
  await expect(
    valuation.locator('[data-testid="valuation-unavailable"][data-reason="model-error"]'),
  ).toBeVisible();
  await expect(valuation).toContainText('Trading controls are unaffected');
  await expect(page.locator('#inspector-panel [data-action="review-sale"]')).toBeVisible();
  await expect(page.locator('#inspector-panel [data-testid="firm-bid"]')).toHaveAttribute(
    'data-actionable',
    'true',
  );
  expect(errors).toEqual([]);
});

test('trade book masks amounts when the feed is not live', async ({ page }) => {
  const errors = trackErrors(page);
  const instructionId = 'instr-trade-1';
  const snapshot = bidSnapshot({
    commercial: {
      instructions: [
        {
          id: instructionId,
          type: 'submitCargoSale',
          status: 'completed',
          order: 1,
          cargoId: 'cargo-1',
          cargoRevision: 1,
          bidId: 'bid-cargo-1',
          bidVersion: 1,
          receivedAtMs: T0,
          processedAtMs: T0 + 5_000,
          processingDueAtMs: T0 + 5_000,
          agreementDueAtMs: T0 + 60_000,
          agreementId: `agr-${instructionId}`,
          requestId: null,
          rejectedAtMs: null,
          completedAtMs: T0 + 60_000,
          blockCode: null,
          reason: null,
          failures: null,
        },
      ],
      agreements: [
        {
          id: `agr-${instructionId}`,
          instructionId,
          type: 'cargoSale',
          cargoId: 'cargo-1',
          cargoRevision: 1,
          bidId: 'bid-cargo-1',
          bidVersion: 1,
          buyerId: 'buyer-northstar',
          buyerName: 'Northstar LNG Marketing (simulated)',
          destinationPortId: 'dest',
          priceUsdPerGj: 12.4,
          currency: 'USD',
          priceUnit: 'USD/GJ',
          priceBasis: 'Delivered ex-ship at the nominated discharge port',
          quantityBasis: 'Whole cargo, feed-supplied energy at loading',
          energyGJ: 3472000,
          totalContractValueUsd: 43_000_000,
          deliveryTerms: 'Delivered ex-ship (DES)',
          conditions: ['Whole cargo only'],
          termsTemplateId: 'demo-des-whole-cargo-2026-12',
          termsTemplateVersion: 1,
          status: 'agreed',
          agreedAtMs: T0 + 60_000,
          confirmationDueAtMs: T0 + 360_000,
          confirmedAtMs: null,
          failedAtMs: null,
          failureReason: null,
          contractId: null,
        },
      ],
      commitments: {
        'cargo-1': {
          ...uncommitted(),
          state: 'committed',
          agreementId: `agr-${instructionId}`,
          updatedAtMs: T0 + 60_000,
        },
      },
    },
  });
  await openWith(page, snapshot);
  await page.locator('#tab-trade').click();
  await expect(page.locator('[data-testid="trade-agreement"]')).toContainText('$43.0m');
  await expect(page.locator('[data-testid="trade-limits"]')).toContainText('$250.0m');
  await emit(page, snapshot, 'stale');
  await expect(page.locator('[data-testid="trade-agreement"]')).not.toContainText('$43.0m');
  await expect(page.locator('[data-testid="trade-limits"]')).toContainText('Withheld');
  await expect(page.locator('[data-testid="trade-agreement"]')).toContainText('Amount withheld');
  expect(errors).toEqual([]);
});
