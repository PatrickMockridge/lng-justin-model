import { createCommercialAuthority } from './commercial.js';
import { createSimulator } from './engine.js';
import { scenario } from './scenario.js';

let authority = null;
let timer = null;
let lastRealMs = 0;

function broadcastSnapshot() {
  try {
    const snapshot = authority.emitSnapshot();
    self.postMessage({ type: 'snapshot', snapshot });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function tick() {
  const now = Date.now();
  const deltaRealMs = Math.max(0, now - lastRealMs);
  lastRealMs = now;
  if (!authority.clock.paused && deltaRealMs > 0) {
    const deltaSimMs = deltaRealMs * scenario.rate * authority.clock.speed;
    authority.advanceTo(authority.simTimeMs + deltaSimMs);
  }
  broadcastSnapshot();
}

async function start() {
  const [routeResponse, canalResponse] = await Promise.all([
    fetch(new URL('../data/routes.json', import.meta.url)),
    fetch(new URL('../data/canals.json', import.meta.url)),
  ]);
  const routeData = await routeResponse.json();
  const canalsData = await canalResponse.json();
  const simulator = createSimulator({ routeData, canalsData, scenarioData: scenario });
  authority = createCommercialAuthority({ simulator, scenarioData: scenario });
  lastRealMs = Date.now();
  broadcastSnapshot();
  timer = setInterval(tick, 500);
}

self.onmessage = (event) => {
  const message = event.data;
  if (!message) return;
  if (message.type === 'stop') {
    if (timer) clearInterval(timer);
    timer = null;
    return;
  }
  if (!authority) return;
  if (message.type === 'command') {
    const result = authority.submitCommand(message.command);
    self.postMessage({ type: 'ack', commandId: message.command?.id ?? null, ack: result });
    broadcastSnapshot();
    return;
  }
  if (message.type === 'setClock') {
    try {
      const clock = authority.setClock({ paused: message.paused, speed: message.speed });
      lastRealMs = Date.now();
      self.postMessage({ type: 'clock-ack', requestId: message.requestId ?? null, clock });
      broadcastSnapshot();
    } catch (error) {
      self.postMessage({
        type: 'clock-ack',
        requestId: message.requestId ?? null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
};

start().catch((error) => {
  self.postMessage({
    type: 'error',
    message: error instanceof Error ? error.message : String(error),
  });
});
