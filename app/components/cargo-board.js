import {
  escapeHtml,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatPrice,
} from './format.js';
import { morphHtml } from './morph.js';

function priceStateLabel(reason) {
  switch (reason) {
    case 'stale-connection':
      return 'Feed not live';
    case 'missing':
      return 'No quote';
    case 'superseded':
      return 'Quote superseded';
    case 'not-yet-valid':
      return 'Quote pending';
    case 'expired':
      return 'Quote expired';
    case 'locked':
      return 'Locked';
    default:
      return 'No price';
  }
}

function rowMeta(row) {
  const items = [];
  items.push(`<span>${escapeHtml(formatEnergy(row.energyGJ))}</span>`);
  if (row.price) {
    items.push(`<span>Cargo ${escapeHtml(formatMoneyCompact(row.price.cargoValueUsd))}</span>`);
  }
  if (row.optionalityOpen && row.windowRemainingMs != null) {
    const timing = formatDuration(row.windowRemainingMs);
    if (row.diversionValueUsd != null) {
      items.push(
        `<span class="is-open">Diversion ${escapeHtml(formatMoneyCompact(row.diversionValueUsd))} · closes ${escapeHtml(timing)}</span>`,
      );
    } else {
      items.push(
        `<span class="is-open">Diversion closes ${escapeHtml(timing)} · amounts withheld</span>`,
      );
    }
  } else if (row.optionalityReason === 'closed' && !row.lastKnown) {
    items.push('<span>Diversion closed</span>');
  }
  if (row.price && row.quoteRemainingMs != null) {
    items.push(
      `<span class="is-time">Quote ${escapeHtml(formatDuration(row.quoteRemainingMs))} left</span>`,
    );
  }
  if (row.commitmentState && row.commitmentState !== 'uncommitted') {
    items.push(
      `<span class="is-commitment" data-commitment-state="${escapeHtml(row.commitmentState)}">${escapeHtml(row.commitmentStateLabel)}</span>`,
    );
  }
  if (row.firmBid) {
    if (row.firmBid.amountVisible) {
      items.push(
        `<span class="is-bid" data-testid="board-firm-bid">Firm bid ${escapeHtml(formatPrice(row.firmBid.priceUsdPerGj))}/GJ · ${escapeHtml(formatMoneyCompact(row.firmBid.totalContractValueUsd))} · closes ${escapeHtml(formatDuration(row.firmBid.remainingMs))}</span>`,
      );
    } else {
      items.push(
        `<span class="is-bid" data-testid="board-firm-bid">Firm bid: ${escapeHtml(row.firmBid.statusLabel)}${row.firmBid.blockDetail ? ` — ${escapeHtml(row.firmBid.blockDetail)}` : ''}</span>`,
      );
    }
  }
  if (row.lastKnown) {
    items.push('<span class="is-stale">Last known · no live amounts</span>');
  } else if (!row.price) {
    items.push(`<span class="is-stale">${escapeHtml(priceStateLabel(row.priceReason))}</span>`);
  }
  return items.join('');
}

function renderRow(row, selected) {
  const price = row.price;
  const priceLabel = price
    ? `<strong>${escapeHtml(formatPrice(price.unitPriceUsdPerGj))}</strong><span>USD/GJ · reference observation</span>`
    : `<strong>No live price</strong><span>${escapeHtml(priceStateLabel(row.priceReason))}</span>`;
  return `
    <button
      type="button"
      class="cargo-row"
      data-key="cargo-${escapeHtml(row.cargoId)}"
      data-cargo-id="${escapeHtml(row.cargoId)}"
      data-last-known="${row.lastKnown}"
      data-price-state="${price ? 'current' : escapeHtml(row.priceReason ?? 'none')}"
      data-commitment-state="${escapeHtml(row.commitmentState ?? 'uncommitted')}"
      data-bid-state="${escapeHtml(row.firmBid?.validity ?? 'none')}"
      data-bid-actionable="${Boolean(row.firmBid?.actionable)}"
      aria-pressed="${selected}"
      aria-label="${escapeHtml(row.vesselName)}, ${escapeHtml(row.loadPortName)} to ${escapeHtml(row.destinationPortName)}, ${price ? `${escapeHtml(formatPrice(price.unitPriceUsdPerGj))} per gigajoule` : escapeHtml(priceStateLabel(row.priceReason))}"
    >
      <span>
        <span class="cargo-row-title">${escapeHtml(row.vesselName)}</span>
        <span class="cargo-row-route">${escapeHtml(row.loadPortName)} → ${escapeHtml(row.destinationPortName)}</span>
      </span>
      <span class="cargo-row-price" data-price="${price ? 'current' : 'absent'}">${priceLabel}</span>
      <span class="cargo-row-meta">${rowMeta(row)}</span>
    </button>
  `;
}

export function renderCargoBoard(container, rows, selectedCargoId) {
  morphHtml(
    container,
    rows.map((row) => renderRow(row, row.cargoId === selectedCargoId)).join(''),
  );
}
