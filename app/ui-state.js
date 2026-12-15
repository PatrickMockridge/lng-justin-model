// Pure decisions about the browser's state. Nothing here holds state, reads the
// clock, or starts work; main.js owns the one state object and the effects.

export function snapshotOf(state) {
  const result = state.result;
  if (!result || result.voyageId !== state.voyageId) return null;
  return result.snapshot;
}

export function valuationStatus(snapshot) {
  if (!snapshot?.valuation) return 'missing';
  return snapshot.valuation_is_current ? 'current' : 'stale';
}

export function currentValuation(snapshot) {
  return valuationStatus(snapshot) === 'current' ? snapshot.valuation : null;
}

export function captureConfiguration(draft, seed) {
  return {
    spread: draft.spread,
    probability: draft.probability,
    fuel: draft.fuel,
    seed,
  };
}

export function startDocument(template, configuration) {
  const document = structuredClone(template);
  document.seed = configuration.seed;
  document.market_controls.spread_per_j = configuration.spread * 1e-9;
  document.market_controls.probability_a_tight = configuration.probability / 100;
  document.market_controls.fuel_price_per_j = configuration.fuel * 1e-9;
  return document;
}

export function replacementIntent(intent) {
  return {
    ...intent,
    playing: false,
    configuration: captureConfiguration(intent.draft, intent.seed),
  };
}

export function canReplace(state) {
  return state.template !== null;
}

function usable(state) {
  return snapshotOf(state) !== null && state.operation === null && !state.unconfirmed;
}

export function canValue(state) {
  return usable(state);
}

export function canAdvance(state) {
  return usable(state) && snapshotOf(state).phase === 'sailing';
}

export function canChoose(state) {
  if (!usable(state)) return false;
  const snapshot = snapshotOf(state);
  if (snapshot.phase !== 'decision') return false;
  const decision = currentValuation(snapshot)?.decision;
  return Boolean(decision && !decision.at_hub);
}

export function shouldRunPlayback(state) {
  return Boolean(state.intent.playing && canAdvance(state));
}

export function mayAcceptResult(state, operation) {
  return Boolean(
    operation &&
      state.operation === operation &&
      state.voyageId === operation.voyageId,
  );
}

export function recoveryAfterFailure(effect) {
  return effect === 'advance' || effect === 'choose' ? 'snapshot' : null;
}
