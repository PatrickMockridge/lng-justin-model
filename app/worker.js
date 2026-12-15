import init, { VoyageSession } from './pkg/justin.js';
import { serialQueue } from './serial-queue.js';

const started = init();
let session = null;

async function handle({ id, cmd, payload }) {
  try {
    await started;
    let result;
    if (cmd === 'start') {
      session = new VoyageSession(payload);
      result = session.snapshot();
    } else if (!session) {
      throw new Error('the voyage has not been started');
    } else if (cmd === 'value') {
      result = session.value();
    } else if (cmd === 'advance') {
      result = session.advance(payload.ticks);
    } else if (cmd === 'choose') {
      result = session.choose(JSON.stringify(payload.action));
    } else if (cmd === 'snapshot') {
      result = session.snapshot();
    } else {
      throw new Error(`unknown command ${cmd}`);
    }
    self.postMessage({ id, result: JSON.parse(result) });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
}

const enqueue = serialQueue(handle);

self.onmessage = (event) => {
  void enqueue(event.data);
};
