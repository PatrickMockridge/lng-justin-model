export function createShipMarkerElement(ship, onSelectShip) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'ship-marker';
  element.dataset.shipId = ship.id;
  element.innerHTML =
    '<span class="ship-glyph" aria-hidden="true"><span class="ship-arrow"></span></span><span class="ship-open-mark" aria-hidden="true"></span>';
  element.addEventListener('click', (event) => {
    event.stopPropagation();
    onSelectShip(ship.id);
  });
  return element;
}

export function updateShipMarkerElement(element, ship, selected) {
  element.classList.toggle('is-selected', selected);
  element.dataset.status = ship.navigationStatus;
  element.dataset.cargo = ship.cargoStatus;
  element.dataset.lon = ship.coordinates[0];
  element.dataset.lat = ship.coordinates[1];
  element.setAttribute(
    'aria-label',
    `${ship.name}, ${ship.navigationStatusLabel}, ${ship.cargoStatusLabel} cargo${selected ? ', selected' : ''}`,
  );
  element.title = `${ship.name} · ${ship.navigationStatusLabel} · ${ship.cargoStatusLabel}`;
  element.querySelector('.ship-arrow').style.transform = `rotate(${ship.headingDeg}deg)`;
}

export function createPortMarkerElement() {
  const element = document.createElement('div');
  element.className = 'port-marker';
  element.innerHTML =
    '<span class="port-dot" aria-hidden="true"></span><span class="port-label"></span>';
  return element;
}

export function updatePortMarkerElement(element, port) {
  element.querySelector('.port-label').textContent = port.name;
}
