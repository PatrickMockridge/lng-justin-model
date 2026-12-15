import { CONNECTION, isSnapshot } from './contract.js';

const STALE_AFTER_MS = 4_500;

export function createSimulatedFeed() {
  let worker = null;
  let listener = null;
  let lastSnapshot = null;
  let lastMessageAtMs = 0;
  let status = CONNECTION.stale;
  let staleTimer = null;

  function emit() {
    if (!listener || !lastSnapshot) return;
    listener({
      snapshot: lastSnapshot,
      connection: {
        status,
        updatedAtMs: lastMessageAtMs,
        lastSequence: lastSnapshot.sequence,
      },
    });
  }

  function setStatus(next) {
    if (status === next) return;
    status = next;
    emit();
  }

  function checkStale() {
    if (status === CONNECTION.live && Date.now() - lastMessageAtMs > STALE_AFTER_MS) {
      setStatus(CONNECTION.stale);
    }
  }

  return {
    start(nextListener) {
      listener = nextListener;
      worker = new Worker(new URL('../sim/worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => {
        if (event.data?.type !== 'snapshot' || !isSnapshot(event.data.snapshot)) return;
        lastSnapshot = event.data.snapshot;
        lastMessageAtMs = Date.now();
        status = CONNECTION.live;
        emit();
      };
      worker.onerror = () => {
        status = CONNECTION.closed;
        emit();
      };
      staleTimer = setInterval(checkStale, 1_000);
    },
    stop() {
      if (staleTimer) clearInterval(staleTimer);
      staleTimer = null;
      worker?.terminate();
      worker = null;
      listener = null;
    },
  };
}
