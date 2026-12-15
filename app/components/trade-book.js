import {
  escapeHtml,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatPrice,
  formatUtcTime,
} from './format.js';
import { historyView, limitsView, tradeBookView } from '../model/commercial-view.js';
import { policyView } from '../model/portfolio-view.js';
import { morphHtml } from './morph.js';

function limitValue(row, value, live) {
  if (!live) return '<span class="withheld">Withheld — feed not live</span>';
  if (value == null || !Number.isFinite(value)) return '—';
  return row.unit === 'USD' ? escapeHtml(formatMoneyCompact(value)) : escapeHtml(formatEnergy(value));
}

function renderLimits(snapshot, connection) {
  const live = connection?.status === 'live';
  const { rows } = limitsView(snapshot);
  return `
    <section class="trade-section" data-key="trade-limits" data-testid="trade-limits">
      <div class="section-heading">
        <h2>Risk limits</h2>
        <span class="section-tag">Reservations and commitments</span>
      </div>
      <ul class="limit-list">
        ${rows
          .map(
            (row) => `
              <li class="limit-row" data-key="limit-${escapeHtml(row.key)}" data-limit-key="${escapeHtml(row.key)}">
                <span class="limit-label">${escapeHtml(row.label)}</span>
                <span class="limit-values">${limitValue(row, row.used, live)} / ${limitValue(row, row.limit, live)}</span>
                <span class="limit-note">${escapeHtml(row.description)}</span>
              </li>
            `,
          )
          .join('')}
      </ul>
    </section>
  `;
}

function renderCommitments(snapshot, connection, view) {
  const live = connection?.status === 'live';
  return `
    <section class="trade-section" data-key="trade-commitments" data-testid="trade-commitments">
      <div class="section-heading">
        <h2>Cargo commitments</h2>
        <span class="section-tag">Uncommitted, reserved or committed</span>
      </div>
      ${
        view.commitments.length
          ? `<div class="commitment-list">
              ${view.commitments
                .map(
                  (commitment) => `
                    <button type="button" class="commitment-row" data-key="commitment-${escapeHtml(commitment.cargoId)}" data-testid="trade-commitment" data-cargo-id="${escapeHtml(commitment.cargoId)}" data-commitment-state="${escapeHtml(commitment.state)}" data-action="select-cargo">
                      <span class="commitment-main">
                        <strong>${escapeHtml(commitment.vesselName)}</strong>
                        <span class="commitment-sub">${escapeHtml(commitment.cargoId)} · ${escapeHtml(commitment.destinationPortName)}</span>
                      </span>
                      <span class="commitment-meta">
                        <span class="cargo-tag" data-cargo="${escapeHtml(commitment.state)}">${escapeHtml(commitment.stateLabel)}</span>
                        <span class="commitment-energy">${live ? escapeHtml(formatEnergy(commitment.energyGJ)) : '<span class="withheld">Amount withheld</span>'}</span>
                      </span>
                    </button>
                  `,
                )
                .join('')}
            </div>`
          : '<p class="inline-note">No cargo commitments are recorded.</p>'
      }
    </section>
  `;
}

function renderAgreements(snapshot, connection, view) {
  return `
    <section class="trade-section" data-key="trade-agreements" data-testid="trade-agreements">
      <div class="section-heading">
        <h2>Agreements</h2>
        <span class="section-tag">Recorded by the feed</span>
      </div>
      ${
        view.agreements.length
          ? view.agreements
              .map(
                (agreement) => `
                  <article class="trade-card" data-key="agreement-${escapeHtml(agreement.id)}" data-testid="trade-agreement" data-agreement-id="${escapeHtml(agreement.id)}" data-status="${escapeHtml(agreement.status)}">
                    <header class="trade-card-head">
                      <strong>${escapeHtml(agreement.buyerName)}</strong>
                      <span class="trade-status" data-status="${escapeHtml(agreement.status)}">${escapeHtml(agreement.stateLabel)}</span>
                    </header>
                    <p class="trade-card-sub">${escapeHtml(agreement.vesselName)} · ${escapeHtml(agreement.destinationPortName)} · bid ${escapeHtml(agreement.bidId)} v${agreement.bidVersion}</p>
                    <dl class="trade-terms">
                      <div><dt>Total contract value</dt><dd>${agreement.amountVisible ? escapeHtml(formatMoneyCompact(agreement.totalContractValueUsd)) : '<span class="withheld">Amount withheld — feed not live</span>'}</dd></div>
                      <div><dt>Price</dt><dd>${agreement.amountVisible ? `${escapeHtml(formatPrice(agreement.priceUsdPerGj))} / GJ` : '<span class="withheld">Amount withheld</span>'}</dd></div>
                      <div><dt>Agreed</dt><dd>simulation ${escapeHtml(formatUtcTime(agreement.agreedAtMs))}</dd></div>
                      <div><dt>Confirmation</dt><dd>${agreement.status === 'confirmed' ? `confirmed simulation ${escapeHtml(formatUtcTime(agreement.confirmedAtMs))}` : `due in ${escapeHtml(formatDuration(Math.max(0, agreement.confirmationDueAtMs - snapshot.simTimeMs)))}`}</dd></div>
                      <div><dt>Delivery terms</dt><dd>${escapeHtml(agreement.deliveryTerms)}</dd></div>
                      <div><dt>Quantity basis</dt><dd>${escapeHtml(agreement.quantityBasis)}</dd></div>
                    </dl>
                  </article>
                `,
              )
              .join('')
          : '<p class="inline-note" data-testid="no-agreements">No sale agreements have been recorded.</p>'
      }
    </section>
  `;
}

