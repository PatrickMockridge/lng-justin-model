import {
  escapeHtml,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatPrice,
  formatUtcTime,
} from './format.js';
import {
  KIND_STATEMENTS,
  positionView,
  resultMeasureRows,
} from '../model/portfolio-view.js';

function offerCard(offer, snapshot) {
  return `
    <article class="offer-card" data-key="offer-${escapeHtml(offer.id)}" data-testid="contract-offer" data-offer-id="${escapeHtml(offer.offerId)}" data-offer-version="${offer.version}" data-offer-kind="${escapeHtml(offer.kind)}" data-offer-status="${escapeHtml(offer.status)}" data-actionable="${offer.actionable}">
      <header class="offer-head">
        <div>
          <span class="kind-tag" data-kind="${escapeHtml(offer.kind)}">${escapeHtml(offer.kindLabel)}</span>
          <strong>${escapeHtml(offer.title)}</strong>
          <span class="offer-sub">${escapeHtml(offer.sideLabel)} · ${escapeHtml(offer.counterpartyName)}</span>
        </div>
        <span class="offer-status" data-status="${escapeHtml(offer.status)}">${escapeHtml(offer.statusLabel)}</span>
      </header>
      <dl class="offer-terms">
        ${
          offer.kind === 'volume'
            ? `<div><dt>Energy</dt><dd>${escapeHtml(formatEnergy(offer.quantityGJ))} ± ${offer.tolerancePct}%</dd></div>`
            : `<div><dt>Vessel and route</dt><dd>${escapeHtml(offer.vesselName)} · ${escapeHtml(offer.loadPortName)} → ${escapeHtml(offer.dischargePortName)}</dd></div>`
        }
        <div><dt>Origin</dt><dd>${escapeHtml(offer.originPolicyView.text)}</dd></div>
        <div><dt>Destination</dt><dd>${escapeHtml(offer.destinationPolicyView.text)}</dd></div>
        <div><dt>Price term</dt><dd>${
          offer.amountVisible
            ? offer.priceUsdPerGj != null
              ? `${escapeHtml(formatPrice(offer.priceUsdPerGj))} / GJ`
              : `${escapeHtml(formatMoneyCompact(offer.chargeUsd ?? 0))} per voyage`
            : '<span class="withheld">Withheld — feed not live</span>'
        }</dd></div>
        <div><dt>Expires</dt><dd>in ${escapeHtml(formatDuration(offer.remainingMs))} · ${escapeHtml(offer.expiresAtLabel)}</dd></div>
      </dl>
      ${
        offer.actionable
          ? `<button type="button" class="action-button" data-action="review-offer" data-offer-id="${escapeHtml(offer.offerId)}" data-offer-version="${offer.version}">Review and accept…</button>`
          : `<p class="action-block" data-testid="offer-block" data-block-code="${escapeHtml(offer.blockCode ?? '')}">${escapeHtml(offer.blockLabel ?? 'Unavailable')}</p>`
      }
    </article>
  `;
}

function policyClause(label, policyView) {
  return `
    <div class="clause-row" data-testid="contract-clause" data-clause="${escapeHtml(label.toLowerCase())}" data-policy-mode="${escapeHtml(policyView.mode)}">
      <dt>${escapeHtml(label)}</dt>
      <dd>
        <strong>${escapeHtml(policyView.modeLabel)}</strong>
        <span>${escapeHtml(policyView.ports.map((port) => port.name).join(', '))}</span>
        <span class="clause-chooser">${escapeHtml(policyView.chooserLabel)}</span>
      </dd>
    </div>
  `;
}

function volumeCard(contract) {
  const position = contract.position;
  return `
    <article class="book-card volume-card" data-key="volume-${escapeHtml(contract.id)}" data-testid="volume-contract" data-contract-id="${escapeHtml(contract.id)}" data-contract-kind="volume" data-contract-side="${escapeHtml(contract.side)}">
      <header class="book-card-head">
        <div>
          <span class="kind-tag" data-kind="volume">Volume contract</span>
          <h4>${escapeHtml(contract.title)}</h4>
          <span class="book-sub">${escapeHtml(contract.sideLabel)} · ${escapeHtml(contract.counterpartyName)}</span>
        </div>
        <span class="book-state" data-state="${position?.impairedCargoes ? 'attention' : 'active'}">${position?.impairedCargoes ? 'Needs attention' : 'Active'}</span>
      </header>
      <div class="volume-quantity" data-testid="volume-quantity">
        <strong>${escapeHtml(formatEnergy(position?.targetEnergyGJ ?? contract.quantityGJ))}</strong>
        <span>over ${escapeHtml(contract.windowLabel)}</span>
        <span class="quantity-cover">${escapeHtml(formatEnergy(position?.nominatedEnergyGJ ?? 0))} nominated · ${escapeHtml(formatEnergy(position?.fulfilledEnergyGJ ?? 0))} fulfilled · ${escapeHtml(String(position?.nominatedCargoes ?? 0))} cargoes</span>
      </div>
      <dl class="clause-list">
        ${policyClause('Origin', contract.originPolicyView)}
        ${policyClause('Destination', contract.destinationPolicyView)}
        <div class="clause-row"><dt>Price</dt><dd>${
          contract.amountVisible && contract.priceUsdPerGj != null
            ? `${escapeHtml(formatPrice(contract.priceUsdPerGj))} / GJ · ${escapeHtml(contract.priceBasis)}`
            : '<span class="withheld">Withheld — feed not live</span>'
        }</dd></div>
      </dl>
    </article>
  `;
}

