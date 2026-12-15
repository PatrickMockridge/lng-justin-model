import { escapeHtml, formatDuration, formatUtcTime } from './format.js';
import {
  commitmentView,
  historyView,
  instructionViewsForCargo,
} from '../model/commercial-view.js';
import { renderFirmBids } from './firm-bids.js';
import { renderContractCoverage } from './contract-coverage.js';
import { renderDiversionRights } from './diversion-rights.js';
import { renderValuationSection } from './valuation.js';

function renderCommitment(snapshot, cargoId) {
  const commitment = commitmentView(snapshot, cargoId);
  let detail = 'No sale instruction or agreement is recorded for this cargo.';
  if (commitment.state === 'reserved') {
    detail = `Reserved by instruction ${commitment.reservationInstructionId}. An agreement is not recorded until a feed snapshot reports it.`;
  } else if (commitment.state === 'committed') {
    const agreement = commitment.agreement;
    detail = agreement
      ? `Committed under agreement ${agreement.id} with ${agreement.buyerName}. ${
          agreement.status === 'confirmed'
            ? `Contract ${agreement.contractId} is confirmed.`
            : `Documentary confirmation is due in ${formatDuration(Math.max(0, agreement.confirmationDueAtMs - snapshot.simTimeMs))}.`
        }`
      : `Committed under agreement ${commitment.agreementId}.`;
  }
  return `
    <section class="commercial-section commitment-section" data-key="commitment-status" data-testid="commitment-status" data-commitment-state="${escapeHtml(commitment.state)}">
      <div class="section-heading">
        <h3>Spot sale commitment</h3>
        <span class="cargo-tag" data-cargo="${escapeHtml(commitment.state)}">${escapeHtml(commitment.stateLabel)}</span>
      </div>
      <p class="body-copy">${escapeHtml(detail)}</p>
    </section>
  `;
}

function renderInstructions(snapshot, connection, localInstructions, cargoId) {
  const instructions = instructionViewsForCargo(snapshot, localInstructions, cargoId);
  const live = connection?.status === 'live';
  return `
    <section class="commercial-section instructions-section" data-key="cargo-instructions" data-testid="cargo-instructions">
      <div class="section-heading">
        <h3>Instructions</h3>
        <span class="section-tag">Command status</span>
      </div>
      ${
        instructions.length
          ? `<div class="instruction-list">
              ${instructions
                .map(
                  (instruction) => `
                    <article class="instruction-item" data-key="instruction-${escapeHtml(instruction.id)}" data-testid="instruction-item" data-instruction-id="${escapeHtml(instruction.id)}" data-status="${escapeHtml(instruction.status)}">
                      <header class="instruction-head">
                        <strong>${escapeHtml(instruction.typeLabel)} · ${escapeHtml(instruction.statusLabel)}</strong>
                        <span class="instruction-status" data-status="${escapeHtml(instruction.status)}">${escapeHtml(instruction.statusLabel)}</span>
                      </header>
                      <p class="instruction-detail">${escapeHtml(instruction.detail)}</p>
                      ${
                        instruction.nextDeadlineMs != null
                          ? `<p class="instruction-deadline">Next deadline in ${escapeHtml(formatDuration(Math.max(0, instruction.nextDeadlineMs - snapshot.simTimeMs)))} · simulation ${escapeHtml(formatUtcTime(instruction.nextDeadlineMs))}</p>`
                          : ''
                      }
                      ${
                        instruction.reason
                          ? `<p class="instruction-reason" data-testid="instruction-reason" data-block-code="${escapeHtml(instruction.blockCode ?? '')}">${escapeHtml(instruction.blockLabel ? `${instruction.blockLabel}: ` : '')}${escapeHtml(instruction.reason)}</p>`
                          : ''
                      }
                      ${
                        instruction.acknowledgementMissing && instruction.localPending
                          ? `<p class="instruction-warning" data-testid="ack-missing">Acknowledgement was not received. Reconcile or retry with the same instruction id; the authority applies a duplicate delivery only once.</p>
                             ${
                               live
                                 ? `<button type="button" class="text-button" data-action="retry-instruction" data-instruction-id="${escapeHtml(instruction.id)}">Retry same instruction</button>`
                                 : '<p class="action-block" data-testid="retry-blocked">Feed not live — retry is blocked until the connection returns.</p>'
                             }`
                          : ''
                      }
                    </article>
                  `,
                )
                .join('')}
            </div>`
          : '<p class="inline-note" data-testid="no-instructions">No instructions have been sent for this cargo.</p>'
      }
    </section>
  `;
}

function renderCargoHistory(snapshot, connection, cargoId) {
  const entries = historyView(snapshot, connection, { cargoId }).reverse();
  return `
    <section class="commercial-section history-section" data-key="cargo-history" data-testid="cargo-history">
      <div class="section-heading">
        <h3>Commercial history</h3>
        <span class="section-tag">Simulation timestamps</span>
      </div>
      ${
        entries.length
          ? `<ol class="audit-list">
              ${entries
                .map(
                  (entry) => `
                    <li class="audit-entry" data-key="cargo-audit-${entry.seq}" data-testid="audit-entry" data-type="${escapeHtml(entry.type)}">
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
          : '<p class="inline-note" data-testid="no-cargo-audit">No commercial events are recorded for this cargo.</p>'
      }
    </section>
  `;
}

export function renderCargoDeskSections(
  snapshot,
  connection,
  cargoId,
  { valuation, assumptions, assumptionInputs, localInstructions },
) {
  return `
    <div class="commercial-desk" data-key="commercial-desk-${escapeHtml(cargoId)}" data-testid="commercial-desk">
      ${renderCommitment(snapshot, cargoId)}
      ${renderContractCoverage(snapshot, connection, cargoId)}
      ${renderFirmBids(snapshot, connection, cargoId)}
      ${renderDiversionRights(snapshot, connection, cargoId)}
      ${renderValuationSection(snapshot, connection, cargoId, valuation, assumptions, assumptionInputs)}
      ${renderInstructions(snapshot, connection, localInstructions, cargoId)}
      ${renderCargoHistory(snapshot, connection, cargoId)}
    </div>
  `;
}
