import {
  escapeHtml,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatPrice,
  formatUtcTime,
} from './format.js';
import {
  diversionViewsForCargo,
  firmBidsView,
  limitsView,
} from '../model/commercial-view.js';
import { morphHtml } from './morph.js';

function portName(snapshot, portId) {
  return snapshot.ports?.[portId]?.name ?? portId ?? 'Unknown port';
}

function vesselName(snapshot, cargoId) {
  return (
    snapshot.vessels.find((vessel) => vessel.cargoId === cargoId)?.name ??
    snapshot.commercial?.commitments?.[cargoId]?.vesselName ??
    cargoId
  );
}

function limitsHtml(snapshot, connection, proposed) {
  const live = connection?.status === 'live';
  const { rows } = limitsView(snapshot);
  return `
    <ul class="review-limits">
      ${rows
        .map(
          (row) => `
            <li data-key="review-limit-${escapeHtml(row.key)}" data-limit-key="${escapeHtml(row.key)}">
              <span class="limit-label">${escapeHtml(row.label)}</span>
              <span class="limit-values">${
                live
                  ? `${row.unit === 'USD' ? escapeHtml(formatMoneyCompact(row.used)) : escapeHtml(formatEnergy(row.used))} used / ${row.limit == null ? '—' : row.unit === 'USD' ? escapeHtml(formatMoneyCompact(row.limit)) : escapeHtml(formatEnergy(row.limit))} limit`
                  : '<span class="withheld">Withheld — feed not live</span>'
              }</span>
              ${
                row.key === proposed.key
                  ? `<span class="limit-proposed">Proposed addition: ${
                      proposed.value == null
                        ? '<span class="withheld">Withheld</span>'
                        : proposed.unit === 'USD'
                          ? escapeHtml(formatMoneyCompact(proposed.value))
                          : escapeHtml(formatEnergy(proposed.value))
                    }</span>`
                  : ''
              }
            </li>
          `,
        )
        .join('')}
    </ul>
  `;
}

