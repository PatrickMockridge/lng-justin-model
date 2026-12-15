/**
 * Deterministic, pre-cleared simulated buyers.
 *
 * Buyer requirements are generated only from the scenario seed, buyer
 * parameters and the cargo's physical/delivery facts. They never read the
 * engine's indicative quote, the desk valuation model or any authority record,
 * so the simulated market is not quoting the desk's own advice back to it.
 */

function hashString(text) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function roundPrice(value) {
  return Math.round(value * 100) / 100;
}

function roundValue(value) {
  return Math.round(value / 1_000) * 1_000;
}

export function buyerCatalog(commercial) {
  return (commercial?.buyers ?? []).map((buyer) => ({ ...buyer }));
}

export function createBuyerRequirement({
  cargo,
  firstSeenMs,
  commercial,
  seed = 0,
  priceFactor = 1,
  seedKey = null,
}) {
  const buyers = commercial?.buyers ?? [];
  if (!buyers.length) throw new Error('the commercial template needs at least one buyer');
  const hash = hashString(`${seed}:${seedKey ?? cargo.id}`);
  const buyer = buyers[hash % buyers.length];
  const priceJitter = (((hash >>> 5) % 51) - 25) / 100;
  const priceUsdPerGj = roundPrice(buyer.basePriceUsdPerGj * priceFactor + priceJitter);
  const validity = commercial.bidValidity ?? {};
  const steps = Math.max(1, validity.validitySteps ?? 1);
  const validityMs =
    (validity.minValidityMs ?? 4 * 3_600_000) +
    ((hash >>> 11) % steps) * (validity.validityStepMs ?? 3_600_000);

  const schedule = [];
  const revises = hash % 4 === 1;
  const withdraws = !revises && hash % 7 === 3;
  if (revises) {
    schedule.push({
      atMs: firstSeenMs + (validity.reviseAfterMs ?? 2 * 3_600_000),
      kind: 'revise',
      priceUsdPerGj: roundPrice(priceUsdPerGj + (hash % 3 === 0 ? -0.3 : 0.25)),
      validityMs,
    });
  }
  if (withdraws) {
    schedule.push({
      atMs: firstSeenMs + (validity.withdrawAfterMs ?? 3 * 3_600_000),
      kind: 'withdraw',
      reason: 'Buyer requirement withdrawn (simulated)',
    });
  }
  schedule.sort((a, b) => a.atMs - b.atMs);

  return {
    buyerId: buyer.id,
    buyerName: buyer.name,
    destinationPortId: cargo.destinationPort,
    priceUsdPerGj,
    validityMs,
    schedule,
  };
}

export function buildBidRecord({
  cargo,
  requirement,
  version,
  issuedAtMs,
  priceUsdPerGj = requirement.priceUsdPerGj,
  validityMs = requirement.validityMs,
  template,
}) {
  return {
    id: `bid-${cargo.id}-v${version}`,
    bidId: `bid-${cargo.id}`,
    version,
    cargoId: cargo.id,
    cargoRevision: cargo.revision,
    buyerId: requirement.buyerId,
    buyerName: requirement.buyerName,
    destinationPortId: requirement.destinationPortId,
    priceUsdPerGj,
    currency: 'USD',
    priceUnit: template.priceUnit,
    priceBasis: template.priceBasis,
    quantityBasis: template.quantityBasis,
    energyGJ: cargo.energyGJ,
    totalContractValueUsd: roundValue(priceUsdPerGj * cargo.energyGJ),
    deliveryTerms: template.incoterm,
    conditions: [...template.conditions],
    termsTemplateId: template.id,
    termsTemplateVersion: template.version,
    issuedAtMs,
    expiresAtMs: issuedAtMs + validityMs,
    supersededAtMs: null,
    supersededByVersion: null,
    withdrawnAtMs: null,
    withdrawalReason: null,
  };
}
