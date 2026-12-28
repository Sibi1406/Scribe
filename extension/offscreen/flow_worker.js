// Runs the flowing model in its own thread, so the camera pictures and MediaPipe are not slowed down.
// Messages in:  {type: "load"} | {type: "start", id, settings} | {type: "frame", id, points, up, t} | {type: "end", id} | {type: "score", id, points: [one per picture]}
// Messages out: {type: "ready", info} | {type: "word", id, word} | {type: "end", id, guess, skipped} | {type: "score", id, scores} | {type: "error", message}
importScripts("../lib/tfjs/tf.es2017.min.js", "../lib/tfjs/tf-backend-wasm.es2017.min.js");
const base = new URL("..", self.location.href).href;
const MAX_BEHIND = 3; // more pictures waiting than this: some are kept but not scored, so words don't come later and later
let reader, predict, features, N_FEATURES, info, queue = Promise.resolve(), waiting = 0, skipped = 0;

async function load() {
  const [flow, prep] = await Promise.all([import(base + "common/flow.js"), import(base + "common/preprocess.js")]);
  N_FEATURES = prep.N_FEATURES;
  info = await (await fetch(base + "model_flow/model_info.json")).json();
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  tf.wasm.setWasmPaths(base + "lib/tfjs/");
  await tf.setBackend("wasm"); await tf.ready();
  const run = (model, pictures) => async (x, count) => {
    const t = tf.tensor(x, [count, pictures, N_FEATURES]), y = model.predict(t), out = await y.data();
    tf.dispose([t, y]);
    return out;
  };
  predict = run(await tf.loadGraphModel(base + "model_flow/model.json"), info.pictures);
  const main = run(await tf.loadGraphModel(base + "model/model.json"), prep.SEQ_LEN); // the model for single signs gives a second opinion
  await predict(new Float32Array(info.pictures * N_FEATURES), 1); await main(new Float32Array(prep.SEQ_LEN * N_FEATURES), 1); // the first run is slow
  features = (frames, pictures) => prep.features89(prep.dominantFlip(frames), pictures);
  reader = new flow.FlowReader(predict, { ...info, second: (frames) => main(features(frames, prep.SEQ_LEN), 1) });
  postMessage({ type: "ready", info });
}

/** 178 numbers (x, y of 89 points) back to a list of points */
const unpack = (a) => Array.from({ length: a.length / 2 }, (_, i) => [a[2 * i], a[2 * i + 1]]);
const plain = (w) => w && { word: w.word, sure: w.sure, top3: w.top3, options: w.options, chance: w.chance, from: w.from, to: w.to };

async function handle(m) {
  if (m.type === "load") return load();
  if (!reader) return;
  if (m.type === "start") { reader.start(m.settings); skipped = 0; }
  if (m.type === "frame") {
    const skip = --waiting >= MAX_BEHIND;
    if (skip) skipped++;
    for (const w of await reader.push(unpack(m.points), m.up, m.t, skip)) postMessage({ type: "word", id: m.id, word: plain(w) });
  }
  if (m.type === "end") {
    const { words, guess } = await reader.finish();
    for (const w of words) postMessage({ type: "word", id: m.id, word: plain(w) });
    postMessage({ type: "end", id: m.id, guess: plain(guess), skipped });
  }
  if (m.type === "score") postMessage({ type: "score", id: m.id, scores: await predict(features(m.points.map(unpack), info.pictures), 1) });
}
// one message after the other: a picture is only looked at when the one before is done
onmessage = (e) => {
  if (e.data.type === "frame") waiting++;
  queue = queue.then(() => handle(e.data)).catch((err) => postMessage({ type: "error", message: err?.message ?? String(err) }));
};
