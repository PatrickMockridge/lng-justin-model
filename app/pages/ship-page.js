import {
  escapeHtml,
  formatCoordinates,
  formatDuration,
  formatEnergy,
  formatMoneyCompact,
  formatNumber,
  formatPrice,
  formatSignedMoney,
  formatUtc,
  formatUtcTime,
} from '../components/format.js';

function statusBadge(status, label) {
  return `<span class="status-pill" data-status="${escapeHtml(status)}"><span class="status-glyph" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
}

function cargoBadge(cargo) {
  return `<span class="cargo-badge" data-cargo="${escapeHtml(cargo.kind)}">${escapeHtml(cargo.statusLabel)}</span>`;
}

function priceMessage(reason) {
  switch (reason) {
    case 'stale-connection':
      return 'Current pricing and optionality are withheld while the feed is not live.';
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


function formatMetres(value) {
  return Number.isFinite(value) ? `${value.toFixed(1)} m` : '—';
}

function formatCheckValue(check, value) {
  if (value == null) return '—';
  if (typeof value === 'number') {
    const oneDecimal = Math.abs(value * 10 - Math.round(value * 10)) < 1e-9;
    return `${value.toFixed(oneDecimal ? 1 : 2)}${check.unit ? ` ${check.unit}` : ''}`;
  }
  return `${value}${check.unit ? ` ${check.unit}` : ''}`;
}

function failureSentence(check) {
  if (typeof check.actual === 'number' && typeof check.limit === 'number') {
    return `${check.label} ${formatCheckValue(check, check.actual)} exceeds ${formatCheckValue(check, check.limit)}`;
  }
  return `${check.label} is not accepted (${check.detail ?? 'limit not met'})`;
}

function dimensionsLine(vessel) {
  const dimensions = vessel.dimensions;
  if (!dimensions) return '';
  const condition = vessel.condition === 'ballast' ? 'ballast' : 'laden';
  const draught = dimensions.draughts?.seawater?.[condition];
  return `
    <p class="ship-dimensions" data-testid="ship-dimensions">
      LOA ${formatMetres(dimensions.lengthOverallM)} ·
      beam ${formatMetres(dimensions.beamM)} ·
      air ${formatMetres(dimensions.airDraughtM)} ·
      draught ${formatMetres(draught)} (${condition}, seawater)
    </p>
  `;
}

function canalTransitText(vessel, canalId, eligible) {
  const route = vessel.route;
  if (!route) return '';
  const transit = route.canals?.find((canal) => canal.canalId === canalId);
  if (transit) {
    return `<p class="canal-use is-used">Current route transits ${escapeHtml(transit.name)} · ${escapeHtml(String(transit.transitHours ?? '—'))} h transit</p>`;
  }
  return eligible ? '<p class="canal-unused">Not used on this route.</p>' : '';
}

function canalDeniedText(vessel, canalId) {
  const denied = (vessel.route?.denied ?? []).find((candidate) =>
    candidate.reasons?.some((reason) => reason.canalId === canalId),
  );
  if (!denied) return '';
  const reason = denied.reasons.find((candidate) => candidate.canalId === canalId);
  if (!reason?.failures?.length) return '';
  return `<p class="canal-denied" data-testid="canal-denied">A faster route through ${escapeHtml(reason.name)} was rejected; the planned route avoids it.</p>`;
}

function renderCanalAccess(vessel) {
  const access = vessel.canalAccess;
  if (!access?.canals?.length) return '';
  const condition = access.condition === 'ballast' ? 'Ballast' : 'Laden';
  return `
    <section class="ship-section canal-section" data-testid="canal-access">
      <div class="section-heading">
        <h2>Canal access</h2>
        <span class="last-known">${escapeHtml(condition)} condition</span>
      </div>
      <div class="canal-list">
        ${access.canals
          .map((canal) => {
            const eligible = canal.eligible;
            const failures = canal.primaryFailure?.checks ?? [];
            const checks = canal.lanes?.find((lane) => lane.id === canal.selectedLaneId)?.checks
              ?? canal.lanes?.[0]?.checks
              ?? [];
            const documents = (canal.documents ?? [])
              .map((doc) => `${doc.title}${doc.provision ? `, ${doc.provision}` : ''}${doc.edition ? ` (${doc.edition})` : ''}`)
              .join(' · ');
            return `
              <article class="canal-card" data-canal-id="${escapeHtml(canal.canalId)}" data-eligible="${eligible}">
                <header class="canal-card-head">
                  <h3>${escapeHtml(canal.name)}</h3>
                  <span class="canal-status" data-eligible="${eligible}">${eligible ? 'Eligible' : 'Not eligible'}</span>
                </header>
                <p class="canal-lane">${
                  eligible
                    ? `${escapeHtml(canal.selectedLaneName)} · ${escapeHtml(String(canal.transitHours ?? '—'))} h indicative transit`
                    : escapeHtml(canal.reason ?? 'No lane fits this vessel')
                }</p>
                ${canalTransitText(vessel, canal.canalId, eligible)}
                ${
                  !eligible
                    ? `<ul class="canal-failures">${failures
                        .map(
                          (check) =>
                            `<li data-testid="canal-failure">${escapeHtml(failureSentence(check))}</li>`,
                        )
                        .join('')}</ul>`
                    : ''
                }
                ${canalDeniedText(vessel, canal.canalId)}
                <details class="canal-rules">
                  <summary>Limits and source</summary>
                  <ul class="check-list">
                    ${checks
                      .map(
                        (check) => `
                          <li data-pass="${check.pass}">
                            <span>${escapeHtml(check.label)}</span>
                            <span>${escapeHtml(formatCheckValue(check, check.actual))} / ${escapeHtml(formatCheckValue(check, check.limit))}</span>
                          </li>`,
                      )
                      .join('')}
                  </ul>
                  <p class="rule-source">${escapeHtml(documents)} · snapshot ${escapeHtml(canal.ruleAsOf ?? '—')}${canal.effectiveFrom ? ` · effective from ${escapeHtml(canal.effectiveFrom)}` : ''}</p>
                </details>
              </article>
            `;
          })
          .join('')}
      </div>
    </section>
  `;
}

function renderMoney(price, optionalityOpen, currentPortId) {
  if (!price) return '';
  const current =
    price.destinations.find((destination) => destination.portId === currentPortId) ??
    price.destinations[0];
  return `
    <div class="economics" data-testid="economics">
      <div class="subhead">
        <h3>Simulated pricing</h3>
        <span class="asof">Quoted ${escapeHtml(formatUtcTime(price.issuedAtMs))}</span>
      </div>
      <div class="money-grid">
        <div class="money-tile">
          <span class="tile-label">Cargo value</span>
          <strong>${escapeHtml(formatMoneyCompact(price.cargoValueUsd))}</strong>
          <span class="tile-note">${escapeHtml(current?.portName ?? 'Planned destination')}</span>
        </div>
        ${
          optionalityOpen
            ? `<div class="money-tile accent">
                <span class="tile-label">Option value</span>
                <strong>${escapeHtml(formatMoneyCompact(price.optionValueUsd))}</strong>
                <span class="tile-note">Best: ${escapeHtml(price.bestDestinationName)}</span>
              </div>`
            : ''
        }
        <div class="money-tile">
          <span class="tile-label">Unit price</span>
          <strong>${escapeHtml(formatPrice(price.unitPriceUsdPerGj))}</strong>
          <span class="tile-note">USD/GJ</span>
        </div>
      </div>
      <p class="fine-print">Synthetic quote for the planned destination. Not a market price.</p>
    </div>
  `;
}

function renderOptionality(cargo) {
  if (cargo.optionalityReason === 'open' && cargo.optionality) {
    const optionality = cargo.optionality;
    const currentValue = cargo.price?.destinations.find(
      (destination) => destination.portId === cargo.details.destinationPort,
    );
    return `
      <div class="optionality" data-testid="optionality">
        <div class="subhead">
          <h3>Diversion window</h3>
          <span class="asof">Closes in ${escapeHtml(formatDuration(optionality.closesAtMs - cargo.snapshotTimeMs))}</span>
        </div>
        <p class="body-copy">The cargo can still be redirected at ${escapeHtml(optionality.junctionName)}.</p>
        <ul class="destination-list">
          <li class="destination-row is-current">
            <span class="destination-name">${escapeHtml(cargo.details.destinationPortName)} <em>planned</em></span>
            ${currentValue ? `<span class="destination-value">${escapeHtml(formatMoneyCompact(currentValue.valueUsd))}</span>` : ''}
          </li>
          ${optionality.alternatives
            .map(
              (alternative) => `
                <li class="destination-row">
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
    return '<p class="inline-note">Diversion window closed. The cargo remains available for its planned discharge.</p>';
  }
  return '';
}

function renderUnavailable(cargo) {
  if (cargo.kind !== 'available' || cargo.price) return '';
  return `<div class="unavailable" data-testid="price-unavailable"><p>${escapeHtml(priceMessage(cargo.priceReason))}</p></div>`;
}

function renderCargoDetails(cargo) {
  const details = cargo.details;
  if (!details) return '';
  return `
    <dl class="detail-grid">
      <div><dt>Cargo</dt><dd>${escapeHtml(details.product)} · ${escapeHtml(formatNumber(details.volumeM3))} m³ · ${escapeHtml(formatEnergy(details.energyGJ))}</dd></div>
      <div><dt>Load port</dt><dd>${escapeHtml(details.loadPortName)}</dd></div>
      <div><dt>Loaded</dt><dd>${escapeHtml(formatUtc(details.loadedAtMs))}</dd></div>
      <div><dt>${cargo.kind === 'locked' ? 'Locked discharge' : 'Planned discharge'}</dt><dd>${escapeHtml(details.destinationPortName)}</dd></div>
    </dl>
  `;
}

function renderCargoSection(cargo, snapshotTimeMs) {
  const withTime = { ...cargo, snapshotTimeMs };
  if (cargo.kind === 'none') {
    return `
      <section class="ship-section cargo-section" data-testid="cargo-section">
        <div class="section-heading">
          <h2>Cargo</h2>
          ${cargoBadge(cargo)}
        </div>
        <div class="empty-cargo">
          <p>No cargo is attached to this vessel.</p>
        </div>
      </section>
    `;
  }
  if (cargo.kind === 'locked') {
    return `
      <section class="ship-section cargo-section" data-testid="cargo-section" data-cargo-kind="locked">
        <div class="section-heading">
          <h2>Cargo</h2>
          ${cargoBadge(cargo)}
        </div>
        <p class="body-copy">${escapeHtml(cargo.note)}</p>
        ${renderCargoDetails(cargo)}
      </section>
    `;
  }
  const optionalityOpen = cargo.optionalityReason === 'open';
  return `
    <section class="ship-section cargo-section" data-testid="cargo-section" data-cargo-kind="available">
      <div class="section-heading">
        <h2>Cargo</h2>
        ${cargoBadge(cargo)}
      </div>
      <p class="body-copy">${escapeHtml(cargo.note)}</p>
      ${renderMoney(cargo.price, optionalityOpen, cargo.details.destinationPort)}
      ${renderUnavailable(cargo)}
      ${renderOptionality(withTime)}
      ${renderCargoDetails(cargo)}
    </section>
  `;
}

function shipHeader(view, connection) {
  const vessel = view.vessel;
  const live = connection?.status === 'live';
  return `
    <header class="ship-header">
      <div class="eyebrow">Simulated vessel · IMO ${escapeHtml(vessel.imo)}</div>
      <h1>${escapeHtml(vessel.name)}</h1>
      <p class="ship-meta">${escapeHtml(vessel.flag)} · ${escapeHtml(vessel.vesselClass)} · ${escapeHtml(formatNumber(vessel.capacityM3))} m³</p>
      ${dimensionsLine(vessel)}
      <div class="hero-status">
        ${statusBadge(vessel.navigation.status, vessel.navigationStatusLabel)}
        <span class="hero-destination">${vessel.navigation.status === 'underway' ? 'to' : 'next'} <strong>${escapeHtml(vessel.destinationName)}</strong></span>
      </div>
    </header>
  `;
}

function positionSection(view, snapshot, connection) {
  const vessel = view.vessel;
  const live = connection?.status === 'live';
  return `
    <section class="ship-section">
      <div class="section-heading">
        <h2>Position &amp; status</h2>
        ${live ? '' : '<span class="last-known">Last known</span>'}
      </div>
      <div class="stat-grid">
        <div class="stat">
          <span class="stat-label">Speed</span>
          <strong>${vessel.position.speedKnots > 0 ? vessel.position.speedKnots.toFixed(1) : '0.0'}</strong>
          <span class="stat-note">knots</span>
        </div>
        <div class="stat">
          <span class="stat-label">Heading</span>
          <strong>${Math.round(vessel.position.headingDeg)}°</strong>
          <span class="stat-note">true</span>
        </div>
        <div class="stat">
          <span class="stat-label">ETA</span>
          <strong>${escapeHtml(formatDuration(vessel.navigation.etaMs - snapshot.simTimeMs))}</strong>
          <span class="stat-note">to ${escapeHtml(vessel.destinationName)}</span>
        </div>
        <div class="stat">
          <span class="stat-label">Observed</span>
          <strong>${escapeHtml(formatUtcTime(vessel.position.observedAtMs))}</strong>
          <span class="stat-note">${live ? 'simulated feed' : 'not live'}</span>
        </div>
      </div>
      <dl class="detail-grid compact">
        <div><dt>Position</dt><dd class="mono">${escapeHtml(formatCoordinates(vessel.position.coordinates))}</dd></div>
        <div><dt>Next port</dt><dd>${escapeHtml(vessel.destinationName)}</dd></div>
        <div><dt>Projected route</dt><dd>${
          vessel.route
            ? `${escapeHtml(formatNumber(vessel.route.distanceKm))} km · ${escapeHtml(vessel.route.destinationPort === vessel.navigation.destinationPort ? vessel.destinationName : view.portFor(vessel.route.destinationPort))}${vessel.route.canals?.length ? ` · via ${escapeHtml(vessel.route.canals.map((canal) => canal.name).join(', '))}` : ''}`
            : 'Not supplied'
        }</dd></div>
      </dl>
    </section>
  `;
}

export function renderShipPanel(container, view, snapshot, connection) {
  const scroll = container.scrollTop;
  if (!view) {
    container.innerHTML = `
      <a class="back-link" href="#/">← Fleet map</a>
      <div class="empty-state">
        <div class="eyebrow">Vessel not found</div>
        <h1>This ship is not in the current feed.</h1>
        <p class="body-copy">It may no longer be reported, or the link may name a vessel outside the simulated fleet.</p>
      </div>
    `;
    container.scrollTop = scroll;
    return;
  }
  container.innerHTML = `
    <a class="back-link" href="#/">← Fleet map</a>
    ${shipHeader(view, connection)}
    ${positionSection(view, snapshot, connection)}
    ${renderCanalAccess(view.vessel)}
    ${renderCargoSection(view.cargo, snapshot.simTimeMs)}
    <p class="panel-note">Positions, cargo records and prices are simulated. This page is a demonstration interface, not a navigation or trading system.</p>
  `;
  container.scrollTop = scroll;
}

export function renderShipLoading(container) {
  container.innerHTML = `
    <a class="back-link" href="#/">← Fleet map</a>
    <div class="empty-state">
      <div class="eyebrow">Waiting for feed</div>
      <h1>Loading vessel…</h1>
      <p class="body-copy">The ship page will appear with the first complete fleet snapshot.</p>
    </div>
  `;
}