function renderContracts(snapshot, connection, view) {
  return `
    <section class="trade-section" data-key="trade-contracts" data-testid="trade-contracts">
      <div class="section-heading">
        <h2>Contracts and obligations</h2>
        <span class="section-tag">Signed and confirmed contracts</span>
      </div>
      ${
        view.contracts.length
          ? view.contracts
              .map(
                (contract) => {
                  const origin = policyView(snapshot, contract.originPolicy);
                  const destination = policyView(snapshot, contract.destinationPolicy);
                  const kind = contract.kind ?? 'spot';
                  return `
                  <article class="trade-card" data-key="contract-${escapeHtml(contract.id)}" data-testid="trade-contract" data-contract-id="${escapeHtml(contract.id)}" data-contract-kind="${escapeHtml(kind)}">
                    <header class="trade-card-head">
                      <strong>${escapeHtml(contract.kindLabel)} · ${escapeHtml(contract.buyerName)}</strong>
                      <span class="trade-status" data-status="confirmed">${escapeHtml(contract.stateLabel)}</span>
                    </header>
                    <p class="trade-card-sub">${
                      kind === 'volume'
                        ? `${escapeHtml(formatEnergy(contract.quantityGJ))} ± ${contract.tolerancePct}% · ${escapeHtml(String(contract.window?.fromMs ? formatUtcTime(contract.window.fromMs) : '—'))} → ${escapeHtml(String(contract.window?.toMs ? formatUtcTime(contract.window.toMs) : '—'))}`
                        : kind === 'voyage'
                          ? `${escapeHtml(contract.vesselName)} · ${escapeHtml(contract.loadPortId)} → ${escapeHtml(contract.dischargePortId)}`
                          : `${escapeHtml(contract.vesselName)} → ${escapeHtml(contract.destinationPortName)}`
                    } · ${escapeHtml(contract.id)}</p>
                    <dl class="trade-terms">
                      ${
                        kind === 'volume'
                          ? `<div><dt>Quantity</dt><dd>${escapeHtml(formatEnergy(contract.quantityGJ))} ± ${contract.tolerancePct}%</dd></div>
                             <div><dt>Price</dt><dd>${contract.amountVisible && contract.priceUsdPerGj != null ? `${escapeHtml(formatPrice(contract.priceUsdPerGj))} / GJ` : '<span class="withheld">Amount withheld</span>'}</dd></div>
                             <div><dt>Origin clause</dt><dd>${escapeHtml(origin.text)}</dd></div>
                             <div><dt>Destination clause</dt><dd>${escapeHtml(destination.text)}</dd></div>
                             <div><dt>Signed</dt><dd>simulation ${escapeHtml(formatUtcTime(contract.signedAtMs))}</dd></div>`
                          : kind === 'voyage'
                            ? `<div><dt>Vessel</dt><dd>${escapeHtml(contract.vesselName)}</dd></div>
                               <div><dt>Route</dt><dd>${escapeHtml(origin.text)} → ${escapeHtml(destination.text)}</dd></div>
                               <div><dt>Fixture charge</dt><dd>${contract.amountVisible ? escapeHtml(formatMoneyCompact(contract.chargeUsd ?? 0)) : '<span class="withheld">Amount withheld</span>'}</dd></div>
                               <div><dt>Signed</dt><dd>simulation ${escapeHtml(formatUtcTime(contract.signedAtMs))}</dd></div>`
                            : `<div><dt>Total contract value</dt><dd>${contract.amountVisible ? escapeHtml(formatMoneyCompact(contract.totalContractValueUsd)) : '<span class="withheld">Amount withheld — feed not live</span>'}</dd></div>
                               <div><dt>Price</dt><dd>${contract.amountVisible ? `${escapeHtml(formatPrice(contract.priceUsdPerGj))} / GJ` : '<span class="withheld">Amount withheld</span>'}</dd></div>
                               <div><dt>Confirmed</dt><dd>simulation ${escapeHtml(formatUtcTime(contract.confirmedAtMs))}</dd></div>
                               <div><dt>Deliver whole cargo to</dt><dd>${escapeHtml(contract.obligations.deliverWholeCargoTo)}</dd></div>
                               <div><dt>Delivery window</dt><dd>${escapeHtml(contract.obligations.deliveryWindow)}</dd></div>
                               <div><dt>Title transfer</dt><dd>${escapeHtml(contract.obligations.titleTransfer)}</dd></div>
                               <div><dt>Quantity basis</dt><dd>${escapeHtml(contract.obligations.quantityBasis)}</dd></div>`
                      }
                    </dl>
                    <ul class="bid-conditions">
                      ${contract.conditions.map((condition) => `<li>${escapeHtml(condition)}</li>`).join('')}
                    </ul>
                  </article>
                `;
                },
              )
              .join('')
          : '<p class="inline-note" data-testid="no-contracts">No contracts have been confirmed.</p>'
      }
      ${
        view.obligations.length
          ? `<div class="obligation-list" data-testid="trade-obligations">
              <h3>Obligations</h3>
              <ul>
                ${view.obligations
                  .map(
                    (obligation) => `
                      <li class="obligation-row" data-key="obligation-${escapeHtml(obligation.id)}" data-obligation-state="${escapeHtml(obligation.state)}">
                        <span><strong>${escapeHtml(obligation.vesselName)}</strong> → ${escapeHtml(obligation.destinationPortName)} · ${escapeHtml(obligation.buyerName)}</span>
                        <span>${escapeHtml(obligation.stateLabel)} · ${escapeHtml(obligation.deliveryWindow)}</span>
                        <span>Title: ${escapeHtml(obligation.titleTransfer)}</span>
                      </li>
                    `,
                  )
                  .join('')}
              </ul>
            </div>`
          : ''
      }
    </section>
  `;
}

