/**
 * The page reads complete, ordered fleet snapshots. A snapshot is the only
 * source of vessel positions, navigation status, routes, cargo state and
 * calculated amounts; the page never derives those from older observations.
 *
 * Snapshot:
 *   { id, sequence, simTimeMs, scenario, ports, vessels, cargos }
 *
 * Connection state is supplied separately:
 *   { status: 'live' | 'stale' | 'closed', updatedAtMs, lastSequence }
 *
 * Time fields in a snapshot are simulation-time epoch milliseconds. They are
 * used for ETAs, quote validity and optionality windows.
 */

export const CONNECTION = Object.freeze({
  live: 'live',
  stale: 'stale',
  closed: 'closed',
});

export const CARGO_STATUS = Object.freeze({
  available: 'available',
  locked: 'locked',
});

export function isSnapshot(value) {
  return Boolean(
    value &&
      typeof value.id === 'string' &&
      Number.isInteger(value.sequence) &&
      typeof value.simTimeMs === 'number' &&
      Array.isArray(value.vessels) &&
      value.ports &&
      typeof value.ports === 'object' &&
      value.cargos &&
      typeof value.cargos === 'object',
  );
}
