import { alternativesFeature, boundsOf, lineFeature } from './geometry.js';
import { createFallbackMap } from './fallback-map.js';
import {
  createPortMarkerElement,
  createShipMarkerElement,
  updatePortMarkerElement,
  updateShipMarkerElement,
} from './markers.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const STYLE_TIMEOUT_MS = 8_000;
const DATA_ATTEMPTS = 3;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url, attempts) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`failed to load ${url}: HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!data || typeof data !== 'object') {
        throw new Error(`failed to parse ${url}`);
      }
      return data;
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) await delay(150 * (attempt + 1));
    }
  }
  throw lastError;
}

async function loadMapData() {
  const [land, canals] = await Promise.all([
    fetchJson(new URL('../data/land.geojson', import.meta.url), DATA_ATTEMPTS),
    fetchJson(new URL('../data/canals.json', import.meta.url), DATA_ATTEMPTS),
  ]);
  if (land.type !== 'FeatureCollection' || !Array.isArray(land.features)) {
    throw new Error('land geometry is not a FeatureCollection');
  }
  if (!canals.canals || typeof canals.canals !== 'object') {
    throw new Error('canal data is missing');
  }
  return { land, canals };
}

function canalFeatures(canals) {
  return {
    type: 'FeatureCollection',
    features: Object.values(canals?.canals ?? {}).map((canal) => ({
      type: 'Feature',
      properties: { canalId: canal.id, name: canal.name },
      geometry: { type: 'LineString', coordinates: canal.centerline },
    })),
  };
}

function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function waitForStyle(map) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      map.off('style.load', onStyleLoad);
      map.off('error', onError);
      map.off('webglcontextlost', onContextLost);
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    const onStyleLoad = () => finish();
    const onError = (event) => {
      const error = event?.error instanceof Error ? event.error : new Error('Map failed to load');
      finish(error);
    };
    const onContextLost = (event) => {
      event?.preventDefault?.();
      finish(new Error('WebGL context lost during map startup'));
    };
    const timer = setTimeout(() => finish(new Error('Map style did not load')), STYLE_TIMEOUT_MS);
    map.once('style.load', onStyleLoad);
    map.on('error', onError);
    map.on('webglcontextlost', onContextLost);
    if (map.isStyleLoaded()) finish();
  });
}

async function createMapLibreEngine(container, { onSelectShip, onFatal }) {
  const lib = globalThis.maplibregl;
  if (!lib || typeof lib.Map !== 'function') {
    throw new Error('MapLibre is not available');
  }
  if (!supportsWebGL()) {
    throw new Error('WebGL is not available');
  }
  if (typeof lib.setWorkerUrl === 'function') {
    lib.setWorkerUrl(new URL('../vendor/maplibre-gl-csp-worker.js', import.meta.url).href);
  }

  const style = {
    version: 8,
    sources: {
      land: { type: 'geojson', data: EMPTY },
      canals: { type: 'geojson', data: EMPTY },
      track: { type: 'geojson', data: EMPTY, tolerance: 0 },
      route: { type: 'geojson', data: EMPTY, tolerance: 0 },
      alternatives: { type: 'geojson', data: EMPTY, tolerance: 0 },
      'canal-route': { type: 'geojson', data: EMPTY, tolerance: 0 },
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
      {
        id: 'track-line',
        type: 'line',
        source: 'track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#6edbd0', 'line-width': 2, 'line-opacity': 0.55 },
      },
      {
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
      },
      {
        id: 'canal-route-line',
        type: 'line',
        source: 'canal-route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#f2c46c', 'line-width': 3.2, 'line-opacity': 0.95 },
      },
      {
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
      },
    ],
  };

  let map;
  try {
    map = new lib.Map({
      container,
      style,
      center: [18, 22],
      zoom: 1.12,
      minZoom: 0.8,
      maxZoom: 9,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }

  map.addControl(new lib.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(
    new lib.AttributionControl({
      compact: true,
      customAttribution: 'Simulated fleet. Land: Natural Earth.',
    }),
    'bottom-right',
  );

  let disposed = false;
  let contextLost = false;
  const onContextLost = (event) => {
    event?.preventDefault?.();
    if (disposed || contextLost) return;
    contextLost = true;
    onFatal?.(new Error('WebGL context lost'));
  };
  map.on('webglcontextlost', onContextLost);

  try {
    await waitForStyle(map);
  } catch (error) {
    disposed = true;
    try {
      map.remove();
    } catch {
      // The map never finished starting; removing it is best effort.
    }
    throw error;
  }
  if (disposed) throw new Error('Map was disposed during startup');

  const shipMarkers = new Map();
  const portMarkers = new Map();
  const canalMarkers = new Map();
  let fittedShipId = null;

  function getShipMarker(ship) {
    let entry = shipMarkers.get(ship.id);
    if (entry) return entry;
    const root = document.createElement('div');
    root.className = 'ship-marker-root';
    const element = createShipMarkerElement(ship, onSelectShip);
    root.appendChild(element);
    const marker = new lib.Marker({ element: root, anchor: 'center' })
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
      updateShipMarkerElement(element, ship, selected);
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
        const element = createPortMarkerElement();
        marker = new lib.Marker({ element, anchor: 'left' })
          .setLngLat(port.coordinates)
          .addTo(map);
        portMarkers.set(port.id, marker);
      }
      updatePortMarkerElement(marker.getElement(), port);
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
      map.getSource(id)?.setData(EMPTY);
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

  const observer =
    typeof ResizeObserver === 'function' ? new ResizeObserver(() => map.resize()) : null;
  observer?.observe(container);
  const onWindowResize = () => map.resize();
  if (!observer) window.addEventListener('resize', onWindowResize);

  return {
    setData({ land, canals }) {
      if (disposed) return;
      map.getSource('land')?.setData(land);
      map.getSource('canals')?.setData(canalFeatures(canals));
      for (const element of canalMarkers.values()) element.remove();
      canalMarkers.clear();
      for (const canal of Object.values(canals?.canals ?? {})) {
        const midpoint = canal.centerline[Math.floor(canal.centerline.length / 2)];
        const element = document.createElement('div');
        element.className = 'canal-label';
        element.textContent = canal.name;
        new lib.Marker({ element, anchor: 'left' }).setLngLat(midpoint).addTo(map);
        canalMarkers.set(canal.id, element);
      }
    },
    update(snapshot, ships, selectedShipId, { fit = false, live = false } = {}) {
      if (disposed) return;
      updateShipMarkers(ships, selectedShipId);
      updateRoutes(snapshot, selectedShipId, live);
      if (fit && selectedShipId && fittedShipId !== selectedShipId) {
        fitShip(snapshot, selectedShipId, live);
        fittedShipId = selectedShipId;
      }
      if (!selectedShipId) fittedShipId = null;
    },
    showFleetView() {
      if (disposed) return;
      fittedShipId = null;
      clearRoutes();
      map.easeTo({ center: [18, 22], zoom: 1.12, duration: 350 });
    },
    resize() {
      if (disposed) return;
      map.resize();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', onWindowResize);
      map.off('webglcontextlost', onContextLost);
      try {
        map.remove();
      } catch {
        // A lost context cannot be removed cleanly in every browser.
      }
    },
  };
}

export async function createFleetMap(container, { onSelectShip }) {
  let current = null;
  let engine = null;
  let latest = null;
  let loadedData = null;
  let disposed = false;

  function applyLatest(target) {
    if (!target || !latest) return;
    target.update(latest.snapshot, latest.ships, latest.selectedShipId, latest.options);
  }

  function switchToFallback() {
    if (disposed || engine === 'canvas') return;
    const previous = current;
    current = null;
    previous?.destroy?.();
    container.replaceChildren();
    const fallback = createFallbackMap(container, { onSelectShip, ...(loadedData ?? {}) });
    current = fallback;
    engine = 'canvas';
    container.dataset.mapEngine = 'canvas';
    applyLatest(fallback);
  }

  try {
    current = await createMapLibreEngine(container, {
      onSelectShip,
      onFatal: switchToFallback,
    });
    engine = 'maplibre';
    container.dataset.mapEngine = 'maplibre';
  } catch {
    switchToFallback();
  }

  loadMapData()
    .then((data) => {
      if (disposed) return;
      loadedData = data;
      current?.setData?.(data);
      container.dataset.mapData = 'ready';
    })
    .catch(() => {
      if (disposed) return;
      container.dataset.mapData = 'unavailable';
    });

  return {
    update(snapshot, ships, selectedShipId, options = {}) {
      latest = { snapshot, ships, selectedShipId, options };
      if (!current) return;
      try {
        current.update(snapshot, ships, selectedShipId, options);
      } catch (error) {
        if (engine === 'maplibre') switchToFallback();
        else throw error;
      }
    },
    showFleetView() {
      current?.showFleetView();
    },
    resize() {
      current?.resize();
    },
    destroy() {
      disposed = true;
      current?.destroy?.();
      current = null;
    },
  };
}
