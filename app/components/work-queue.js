import { escapeHtml, formatDuration, formatUtcTime } from './format.js';
import { morphHtml } from './morph.js';

function renderItem(item) {
  const deadlineLabel =
    item.kind === 'instruction-sending'
      ? 'Awaiting acknowledgement'
      : `${formatDuration(item.remainingMs)} left · simulation ${formatUtcTime(item.deadlineMs)}`;
  return `
    <div class="queue-entry" data-key="queue-${escapeHtml(item.id)}" data-testid="queue-item" data-kind="${escapeHtml(item.kind)}" data-cargo-id="${escapeHtml(item.cargoId ?? '')}" data-deadline-ms="${item.deadlineMs}">
      <button type="button" class="queue-item" ${
        item.kind === 'offer-expiry'
          ? `data-action="review-offer" data-offer-id="${escapeHtml(item.offerId)}" data-offer-version="${item.offerVersion}"`
          : `data-action="select-cargo" data-cargo-id="${escapeHtml(item.cargoId ?? '')}"`
      }>
        <span class="queue-item-title">${escapeHtml(item.title)}</span>
        <span class="queue-item-detail">${escapeHtml(item.detail)}</span>
        <span class="queue-item-meta">
          <span class="queue-kind">${escapeHtml(item.kind.replaceAll('-', ' '))}</span>
          <span class="queue-deadline">${escapeHtml(deadlineLabel)}</span>
        </span>
      </button>
      ${
        item.retryable
          ? `<button type="button" class="queue-retry" data-action="retry-instruction" data-instruction-id="${escapeHtml(item.instructionId)}">Retry same instruction</button>`
          : ''
      }
    </div>
  `;
}

export function renderWorkQueue(container, items) {
  morphHtml(container, items.map(renderItem).join(''));
}
