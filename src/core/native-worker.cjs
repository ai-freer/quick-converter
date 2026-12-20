const readline = require('node:readline');
const engine = require('./media.cjs');

const input = readline.createInterface({ input: process.stdin });
const active = new Map();
const hardware = engine.detectHardware();
let media, step;

const send = message => process.stdout.write(JSON.stringify(message) + '\n');
const handlers = {
  hardware: () => hardware,
  async open({ path }) {
    const next = await engine.probe(path, { requireMedia: true });
    media = next;
    step = next.video ? engine.createFrameStepper(next) : null;
    return media;
  },
  async plan({ options }, signal) {
    const source = media;
    const capabilities = await hardware;
    signal.throwIfAborted();
    const { args, fast, ...plan } = engine.plan(source, options, capabilities);
    if (plan.compareEngines) plan.route = '速度优先 · 导出时比较可用引擎';
    return plan;
  },
  async preview({ seconds }, signal) {
    return (await engine.captureFrame(media, seconds, { signal })).toString('base64');
  },
  filmstrip: (_, signal) => engine.captureFilmstrip(media, signal),
  step: ({ seconds, direction }, signal) => step(seconds, direction, signal),
  fingerprint: ({ path }) => engine.fingerprint(path),
  async capture({ seconds, output }, signal) {
    await engine.captureFrame(media, seconds, { output, signal });
    return true;
  },
  async export({ options, output, expectedTarget }, signal, id) {
    const source = media;
    const capabilities = await hardware;
    signal.throwIfAborted();
    return engine.exportFile({ media: source, options, capabilities, output, expectedTarget, signal,
      onProgress: progress => send({ id, progress }) });
  },
};

input.on('line', async line => {
  const { id, action, payload } = JSON.parse(line);
  if (action === 'cancel') {
    active.get(id)?.abort(new Error('已取消'));
    return;
  }
  const controller = new AbortController();
  active.set(id, controller);
  try {
    const value = await handlers[action](payload, controller.signal, id);
    send({ id, value });
  } catch (error) {
    send({ id, error: error.message });
  } finally {
    active.delete(id);
  }
});
input.on('close', () => {
  for (const controller of active.values()) controller.abort(new Error('已取消'));
});