function renderAudit(snapshot, connection) {
  const entries = historyView(snapshot, connection).reverse();
  return `
    <section class="trade-section" data-key="trade-audit" data-testid="trade-audit">
      <div class="section-heading">
        <h2>History and audit</h2>
        <span class="section-tag">Simulation timestamps</span>
      </div>
      ${
        entries.length
          ? `<ol class="audit-list">
              ${entries
                .map(
                  (entry) => `
                    <li class="audit-entry" data-key="audit-${entry.seq}" data-testid="audit-entry" data-type="${escapeHtml(entry.type)}" data-cargo-id="${escapeHtml(entry.cargoId ?? '')}">
                      <span class="audit-time mono">${escapeHtml(formatUtcTime(entry.atMs))}</span>
                      <span class="audit-copy">
                        <strong>${escapeHtml(entry.summary)}</strong>
                        ${entry.detail ? `<span>${escapeHtml(entry.detail)}</span>` : ''}
                      </span>
                    </li>
                  `,
                )
                .join('')}
            </ol>`
          : '<p class="inline-note" data-testid="no-audit">No commercial events have been recorded.</p>'
      }
    </section>
  `;
}

export function renderTradeBook(container, snapshot, connection) {
  const view = tradeBookView(snapshot, connection);
  morphHtml(
    container,
    `
      <div data-key="trade-book-content">
        ${renderLimits(snapshot, connection)}
        ${renderCommitments(snapshot, connection, view)}
        ${renderAgreements(snapshot, connection, view)}
        ${renderContracts(snapshot, connection, view)}
        ${renderAudit(snapshot, connection)}
      </div>
    `,
  );
}

export function renderTradeLoading(container) {
  morphHtml(
    container,
    '<p class="inline-note" data-key="trade-loading">Waiting for the first complete snapshot.</p>',
  );
}
