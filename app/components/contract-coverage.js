import { escapeHtml, formatEnergy } from './format.js';
import { contractCoverageView } from '../model/portfolio-view.js';

function renderCurrent(roleEntry, cargoId) {
  const current = roleEntry.current;
  return `
    <div class="coverage-current" data-testid="coverage-current" data-nomination-id="${escapeHtml(current.id)}" data-nomination-state="${escapeHtml(current.state)}">
      <div>
        <strong>${escapeHtml(current.contractTitle ?? current.contractId)}</strong>
        <span class="coverage-meta">${escapeHtml(current.stateLabel)} · cargo revision ${current.cargoRevision} · ${escapeHtml(current.originPortId)} → ${escapeHtml(current.destinationPortId)}${current.energyGJ != null ? ` · ${escapeHtml(formatEnergy(current.energyGJ))}` : ''}</span>
      </div>
      ${
        current.releaseable
          ? `<button type="button" class="secondary-button" data-action="review-release" data-nomination-id="${escapeHtml(current.id)}" data-cargo-id="${escapeHtml(cargoId)}">Release nomination…</button>`
          : `<span class="action-block" data-testid="coverage-blocked">${escapeHtml(current.stateLabel)}</span>`
      }
    </div>
  `;
}

function renderCandidate(roleEntry, candidate, cargoId) {
  return `
    <div class="coverage-candidate" data-testid="coverage-candidate" data-contract-id="${escapeHtml(candidate.contractId)}" data-actionable="${candidate.actionable}">
      <div>
        <strong>${escapeHtml(candidate.contractTitle)}</strong>
        <span class="coverage-meta">${escapeHtml(candidate.kindLabel)} · ${escapeHtml(candidate.originPolicyView.text)} · ${escapeHtml(candidate.destinationPolicyView.text)}</span>
      </div>
      ${
        candidate.actionable
          ? `<button type="button" class="action-button" data-action="review-nomination" data-contract-id="${escapeHtml(candidate.contractId)}" data-cargo-id="${escapeHtml(cargoId)}" data-role="${escapeHtml(roleEntry.role)}">Nominate…</button>`
          : `<span class="action-block" data-testid="coverage-candidate-block" data-block-code="${escapeHtml(candidate.blockCode)}">${escapeHtml(candidate.blockLabel ?? 'Unavailable')}</span>`
      }
    </div>
  `;
}

export function renderContractCoverage(snapshot, connection, cargoId) {
  const view = contractCoverageView(snapshot, connection, cargoId);
  if (!view.hasContracts) return '';
  return `
    <section class="commercial-section contract-coverage" data-testid="contract-coverage" data-key="contract-coverage-${escapeHtml(cargoId)}">
      <div class="section-heading">
        <h3>Contract coverage</h3>
        <span class="section-tag house-tag">House contract book</span>
      </div>
      <p class="inline-note">A cargo may serve one contract in each role. Nominating links obligations; it does not move the ship or change the plan.</p>
      <div class="coverage-roles">
        ${view.roles
          .map(
            (roleEntry) => `
              <div class="coverage-role" data-testid="coverage-role" data-role="${escapeHtml(roleEntry.role)}">
                <header class="coverage-role-head">
                  <strong>${escapeHtml(roleEntry.roleLabel)}</strong>
                  <span>${roleEntry.role === 'source' ? 'which supply contract buys this cargo' : roleEntry.role === 'movement' ? 'which route-locked voyage carries it' : 'which demand contract sells it'}</span>
                </header>
                ${
                  roleEntry.current
                    ? renderCurrent(roleEntry, cargoId)
                    : roleEntry.candidates.length
                      ? roleEntry.candidates.map((candidate) => renderCandidate(roleEntry, candidate, cargoId)).join('')
                      : `<p class="inline-note" data-testid="coverage-no-contract">No active ${escapeHtml(roleEntry.roleLabel.toLowerCase())} contract can take this cargo.</p>`
                }
                ${
                  !roleEntry.current && roleEntry.latest
                    ? `<p class="coverage-history" data-testid="coverage-latest">Last nomination: ${escapeHtml(roleEntry.latest.stateLabel)} · ${escapeHtml(roleEntry.latest.contractTitle)}</p>`
                    : ''
                }
              </div>
            `,
          )
          .join('')}
      </div>
    </section>
  `;
}
