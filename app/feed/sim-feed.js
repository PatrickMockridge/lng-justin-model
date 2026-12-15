import { CONNECTION, isSnapshot } from './contract.js';

const STALE_AFTER_MS = 4_500;

export function createSimulatedFeed() {
  let worker = null;
  let listener = null;
  let lastSnapshot = null;
  let lastMessageAtMs = 0;
  let status = CONNECTION.stale;
  let staleTimer = null;
  let nextRequestId = 1;
  let runs = [];
  let activeRunId = null;
  const pendingCommands = new Map();
  const pendingClock = new Map();
  const pendingRequests = new Map();

  function emit() {
    if (!listener || !lastSnapshot) return;
    listener({
      snapshot: lastSnapshot,
      connection: {
        status,
        updatedAtMs: lastMessageAtMs,
        lastSequence: lastSnapshot.sequence,
      },
      activeRunId,
      runs,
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

  function resolveCommand(ack) {
    const commandId = ack?.commandId;
    if (!commandId) return;
    const waiters = pendingCommands.get(commandId);
    if (!waiters) return;
    pendingCommands.delete(commandId);
    for (const waiter of waiters) waiter.resolve(ack);
  }

  function failPending(message) {
    for (const waiters of pendingCommands.values()) {
      for (const waiter of waiters) waiter.reject(new Error(message));
    }
    pendingCommands.clear();
    for (const waiters of pendingClock.values()) {
      for (const waiter of waiters) waiter.reject(new Error(message));
    }
    pendingClock.clear();
    for (const waiter of pendingRequests.values()) {
      waiter.reject(new Error(message));
    }
    pendingRequests.clear();
  }

  return {
    start(nextListener) {
      listener = nextListener;
      worker = new Worker(new URL('../sim/worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => {
        const data = event.data;
        if (data?.type === 'snapshot') {
          if (!isSnapshot(data.snapshot)) return;
          lastSnapshot = data.snapshot;
          if (data.runId) activeRunId = data.runId;
          if (Array.isArray(data.runs)) runs = data.runs;
          lastMessageAtMs = Date.now();
          status = CONNECTION.live;
          emit();
          return;
        }
        if (data?.type === 'runs') {
          if (Array.isArray(data.runs)) runs = data.runs;
          if (data.activeRunId) activeRunId = data.activeRunId;
          return;
        }
        if (data?.type === 'request-result') {
          const waiter = pendingRequests.get(data.requestId);
          if (waiter) {
            pendingRequests.delete(data.requestId);
            waiter.resolve(data);
          }
          return;
        }
        if (data?.type === 'ack') {
          lastMessageAtMs = Date.now();
          if (status !== CONNECTION.live) {
            status = CONNECTION.live;
            emit();
          }
          resolveCommand(data.ack);
          return;
        }
        if (data?.type === 'clock-ack') {
          lastMessageAtMs = Date.now();
          const waiter = pendingClock.get(data.requestId);
          if (waiter) {
            pendingClock.delete(data.requestId);
            for (const item of waiter) {
              if (data.error) item.reject(new Error(data.error));
              else item.resolve(data.clock);
            }
          }
          return;
        }
        if (data?.type === 'error') {
          status = CONNECTION.closed;
          emit();
          failPending(data.message ?? 'simulated feed error');
        }
      };
      worker.onerror = () => {
        status = CONNECTION.closed;
        emit();
        failPending('simulated feed worker failed');
      };
      staleTimer = setInterval(checkStale, 1_000);
    },
    stop() {
      if (staleTimer) clearInterval(staleTimer);
      staleTimer = null;
      worker?.terminate();
      worker = null;
      listener = null;
      failPending('simulated feed stopped');
    },
    sendCommand(command) {
      if (!worker) return Promise.reject(new Error('simulated feed is not running'));
      if (!command?.id) return Promise.reject(new Error('a command needs a stable id'));
      return new Promise((resolve, reject) => {
        const waiters = pendingCommands.get(command.id) ?? [];
        waiters.push({ resolve, reject });
        pendingCommands.set(command.id, waiters);
        worker.postMessage({ type: 'command', command, runId: activeRunId });
      });
    },
    setClock(update) {
      if (!worker) return Promise.reject(new Error('simulated feed is not running'));
      const requestId = nextRequestId;
      nextRequestId += 1;
      return new Promise((resolve, reject) => {
        pendingClock.set(requestId, [{ resolve, reject }]);
        worker.postMessage({
          type: 'setClock',
          requestId,
          paused: update?.paused,
          speed: update?.speed,
          runId: activeRunId,
        });
      });
    },
    request(message) {
      if (!worker) return Promise.reject(new Error('simulated feed is not running'));
      const requestId = nextRequestId;
      nextRequestId += 1;
      return new Promise((resolve, reject) => {
        pendingRequests.set(requestId, { resolve, reject });
        worker.postMessage({ ...message, requestId, runId: activeRunId });
      });
    },
  };
}
