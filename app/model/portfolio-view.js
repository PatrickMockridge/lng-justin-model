/**
 * Pure view builders for the trading-house position, offers, contract
 * coverage and scenario comparison. They read the accepted snapshot only.
 */

import {
  NOMINATION_ROLE,
  NOMINATION_STATE,
  isLiveNomination,
  liveNominationFor,
  nominationEligibility,
} from '../sim/contracts.js';
import { formatDuration, formatEnergy, formatMoneyCompact, formatPrice, formatUtcTime } from '../components/format.js';

export const KIND_LABELS = Object.freeze({
  volume: 'Volume contract',
  voyage: 'Route-locked voyage',
  spot: 'Spot cargo',
});

export const KIND_STATEMENTS = Object.freeze({
  volume:
    'Fixes energy over a period. Origin and destination are either fixed ports or named sets with a stated chooser.',
  voyage:
    'Fixes a vessel and A → B. The cargo must originate at A and discharge at B; no other origin or destination can fill it.',
  spot:
    'Fixes one named cargo, its origin and its energy. The destination is chosen once through a firm bid.',
});

export const SIDE_LABELS = Object.freeze({
  supply: 'Supply — house buys',
  demand: 'Demand — house sells',
  movement: 'Movement — house charters',
});

export const OFFER_STATUS_LABELS = Object.freeze({
  pending: 'Not yet published',
  open: 'Open',
  accepted: 'Accepted',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
});

export const NOMINATION_STATE_LABELS = Object.freeze({
  active: 'Active',
  impaired: 'Impaired — capacity held',
  fulfilled: 'Fulfilled on delivery',
  released: 'Released',
  expired: 'Expired',
});

export const ROLE_LABELS = Object.freeze({
  source: 'Source',
  movement: 'Movement',
  delivery: 'Delivery',
});

export const BLOCK_LABELS = Object.freeze({
  'connection-not-live': 'Feed not live',
  'offer-expired': 'Offer expired',
  'offer-withdrawn': 'Offer withdrawn',
  'offer-accepted': 'Offer already accepted',
  'offer-pending': 'Offer not yet open',
  'contract-window-closed': 'Contract window closed',
  'contract-not-active': 'Contract not active',
  'contract-kind-not-nominatable': 'Not nominated by hand',
  'contract-cargo-mismatch': 'Named cargo required',
  'role-mismatch': 'Role does not match contract',
  'role-occupied': 'Role already nominated',
  'delivery-reserved': 'Delivery capacity already reserved',
  'delivery-nominated': 'Delivery already nominated',
  'origin-not-allowed': 'Origin outside contract policy',
  'destination-not-allowed': 'Destination outside contract policy',
  'destination-not-planned': 'Destination not in the physical plan',
  'voyage-vessel-mismatch': 'Wrong vessel for route-locked voyage',
  'quantity-exceeded': 'Contract quantity exhausted',
  'cargo-locked': 'Cargo locked',
  'cargo-missing': 'Cargo not in snapshot',
  'cargo-revision-changed': 'Cargo revision changed',
  'nomination-not-releasable': 'Nomination cannot be released',
});

function isLive(connection) {
  return connection?.status === 'live';
}

function portLabel(snapshot, portId) {
  if (!portId) return '—';
  return snapshot.ports?.[portId]?.name ?? portId;
}

export function policyView(snapshot, policy) {
  if (!policy) {
    return { mode: 'unset', modeLabel: 'Not stated', chooserLabel: '', ports: [], text: 'Not stated' };
  }
  const ports = policy.portIds.map((portId) => ({
    portId,
    name: portLabel(snapshot, portId),
  }));
  const fixed = policy.mode === 'fixed';
  const chooserLabel =
    policy.chooser === 'house'
      ? 'House chooses'
      : policy.chooser === 'counterparty'
        ? 'Counterparty chooses'
        : 'No choice';
  const portNames = ports.map((port) => port.name).join(', ');
  return {
    mode: policy.mode,
    modeLabel: fixed ? 'Fixed' : 'Flexible',
    chooser: policy.chooser,
    chooserLabel,
    ports,
    text: fixed
      ? `Fixed at ${portNames}`
      : `Flexible across ${portNames} · ${chooserLabel.toLowerCase()}`,
  };
}

function windowLabel(window) {
  if (!window) return '—';
  return `${formatUtcTime(window.fromMs)} → ${formatUtcTime(window.toMs)}`;
}

