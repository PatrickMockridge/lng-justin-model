export const T0 = Date.UTC(2026, 11, 15, 8, 0, 0);

export const ports = {
  origin: { id: 'origin', name: 'Origin Port', country: 'Testland', kind: 'port', coordinates: [50, 25] },
  dest: { id: 'dest', name: 'Destination Port', country: 'Testland', kind: 'port', coordinates: [55, 22] },
  alt: { id: 'alt', name: 'Alternative Port', country: 'Testland', kind: 'port', coordinates: [60, 18] },
  junction: { id: 'junction', name: 'Diversion Point', country: '', kind: 'junction', coordinates: [52, 24] },
};

export function makeCargo(overrides = {}) {
  return {
    id: 'cargo-1',
    vesselId: 'ship-1',
    revision: 1,
    status: 'available',
    product: 'LNG',
    volumeM3: 160000,
    energyGJ: 3472000,
    loadPort: 'origin',
    loadedAtMs: T0 - 86_400_000,
    destinationPort: 'dest',
    optionality: {
      open: true,
      junctionId: 'junction',
      closesAtMs: T0 + 3_600_000,
      alternatives: [{ portId: 'alt', coordinates: [[52, 24], [60, 18]] }],
    },
    quote: {
      id: 'quote-1',
      cargoId: 'cargo-1',
      cargoRevision: 1,
      issuedAtMs: T0 - 60_000,
      expiresAtMs: T0 + 240_000,
      currency: 'USD',
      unit: 'USD/GJ',
      unitPriceUsdPerGj: 12.4,
      cargoValueUsd: 43_000_000,
      optionValueUsd: 2_000_000,
      bestDestinationPort: 'alt',
      destinations: [
        { portId: 'dest', valueUsd: 43_000_000, deltaVsCurrentUsd: 0 },
        { portId: 'alt', valueUsd: 45_000_000, deltaVsCurrentUsd: 2_000_000 },
      ],
    },
    ...overrides,
  };
}

export function makeVessel(overrides = {}) {
  return {
    id: 'ship-1',
    name: 'Test Carrier',
    imo: '9700999',
    mmsi: '538009999',
    flag: 'Marshall Islands',
    vesselType: 'lng_carrier',
    vesselClass: 'LNG carrier',
    capacityM3: 174000,
    dimensions: {
      lengthOverallM: 295,
      beamM: 46.5,
      airDraughtM: 48,
      draughts: {
        seawater: { laden: 12.2, ballast: 8.6 },
        tropical_fresh_water: { laden: 12.45, ballast: 8.8 },
      },
    },
    condition: 'laden',
    canalAccess: {
      asOf: '2026-12-15',
      condition: 'laden',
      canals: [
        {
          canalId: 'suez',
          name: 'Suez Canal',
          eligible: true,
          reason: null,
          ruleSnapshotId: 'suez-2026-02-24',
          ruleAsOf: '2026-12-15',
          effectiveFrom: '2026-02-24',
          selectedLaneId: 'canal',
          selectedLaneName: 'Suez Canal',
          transitHours: 14,
          lanes: [
            {
              id: 'canal',
              name: 'Suez Canal',
              eligible: true,
              checks: [
                { key: 'lengthOverallM', label: 'Length overall', actual: 295, limit: 400, unit: 'm', pass: true },
                { key: 'beamM', label: 'Beam', actual: 46.5, limit: 75, unit: 'm', pass: true },
                { key: 'draught', label: 'Draught (seawater)', actual: 12.2, limit: 19.18, unit: 'm', pass: true },
              ],
              failures: [],
            },
          ],
          primaryFailure: null,
          documents: [{ title: 'Rules of Navigation', provision: 'Article 52' }],
          notes: null,
        },
        {
          canalId: 'panama',
          name: 'Panama Canal',
          eligible: true,
          reason: null,
          ruleSnapshotId: 'panama-2026-11-09',
          ruleAsOf: '2026-12-15',
          effectiveFrom: '2026-11-09',
          selectedLaneId: 'neopanamax',
          selectedLaneName: 'Neopanamax locks',
          transitHours: 10,
          lanes: [
            {
              id: 'neopanamax',
              name: 'Neopanamax locks',
              eligible: true,
              checks: [
                { key: 'lengthOverallM', label: 'Length overall', actual: 295, limit: 366, unit: 'm', pass: true },
                { key: 'beamM', label: 'Beam', actual: 46.5, limit: 51.25, unit: 'm', pass: true },
              ],
              failures: [],
            },
          ],
          primaryFailure: null,
          documents: [{ title: 'OP Notice to Shipping N-1' }],
          notes: null,
        },
      ],
    },
    position: {
      coordinates: [51, 25.5],
      headingDeg: 90,
      speedKnots: 17,
      observedAtMs: T0,
    },
    navigation: {
      status: 'underway',
      destinationPort: 'dest',
      etaMs: T0 + 3_600_000,
    },
    route: {
      destinationPort: 'dest',
      coordinates: [[51, 25.5], [52, 24], [55, 22]],
      distanceKm: 420,
      durationHours: 24,
      etaMs: T0 + 3_600_000,
      canals: [],
      canalSegments: [],
      denied: [],
    },
    track: [[50, 25], [51, 25.5]],
    cargoId: 'cargo-1',
    ...overrides,
  };
}

export function makeSnapshot({
  sequence = 1,
  simTimeMs = T0,
  vessel = makeVessel(),
  cargo = makeCargo(),
} = {}) {
  return {
    id: `test-${sequence}`,
    sequence,
    simTimeMs,
    rate: 60,
    scenario: 'test',
    ports,
    vessels: [vessel],
    cargos: cargo ? { [cargo.id]: cargo } : {},
  };
}

export function liveConnection(lastSequence = 1, updatedAtMs = Date.now()) {
  return { status: 'live', updatedAtMs, lastSequence };
}

export function staleConnection(lastSequence = 1, updatedAtMs = Date.now() - 10_000) {
  return { status: 'stale', updatedAtMs, lastSequence };
}
