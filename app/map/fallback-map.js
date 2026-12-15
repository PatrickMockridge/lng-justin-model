import { alternativesFeature, boundsOf, lineFeature } from './geometry.js';
import {
  createPortMarkerElement,
  createShipMarkerElement,
  updatePortMarkerElement,
  updateShipMarkerElement,
} from './markers.js';

const OCEAN = '#071b25';
const LAND = '#17333c';
const LAND_EDGE = '#25505b';
const CANAL_BANK = '#386c78';
const CANAL_WATER = '#071b25';
const INITIAL_CENTER = [18, 22];
const INITIAL_ZOOM = 1.12;
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 9;
const MAX_FIT_ZOOM = 5.2;
const MAX_LAT = 85.05112878;
const TILE_SIZE = 256;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normaliseLon(lon) {
  let result = lon;
  while (result > 180) result -= 360;
  while (result < -180) result += 360;
  return result;
}

function latToWorldY(lat) {
  const clamped = clamp(lat, -MAX_LAT, MAX_LAT);
  const sin = Math.sin((clamped * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

function worldYToLat(y) {
  const n = Math.PI * (1 - 2 * y);
  return (Math.atan(Math.sinh(n)) * 180) / Math.PI;
}

function unwrapRing(ring) {
  if (!Array.isArray(ring) || ring.length === 0) return [];
  const result = [[ring[0][0], ring[0][1]]];
  let previousLon = ring[0][0];
  for (let i = 1; i < ring.length; i += 1) {
    let lon = ring[i][0];
    while (lon - previousLon > 180) lon -= 360;
    while (lon - previousLon < -180) lon += 360;
    result.push([lon, ring[i][1]]);
    previousLon = lon;
  }
  return result;
}

function prepareLand(land) {
  const polygons = [];
  if (!land || land.type !== 'FeatureCollection' || !Array.isArray(land.features)) {
    return polygons;
  }
  for (const feature of land.features) {
    const geometry = feature?.geometry;
    if (!geometry) continue;
    const shapes =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : [];
    for (const shape of shapes) {
      const rings = shape.map(unwrapRing).filter((ring) => ring.length >= 3);
      if (rings.length) polygons.push(rings);
    }
  }
  return polygons;
}

function copiesFor(minX, maxX, scale, width) {
  const first = Math.ceil(-maxX / scale);
  const last = Math.floor((width - minX) / scale);
  if (!Number.isFinite(first) || !Number.isFinite(last) || first > last) return [0, 0];
  return [first, last];
}

function projectLine(line, projector, width) {
  let minX = Infinity;
  let maxX = -Infinity;
  const points = line.map(([lon, lat]) => {
    const x = projector.x(lon);
    const y = projector.y(lat);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    return [x, y];
  });
  return { points, minX, maxX, copies: copiesFor(minX, maxX, projector.scale, width) };
}

export function createFallbackMap(container, { onSelectShip, land = null, canals = null }) {
  const abort = new AbortController();
  const root = document.createElement('div');
  root.className = 'fallback-map-root';
  root.dataset.mapEngine = 'canvas';

  const canvas = document.createElement('canvas');
  canvas.className = 'fallback-map-canvas';
  canvas.setAttribute('aria-label', 'World map of simulated LNG carriers');
  root.appendChild(canvas);

  const overlay = document.createElement('div');
  overlay.className = 'fallback-map-overlay';
  root.appendChild(overlay);

  const controls = document.createElement('div');
  controls.className = 'fallback-map-controls';
  controls.innerHTML =
    '<button type="button" data-action="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>' +
    '<button type="button" data-action="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>';
  root.appendChild(controls);

  container.replaceChildren(root);

  const context = canvas.getContext('2d');
  const landCanvas = document.createElement('canvas');
  const landContext = landCanvas.getContext('2d');
  let landCacheKey = null;
  let preparedLand = [];
  let canalList = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  const view = { center: [...INITIAL_CENTER], zoom: INITIAL_ZOOM };

  let ships = [];
  let selectedShipId = null;
  let live = false;
  let fittedShipId = null;
  let routeState = null;

  const shipMarkers = new Map();
  const portMarkers = new Map();
  const canalLabels = new Map();

  function measure() {
    const rect = container.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.round(rect.width));
    const nextHeight = Math.max(1, Math.round(rect.height));
    const nextDpr = Math.max(1, window.devicePixelRatio || 1);
    if (nextWidth !== width || nextHeight !== height || nextDpr !== dpr) {
      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      landCacheKey = null;
    }
  }

  function projector() {
    const scale = TILE_SIZE * 2 ** view.zoom;
    const centerX = ((view.center[0] + 180) / 360) * scale;
    const centerY = latToWorldY(view.center[1]) * scale;
    return {
      scale,
      x(lon) {
        return ((lon + 180) / 360) * scale - centerX + width / 2;
      },
      y(lat) {
        return latToWorldY(lat) * scale - centerY + height / 2;
      },
    };
  }

  function drawLand(project) {
    const key = `${width}x${height}@${dpr}:${view.center[0].toFixed(6)},${view.center[1].toFixed(6)}:${view.zoom.toFixed(6)}`;
    if (landCacheKey === key) return;
    landCacheKey = key;
    landCanvas.width = Math.round(width * dpr);
    landCanvas.height = Math.round(height * dpr);
    landContext.setTransform(dpr, 0, 0, dpr, 0, 0);
    landContext.fillStyle = LAND;
    landContext.strokeStyle = LAND_EDGE;
    landContext.lineWidth = 0.7;
    landContext.lineJoin = 'round';
    for (const polygon of preparedLand) {
      const projectedRings = polygon.map((ring) =>
        ring.map(([lon, lat]) => [project.x(lon), project.y(lat)]),
      );
      let minX = Infinity;
      let maxX = -Infinity;
      for (const ring of projectedRings) {
        for (const [x] of ring) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      if (!Number.isFinite(minX)) continue;
      const [first, last] = copiesFor(minX, maxX, project.scale, width);
      for (let copy = first; copy <= last; copy += 1) {
        const offset = copy * project.scale;
        landContext.beginPath();
        for (const ring of projectedRings) {
          ring.forEach(([x, y], index) => {
            if (index === 0) landContext.moveTo(x + offset, y);
            else landContext.lineTo(x + offset, y);
          });
          landContext.closePath();
        }
        landContext.fill('evenodd');
        landContext.stroke();
      }
    }
  }

  function strokeLines(lines, project, { color, width: lineWidth, dash = null }) {
    const ctx = context;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash ?? []);
    for (const line of lines) {
      if (!line || line.length < 2) continue;
      const projected = projectLine(line, project, width);
      for (let copy = projected.copies[0]; copy <= projected.copies[1]; copy += 1) {
        const offset = copy * project.scale;
        ctx.beginPath();
        projected.points.forEach(([x, y], index) => {
          if (index === 0) ctx.moveTo(x + offset, y);
          else ctx.lineTo(x + offset, y);
        });
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function placeMarker(element, lngLat, project, anchorX = 0.5) {
    const x = project.x(lngLat[0]);
    const y = project.y(lngLat[1]);
    element.style.transform =
      anchorX === 0.5
        ? `translate(${x}px, ${y}px) translate(-50%, -50%)`
        : `translate(${x}px, ${y}px) translate(0, -50%)`;
  }

  function updateCanalLabels(project) {
    for (const [id, canal] of canalList.entries()) {
      let element = canalLabels.get(id);
      if (!element) {
        element = document.createElement('div');
        element.className = 'fallback-marker canal-label';
        element.textContent = canal.name;
        overlay.appendChild(element);
        canalLabels.set(id, element);
      }
      const midpoint = canal.centerline[Math.floor(canal.centerline.length / 2)];
      placeMarker(element, midpoint, project, 0);
    }
  }

  function updateShipMarkers(project) {
    const seen = new Set();
    for (const ship of ships) {
      seen.add(ship.id);
      let entry = shipMarkers.get(ship.id);
      if (!entry) {
        const rootElement = document.createElement('div');
        rootElement.className = 'fallback-marker ship-marker-root';
        const button = createShipMarkerElement(ship, onSelectShip);
        rootElement.appendChild(button);
        overlay.appendChild(rootElement);
        entry = { root: rootElement, element: button };
        shipMarkers.set(ship.id, entry);
      }
      const selected = ship.id === selectedShipId;
      entry.root.classList.toggle('is-selected-marker', selected);
      updateShipMarkerElement(entry.element, ship, selected);
      placeMarker(entry.root, ship.coordinates, project);
    }
    for (const [id, entry] of shipMarkers) {
      if (!seen.has(id)) {
        entry.root.remove();
        shipMarkers.delete(id);
      }
    }
  }

  function updatePortMarkers(project) {
    const ports = routeState?.ports ?? [];
    const seen = new Set();
    for (const port of ports) {
      seen.add(port.id);
      let entry = portMarkers.get(port.id);
      if (!entry) {
        const rootElement = document.createElement('div');
        rootElement.className = 'fallback-marker';
        const element = createPortMarkerElement();
        rootElement.appendChild(element);
        overlay.appendChild(rootElement);
        entry = { root: rootElement, element };
        portMarkers.set(port.id, entry);
      }
      updatePortMarkerElement(entry.element, port);
      placeMarker(entry.root, port.coordinates, project, 0);
    }
    for (const [id, entry] of portMarkers) {
      if (!seen.has(id)) {
        entry.root.remove();
        portMarkers.delete(id);
      }
    }
  }

  function render() {
    if (!context) return;
    measure();
    const project = projector();
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.fillStyle = OCEAN;
    context.fillRect(0, 0, width, height);
    drawLand(project);
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(landCanvas, 0, 0);
    context.restore();

    const canalLines = canalList.map((canal) => canal.centerline);
    strokeLines(canalLines, project, { color: CANAL_BANK, width: 9 });
    strokeLines(canalLines, project, { color: CANAL_WATER, width: 5.5 });

    if (routeState) {
      strokeLines(routeState.track, project, { color: '#6edbd0', width: 2 });
      strokeLines(routeState.alternatives, project, {
        color: '#f1c36b',
        width: 1.6,
        dash: [0.8, 1.6],
      });
      strokeLines(routeState.route, project, {
        color: '#8ad7ff',
        width: 2.2,
        dash: [1.6, 1.4],
      });
      strokeLines(routeState.canalRoute, project, { color: '#f2c46c', width: 3.2 });
    }

    updateCanalLabels(project);
    updatePortMarkers(project);
    updateShipMarkers(project);
  }

  function clearRouteState() {
    routeState = null;
  }

  function updateRouteState(snapshot, shipId) {
    if (!snapshot || !shipId) {
      clearRouteState();
      return;
    }
    const vessel = snapshot.vessels.find((candidate) => candidate.id === shipId);
    if (!vessel) {
      clearRouteState();
      return;
    }
    const cargo = vessel.cargoId ? snapshot.cargos[vessel.cargoId] : null;
    const alternatives =
      live && cargo?.status === 'available' && cargo.optionality?.open
        ? cargo.optionality.alternatives
        : [];
    const portIds = new Set([vessel.navigation.destinationPort]);
    if (cargo?.loadPort) portIds.add(cargo.loadPort);
    for (const alternative of alternatives) portIds.add(alternative.portId);
    const ports = [...portIds].map((id) => snapshot.ports[id]).filter(Boolean);
    routeState = {
      track: lineFeature(vessel.track).map((feature) => feature.geometry.coordinates),
      route: lineFeature(vessel.route?.coordinates).map((feature) => feature.geometry.coordinates),
      alternatives: alternativesFeature(alternatives).map((feature) => feature.geometry.coordinates),
      canalRoute: (vessel.route?.canalSegments ?? []).flatMap((segment) =>
        lineFeature(segment.coordinates).map((feature) => feature.geometry.coordinates),
      ),
      ports,
    };
  }

  function fitShip(snapshot, shipId) {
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
    const [minLon, minLat, maxLon, maxLat] = boundsOf(lines, vessel.position.coordinates[0]);
    if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) return;
    measure();
    const pad = 64;
    const lonSpan = Math.max(1e-6, maxLon - minLon);
    const topY = latToWorldY(maxLat);
    const bottomY = latToWorldY(minLat);
    const ySpan = Math.max(1e-9, bottomY - topY);
    const zoomLon = Math.log2(Math.max(1, width - pad * 2) / ((lonSpan / 360) * TILE_SIZE));
    const zoomLat = Math.log2(
      Math.max(1, height - pad * 2) / (ySpan * TILE_SIZE),
    );
    view.zoom = clamp(Math.min(zoomLon, zoomLat), MIN_ZOOM, MAX_FIT_ZOOM);
    view.center = [
      normaliseLon((minLon + maxLon) / 2),
      worldYToLat((topY + bottomY) / 2),
    ];
    landCacheKey = null;
  }

  function setData({ land: nextLand, canals: nextCanals }) {
    if (nextLand && nextLand !== land) preparedLand = prepareLand(nextLand);
    if (nextCanals && nextCanals !== canals) {
      canalList = Object.values(nextCanals.canals ?? {}).map((canal) => ({
        id: canal.id,
        name: canal.name,
        centerline: canal.centerline,
      }));
      for (const [id, element] of canalLabels) {
        if (!canalList.some((canal) => canal.id === id)) {
          element.remove();
          canalLabels.delete(id);
        }
      }
    }
    landCacheKey = null;
    render();
  }

  function zoomAround(nextZoom) {
    view.zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    landCacheKey = null;
    render();
  }

  const pointerState = { id: null, x: 0, y: 0 };

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      pointerState.id = event.pointerId;
      pointerState.x = event.clientX;
      pointerState.y = event.clientY;
      canvas.setPointerCapture?.(event.pointerId);
    },
    { signal: abort.signal },
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (pointerState.id !== event.pointerId) return;
      const dx = event.clientX - pointerState.x;
      const dy = event.clientY - pointerState.y;
      pointerState.x = event.clientX;
      pointerState.y = event.clientY;
      if (dx === 0 && dy === 0) return;
      const scale = TILE_SIZE * 2 ** view.zoom;
      const centerX = ((view.center[0] + 180) / 360) * scale - dx;
      const centerY = latToWorldY(view.center[1]) * scale - dy;
      view.center = [
        normaliseLon((centerX / scale) * 360 - 180),
        worldYToLat(clamp(centerY / scale, 0, 1)),
      ];
      landCacheKey = null;
      render();
    },
    { signal: abort.signal },
  );
  const endPointer = (event) => {
    if (pointerState.id !== event.pointerId) return;
    pointerState.id = null;
    canvas.releasePointerCapture?.(event.pointerId);
  };
  canvas.addEventListener('pointerup', endPointer, { signal: abort.signal });
  canvas.addEventListener('pointercancel', endPointer, { signal: abort.signal });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const delta = clamp(event.deltaY, -120, 120);
      zoomAround(view.zoom - delta * 0.0025);
    },
    { passive: false, signal: abort.signal },
  );
  controls.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('button[data-action]');
      if (!button) return;
      if (button.dataset.action === 'zoom-in') zoomAround(view.zoom + 1);
      if (button.dataset.action === 'zoom-out') zoomAround(view.zoom - 1);
    },
    { signal: abort.signal },
  );

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => {
      landCacheKey = null;
      render();
    });
    observer.observe(container);
    abort.signal.addEventListener('abort', () => observer.disconnect());
  } else {
    window.addEventListener(
      'resize',
      () => {
        landCacheKey = null;
        render();
      },
      { signal: abort.signal },
    );
  }

  if (land) preparedLand = prepareLand(land);
  if (canals) {
    canalList = Object.values(canals.canals ?? {}).map((canal) => ({
      id: canal.id,
      name: canal.name,
      centerline: canal.centerline,
    }));
  }

  return {
    setData,
    update(snapshot, nextShips, nextSelectedShipId, { fit = false, live: nextLive = false } = {}) {
      ships = nextShips ?? [];
      selectedShipId = nextSelectedShipId ?? null;
      live = nextLive;
      updateRouteState(snapshot, selectedShipId);
      if (fit && selectedShipId && fittedShipId !== selectedShipId) {
        fitShip(snapshot, selectedShipId);
        fittedShipId = selectedShipId;
      }
      if (!selectedShipId) fittedShipId = null;
      render();
    },
    showFleetView() {
      fittedShipId = null;
      clearRouteState();
      view.center = [...INITIAL_CENTER];
      view.zoom = INITIAL_ZOOM;
      landCacheKey = null;
      render();
    },
    resize() {
      landCacheKey = null;
      render();
    },
    destroy() {
      abort.abort();
      for (const entry of shipMarkers.values()) entry.root.remove();
      for (const entry of portMarkers.values()) entry.root.remove();
      for (const element of canalLabels.values()) element.remove();
      shipMarkers.clear();
      portMarkers.clear();
      canalLabels.clear();
      root.remove();
    },
  };
}
