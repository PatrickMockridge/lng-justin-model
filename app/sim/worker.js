import { createCommercialAuthority } from './commercial.js';
import { createSimulator } from './engine.js';
import { campaignCheckpoints, campaignHorizonMs } from './portfolio.js';
import { scenario } from './scenario.js';

let routeData = null;
let canalsData = null;
let timer = null;
let lastRealMs = Date.now();
let nextRunNumber = 1;
const runs = new Map();
let activeRunId = 'main';

function makeAuthority({ trackId = null, paused = true } = {}) {
  const simulator = createSimulator({ routeData, canalsData, scenarioData: scenario });
  const authority = createCommercialAuthority({ simulator, scenarioData: scenario, trackId });
  authority.setClock({ paused });
  return authority;
}

function runSummary(run) {
  const snapshot = run.lastSnapshot ?? run.authority.emitSnapshot();
  const campaign = snapshot.commercial.portfolio.campaign;
  return {
    id: run.id,
    label: run.label,
    parentId: run.parentId,
    forkAtMs: run.forkAtMs,
    trackId: campaign.trackId,
    trackLabel: campaign.trackLabel,
    simTimeMs: snapshot.simTimeMs,
    horizonMs: campaign.horizonMs,
    nextCheckpointMs: campaign.nextCheckpointMs,
  };
}