function positionFor(snapshot, contractId) {
  return (
    snapshot.commercial?.portfolio?.result?.positions?.find(
      (position) => position.contractId === contractId,
    ) ?? null
  );
}

export function contractView(snapshot, connection, contract) {
  const live = isLive(connection);
  const position = positionFor(snapshot, contract.id);
  const base = {
    ...contract,
    kindLabel: KIND_LABELS[contract.kind] ?? contract.kind,
    sideLabel: SIDE_LABELS[contract.side] ?? contract.side,
    originPolicyView: policyView(snapshot, contract.originPolicy),
    destinationPolicyView: policyView(snapshot, contract.destinationPolicy),
    windowLabel: windowLabel(contract.window),
    position,
    amountVisible: live,
    vesselName:
      contract.vesselName ??
      (contract.vesselId
        ? snapshot.vessels?.find((vessel) => vessel.id === contract.vesselId)?.name ??
          contract.vesselId
        : null),
    loadPortName: contract.loadPortId ? portLabel(snapshot, contract.loadPortId) : null,
    dischargePortName: contract.dischargePortId
      ? portLabel(snapshot, contract.dischargePortId)
      : null,
    priceUsdPerGj: live ? contract.priceUsdPerGj ?? null : null,
    chargeUsd: live ? contract.chargeUsd ?? null : null,
    totalContractValueUsd: live ? contract.totalContractValueUsd ?? null : null,
  };
  return base;
}

export function offerView(snapshot, connection, offer) {
  const live = isLive(connection);
  let blockCode = null;
  let blockLabel = null;
  if (!live) {
    blockCode = 'connection-not-live';
    blockLabel = 'Feed not live — the offer cannot be accepted.';
  } else if (offer.status !== 'open') {
    blockCode = `offer-${offer.status}`;
    blockLabel = `${OFFER_STATUS_LABELS[offer.status] ?? offer.status} — this offer cannot be accepted.`;
  }
  const actionable = !blockCode;
  return {
    ...offer,
    kindLabel: KIND_LABELS[offer.kind] ?? offer.kind,
    sideLabel: SIDE_LABELS[offer.side] ?? offer.side,
    statusLabel: OFFER_STATUS_LABELS[offer.status] ?? offer.status,
    originPolicyView: policyView(snapshot, offer.originPolicy),
    destinationPolicyView: policyView(snapshot, offer.destinationPolicy),
    windowLabel: windowLabel(offer.window),
    publishedAtLabel: formatUtcTime(offer.publishedAtMs),
    expiresAtLabel: formatUtcTime(offer.expiresAtMs),
    remainingMs: Math.max(0, offer.expiresAtMs - snapshot.simTimeMs),
    amountVisible: live,
    priceUsdPerGj: live ? offer.priceUsdPerGj ?? null : null,
    chargeUsd: live ? offer.chargeUsd ?? null : null,
    actionable,
    blockCode,
    blockLabel,
    vesselName:
      offer.vesselName ??
      (offer.vesselId
        ? snapshot.vessels?.find((vessel) => vessel.id === offer.vesselId)?.name ??
          offer.vesselId
        : null),
    loadPortName: offer.loadPortId ? portLabel(snapshot, offer.loadPortId) : null,
    dischargePortName: offer.dischargePortId
      ? portLabel(snapshot, offer.dischargePortId)
      : null,
  };
}

export function openOffers(snapshot, connection) {
  return (snapshot.commercial?.offers ?? [])
    .filter((offer) => offer.status === 'open')
    .map((offer) => offerView(snapshot, connection, offer));
}

export function offerReviewView(snapshot, connection, offerId, offerVersion) {
  const offer = (snapshot.commercial?.offers ?? []).find(
    (candidate) =>
      candidate.offerId === offerId && candidate.version === offerVersion,
  );
  return offer ? offerView(snapshot, connection, offer) : null;
}

