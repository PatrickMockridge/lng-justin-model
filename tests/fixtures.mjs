export const T0 = Date.UTC(2026, 11, 15, 8, 0, 0);

export const DEFAULT_ASSUMPTIONS = {
  id: 'demo-advisory-assumptions-2026-12',
  version: 1,
  forwardPriceUsdPerGj: 9.0,
  fuelPriceUsdPerGj: 10.0,
  discountFactor: 0.9997,
  seaTemperatureK: 288.0,
};

export const SAMPLE_TEMPLATE = {
  id: 'demo-des-whole-cargo-2026-12',
  version: 1,
  label: 'Demo whole-cargo sale template — not a market standard',
  incoterm: 'Delivered ex-ship (DES)',
  priceUnit: 'USD/GJ',
  priceBasis: 'Delivered ex-ship at the nominated discharge port',
  quantityBasis: 'Whole cargo, feed-supplied energy at loading',
  deliveryWindow: 'Within 24 h of arrival at the nominated discharge port (simulated)',
  titleTransfer: 'On documentary confirmation and discharge (simulated)',
  paymentTerms: 'Not modelled in this release',
  conditions: ['Whole cargo only', 'No cash settlement, margin or credit model'],
};

export const SAMPLE_BUYERS = [
  { id: 'buyer-northstar', name: 'Northstar LNG Marketing (simulated)', basePriceUsdPerGj: 12.15 },
  { id: 'buyer-harbour', name: 'Harbour Gate Energy (simulated)', basePriceUsdPerGj: 12.55 },
];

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
    physical: {
      composition: [0.92, 0.05, 0.02, 0.01],
      pressurePa: 120000,
      initialTotalMoles: 3900000000,
      totalMoles: 3880000000,
      boilOffMoles: 20000000,
      boilOffRatePerDay: 0.0011,
      elapsedDays: 1,
    },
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
    physical: {
      tankUaWPerK: 3000,
      propulsionPowerW: 15_000_000,
      substeps: 4,
      reliquefactionCapacityMolPerS: 100,
      reliquefactionWorkJPerMol: 23_000,
      reliquefactionEfficiency: 0.4,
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

export function makeBid(overrides = {}) {
  return {
    id: 'bid-cargo-1-v1',
    bidId: 'bid-cargo-1',
    version: 1,
    cargoId: 'cargo-1',
    cargoRevision: 1,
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
    conditions: ['Whole cargo only', 'No cash settlement, margin or credit model'],
    termsTemplateId: 'demo-des-whole-cargo-2026-12',
    termsTemplateVersion: 1,
    issuedAtMs: T0 - 60_000,
    expiresAtMs: T0 + 3_600_000,
    supersededAtMs: null,
    supersededByVersion: null,
    withdrawnAtMs: null,
    withdrawalReason: null,
    status: 'current',
    ...overrides,
  };
}

export function makeCommercial({
  cargoId = 'cargo-1',
  bids = [],
  diversions = [],
  diversionRequests = [],
  instructions = [],
  agreements = [],
  contracts = [],
  reservations = [],
  commitments = {},
  audit = [],
  limits = {},
  energyGJ = 3472000,
} = {}) {
  return {
    schemaVersion: 1,
    template: SAMPLE_TEMPLATE,
    buyers: SAMPLE_BUYERS,
    bids,
    diversions,
    diversionRequests,
    instructions,
    agreements,
    contracts,
    reservations,
    commitments,
    limits: {
      maxUncommittedCargoEnergyGJ: 120_000_000,
      maxAgreedSaleValueUsd: 250_000_000,
      maxBuyerConcentrationUsd: 90_000_000,
      maxDiversionCostUsd: 5_000_000,
      usage: {
        uncommittedCargoEnergyGJ: energyGJ,
        agreedSaleValueUsd: 0,
        buyerConcentrationUsd: {},
        diversionCostUsd: 0,
        computedAtMs: T0,
      },
      ...limits,
    },
    audit,
  };
}

export function makeSnapshot({
  sequence = 1,
  simTimeMs = T0,
  vessel = makeVessel(),
  cargo = makeCargo(),
  commercial = null,
} = {}) {
  return {
    id: `test-${sequence}`,
    schemaVersion: 2,
    sequence,
    simTimeMs,
    scenario: 'test',
    scenarioVersion: 1,
    seed: 1,
    rate: 60,
    clock: { paused: false, speed: 1, simTimeMs },
    ports,
    vessels: [vessel],
    cargos: cargo ? { [cargo.id]: cargo } : {},
    commercial:
      commercial ??
      makeCommercial({
        cargoId: cargo?.id ?? 'cargo-1',
        energyGJ: cargo?.energyGJ ?? 0,
      }),
  };
}

export function liveConnection(lastSequence = 1, updatedAtMs = Date.now()) {
  return { status: 'live', updatedAtMs, lastSequence };
}

export function staleConnection(lastSequence = 1, updatedAtMs = Date.now() - 10_000) {
  return { status: 'stale', updatedAtMs, lastSequence };
}
