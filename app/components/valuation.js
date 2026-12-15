import {
  escapeHtml,
  formatMoneyCompact,
  formatNumber,
  formatPrice,
  formatUtc,
} from './format.js';
import { REQUIRED_ASSUMPTIONS } from '../model/valuation.js';

function inputValue(value) {
  return value == null ? '' : String(value);
}

function renderAssumptions(assumptionInputs, assumptions) {
  return `
    <details class="valuation-assumptions" data-key="valuation-assumptions" open>
      <summary>Assumption set <span class="muted">${escapeHtml(assumptions.id ?? 'custom')} v${escapeHtml(String(assumptions.version ?? 'unversioned'))}</span></summary>
      <div class="assumption-grid">
        ${REQUIRED_ASSUMPTIONS.map(
          (definition) => `
            <label class="assumption-field" data-key="assumption-field-${escapeHtml(definition.key)}">
              <span>${escapeHtml(definition.label)}${definition.unit ? ` <em>${escapeHtml(definition.unit)}</em>` : ''}</span>
              <input
                type="number"
                step="any"
                inputmode="decimal"
                data-assumption-input="${escapeHtml(definition.key)}"
                data-key="assumption-input-${escapeHtml(definition.key)}"
                value="${escapeHtml(inputValue(assumptionInputs[definition.key]))}"
                aria-label="${escapeHtml(definition.label)}"
              />
            </label>
          `,
        ).join('')}
      </div>
      <button type="button" class="text-button" data-action="reset-assumptions">Restore demo assumptions</button>
    </details>
  `;
}

function renderEstimate(summary, live) {
  if (!live) {
    return `
      <div class="valuation-unavailable" data-testid="valuation-unavailable" data-reason="feed-not-live">
        <p>Model estimate withheld while the feed is not live. No advisory amount is shown for stale data.</p>
      </div>
    `;
  }
  const estimate = summary.estimate;
  const provenance = `
    <dl class="valuation-provenance" data-testid="valuation-provenance">
      <div><dt>Model</dt><dd>${escapeHtml(summary.modelVersion)}</dd></div>
      <div><dt>Assumptions</dt><dd>${escapeHtml(summary.assumptionSetId)} v${escapeHtml(String(summary.assumptionSetVersion))}</dd></div>
      <div><dt>Calculated at</dt><dd>simulation ${escapeHtml(formatUtc(summary.calculatedAtSimTimeMs))} · real ${escapeHtml(summary.calculatedAtRealMs ? new Date(summary.calculatedAtRealMs).toISOString() : '—')}</dd></div>
      <div><dt>Cargo input</dt><dd>${escapeHtml(summary.inputs?.cargoId ?? '—')} r${escapeHtml(String(summary.inputs?.cargoRevision ?? '—'))} · ${escapeHtml(formatNumber(summary.inputs?.totalMoles ?? NaN))} mol · ${escapeHtml(formatNumber(summary.inputs?.pressurePa ?? NaN))} Pa</dd></div>
      <div><dt>Route interval</dt><dd>${escapeHtml(String(summary.inputs?.remainingRouteHours ?? '—'))} h remaining · sea ${escapeHtml(String(summary.assumptions?.seaTemperatureK ?? '—'))} K</dd></div>
    </dl>
  `;
  const byHub = (estimate.byHub ?? [])
    .map(
      (hub) => `
        <li data-key="valuation-hub-${escapeHtml(hub.portId)}" data-testid="valuation-hub" data-port-id="${escapeHtml(hub.portId)}" data-selected="${hub.selected}">
          <span>${escapeHtml(hub.portName)}${hub.selected ? ' <em>best action under assumptions</em>' : ''}</span>
          <strong>${escapeHtml(formatMoneyCompact(hub.valueUsd))}</strong>
        </li>
      `,
    )
    .join('');
  const breakEven = estimate.breakEven
    ? `
      <div class="valuation-break-even" data-testid="valuation-break-even">
        <h4>Break-even against the firm bid</h4>
        <p>Under these assumptions, the committed model estimate for ${escapeHtml(estimate.breakEven.destinationPortName)} is ${escapeHtml(formatMoneyCompact(estimate.breakEven.modelValueUsd))} against a firm bid total of ${escapeHtml(formatMoneyCompact(estimate.breakEven.bidTotalValueUsd))}. The forward price at which the model value would equal the bid total is <strong>${escapeHtml(formatPrice(estimate.breakEven.forwardPriceUsdPerGj))}/GJ</strong>.</p>
      </div>
    `
    : '<p class="inline-note" data-testid="valuation-break-even">No current visible firm bid is available for a break-even comparison.</p>';
  const comparison = estimate.bidComparison
    ? `<p class="fine-print" data-testid="valuation-bid-comparison">Conditional estimate for the bid destination ${escapeHtml(estimate.bidComparison.destinationPortName)}: model ${escapeHtml(formatMoneyCompact(estimate.bidComparison.modelValueUsd))} less firm bid total ${escapeHtml(formatMoneyCompact(estimate.bidComparison.bidTotalValueUsd))} = ${escapeHtml(formatMoneyCompact(estimate.bidComparison.differenceUsd))}. This is an estimate under assumptions, not a recommendation or a market price.</p>`
    : '';
  return `
    <div class="valuation-estimate" data-testid="valuation-estimate">
      <div class="money-grid">
        <div class="money-tile accent">
          <span class="tile-label">Flexible model value</span>
          <strong>${escapeHtml(formatMoneyCompact(estimate.flexibleValueUsd))}</strong>
          <span class="tile-note">conditional on assumptions</span>
        </div>
        <div class="money-tile">
          <span class="tile-label">Best single-hub value</span>
          <strong>${escapeHtml(formatMoneyCompact(estimate.bestSingleHubValueUsd))}</strong>
          <span class="tile-note">restricted to one destination</span>
        </div>
        <div class="money-tile">
          <span class="tile-label">Destination flexibility</span>
          <strong>${escapeHtml(formatMoneyCompact(estimate.destinationFlexibilityUsd))}</strong>
          <span class="tile-note">full minus best single hub</span>
        </div>
        <div class="money-tile">
          <span class="tile-label">Marginal boil-off value</span>
          <strong>${Number.isFinite(estimate.marginalBogValueUsdPerMol) ? `$${estimate.marginalBogValueUsdPerMol.toFixed(6)}` : '—'}</strong>
          <span class="tile-note">USD per mol replaced</span>
        </div>
      </div>
      ${
        estimate.range
          ? `<p class="valuation-range" data-testid="valuation-range">Range across single-destination commitments: ${escapeHtml(formatMoneyCompact(estimate.range.lowUsd))} to ${escapeHtml(formatMoneyCompact(estimate.range.highUsd))}.</p>`
          : ''
      }
      <ul class="valuation-hubs" data-testid="valuation-hubs">${byHub}</ul>
      ${breakEven}
      ${comparison}
      ${provenance}
    </div>
  `;
}

