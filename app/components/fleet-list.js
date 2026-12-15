import { escapeHtml } from './format.js';

export function createFleetList(container, { onSelect }) {
  const rows = new Map();

  function createRow(ship) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'ship-row';
    row.dataset.shipId = ship.id;
    row.addEventListener('click', () => onSelect(ship.id));
    return row;
  }

  function update(ships) {
    const seen = new Set();
    ships.forEach((ship, index) => {
      seen.add(ship.id);
      let row = rows.get(ship.id);
      if (!row) {
        row = createRow(ship);
        rows.set(ship.id, row);
      }
      row.dataset.status = ship.navigationStatus;
      row.dataset.cargo = ship.cargoStatus;
      row.innerHTML = `
        <span class="row-symbol" aria-hidden="true"></span>
        <span class="row-copy">
          <span class="row-name">${escapeHtml(ship.name)}</span>
          <span class="row-meta">${escapeHtml(ship.navigationStatusLabel)} · ${ship.navigationStatus === 'underway' ? 'to' : 'next'} ${escapeHtml(ship.destinationName)} · IMO ${escapeHtml(ship.imo)}</span>
        </span>
        <span class="cargo-tag" data-cargo="${escapeHtml(ship.cargoStatus)}">${escapeHtml(ship.cargoStatusLabel)}</span>
      `;
      row.setAttribute(
        'aria-label',
        `${ship.name}, ${ship.navigationStatusLabel} ${ship.navigationStatus === 'underway' ? 'to' : 'next'} ${ship.destinationName}, ${ship.cargoStatusLabel} cargo`,
      );
      if (container.children[index] !== row) {
        container.insertBefore(row, container.children[index] ?? null);
      }
    });
    for (const [id, row] of rows) {
      if (!seen.has(id)) {
        row.remove();
        rows.delete(id);
      }
    }
  }

  return { update };
}