function renderSaleReview(snapshot, connection, review) {
  const cargo = snapshot.cargos?.[review.cargoId] ?? null;
  const commitment = snapshot.commercial?.commitments?.[review.cargoId] ?? {
    state: 'uncommitted',
  };
  const allBids = firmBidsView(snapshot, connection, review.cargoId).all;
  const bid = allBids.find(
    (candidate) =>
      candidate.bidId === review.bidId && candidate.version === review.bidVersion,
  );
  const actionable = Boolean(bid?.actionable);
  const amount = (render) =>
    bid?.amountVisible ? render() : '<span class="withheld">Withheld — feed not live</span>';
  const block =
    !bid
      ? { label: 'Bid unavailable', detail: 'The named bid version is no longer in the accepted snapshot.' }
      : !bid.actionable
        ? { label: bid.blockLabel, detail: bid.blockDetail }
        : null;
  return {
    title: 'Review cargo sale',
    kind: 'sale',
    instructionId: review.instructionId,
    actionable,
    block,
    body: `
      <section class="review-block" data-key="review-bid">
        <h3>Exact bid version and authoritative terms</h3>
        ${
          bid
            ? `<dl class="review-terms">
                <div><dt>Bid</dt><dd>${escapeHtml(bid.bidId)} · version ${bid.version}</dd></div>
                <div><dt>Buyer</dt><dd>${escapeHtml(bid.buyerName)}</dd></div>
                <div><dt>Destination</dt><dd>${escapeHtml(bid.destinationPortName)}</dd></div>
                <div><dt>Price</dt><dd>${amount(() => `${escapeHtml(formatPrice(bid.priceUsdPerGj))} / GJ`)}</dd></div>
                <div><dt>Total contract value</dt><dd>${amount(() => escapeHtml(formatMoneyCompact(bid.totalContractValueUsd)))}</dd></div>
                <div><dt>Price basis</dt><dd>${escapeHtml(bid.priceBasis)}</dd></div>
                <div><dt>Quantity basis</dt><dd>${escapeHtml(bid.quantityBasis)}</dd></div>
                <div><dt>Delivery terms</dt><dd>${escapeHtml(bid.deliveryTerms)}</dd></div>
                <div><dt>Terms template</dt><dd>${escapeHtml(bid.termsTemplateId)} v${escapeHtml(String(bid.termsTemplateVersion ?? '—'))}</dd></div>
                <div><dt>Validity</dt><dd>${bid.validity === 'current' ? `expires in ${escapeHtml(formatDuration(bid.remainingMs))} · simulation ${escapeHtml(formatUtcTime(bid.expiresAtMs))}` : escapeHtml(bid.validityLabel)}</dd></div>
              </dl>
              <ul class="bid-conditions">${bid.conditions.map((condition) => `<li>${escapeHtml(condition)}</li>`).join('')}</ul>`
            : '<p class="inline-note">The bid is not present in this snapshot.</p>'
        }
      </section>
      <section class="review-block" data-key="review-cargo">
        <h3>Cargo being committed</h3>
        <dl class="review-terms">
          <div><dt>Vessel</dt><dd>${escapeHtml(vesselName(snapshot, review.cargoId))}</dd></div>
          <div><dt>Cargo</dt><dd>${escapeHtml(review.cargoId)} · revision ${escapeHtml(String(cargo?.revision ?? '—'))}</dd></div>
          <div><dt>Quantity</dt><dd>${escapeHtml(cargo?.volumeM3 ? `${Math.round(cargo.volumeM3)} m³ · ` : '')}${escapeHtml(formatEnergy(cargo?.energyGJ))}</dd></div>
          <div><dt>Load port</dt><dd>${escapeHtml(portName(snapshot, cargo?.loadPort))}</dd></div>
          <div><dt>Planned discharge</dt><dd>${escapeHtml(portName(snapshot, cargo?.destinationPort))}</dd></div>
          <div><dt>Commitment now</dt><dd>${escapeHtml(commitment.state)}</dd></div>
        </dl>
      </section>
      <section class="review-block" data-key="review-limits">
        <h3>Applicable limits</h3>
        ${limitsHtml(snapshot, connection, {
          key: 'agreed-sale-value',
          unit: 'USD',
          value: bid?.totalContractValueUsd ?? null,
        })}
      </section>
      <section class="review-block" data-key="review-effect">
        <h3>What happens on submission</h3>
        <p class="body-copy">Submitting sends one command with instruction id <code>${escapeHtml(review.instructionId)}</code>. The page sends the bid identifier and version; it supplies no calculated price. The feed authority validates the bid version, eligibility and limits. On acceptance the cargo is reserved and limit capacity is held. An agreement is recorded only when a feed snapshot reports it; the cargo becomes committed at agreement, before documentary confirmation. Confirmation records the contract and is not a second opportunity to sell the cargo. A lost acknowledgement is reconciled with the same instruction id.</p>
      </section>
    `,
  };
}

