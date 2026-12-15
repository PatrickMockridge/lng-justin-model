import { createSimulator } from './engine.js';

let simulator = null;
let sequence = 0;
let startedAtMs = 0;
let timer = null;

async function start() {
  const [routeResponse, canalResponse] = await Promise.all([
    fetch(new URL('../data/routes.json', import.meta.url)),
    fetch(new URL('../data/canals.json', import.meta.url)),
  ]);
  const routeData = await routeResponse.json();
  const canalsData = await canalResponse.json();
  simulator = createSimulator({ routeData, canalsData });
  startedAtMs = Date.now();

  const emit = () => {
    const elapsed = (Date.now() - startedAtMs) / 1000;
    const snapshot = simulator.snapshotAt(elapsed, sequence);
    sequence += 1;
    self.postMessage({ type: 'snapshot', snapshot });
  };

  emit();
  timer = setInterval(emit, 1_000);
}

self.onmessage = (event) => {
  if (event.data?.type === 'stop' && timer) {
    clearInterval(timer);
    timer = null;
  }
};

start().catch((error) => {
  self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
});