function voyageCard(contract, snapshot) {
  const position = contract.position;
  const cargoIds = (snapshot.commercial?.nominations ?? [])
    .filter(
      (nomination) =>
        nomination.contractId === contract.id &&
        nomination.role === 'movement' &&
        (nomination.state === 'active' || nomination.state === 'impaired' || nomination.state === 'fulfilled'),
    )
    .map((nomination) => nomination.cargoId);
  return `
    <article class="book-card voyage-card" data-key="voyage-${escapeHtml(contract.id)}" data-testid="voyage-contract" data-contract-id="${escapeHtml(contract.id)}" data-contract-kind="voyage">
      <header class="book-card-head">
        <div>
          <span class="kind-tag" data-kind="voyage">Route-locked voyage</span>
          <h4>${escapeHtml(contract.vesselName ?? contract.vesselId)}</h4>
          <span class="book-sub">${escapeHtml(contract.counterpartyName)}</span>
        </div>
        <span class="book-state" data-state="${position?.impairedCargoes ? 'attention' : 'active'}">${position?.impairedCargoes ? 'Needs attention' : 'Active'}</span>
      </header>
      <div class="voyage-route" data-testid="voyage-route">
        <strong>${escapeHtml(contract.loadPortName)}</strong>
        <span aria-hidden="true">→</span>
        <strong>${escapeHtml(contract.dischargePortName)}</strong>
      </div>
      <p class="origin-lock">Origin locked by the voyage. A cargo can only fill this contract if it loaded at ${escapeHtml(contract.loadPortName)}. A live nomination blocks a diversion away from ${escapeHtml(contract.dischargePortName)}.</p>
      <dl class="clause-list">
        <div class="clause-row"><dt>Laycan</dt><dd>${escapeHtml(contract.windowLabel)}</dd></div>
        <div class="clause-row"><dt>Assigned cargo</dt><dd>${cargoIds.length ? cargoIds.map((id) => escapeHtml(id)).join(', ') : 'Not yet assigned'}</dd></div>
        <div class="clause-row"><dt>Fixture charge</dt><dd>${
          contract.amountVisible
            ? escapeHtml(formatMoneyCompact(contract.chargeUsd ?? 0))
            : '<span class="withheld">Withheld — feed not live</span>'
        }</dd></div>
      </dl>
    </article>
  `;
}

function spotCard(cargo) {
  return `
    <article class="book-card spot-card" data-key="spot-${escapeHtml(cargo.id)}" data-testid="spot-cargo" data-cargo-id="${escapeHtml(cargo.id)}" data-contract-kind="spot">
      <header class="book-card-head">
        <div>
          <span class="kind-tag" data-kind="spot">Spot cargo</span>
          <h4>${escapeHtml(cargo.vesselName)}</h4>
          <span class="book-sub">${escapeHtml(cargo.id)} · revision ${cargo.revision}</span>
        </div>
        <span class="book-state" data-state="${escapeHtml(cargo.spotContract ? 'contracted' : cargo.commitmentState)}">${cargo.spotContract ? 'Spot contract confirmed' : cargo.commitmentState === 'uncommitted' ? 'Open cargo' : cargo.commitmentState}</span>
      </header>
      <div class="spot-fixed" data-testid="spot-fixed">
        <div><span>Fixed origin</span><strong>${escapeHtml(cargo.originPortName)}</strong></div>
        <div><span>Fixed energy</span><strong>${escapeHtml(formatEnergy(cargo.energyGJ))}</strong></div>
      </div>
      <p class="spot-destination">
        ${
          cargo.spotContract
            ? `Sold to ${escapeHtml(cargo.spotContract.counterpartyName)} for <strong>${escapeHtml(cargo.spotContract.destinationPortName ?? cargo.destinationPortName)}</strong>.`
            : cargo.currentBidDestination
              ? `Bid destination: <strong>${escapeHtml(cargo.currentBidDestination)}</strong>${
                  cargo.currentBidVisible && cargo.currentBidPrice != null
                    ? ` · ${escapeHtml(formatPrice(cargo.currentBidPrice))} / GJ`
                    : ''
                }. Destination is chosen once through the firm-bid flow.`
              : `Planned destination: <strong>${escapeHtml(cargo.destinationPortName)}</strong>. A destination is chosen through a firm bid.`
        }
      </p>
    </article>
  `;
}

