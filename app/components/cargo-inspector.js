import {
  escapeHtml,
  formatCoordinates,
  formatDuration,
  formatNumber,
} from './format.js';
import {
  cargoBadge,
  renderCargoCommercial,
} from './cargo-commercial.js';
import { renderCargoDeskSections } from './cargo-desk.js';
import { morphHtml } from './morph.js';

function voyageContext(view, snapshot) {
  const vessel = view.vessel;
  const route = vessel.route;
  const canals = route?.canals?.length
    ? `Via ${route.canals.map((canal) => canal.name).join(', ')}`
    : 'No canal on the planned route';
  return `
    <span>Next port: ${escapeHtml(vessel.destinationName)}</span>
    <span>ETA: ${escapeHtml(formatDuration(vessel.navigation.etaMs - snapshot.simTimeMs))}</span>
    ${
      route
        ? `<span>Projected route: ${escapeHtml(formatNumber(route.distanceKm))} km</span><span>${escapeHtml(canals)}</span>`
        : '<span>Projected route: not supplied</span>'
    }
    <span>Position: ${escapeHtml(formatCoordinates(vessel.position.coordinates))}</span>
  `;
}

export function renderCargoInspector(container, view, snapshot, connection, extras = {}) {
  if (!view) {
    morphHtml(
      container,
      '<div class="empty-cargo" data-key="inspector-empty"><p>This cargo is no longer in the accepted snapshot.</p></div>',
    );
    return;
  }
  const cargo = view.cargo;
  const vessel = view.vessel;
  const cargoId = cargo.details?.id ?? vessel.cargoId ?? null;
  morphHtml(
    container,
    `
      <div data-key="inspector-${escapeHtml(cargoId ?? vessel.id)}" data-testid="cargo-inspector">
        <h2>${escapeHtml(vessel.name)}</h2>
        <p class="ship-meta">IMO ${escapeHtml(vessel.imo)} · ${escapeHtml(vessel.flag)}</p>
        <a class="inspector-vessel-link" href="#/ships/${encodeURIComponent(vessel.id)}">Open vessel page →</a>

        <section class="inspector-section">
          <div class="section-heading">
            <h3>Cargo and terms</h3>
            ${cargoBadge(cargo)}
          </div>
          ${renderCargoCommercial(cargo)}
        </section>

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

        <section class="inspector-section" data-key="voyage-context" data-testid="voyage-context">
          <h3>Voyage context</h3>
          <div class="inspector-route">
            ${voyageContext(view, snapshot)}
          </div>
        </section>
      </div>
    `,
  );
}
