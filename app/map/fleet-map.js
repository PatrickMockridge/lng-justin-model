import { alternativesFeature, boundsOf, lineFeature } from './geometry.js';

const EMPTY = { type: 'FeatureCollection', features: [] };

export async function createFleetMap(container, { onSelectShip }) {
  const [land, canals] = await Promise.all([
    fetch(new URL('../data/land.geojson', import.meta.url)).then((response) => response.json()),
    fetch(new URL('../data/canals.json', import.meta.url)).then((response) => response.json()),
  ]);
  const canalFeatures = {
    type: 'FeatureCollection',
    features: Object.values(canals.canals).map((canal) => ({
      type: 'Feature',
      properties: { canalId: canal.id, name: canal.name },
      geometry: { type: 'LineString', coordinates: canal.centerline },
    })),
  };
  const map = new maplibregl.Map({
    container,
    style: {
      version: 8,
      sources: {
        land: { type: 'geojson', data: land },
        canals: { type: 'geojson', data: canalFeatures },
      },
      layers: [
        { id: 'ocean', type: 'background', paint: { 'background-color': '#071b25' } },
        {
          id: 'land',
          type: 'fill',
          source: 'land',
          paint: { 'fill-color': '#17333c', 'fill-opacity': 1 },
        },
        {
          id: 'land-edge',
          type: 'line',
          source: 'land',
          paint: { 'line-color': '#25505b', 'line-width': 0.7 },
        },
        {
          id: 'canal-bank',
          type: 'line',
          source: 'canals',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#386c78', 'line-width': 9, 'line-opacity': 0.95 },
        },
        {
          id: 'canal-water',
          type: 'line',
          source: 'canals',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#071b25', 'line-width': 5.5 },
        },
      ],
    },
    center: [18, 22],
    zoom: 1.12,
    minZoom: 0.8,
    maxZoom: 9,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(
    new maplibregl.AttributionControl({
      compact: true,
      customAttribution: 'Simulated fleet. Land: Natural Earth.',
    }),
    'bottom-right',
  );

  await new Promise((resolve) => {
    if (map.loaded()) resolve();
    else map.once('load', resolve);
  });

  for (const id of ['track', 'route', 'alternatives', 'canal-route']) {
    map.addSource(id, { type: 'geojson', data: EMPTY, tolerance: 0 });
  }
  map.addLayer({
    id: 'track-line',
    type: 'line',
    source: 'track',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#6edbd0', 'line-width': 2, 'line-opacity': 0.55 },
  });
  map.addLayer({
    id: 'route-line',
    type: 'line',
    source: 'route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#8ad7ff',
      'line-width': 2.2,
      'line-opacity': 0.9,
      'line-dasharray': [1.6, 1.4],
    },
  });
  map.addLayer({
    id: 'canal-route-line',
    type: 'line',
    source: 'canal-route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#f2c46c', 'line-width': 3.2, 'line-opacity': 0.95 },
  });
  map.addLayer({
    id: 'alternative-lines',
    type: 'line',
    source: 'alternatives',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#f1c36b',
      'line-width': 1.6,
      'line-opacity': 0.82,
      'line-dasharray': [0.8, 1.6],
    },
  });

  for (const canal of Object.values(canals.canals)) {
    const midpoint = canal.centerline[Math.floor(canal.centerline.length / 2)];
    const element = document.createElement('div');
    element.className = 'canal-label';
    element.textContent = canal.name;
    new maplibregl.Marker({ element, anchor: 'left' }).setLngLat(midpoint).addTo(map);
  }

  const shipMarkers = new Map();
  const portMarkers = new Map();
  let fittedShipId = null;

  function getShipMarker(ship) {
    let entry = shipMarkers.get(ship.id);
    if (entry) return entry;
    const root = document.createElement('div');
    root.className = 'ship-marker-root';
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
    root.appendChild(element);
    const marker = new maplibregl.Marker({ element: root, anchor: 'center' })
      .setLngLat(ship.coordinates)
      .addTo(map);
    entry = { marker, root, element };
    shipMarkers.set(ship.id, entry);
    return entry;
  }

  function updateShipMarkers(ships, selectedShipId) {
    const seen = new Set();
    for (const ship of ships) {
      seen.add(ship.id);
      const { marker, root, element } = getShipMarker(ship);
      marker.setLngLat(ship.coordinates);
      const selected = ship.id === selectedShipId;
      root.classList.toggle('is-selected-marker', selected);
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
    for (const [id, entry] of shipMarkers) {
      if (!seen.has(id)) {
        entry.marker.remove();
        shipMarkers.delete(id);
      }
    }
  }

  function updatePortMarkers(ports) {
    const seen = new Set();
    for (const port of ports) {
      seen.add(port.id);
      let marker = portMarkers.get(port.id);
      if (!marker) {
        const element = document.createElement('div');
        element.className = 'port-marker';
        element.innerHTML = '<span class="port-dot" aria-hidden="true"></span><span class="port-label"></span>';
        marker = new maplibregl.Marker({ element, anchor: 'left' })
          .setLngLat(port.coordinates)
          .addTo(map);
        portMarkers.set(port.id, marker);
      }
      marker.getElement().querySelector('.port-label').textContent = port.name;
      marker.setLngLat(port.coordinates);
    }
    for (const [id, marker] of portMarkers) {
      if (!seen.has(id)) {
        marker.remove();
        portMarkers.delete(id);
      }
    }
  }

  function clearRoutes() {
    for (const id of ['track', 'route', 'alternatives', 'canal-route']) {
      map.getSource(id).setData(EMPTY);
    }
    updatePortMarkers([]);
  }

  function updateRoutes(snapshot, selectedShipId, live) {
    if (!snapshot || !selectedShipId) {
      clearRoutes();
      return;
    }
    const vessel = snapshot.vessels.find((candidate) => candidate.id === selectedShipId);
    if (!vessel) {
      clearRoutes();
      return;
    }
    map.getSource('track').setData({
      type: 'FeatureCollection',
      features: lineFeature(vessel.track),
    });
    map.getSource('route').setData({
      type: 'FeatureCollection',
      features: lineFeature(vessel.route?.coordinates),
    });
    const cargo = vessel.cargoId ? snapshot.cargos[vessel.cargoId] : null;
    const alternatives =
      live && cargo?.status === 'available' && cargo.optionality?.open
        ? cargo.optionality.alternatives
        : [];
    map.getSource('alternatives').setData({
      type: 'FeatureCollection',
      features: alternativesFeature(alternatives),
    });
    map.getSource('canal-route').setData({
      type: 'FeatureCollection',
      features: (vessel.route?.canalSegments ?? []).flatMap((segment) =>
        lineFeature(segment.coordinates),
      ),
    });

    const portIds = new Set([vessel.navigation.destinationPort]);
    if (cargo?.loadPort) portIds.add(cargo.loadPort);
    for (const alternative of alternatives) portIds.add(alternative.portId);
    const ports = [...portIds]
      .map((id) => snapshot.ports[id])
      .filter(Boolean);
    updatePortMarkers(ports);
  }

  function fitShip(snapshot, shipId, live) {
    if (!snapshot || !shipId) return;
    const vessel = snapshot.vessels.find((candidate) => candidate.id === shipId);
    if (!vessel) return;
    const lines = [vessel.track ?? [], vessel.route?.coordinates ?? []];
    const cargo = vessel.cargoId ? snapshot.cargos[vessel.cargoId] : null;
    if (live && cargo?.status === 'available' && cargo.optionality?.open) {
      for (const alternative of cargo.optionality.alternatives) {
        lines.push(alternative.coordinates);
      }
    }
    lines.push([vessel.position.coordinates]);
    const [minLon, minLat, maxLon, maxLat] = boundsOf(
      lines,
      vessel.position.coordinates[0],
    );
    if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) return;
    map.fitBounds(
      [
        [minLon, minLat],
        [maxLon, maxLat],
      ],
      { padding: 64, maxZoom: 5.2, duration: 0 },
    );
  }

  const observer = new ResizeObserver(() => map.resize());
  observer.observe(container);

  return {
    update(snapshot, ships, selectedShipId, { fit = false, live = false } = {}) {
      updateShipMarkers(ships, selectedShipId);
      updateRoutes(snapshot, selectedShipId, live);
      if (fit && selectedShipId && fittedShipId !== selectedShipId) {
        fitShip(snapshot, selectedShipId, live);
        fittedShipId = selectedShipId;
      }
      if (!selectedShipId) fittedShipId = null;
    },
    showFleetView() {
      fittedShipId = null;
      clearRoutes();
      map.easeTo({ center: [18, 22], zoom: 1.12, duration: 350 });
    },
    resize() {
      map.resize();
    },
  };
}