function broadcastSnapshot(run = runs.get(activeRunId)) {
  if (!run) return;
  try {
    const snapshot = run.authority.emitSnapshot();
    run.lastSnapshot = snapshot;
    self.postMessage({
      type: 'snapshot',
      runId: run.id,
      runs: [...runs.values()].map(runSummary),
      snapshot,
    });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function broadcastRuns() {
  self.postMessage({
    type: 'runs',
    activeRunId,
    runs: [...runs.values()].map(runSummary),
  });
}

function replayAuthority({ trackId, commands, throughMs = null }) {
  const authority = makeAuthority({ trackId, paused: true });
  for (const entry of commands) {
    if (throughMs != null && entry.atMs > throughMs) continue;
    if (entry.atMs > authority.simTimeMs) authority.advanceTo(entry.atMs);
    authority.submitCommand(entry.command);
  }
  if (throughMs != null && authority.simTimeMs < throughMs) {
    authority.advanceTo(throughMs);
  }
  return authority;
}

function comparableSnapshot(snapshot) {
  const commercial = {
    ...snapshot.commercial,
    portfolio: {
      ...snapshot.commercial.portfolio,
      campaign: null,
    },
  };
  return JSON.stringify({
    simTimeMs: snapshot.simTimeMs,
    vessels: snapshot.vessels,
    cargos: snapshot.cargos,
    commercial,
  });
}

function resolveRequest(requestId, payload) {
  if (requestId == null) return;
  self.postMessage({ type: 'request-result', requestId, ...payload });
}

function clockAdvanceTick() {
  const run = runs.get(activeRunId);
  if (!run) return;
  const now = Date.now();
  const deltaRealMs = Math.max(0, now - lastRealMs);
  lastRealMs = now;
  if (!run.authority.clock.paused && deltaRealMs > 0) {
    const deltaSimMs = deltaRealMs * scenario.rate * run.authority.clock.speed;
    run.authority.advanceTo(run.authority.simTimeMs + deltaSimMs);
  }
  broadcastSnapshot(run);
}

function createForkRun(message) {
  const parent = runs.get(message.parentRunId ?? activeRunId);
  if (!parent) throw new Error('the parent run was not found');
  const forkAtMs = message.forkAtMs;
  const checkpoints = campaignCheckpoints(parent.authority.state);
  if (!checkpoints.includes(forkAtMs)) {
    throw new Error('a branch may only start at a recorded checkpoint');
  }
  const trackId =
    message.trackId ??
    parent.authority.state.campaign.trackId ??
    parent.authority.scenarioData.commercial.campaign.tracks[0].id;
  const prefixCommands = parent.commands.filter((entry) => entry.atMs < forkAtMs);
  const parentForkAuthority = replayAuthority({
    trackId: parent.authority.state.campaign.trackId,
    commands: prefixCommands,
    throughMs: forkAtMs,
  });
  const branchAuthority = replayAuthority({
    trackId,
    commands: prefixCommands,
    throughMs: forkAtMs,
  });
  const parentSnapshot = parentForkAuthority.emitSnapshot();
  const branchSnapshot = branchAuthority.emitSnapshot();
  if (comparableSnapshot(parentSnapshot) !== comparableSnapshot(branchSnapshot)) {
    throw new Error(
      'the chosen future differs from the parent before the fork; choose a checkpoint where the scenarios still agree',
    );
  }
  const id = `branch-${nextRunNumber}`;
  nextRunNumber += 1;
  const run = {
    id,
    label: message.label ?? `Branch ${nextRunNumber - 1}`,
    parentId: parent.id,
    forkAtMs,
    commands: prefixCommands.map((entry) => ({
      atMs: entry.atMs,
      command: structuredClone(entry.command),
    })),
    authority: branchAuthority,
    lastSnapshot: branchSnapshot,
  };
  branchAuthority.setClock({ paused: message.paused ?? true });
  runs.set(id, run);
  activeRunId = id;
  lastRealMs = Date.now();
  return run;
}

function evaluateRun(run) {
  const horizonMs = campaignHorizonMs(run.authority.state);
  const authority = replayAuthority({
    trackId: run.authority.state.campaign.trackId,
    commands: run.commands,
    throughMs: horizonMs,
  });
  const snapshot = authority.emitSnapshot();
  return {
    runId: run.id,
    label: run.label,
    parentId: run.parentId,
    forkAtMs: run.forkAtMs,
    trackId: snapshot.commercial.portfolio.campaign.trackId,
    trackLabel: snapshot.commercial.portfolio.campaign.trackLabel,
    horizonMs: snapshot.commercial.portfolio.campaign.horizonMs,
    simTimeMs: snapshot.simTimeMs,
    result: snapshot.commercial.portfolio.result,
    campaign: snapshot.commercial.portfolio.campaign,
  };
}

async function start() {
  const [routeResponse, canalResponse] = await Promise.all([
    fetch(new URL('../data/routes.json', import.meta.url)),
    fetch(new URL('../data/canals.json', import.meta.url)),
  ]);
  routeData = await routeResponse.json();
  canalsData = await canalResponse.json();
  const authority = makeAuthority({ paused: false });
  runs.set('main', {
    id: 'main',
    label: 'Main run',
    parentId: null,
    forkAtMs: null,
    commands: [],
    authority,
    lastSnapshot: null,
  });
  activeRunId = 'main';
  lastRealMs = Date.now();
  broadcastRuns();
  broadcastSnapshot(runs.get('main'));
  timer = setInterval(clockAdvanceTick, 500);
}

self.onmessage = (event) => {
  const message = event.data;
  if (!message) return;
  if (message.type === 'stop') {
    if (timer) clearInterval(timer);
    timer = null;
    return;
  }
  if (!runs.size) return;
  if (message.type === 'command') {
    const run = runs.get(message.runId ?? activeRunId);
    if (!run) {
      self.postMessage({
        type: 'ack',
        commandId: message.command?.id ?? null,
        ack: {
          instructionId: message.command?.id ?? null,
          outcome: 'rejected',
          status: 'rejected',
          blockCode: 'run-not-found',
          reason: 'The selected campaign run was not found.',
        },
      });
      return;
    }
    const result = run.authority.submitCommand(message.command);
    run.commands.push({
      atMs: run.authority.simTimeMs,
      command: structuredClone(message.command),
    });
    self.postMessage({
      type: 'ack',
      runId: run.id,
      commandId: message.command?.id ?? null,
      ack: result,
    });
    broadcastRuns();
    broadcastSnapshot(run);
    return;
  }
  if (message.type === 'setClock') {
    const run = runs.get(message.runId ?? activeRunId);
    if (!run) return;
    try {
      const clock = run.authority.setClock({
        paused: message.paused,
        speed: message.speed,
      });
      lastRealMs = Date.now();
      self.postMessage({
        type: 'clock-ack',
        requestId: message.requestId ?? null,
        clock,
      });
      broadcastSnapshot(run);
    } catch (error) {
      self.postMessage({
        type: 'clock-ack',
        requestId: message.requestId ?? null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }
  if (message.type === 'switchRun') {
    if (!runs.has(message.runId)) {
      resolveRequest(message.requestId, { ok: false, error: 'run not found' });
      return;
    }
    activeRunId = message.runId;
    lastRealMs = Date.now();
    broadcastRuns();
    broadcastSnapshot(runs.get(activeRunId));
    resolveRequest(message.requestId, { ok: true, activeRunId });
    return;
  }
  if (message.type === 'advanceToCheckpoint') {
    const run = runs.get(message.runId ?? activeRunId);
    if (!run) {
      resolveRequest(message.requestId, { ok: false, error: 'run not found' });
      return;
    }
    try {
      const snapshot = run.authority.emitSnapshot();
      const next = snapshot.commercial.portfolio.campaign.nextCheckpointMs;
      if (next != null) {
        run.authority.advanceTo(next);
        lastRealMs = Date.now();
      }
      broadcastRuns();
      broadcastSnapshot(run);
      resolveRequest(message.requestId, {
        ok: true,
        simTimeMs: run.authority.simTimeMs,
        reached: next,
      });
    } catch (error) {
      resolveRequest(message.requestId, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }
  if (message.type === 'fork') {
    try {
      const run = createForkRun(message);
      lastRealMs = Date.now();
      broadcastRuns();
      broadcastSnapshot(run);
      resolveRequest(message.requestId, {
        ok: true,
        runId: run.id,
        snapshot: run.lastSnapshot,
      });
    } catch (error) {
      resolveRequest(message.requestId, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }
  if (message.type === 'compareRuns') {
    try {
      const ids = message.runIds?.length ? message.runIds : [...runs.keys()];
      const comparison = ids
        .map((id) => runs.get(id))
        .filter(Boolean)
        .map((run) => evaluateRun(run));
      resolveRequest(message.requestId, { ok: true, comparison });
    } catch (error) {
      resolveRequest(message.requestId, {
        ok: false,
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