export function positionView(snapshot, connection) {
  const commercial = snapshot.commercial ?? {};
  const contracts = (commercial.contracts ?? [])
    .filter((contract) => contract.source === 'offer' || contract.kind !== 'spot')
    .map((contract) => contractView(snapshot, connection, contract));
  const volumeContracts = contracts
    .filter((contract) => contract.kind === 'volume')
    .sort((a, b) => a.side.localeCompare(b.side) || a.title.localeCompare(b.title));
  const voyageContracts = contracts
    .filter((contract) => contract.kind === 'voyage')
    .sort((a, b) => a.title.localeCompare(b.title));

  const spotContracts = (commercial.contracts ?? [])
    .filter((contract) => contract.kind === 'spot')
    .map((contract) => contractView(snapshot, connection, contract));
  const spotByCargo = new Map(spotContracts.map((contract) => [contract.cargoId, contract]));
  const cargos = Object.values(snapshot.cargos ?? {})
    .map((cargo) => {
      const commitment = commercial.commitments?.[cargo.id] ?? null;
      const bid = (commercial.bids ?? [])
        .filter((candidate) => candidate.cargoId === cargo.id)
        .sort((a, b) => b.version - a.version)[0];
      const currentBid = bid && bid.status === 'current' ? bid : null;
      return {
        id: cargo.id,
        vesselName:
          snapshot.vessels?.find((vessel) => vessel.id === cargo.vesselId)?.name ??
          cargo.vesselId,
        originPortId: cargo.loadPort,
        originPortName: portLabel(snapshot, cargo.loadPort),
        destinationPortId: cargo.destinationPort,
        destinationPortName: portLabel(snapshot, cargo.destinationPort),
        energyGJ: cargo.energyGJ,
        status: cargo.status,
        revision: cargo.revision,
        commitmentState: commitment?.state ?? 'uncommitted',
        spotContract: spotByCargo.get(cargo.id) ?? null,
        currentBidDestination: currentBid
          ? portLabel(snapshot, currentBid.destinationPortId)
          : null,
        currentBidVisible: Boolean(currentBid) && isLive(connection),
        currentBidPrice: currentBid && isLive(connection) ? currentBid.priceUsdPerGj : null,
      };
    })
    .sort((a, b) => a.vesselName.localeCompare(b.vesselName) || a.id.localeCompare(b.id));

  const result = commercial.portfolio?.result ?? null;
  const positions = result?.positions ?? [];
  const demand = positions.filter(
    (position) => position.kind === 'volume' && position.side === 'demand',
  );
  const supply = positions.filter(
    (position) => position.kind === 'volume' && position.side === 'supply',
  );
  const sum = (list, key) => list.reduce((total, item) => total + (item[key] ?? 0), 0);
  const obligationsAtRisk = positions.filter(
    (position) =>
      position.impairedCargoes > 0 ||
      position.releasedCargoes > 0 ||
      (position.kind === 'volume' &&
        position.remainingEnergyGJ != null &&
        position.remainingEnergyGJ > 0),
  ).length;

  return {
    volumeContracts,
    voyageContracts,
    spotCargoes: cargos,
    offerInbox: openOffers(snapshot, connection),
    campaign: commercial.portfolio?.campaign ?? null,
    result,
    strip: {
      demandTargetEnergyGJ: sum(demand, 'targetEnergyGJ'),
      demandCoveredEnergyGJ: sum(demand, 'nominatedEnergyGJ'),
      supplyTargetEnergyGJ: sum(supply, 'targetEnergyGJ'),
      supplyCoveredEnergyGJ: sum(supply, 'nominatedEnergyGJ'),
      voyageContracts: voyageContracts.length,
      openFlexibility: result?.openFlexibility?.length ?? 0,
      obligationsAtRisk,
      contributionUsd: isLive(connection) ? result?.ledger?.contributionUsd ?? null : null,
      amountVisible: isLive(connection),
    },
  };
}

function deliveryReservedForView(snapshot, cargoId) {
  const commercial = snapshot.commercial ?? {};
  if (liveNominationFor(commercial.nominations ?? [], cargoId, NOMINATION_ROLE.delivery)) {
    return true;
  }
  if ((commercial.reservations ?? []).some((reservation) => reservation.cargoId === cargoId)) {
    return true;
  }
  const commitment = commercial.commitments?.[cargoId];
  return Boolean(commitment && commitment.state !== 'uncommitted');
}