function campaignControls(snapshot, connection, runs, activeRunId) {
  const campaign = snapshot.commercial?.portfolio?.campaign;
  if (!campaign || !campaign.tracks?.length) return '';
  const live = connection?.status === 'live';
  const next = campaign.nextCheckpointMs;
  const active = runs.find((run) => run.id === activeRunId);
  return `
    <section class="campaign-panel" data-testid="campaign-panel" data-track-id="${escapeHtml(campaign.trackId ?? '')}">
      <div class="campaign-head">
        <div>
          <p class="eyebrow">Scenario track · ${escapeHtml(active?.label ?? 'Main run')}</p>
          <h3>${escapeHtml(campaign.trackLabel)}</h3>
          <p class="body-copy">${escapeHtml(campaign.trackDescription)}</p>
        </div>
        <div class="campaign-clock">
          <span>Simulation ${escapeHtml(formatUtcTime(snapshot.simTimeMs))}</span>
          <span>${next != null ? `Next checkpoint in ${escapeHtml(formatDuration(Math.max(0, next - snapshot.simTimeMs)))}` : 'Final checkpoint reached'}</span>
          <span>Horizon ${escapeHtml(formatUtcTime(campaign.horizonMs))}</span>
        </div>
      </div>
      <div class="campaign-actions">
        ${
          live && next != null
            ? `<button type="button" class="action-button" data-action="advance-checkpoint">Advance to next checkpoint</button>`
            : '<span class="action-block">The simulation cannot advance a checkpoint while the feed is not live or the horizon is reached.</span>'
        }
        ${
          campaign.atCheckpoint
            ? `<label class="fork-choice">Future
                <select data-role="fork-track">
                  ${campaign.tracks
                    .map(
                      (track) =>
                        `<option value="${escapeHtml(track.id)}"${track.id === campaign.trackId ? ' selected' : ''}>${escapeHtml(track.label)}</option>`,
                    )
                    .join('')}
                </select>
              </label>
              <button type="button" class="secondary-button" data-action="fork-checkpoint" data-fork-at="${campaign.currentCheckpointMs}"${live ? '' : ' disabled'}>Branch from this checkpoint</button>`
            : `<span class="inline-note" data-testid="fork-hint">Advance to a checkpoint to branch the same book into another future.</span>`
        }
      </div>
      ${
        runs.length > 1
          ? `<div class="run-switcher" data-testid="run-switcher">
              ${runs
                .map(
                  (run) => `<button type="button" class="run-button" data-action="switch-run" data-run-id="${escapeHtml(run.id)}" data-active="${run.id === activeRunId}" aria-pressed="${run.id === activeRunId}">${escapeHtml(run.label)} <span>${escapeHtml(run.trackLabel)}</span></button>`,
                )
                .join('')}
              <button type="button" class="secondary-button" data-action="compare-runs">Compare runs…</button>
            </div>`
          : ''
      }
      ${
        campaign.events.length
          ? `<ul class="scenario-events" data-testid="scenario-events">${campaign.events
              .map(
                (event) => `<li><span class="mono">${escapeHtml(formatUtcTime(event.atMs))}</span> ${escapeHtml(event.label)}</li>`,
              )
              .join('')}</ul>`
          : ''
      }
    </section>
  `;
}

function comparisonPanel(comparison, connection) {
  if (!comparison) return '';
  return `
    <section class="comparison-panel" data-testid="comparison-panel">
      <div class="section-heading">
        <h2>After-action comparison</h2>
        <span class="section-tag">Simulated contract result</span>
      </div>
      <p class="inline-note">Measured to each branch's scenario horizon from contracts, nominations, delivery evidence and recorded blocks. No cash, margin, tax or discounting. This is not the advisory valuation model.</p>
      <div class="comparison-grid">
        ${comparison
          .map(
            (branch) => `
              <article class="comparison-card" data-testid="comparison-branch" data-run-id="${escapeHtml(branch.runId)}" data-track-id="${escapeHtml(branch.trackId)}">
                <header>
                  <strong>${escapeHtml(branch.label)}</strong>
                  <span>${escapeHtml(branch.trackLabel)}${branch.parentId ? ` · fork of ${escapeHtml(branch.parentId)}` : ' · main'}</span>
                </header>
                <dl class="result-measures">
                  ${resultMeasureRows(branch.result, connection)
                    .map(
                      (row) => `<div data-measure="${escapeHtml(row.key)}"><dt>${escapeHtml(row.label)}</dt><dd>${escapeHtml(row.value)}</dd></div>`,
                    )
                    .join('')}
                </dl>
              </article>
            `,
          )
          .join('')}
      </div>
    </section>
  `;
}

