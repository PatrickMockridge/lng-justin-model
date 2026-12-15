import {
  escapeHtml,
  formatDuration,
  formatMoneyCompact,
  formatUtcTime,
} from './format.js';
import { diversionViewsForCargo } from '../model/commercial-view.js';

function requestEffectText(request) {
  switch (request.state) {
    case 'requested':
      return 'The request is recorded. Submission alone has not changed the route or destination.';
    case 'awaiting_acceptance':
      return 'Awaiting operational acceptance. The ship has not changed course.';
    case 'effective':
      return 'Operational acceptance was given. The physical engine changes course on this snapshot.';
    case 'refused':
      return 'Operational acceptance was refused. Ship, route and destination are unchanged.';
    default:
      return '';
  }
}

function renderRequest(request) {
  const charge =
    request.chargeUsd != null
      ? `${escapeHtml(formatMoneyCompact(request.chargeUsd))} ${request.chargeApplied ? 'charge committed' : 'charge not applied'}`
      : '<span class="withheld">Charge withheld</span>';
  const when =
    request.state === 'effective'
      ? `Effective at simulation time ${escapeHtml(formatUtcTime(request.effectiveAtMs))}`
      : request.state === 'refused'
        ? `Refused at simulation time ${escapeHtml(formatUtcTime(request.refusedAtMs))}`
        : request.state === 'awaiting_acceptance'
          ? `Acceptance due in ${escapeHtml(formatDuration(request.remainingMs))} · simulation ${escapeHtml(formatUtcTime(request.acceptanceDueAtMs))}`
          : `Requested at simulation time ${escapeHtml(formatUtcTime(request.requestedAtMs))}`;
  return `
    <article class="diversion-request" data-key="diversion-request-${escapeHtml(request.id)}" data-testid="diversion-request" data-request-id="${escapeHtml(request.id)}" data-state="${escapeHtml(request.state)}">
      <header class="diversion-request-head">
        <strong>${escapeHtml(request.stateLabel)} · ${escapeHtml(request.destinationPortName)}</strong>
        <span class="request-state" data-state="${escapeHtml(request.state)}">${escapeHtml(request.stateLabel)}</span>
      </header>
      <p class="diversion-request-when">${when}</p>
      <p class="diversion-request-effect">${escapeHtml(requestEffectText(request))}</p>
      ${request.reason ? `<p class="diversion-request-reason" data-testid="diversion-refusal-reason">${escapeHtml(request.reason)}</p>` : ''}
      <p class="diversion-request-charge">${charge}</p>
    </article>
  `;
}

export function renderDiversionRights(snapshot, connection, cargoId) {
  const views = diversionViewsForCargo(snapshot, connection, cargoId);
  if (!views.length) {
    return `
      <section class="commercial-section diversion-section" data-testid="diversion-section" data-key="diversion-section">
        <div class="section-heading">
          <h3>Diversion rights</h3>
          <span class="section-tag">Feed terms</span>
        </div>
        <p class="inline-note" data-testid="no-diversion-right">No diversion right is attached to this cargo.</p>
      </section>
    `;
  }
  return `
    <section class="commercial-section diversion-section" data-testid="diversion-section" data-key="diversion-section">
      <div class="section-heading">
        <h3>Diversion rights</h3>
        <span class="section-tag">Feed terms</span>
      </div>
      ${views
        .map(
          (view) => `
            <article class="diversion-right" data-key="diversion-${escapeHtml(view.id)}" data-diversion-id="${escapeHtml(view.diversionId)}" data-status="${escapeHtml(view.status)}">
              <header class="diversion-right-head">
                <div>
                  <strong>${escapeHtml(view.statusLabel)} diversion right</strong>
                  <span class="diversion-sub">Junction ${escapeHtml(view.junctionName)} · ${
                    view.status === 'closed'
                      ? `closed at simulation ${escapeHtml(formatUtcTime(view.closesAtMs))}`
                      : `closes in ${escapeHtml(formatDuration(view.remainingMs))} · simulation ${escapeHtml(formatUtcTime(view.closesAtMs))}`
                  }</span>
                </div>
                <span class="diversion-status" data-status="${escapeHtml(view.status)}">${escapeHtml(view.statusLabel)}</span>
              </header>
              <p class="diversion-charge">${
                view.chargeUsd != null
                  ? `Diversion charge ${escapeHtml(formatMoneyCompact(view.chargeUsd))} · ${escapeHtml(view.chargeBasis ?? '')}`
                  : `<span class="withheld">${escapeHtml(view.blockLabel ?? 'Charge withheld')}</span>`
              }</p>
              <ul class="destination-list">
                ${view.destinations
                  .map(
                    (destination) => `
                      <li class="destination-row" data-key="diversion-destination-${escapeHtml(destination.portId)}" data-testid="diversion-destination" data-port-id="${escapeHtml(destination.portId)}" data-actionable="${destination.actionable}">
                        <span class="destination-name">${escapeHtml(destination.portName)}${
                          destination.chargeUsd != null
                            ? `<small class="destination-canal">charge ${escapeHtml(formatMoneyCompact(destination.chargeUsd))}</small>`
                            : ''
                        }</span>
                        <span class="destination-action">
                          ${
                            destination.actionable
                              ? `<button type="button" class="action-button small" data-action="review-diversion" data-cargo-id="${escapeHtml(view.cargoId)}" data-diversion-id="${escapeHtml(view.diversionId)}" data-destination-port="${escapeHtml(destination.portId)}">Review diversion…</button>`
                              : `<span class="action-block" data-testid="diversion-action-block" data-block-code="${escapeHtml(destination.blockCode ?? '')}">${escapeHtml(destination.blockLabel ?? view.blockLabel ?? 'Unavailable')}</span>`
                          }
                        </span>
                      </li>
                    `,
                  )
                  .join('')}
              </ul>
              ${
                view.blockDetail && !view.destinations.some((destination) => destination.actionable)
                  ? `<p class="action-block" data-testid="diversion-block-detail">${escapeHtml(view.blockDetail)}</p>`
                  : ''
              }
              ${
                view.requests.length
                  ? `<div class="diversion-requests" data-testid="diversion-requests">
                      <h4>Requests</h4>
                      ${view.requests.map(renderRequest).join('')}
                    </div>`
                  : ''
              }
            </article>
          `,
        )
        .join('')}
    </section>
  `;
}