export function contractCoverageView(snapshot, connection, cargoId) {
  const commercial = snapshot.commercial ?? {};
  const cargo = snapshot.cargos?.[cargoId] ?? null;
  if (!cargo) return { cargoId, roles: [], hasContracts: false };
  const live = isLive(connection);
  const nominations = commercial.nominations ?? [];
  const contracts = (commercial.contracts ?? []).filter(
    (contract) => contract.kind !== 'spot' && contract.status === 'active',
  );
  const roles = Object.values(NOMINATION_ROLE).map((role) => {
    const roleNominations = nominations
      .filter((nomination) => nomination.cargoId === cargoId && nomination.role === role)
      .sort((a, b) => b.nominatedAtMs - a.nominatedAtMs);
    const current =
      roleNominations.find((nomination) => isLiveNomination(nomination)) ?? null;
    const latest = current ?? roleNominations[0] ?? null;
    const matchingContracts = contracts
      .filter((contract) => {
        if (role === NOMINATION_ROLE.movement) return contract.kind === 'voyage';
        if (role === NOMINATION_ROLE.source) {
          return contract.kind === 'volume' && contract.side === 'supply';
        }
        return contract.kind === 'volume' && contract.side === 'demand';
      })
      .map((contract) => {
        const eligibility = nominationEligibility({
          contract,
          cargo,
          role,
          nominations,
          simTimeMs: snapshot.simTimeMs,
          deliveryReserved:
            role === NOMINATION_ROLE.delivery
              ? deliveryReservedForView(snapshot, cargoId)
              : false,
        });
        let blockCode = eligibility.code;
        if (!live) blockCode = 'connection-not-live';
        return {
          contractId: contract.id,
          contractTitle: contract.title,
          kind: contract.kind,
          kindLabel: KIND_LABELS[contract.kind],
          sideLabel: SIDE_LABELS[contract.side],
          originPolicyView: policyView(snapshot, contract.originPolicy),
          destinationPolicyView: policyView(snapshot, contract.destinationPolicy),
          windowLabel: windowLabel(contract.window),
          eligible: !blockCode,
          blockCode,
          blockLabel: blockCode ? BLOCK_LABELS[blockCode] ?? blockCode : null,
          actionable: !blockCode,
        };
      });
    return {
      role,
      roleLabel: ROLE_LABELS[role],
      current: current
        ? {
            ...current,
            contractTitle:
              contracts.find((contract) => contract.id === current.contractId)?.title ??
              (commercial.contracts ?? []).find(
                (contract) => contract.id === current.contractId,
              )?.title ??
              current.contractId,
            stateLabel: NOMINATION_STATE_LABELS[current.state] ?? current.state,
            releaseable: live && isLiveNomination(current),
          }
        : null,
      latest: latest
        ? {
            id: latest.id,
            state: latest.state,
            stateLabel: NOMINATION_STATE_LABELS[latest.state] ?? latest.state,
            contractId: latest.contractId,
            contractTitle:
              contracts.find((contract) => contract.id === latest.contractId)?.title ??
              (commercial.contracts ?? []).find(
                (contract) => contract.id === latest.contractId,
              )?.title ??
              latest.contractId,
          }
        : null,
      candidates: current ? [] : matchingContracts,
    };
  });
  return {
    cargoId,
    roles,
    hasContracts: contracts.length > 0,
  };
}

export function resultMeasureRows(result, connection) {
  if (!result) return [];
  const live = isLive(connection);
  return [
    {
      key: 'demand-cover',
      label: 'Term demand cover',
      value: `${formatEnergy(
        result.positions
          .filter((position) => position.kind === 'volume' && position.side === 'demand')
          .reduce((sum, position) => sum + (position.nominatedEnergyGJ ?? 0), 0),
      )} nominated`,
    },
    {
      key: 'supply-cover',
      label: 'Term supply cover',
      value: `${formatEnergy(
        result.positions
          .filter((position) => position.kind === 'volume' && position.side === 'supply')
          .reduce((sum, position) => sum + (position.nominatedEnergyGJ ?? 0), 0),
      )} nominated`,
    },
    {
      key: 'flexibility',
      label: 'Flexible choices used',
      value: String(result.flexibility?.length ?? 0),
    },
    {
      key: 'constraints',
      label: 'Contract blocks recorded',
      value: String(
        Object.values(result.constraintCounts ?? {}).reduce((sum, count) => sum + count, 0),
      ),
    },
    {
      key: 'breaches',
      label: 'Released or impaired nominations',
      value: `${result.breaches?.releasedCargoes ?? 0} released · ${result.breaches?.impairedCargoes ?? 0} impaired`,
    },
    {
      key: 'contribution',
      label: 'Simulated contract contribution',
      value: live
        ? formatMoneyCompact(result.ledger?.contributionUsd ?? 0)
        : 'Amount withheld while feed is not live',
    },
  ];
}

export function nominationLabel(nomination, contracts) {
  const contract = contracts.find((candidate) => candidate.id === nomination.contractId);
  return `${ROLE_LABELS[nomination.role] ?? nomination.role} · ${
    contract?.title ?? nomination.contractId
  }`;
}

export function formatOfferExpiry(offer, simTimeMs) {
  return formatDuration(Math.max(0, offer.expiresAtMs - simTimeMs));
}

export { formatPrice };