export function renderPositionTab(
  snapshot,
  connection,
  { runs = [], activeRunId = null, comparison = null, comparisonError = null } = {},
) {
  const view = positionView(snapshot, connection);
  const strip = view.strip;
  const money = (value) =>
    strip.amountVisible
      ? escapeHtml(formatMoneyCompact(value ?? 0))
      : '<span class="withheld">Withheld — feed not live</span>';
  return `
    <div class="position-workspace" data-testid="position-workspace">
      ${campaignControls(snapshot, connection, runs, activeRunId)}
      <section class="position-strip" data-testid="position-strip">
        <div><span>Demand cover</span><strong>${escapeHtml(formatEnergy(strip.demandCoveredEnergyGJ))} <small>of ${escapeHtml(formatEnergy(strip.demandTargetEnergyGJ))} contracted</small></strong></div>
        <div><span>Supply cover</span><strong>${escapeHtml(formatEnergy(strip.supplyCoveredEnergyGJ))} <small>of ${escapeHtml(formatEnergy(strip.supplyTargetEnergyGJ))} contracted</small></strong></div>
        <div><span>Route-locked voyages</span><strong>${strip.voyageContracts}</strong></div>
        <div><span>Flexible choices open</span><strong>${strip.openFlexibility}</strong></div>
        <div><span>Obligations needing attention</span><strong>${strip.obligationsAtRisk}</strong></div>
        <div><span>Simulated contract contribution</span><strong>${money(strip.contributionUsd)}</strong></div>
      </section>

      <section class="offer-inbox" data-testid="offer-inbox">
        <div class="section-heading">
          <h2>Contract offers</h2>
          <span class="section-tag">Counterparty offers · feed facts</span>
        </div>
        <p class="inline-note">Accepting fixes the stated clauses. It does not choose a cargo, choose a port within a flexible clause, or move a ship.</p>
        <div class="offer-grid">
          ${view.offerInbox.length ? view.offerInbox.map((offer) => offerCard(offer, snapshot)).join('') : '<p class="inline-note" data-testid="no-open-offer">No contract offer is open.</p>'}
        </div>
      </section>

      <section class="book-lane" data-testid="volume-lane" data-contract-kind="volume">
        <div class="lane-head">
          <div>
            <p class="eyebrow">Fixes energy</p>
            <h2>Volume contracts</h2>
          </div>
          <p class="lane-statement">${escapeHtml(KIND_STATEMENTS.volume)}</p>
        </div>
        <div class="book-grid">
          ${view.volumeContracts.length ? view.volumeContracts.map(volumeCard).join('') : '<p class="inline-note" data-testid="no-volume-contract">No volume contract has been signed. Accept a term supply or term sale offer to open a position.</p>'}
        </div>
      </section>

      <section class="book-lane" data-testid="voyage-lane" data-contract-kind="voyage">
        <div class="lane-head">
          <div>
            <p class="eyebrow">Fixes a route and a ship</p>
            <h2>Route-locked voyages</h2>
          </div>
          <p class="lane-statement">${escapeHtml(KIND_STATEMENTS.voyage)}</p>
        </div>
        <div class="book-grid">
          ${view.voyageContracts.length ? view.voyageContracts.map((contract) => voyageCard(contract, snapshot)).join('') : '<p class="inline-note" data-testid="no-voyage-contract">No voyage fixture has been signed. A fixture fills only from its named load port on its named vessel.</p>'}
        </div>
      </section>

      <section class="book-lane" data-testid="spot-lane" data-contract-kind="spot">
        <div class="lane-head">
          <div>
            <p class="eyebrow">Fixes the cargo</p>
            <h2>Spot cargoes</h2>
          </div>
          <p class="lane-statement">${escapeHtml(KIND_STATEMENTS.spot)}</p>
        </div>
        <div class="book-grid">
          ${view.spotCargoes.length ? view.spotCargoes.map(spotCard).join('') : '<p class="inline-note" data-testid="no-spot-cargo">No spot cargo is in the accepted snapshot.</p>'}
        </div>
      </section>

      ${comparisonError ? `<p class="action-block" data-testid="comparison-error">${escapeHtml(comparisonError)}</p>` : ''}
      ${comparisonPanel(comparison, connection)}
    </div>
  `;
}