export function renderValuationSection(snapshot, connection, cargoId, valuation, assumptions, assumptionInputs) {
  const live = connection?.status === 'live';
  let body = '';
  switch (valuation.status) {
    case 'missing-assumptions':
      body = `
        <div class="valuation-unavailable" data-testid="valuation-unavailable" data-reason="missing-assumptions">
          <p>No model value is produced while required assumptions are missing:</p>
          <ul>${valuation.missing.map((item) => `<li>${escapeHtml(item.label)} (${escapeHtml(item.requirement ?? 'required')})</li>`).join('')}</ul>
        </div>
      `;
      break;
    case 'missing-inputs':
      body = `
        <div class="valuation-unavailable" data-testid="valuation-unavailable" data-reason="missing-inputs">
          <p>No model value is produced without complete feed inputs:</p>
          <ul>${valuation.missing.map((item) => `<li>${escapeHtml(item.label ?? item.key)}</li>`).join('')}</ul>
        </div>
      `;
      break;
    case 'loading':
      body = '<p class="inline-note" data-testid="valuation-loading">Calculating conditional model estimate…</p>';
      break;
    case 'error':
      body = `
        <div class="valuation-unavailable" data-testid="valuation-unavailable" data-reason="model-error">
          <p>Model estimate unavailable${valuation.error ? `: ${escapeHtml(valuation.error)}` : ''}. Trading controls are unaffected.</p>
        </div>
      `;
      break;
    case 'ok':
      body = renderEstimate(valuation.summary, live);
      break;
    case 'cargo-missing':
      body = '<p class="inline-note" data-testid="valuation-unavailable" data-reason="cargo-missing">No cargo is selected for advisory valuation.</p>';
      break;
    default:
      body = '<p class="inline-note" data-testid="valuation-idle">Select a cargo to calculate an advisory estimate.</p>';
      break;
  }
  return `
    <section class="commercial-section valuation-section" data-testid="advisory-valuation" data-key="advisory-valuation" data-cargo-id="${escapeHtml(cargoId ?? '')}">
      <div class="section-heading">
        <h3>Advisory valuation</h3>
        <span class="section-tag model-tag">Model estimate · not a market fact</span>
      </div>
      <p class="fine-print">Conditional estimates from the Rust core, separate from feed bids, limits and instructions. The model never writes a bid, limit, route or instruction, and a model failure never blocks a trade.</p>
      ${renderAssumptions(assumptionInputs, assumptions)}
      ${body}
    </section>
  `;
}
