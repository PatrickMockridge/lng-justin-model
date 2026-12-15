import {
  escapeHtml,
  formatCoordinates,
  formatDuration,
  formatNumber,
  formatUtcTime,
} from '../components/format.js';
import {
  cargoBadge,
  renderCargoCommercial,
} from '../components/cargo-commercial.js';
import { renderCargoDeskSections } from '../components/cargo-desk.js';
import { morphHtml } from '../components/morph.js';

function statusBadge(status, label) {
  return `<span class="status-pill" data-status="${escapeHtml(status)}"><span class="status-glyph" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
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
    <section class="ship-section canal-section" data-key="canal-access" data-testid="canal-access">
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
              <article class="canal-card" data-key="canal-${escapeHtml(canal.canalId)}" data-canal-id="${escapeHtml(canal.canalId)}" data-eligible="${eligible}">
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

function renderCargoSection(cargo) {
  return `
    <section class="ship-section cargo-section" data-key="cargo-section" data-testid="cargo-section" data-cargo-kind="${escapeHtml(cargo.kind)}">
      <div class="section-heading">
        <h2>Cargo</h2>
        ${cargoBadge(cargo)}
      </div>
      ${renderCargoCommercial(cargo)}
    </section>
  `;
}

function shipHeader(view, connection) {
  const vessel = view.vessel;
  const live = connection?.status === 'live';
  return `
    <header class="ship-header" data-key="ship-header">
      <div class="eyebrow">Simulated vessel · IMO ${escapeHtml(vessel.imo)}</div>
      <h1>${escapeHtml(vessel.name)}</h1>
      <p class="ship-meta">${escapeHtml(vessel.flag)} · ${escapeHtml(vessel.vesselClass)} · ${escapeHtml(formatNumber(vessel.capacityM3))} m³</p>
      ${dimensionsLine(vessel)}
      <div class="hero-status">
        ${statusBadge(vessel.navigation.status, vessel.navigationStatusLabel)}
        <span class="hero-destination">${vessel.navigation.status === 'underway' ? 'to' : 'next'} <strong>${escapeHtml(vessel.destinationName)}</strong></span>
        ${live ? '' : '<span class="last-known">Last known</span>'}
      </div>
    </header>
  `;
}

function positionSection(view, snapshot, connection) {
  const vessel = view.vessel;
  const live = connection?.status === 'live';
  return `
    <section class="ship-section" data-key="position-section">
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

export function renderShipPanel(container, view, snapshot, connection, extras = {}) {
  if (!view) {
    morphHtml(container, `
      <div data-key="ship-not-found">
        <a class="back-link" href="#/">← Fleet map</a>
        <div class="empty-state">
          <div class="eyebrow">Vessel not found</div>
          <h1>This ship is not in the current feed.</h1>
          <p class="body-copy">It may no longer be reported, or the link may name a vessel outside the simulated fleet.</p>
        </div>
      </div>
    `);
    return;
  }
  const cargoId = view.vessel.cargoId ?? null;
  morphHtml(container, `
    <div data-key="ship-${escapeHtml(view.vessel.id)}">
      <a class="back-link" href="#/">← Fleet map</a>
      ${shipHeader(view, connection)}
      ${renderCargoSection(view.cargo)}
      ${
        cargoId
          ? renderCargoDeskSections(snapshot, connection, cargoId, {
              valuation: extras.valuation ?? { status: 'idle' },
              assumptions: extras.assumptions ?? {},
              assumptionInputs: extras.assumptionInputs ?? {},
              localInstructions: extras.localInstructions ?? [],
            })
          : ''
      }
      ${positionSection(view, snapshot, connection)}
      ${renderCanalAccess(view.vessel)}
      <p class="panel-note">Positions, cargo records and prices are simulated. This page is a demonstration interface, not a navigation or execution system.</p>
    </div>
  `);
}

export function renderShipLoading(container) {
  morphHtml(container, `
    <div data-key="ship-loading">
      <a class="back-link" href="#/">← Fleet map</a>
      <div class="empty-state">
        <div class="eyebrow">Waiting for feed</div>
        <h1>Loading vessel…</h1>
        <p class="body-copy">The ship page will appear with the first complete fleet snapshot.</p>
      </div>
    </div>
  `);
}
