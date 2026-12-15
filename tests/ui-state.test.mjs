import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAdvance,
  canChoose,
  canValue,
  captureConfiguration,
  currentValuation,
  mayAcceptResult,
  recoveryAfterFailure,
  replacementIntent,
  shouldRunPlayback,
  snapshotOf,
  startDocument,
  valuationStatus,
} from '../app/ui-state.js';
import { serialQueue } from '../app/serial-queue.js';

function snapshot(overrides = {}) {
  return {
    phase: 'sailing',
    valuation: { option: { full: 1 } },
    valuation_is_current: true,
    ...overrides,
  };
}

function state(overrides = {}) {
  return {
    template: {},
    intent: {
      draft: { spread: 3, probability: 50, fuel: 10 },
      seed: 0,
      playing: false,
      configuration: null,
    },
    result: { voyageId: 1, configuration: {}, snapshot: snapshot() },
    voyageId: 1,
    operation: null,
    unconfirmed: false,
    error: null,
    ...overrides,
  };
}

test('a superseded result is rejected', () => {
  const operation = { id: 4, voyageId: 1, kind: 'advance' };
  const current = state({ operation });
  assert.equal(mayAcceptResult(current, operation), true);

  current.operation = { id: 5, voyageId: 1, kind: 'value' };
  assert.equal(mayAcceptResult(current, operation), false);

  current.operation = operation;
  current.voyageId = 2;
  assert.equal(mayAcceptResult(current, operation), false);
  assert.equal(snapshotOf(current), null);
});

test('one operation excludes another mutation or valuation', () => {
  const idle = state();
  assert.equal(canAdvance(idle), true);
  assert.equal(canValue(idle), true);

  idle.operation = { id: 1, voyageId: 1, kind: 'advance' };
  assert.equal(canAdvance(idle), false);
  assert.equal(canValue(idle), false);
});

test('choosing needs a current valuation of a decision', () => {
  const decision = {
    valuation: { decision: { at_hub: false } },
    valuation_is_current: true,
    phase: 'decision',
  };
  assert.equal(canChoose(state({ result: { voyageId: 1, snapshot: snapshot(decision) } })), true);
  assert.equal(
    canChoose(
      state({
        result: {
          voyageId: 1,
          snapshot: snapshot({ ...decision, valuation_is_current: false }),
        },
      }),
    ),
    false,
  );
  assert.equal(
    canChoose(
      state({
        result: {
          voyageId: 1,
          snapshot: snapshot({
            phase: 'decision',
            valuation: { decision: { at_hub: true } },
          }),
        },
      }),
    ),
    false,
  );
});

test('a missing or stale valuation is never used', () => {
  const stale = snapshot({ valuation_is_current: false });
  assert.equal(valuationStatus(stale), 'stale');
  assert.equal(currentValuation(stale), null);

  const missing = snapshot({ valuation: null });
  assert.equal(valuationStatus(missing), 'missing');
  assert.equal(currentValuation(missing), null);

  const current = snapshot();
  assert.equal(currentValuation(current), current.valuation);
});

test('capturing configuration isolates a voyage from later draft edits', () => {
  const draft = { spread: 3, probability: 50, fuel: 10 };
  const configuration = captureConfiguration(draft, 7);
  draft.spread = 0;
  draft.fuel = 4;

  assert.deepEqual(configuration, { spread: 3, probability: 50, fuel: 10, seed: 7 });
  const template = {
    seed: 0,
    market_controls: {
      spread_per_j: 0,
      probability_a_tight: 0,
      fuel_price_per_j: 0,
    },
  };
  const document = startDocument(template, configuration);
  assert.equal(document.seed, 7);
  assert.ok(Math.abs(document.market_controls.spread_per_j - 3e-9) < 1e-18);
  assert.equal(document.market_controls.probability_a_tight, 0.5);
  assert.ok(Math.abs(document.market_controls.fuel_price_per_j - 10e-9) < 1e-18);
});

test('desired playback survives a phase change but not a replacement', () => {
  const playing = state();
  playing.intent.playing = true;
  assert.equal(shouldRunPlayback(playing), true);

  playing.result.snapshot = snapshot({ phase: 'decision' });
  assert.equal(shouldRunPlayback(playing), false);
  assert.equal(playing.intent.playing, true);

  playing.result.snapshot = snapshot({ phase: 'sailing' });
  assert.equal(shouldRunPlayback(playing), true);

  playing.operation = { id: 2, voyageId: 1, kind: 'value' };
  assert.equal(shouldRunPlayback(playing), false);

  const replaced = replacementIntent(playing.intent);
  assert.equal(replaced.playing, false);
  assert.equal(replaced.configuration.seed, 0);
});

test('worker queue executes commands in receipt order', async () => {
  const seen = [];
  const enqueue = serialQueue(async (label) => {
    seen.push(`${label}:start`);
    if (label === 'two') await new Promise((resolve) => setTimeout(resolve, 5));
    seen.push(`${label}:end`);
    if (label === 'two') throw new Error('failed command');
  });

  const first = enqueue('one');
  const failing = enqueue('two');
  const last = enqueue('three');
  await first;
  await assert.rejects(failing, /failed command/);
  await last;

  assert.deepEqual(seen, [
    'one:start',
    'one:end',
    'two:start',
    'two:end',
    'three:start',
    'three:end',
  ]);
});

test('an unconfirmed mutation blocks commands until the voyage is read back', () => {
  const unconfirmed = state({ unconfirmed: true, error: 'failed' });
  assert.equal(canAdvance(unconfirmed), false);
  assert.equal(canValue(unconfirmed), false);
  assert.equal(canChoose(unconfirmed), false);

  assert.equal(recoveryAfterFailure('advance'), 'snapshot');
  assert.equal(recoveryAfterFailure('choose'), 'snapshot');
  assert.equal(recoveryAfterFailure('start'), null);

  const valueFailed = state({ error: 'valuation failed' });
  assert.equal(canAdvance(valueFailed), true);
  assert.equal(canValue(valueFailed), true);
});