function renderDiversionReview(snapshot, connection, review) {
  const views = diversionViewsForCargo(snapshot, connection, review.cargoId);
  const view = views.find((candidate) => candidate.diversionId === review.diversionId) ?? null;
  const destination = view?.destinations.find(
    (candidate) => candidate.portId === review.destinationPortId,
  ) ?? null;
  const actionable = Boolean(destination?.actionable);
  const block = !view
    ? { label: 'Diversion unavailable', detail: 'The named diversion right is no longer in the accepted snapshot.' }
    : !destination
      ? { label: 'Destination not eligible', detail: 'The destination is not part of the diversion right.' }
      : !destination.actionable
        ? { label: destination.blockLabel ?? view.blockLabel, detail: destination.blockDetail ?? view.blockDetail }
        : null;
  return {
    title: 'Review diversion',
    kind: 'diversion',
    instructionId: review.instructionId,
    actionable,
    block,
    body: `
      <section class="review-block" data-key="review-diversion">
        <h3>Exact diversion right and destination</h3>
        ${
          view && destination
            ? `<dl class="review-terms">
                <div><dt>Diversion right</dt><dd>${escapeHtml(view.diversionId)} · cargo revision ${escapeHtml(String(view.cargoRevision))}</dd></div>
                <div><dt>Vessel</dt><dd>${escapeHtml(vesselName(snapshot, review.cargoId))}</dd></div>
                <div><dt>Junction</dt><dd>${escapeHtml(view.junctionName)}</dd></div>
                <div><dt>Destination</dt><dd>${escapeHtml(destination.portName)}</dd></div>
                <div><dt>Charge</dt><dd>${destination.chargeUsd != null ? `${escapeHtml(formatMoneyCompact(destination.chargeUsd))} · ${escapeHtml(destination.chargeBasis ?? '')}` : '<span class="withheld">Charge withheld</span>'}</dd></div>
                <div><dt>Deadline</dt><dd>closes in ${escapeHtml(formatDuration(view.remainingMs))} · simulation ${escapeHtml(formatUtcTime(view.closesAtMs))}</dd></div>
                <div><dt>Right status</dt><dd>${escapeHtml(view.statusLabel)}</dd></div>
              </dl>`
            : '<p class="inline-note">The diversion right is not present in this snapshot.</p>'
        }
      </section>
      <section class="review-block" data-key="review-limits">
        <h3>Applicable limits</h3>
        ${limitsHtml(snapshot, connection, {
          key: 'diversion-cost',
          unit: 'USD',
          value: destination?.chargeUsd ?? null,
        })}
      </section>
      <section class="review-block" data-key="review-effect">
        <h3>What happens on submission</h3>
        <p class="body-copy">Submitting sends one command with instruction id <code>${escapeHtml(review.instructionId)}</code>. The authority records a diversion request and holds diversion charge capacity. Submission alone moves nothing. Operational acceptance is resolved by the feed afterwards: only an effective diversion asks the physical engine to change destination and route on a later snapshot. A refusal changes nothing and releases the charge capacity.</p>
      </section>
    `,
  };
}

export function renderReviewSheet(container, review, snapshot, connection) {
  const content =
    review.kind === 'sale'
      ? renderSaleReview(snapshot, connection, review)
      : renderDiversionReview(snapshot, connection, review);
  morphHtml(
    container,
    `
      <div class="review-sheet-content" data-key="review-${escapeHtml(content.kind)}-${escapeHtml(review.instructionId)}" data-testid="review-sheet" data-review-kind="${escapeHtml(content.kind)}" data-instruction-id="${escapeHtml(review.instructionId)}">
        <header class="review-head">
          <div>
            <p class="eyebrow">${content.kind === 'sale' ? 'Cargo sale instruction' : 'Diversion instruction'}</p>
            <h2 id="review-title">${escapeHtml(content.title)}</h2>
          </div>
          <button type="button" class="inspector-close" data-action="close-review" data-testid="review-cancel">Cancel</button>
        </header>
        ${content.body}
        ${
          content.block
            ? `<div class="review-block-reason" data-testid="review-block-reason" data-block-code="${escapeHtml(content.block.label ?? '')}"><strong>${escapeHtml(content.block.label ?? 'Blocked')}</strong> ${escapeHtml(content.block.detail ?? '')}</div>`
            : ''
        }
        <footer class="review-actions">
          <span class="review-id mono">Instruction ${escapeHtml(content.instructionId)}</span>
          <button type="button" class="action-button primary" data-action="submit-review" data-testid="review-submit"${content.actionable ? '' : ' disabled'}>${content.kind === 'sale' ? 'Submit sale instruction' : 'Submit diversion instruction'}</button>
        </footer>
      </div>
    `,
  );
}
