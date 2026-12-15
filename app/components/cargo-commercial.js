import {
  escapeHtml,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatNumber,
  formatPrice,
  formatSignedMoney,
  formatUtc,
  formatUtcTime,
} from './format.js';

export function cargoBadge(cargo) {
  return `<span class="cargo-badge" data-cargo="${escapeHtml(cargo.kind)}"${cargo.lastKnown ? ' data-last-known="true"' : ''}>${escapeHtml(cargo.statusLabel)}</span>`;
}

export function priceMessage(reason) {
  switch (reason) {
    case 'stale-connection':
      return 'Current pricing and diversion terms are withheld while the feed is not live.';
    case 'missing':
      return 'No current simulated quote is attached to this cargo.';
    case 'superseded':
      return 'The available quote predates the current cargo revision.';
    case 'not-yet-valid':
      return 'The available quote is not yet valid at the supplied simulation time.';
    case 'expired':
      return 'The last quote for this cargo has expired.';
    default:
      return 'No current price is available.';
  }
}

export function renderMoney(price, optionalityOpen, currentPortId) {
  if (!price) return '';
  const current =
    price.destinations.find((destination) => destination.portId === currentPortId) ??
    price.destinations[0];
  return `
    <div class="economics" data-key="economics" data-testid="economics">
      <div class="subhead">
        <h3>Indicative pricing</h3>
        <span class="asof">${escapeHtml(formatDuration(price.remainingMs))} left · expires ${escapeHtml(formatUtcTime(price.expiresAtMs))}</span>
      </div>
      <p class="reference-tag" data-testid="reference-observation">Reference observation · simulated indicative quote, not a firm bid</p>
      <div class="money-grid">
        <div class="money-tile">
          <span class="tile-label">Indicative cargo value</span>
          <strong>${escapeHtml(formatMoneyCompact(price.cargoValueUsd))}</strong>
          <span class="tile-note">at ${escapeHtml(current?.portName ?? 'planned destination')}</span>
        </div>
        ${
          optionalityOpen
            ? `<div class="money-tile accent">
                <span class="tile-label">Diversion value</span>
                <strong>${escapeHtml(formatMoneyCompact(price.diversionValueUsd))}</strong>
                <span class="tile-note">Best: ${escapeHtml(price.bestDestinationName)}</span>
              </div>`
            : ''
        }
        <div class="money-tile">
          <span class="tile-label">Indicative price</span>
          <strong>${escapeHtml(formatPrice(price.unitPriceUsdPerGj))}</strong>
          <span class="tile-note">USD/GJ at planned discharge</span>
        </div>
      </div>
      <p class="fine-print">Simulated reference observation. Not a market or executable price and not a firm bid. Quoted ${escapeHtml(formatUtcTime(price.issuedAtMs))}.</p>
    </div>
  `;
}

export function renderOptionality(cargo) {
  if (cargo.optionalityReason === 'open' && cargo.optionality) {
    const optionality = cargo.optionality;
    const currentValue = cargo.price?.destinations.find(
      (destination) => destination.portId === cargo.details.destinationPort,
    );
    return `
      <div class="optionality" data-key="optionality" data-testid="optionality">
        <div class="subhead">
          <h3>Diversion window</h3>
          <span class="asof">Closes in ${escapeHtml(formatDuration(optionality.remainingMs))}</span>
        </div>
        <p class="reference-tag">Reference observation · indicative diversion value, not a firm bid</p>
        <p class="body-copy">The cargo can still be redirected at ${escapeHtml(optionality.junctionName)}.</p>
        <ul class="destination-list">
          <li class="destination-row is-current" data-key="destination-${escapeHtml(cargo.details.destinationPort)}">
            <span class="destination-name">${escapeHtml(cargo.details.destinationPortName)} <em>planned</em></span>
            ${currentValue ? `<span class="destination-value">${escapeHtml(formatMoneyCompact(currentValue.valueUsd))}</span>` : ''}
          </li>
          ${optionality.alternatives
            .map(
              (alternative) => `
                <li class="destination-row" data-key="destination-${escapeHtml(alternative.portId)}">
                  <span class="destination-name">${escapeHtml(alternative.portName)}${alternative.canals?.length ? `<small class="destination-canal">via ${escapeHtml(alternative.canals.map((canal) => canal.name).join(', '))}</small>` : ''}</span>
                  <span class="destination-numbers">
                    ${
                      Number.isFinite(alternative.valueUsd)
                        ? `<span class="destination-value">${escapeHtml(formatMoneyCompact(alternative.valueUsd))}</span>`
                        : ''
                    }
                    ${
                      Number.isFinite(alternative.deltaVsCurrentUsd)
                        ? `<span class="destination-delta" data-sign="${alternative.deltaVsCurrentUsd >= 0 ? 'positive' : 'negative'}">${escapeHtml(formatSignedMoney(alternative.deltaVsCurrentUsd))}</span>`
                        : ''
                    }
                  </span>
                </li>
              `,
            )
            .join('')}
        </ul>
      </div>
    `;
  }
  if (cargo.optionalityReason === 'closed') {
    return '<p class="inline-note" data-key="optionality-closed">Diversion window closed. The cargo remains available for its planned discharge.</p>';
  }
  return '';
}

export function renderUnavailable(cargo) {
  if (cargo.kind !== 'available' || cargo.price) return '';
  return `<div class="unavailable" data-key="price-unavailable" data-testid="price-unavailable"><p>${escapeHtml(priceMessage(cargo.priceReason))}</p></div>`;
}

export function renderCargoDetails(cargo) {
  const details = cargo.details;
  if (!details) return '';
  return `
    <dl class="detail-grid" data-key="cargo-details">
      <div><dt>Cargo</dt><dd>${escapeHtml(details.product)} · ${escapeHtml(formatNumber(details.volumeM3))} m³ · ${escapeHtml(formatEnergy(details.energyGJ))}</dd></div>
      <div><dt>Load port</dt><dd>${escapeHtml(details.loadPortName)}</dd></div>
      <div><dt>Loaded</dt><dd>${escapeHtml(formatUtc(details.loadedAtMs))}</dd></div>
      <div><dt>${cargo.kind === 'locked' ? 'Locked discharge' : 'Planned discharge'}</dt><dd>${escapeHtml(details.destinationPortName)}</dd></div>
    </dl>
  `;
}

export function renderCargoCommercial(cargo) {
  if (cargo.kind === 'none') {
    return `
      <div class="empty-cargo" data-key="empty-cargo">
        <p>No cargo is attached to this vessel.</p>
      </div>
    `;
  }
  if (cargo.kind === 'locked') {
    return `
      <p class="body-copy" data-key="locked-note">${escapeHtml(cargo.note)}</p>
      ${renderCargoDetails(cargo)}
    `;
  }
  const optionalityOpen = cargo.optionalityReason === 'open';
  return `
    <p class="body-copy" data-key="cargo-note">${escapeHtml(cargo.note)}</p>
    ${renderMoney(cargo.price, optionalityOpen, cargo.details.destinationPort)}
    ${renderUnavailable(cargo)}
    ${renderOptionality(cargo)}
    ${renderCargoDetails(cargo)}
  `;
}
