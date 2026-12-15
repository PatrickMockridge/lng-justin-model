import init, { evaluate, marginal_bog_value } from '../wasm/justin_wasm.js';
import { buildCoreCase } from './valuation.js';

let ready = null;

async function ensureReady() {
  if (!ready) ready = init();
  await ready;
}

self.onmessage = async (event) => {
  const message = event.data;
  if (message?.type !== 'value') return;
  const { requestId, request } = message;
  try {
    const snapshot = {
      simTimeMs: request.snapshot.simTimeMs,
      ports: request.snapshot.ports,
      commercial: request.snapshot.commercial,
      cargos: { [request.cargoId]: request.cargo },
      vessels: [request.vessel],
    };
    const built = buildCoreCase({
      snapshot,
      cargo: request.cargo,
      vessel: request.vessel,
      assumptions: request.assumptions,
    });
    if (!built.ok) {
      self.postMessage({
        type: 'result',
        requestId,
        result: {
          status: 'unavailable',
          reason: built.reason,
          missing: built.missing ?? [],
        },
      });
      return;
    }
    await ensureReady();
    const caseJson = JSON.stringify(built.caseDocument);
    const evaluation = JSON.parse(evaluate(caseJson));
    const marginal = marginal_bog_value(caseJson);
    self.postMessage({
      type: 'result',
      requestId,
      result: {
        status: 'ok',
        modelVersion: request.modelVersion,
        evaluation,
        marginalBogValueUsdPerMol: marginal,
        assumptions: built.assumptions,
        inputs: built.inputs,
        calculatedAtSimTimeMs: request.snapshot.simTimeMs,
        calculatedAtRealMs: Date.now(),
      },
    });
  } catch (error) {
    self.postMessage({
      type: 'result',
      requestId,
      result: {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      },
    });
  }
};
