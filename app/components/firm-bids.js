import {
  escapeHtml,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatPrice,
  formatUtcTime,
} from './format.js';
import { firmBidsView } from '../model/commercial-view.js';

function validityDetail(bid) {
  switch (bid.validity) {
    case 'expired':
      return `Expired at simulation time ${formatUtcTime(bid.expiresAtMs)}`;
    case 'revised':
      return `Superseded by revision ${bid.supersededByVersion ?? 'later'} at simulation time ${formatUtcTime(bid.supersededAtMs)}`;
    case 'withdrawn':
      return `Withdrawn at simulation time ${formatUtcTime(bid.withdrawnAtMs)}${bid.withdrawalReason ? ` — ${bid.withdrawalReason}` : ''}`;
    case 'pending':
      return `Valid from simulation time ${formatUtcTime(bid.issuedAtMs)}`;
    default:
      return `Valid until simulation time ${formatUtcTime(bid.expiresAtMs)}`;
  }
}

function renderCurrentBid(bid) {
  const amountOrWithheld = (render) =>
    bid.amountVisible
      ? render()
      : '<span class="withheld" data-testid="bid-amount-withheld">Amount withheld</span>';
  return `
    <article
      class="firm-bid"
      data-key="firm-bid-${escapeHtml(bid.id)}"
      data-testid="firm-bid"
      data-bid-id="${escapeHtml(bid.bidId)}"
      data-bid-version="${bid.version}"
      data-cargo-id="${escapeHtml(bid.cargoId)}"
      data-bid-state="${escapeHtml(bid.validity)}"
      data-actionable="${bid.actionable}"
      data-block-code="${escapeHtml(bid.blockCode ?? '')}"
    >
      <header class="firm-bid-head">
        <div>
          <strong>${escapeHtml(bid.buyerName)}</strong>
          <span class="firm-bid-sub">${escapeHtml(bid.bidId)} · v${bid.version} · ${escapeHtml(bid.destinationPortName)} · ${escapeHtml(bid.deliveryTerms)}</span>
        </div>
        <span class="bid-status" data-status="${escapeHtml(bid.validity)}" data-block="${escapeHtml(bid.blockCode ?? '')}">${escapeHtml(bid.statusLabel)}</span>
      </header>
      <dl class="firm-bid-terms">
        <div><dt>Cargo revision</dt><dd>${bid.cargoRevision}</dd></div>
        <div>
          <dt>Price</dt>
          <dd>${amountOrWithheld(() => `${escapeHtml(formatPrice(bid.priceUsdPerGj))} / GJ`)}</dd>
        </div>
        <div>
          <dt>Total contract value</dt>
          <dd>${amountOrWithheld(() => escapeHtml(formatMoneyCompact(bid.totalContractValueUsd)))}</dd>
        </div>
        <div>
          <dt>Quantity basis</dt>
          <dd>${escapeHtml(bid.quantityBasis)}${bid.amountVisible ? ` · ${escapeHtml(formatEnergy(bid.energyGJ))}` : ''}</dd>
        </div>
        <div><dt>Price basis</dt><dd>${escapeHtml(bid.priceBasis)}</dd></div>
        <div><dt>Delivery</dt><dd>${escapeHtml(bid.deliveryTerms)}</dd></div>
        <div><dt>Terms template</dt><dd>${escapeHtml(bid.termsTemplateId)} v${escapeHtml(String(bid.termsTemplateVersion ?? '—'))}</dd></div>
        <div>
          <dt>Validity</dt>
          <dd>${
            bid.validity === 'current'
              ? `Expires in ${escapeHtml(formatDuration(bid.remainingMs))} · simulation ${escapeHtml(formatUtcTime(bid.expiresAtMs))}`
              : escapeHtml(validityDetail(bid))
          }</dd>
        </div>
      </dl>
      <ul class="bid-conditions">
        ${bid.conditions.map((condition) => `<li>${escapeHtml(condition)}</li>`).join('')}
      </ul>
      ${
        bid.actionable
          ? `<button type="button" class="action-button" data-action="review-sale" data-cargo-id="${escapeHtml(bid.cargoId)}" data-bid-id="${escapeHtml(bid.bidId)}" data-bid-version="${bid.version}">Review sale…</button>`
          : `<p class="action-block" data-testid="action-block" data-block-code="${escapeHtml(bid.blockCode ?? '')}"><strong>${escapeHtml(bid.blockLabel ?? 'Unavailable')}</strong> ${escapeHtml(bid.blockDetail ?? '')}</p>`
      }
    </article>
  `;
}

function renderHistoryBid(bid) {
  return `
    <li class="bid-history-item" data-key="bid-history-${escapeHtml(bid.id)}" data-testid="bid-history-item" data-bid-state="${escapeHtml(bid.validity)}" data-bid-id="${escapeHtml(bid.bidId)}" data-bid-version="${bid.version}">
      <span class="bid-history-title">v${bid.version} · ${escapeHtml(bid.buyerName)} · ${escapeHtml(bid.destinationPortName)}</span>
      <span class="bid-history-detail">${escapeHtml(bid.validityLabel)} — ${escapeHtml(validityDetail(bid))}</span>
    </li>
  `;
}

export function renderFirmBids(snapshot, connection, cargoId) {
  const { current, history } = firmBidsView(snapshot, connection, cargoId);
  return `
    <section class="commercial-section firm-bids-section" data-testid="firm-bids" data-key="firm-bids">
      <div class="section-heading">
        <h3>Firm bids</h3>
        <span class="section-tag">Feed market facts</span>
      </div>
      ${
        current.length
          ? current.map(renderCurrentBid).join('')
          : '<p class="inline-note" data-testid="no-firm-bid">No current firm bid is attached to this cargo.</p>'
      }
      ${
        history.length
          ? `<details class="bid-history" data-key="bid-history">
              <summary>Bid history (${history.length})</summary>
              <ul class="bid-history-list">
                ${history.map(renderHistoryBid).join('')}
              </ul>
            </details>`
          : ''
      }
    </section>
  `;
}
