// Runs the flowing model in its own thread, so the camera pictures and MediaPipe are not slowed down.
// Messages in:  {type: "load"} | {type: "start", id, settings} | {type: "frame", id, points, up, t} | {type: "end", id}
// Messages out: {type: "ready", info} | {type: "word", id, word} | {type: "soon", id, words} (what it looks like now, not fixed yet) | {type: "end", id, guess, skipped} | {type: "error", message}
importScripts("../lib/tfjs/tf.es2017.min.js", "../lib/tfjs/tf-backend-wasm.es2017.min.js");
const base = new URL("..", self.location.href).href;
const MAX_BEHIND = 3; // more pictures waiting than this: some are kept but not scored, so words don't come later and later
let reader, info, queue = Promise.resolve(), waiting = 0, skipped = 0, scoredT = -1e9;
// v0.9.13: with MediaPipe helpers the camera gives ~2x the pictures. Windows are cut by time, so scoring every picture
// only doubles the work: score at most every MIN_GAP_MS (all pictures are still kept).
const MIN_GAP_MS = 70;

async function load() {
  const [flow, rec, prep] = await Promise.all([import(base + "common/flow.js"), import(base + "common/recognizer.js"), import(base + "common/preprocess.js")]);
  info = await (await fetch(base + "model_flow/model_info.json")).json();
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  tf.wasm.setWasmPaths(base + "lib/tfjs/");
  await tf.setBackend("wasm"); await tf.ready();
  const model = await tf.loadGraphModel(base + "model_flow/model.json");
  const predict = (x, count) => rec.predictEach(tf, model, x, count, info.pictures);
  await predict(new Float32Array(info.pictures * prep.N_FEATURES), 1); // the first run is slow
  reader = new flow.FlowReader(predict, info);
  postMessage({ type: "ready", info });
}

/** 178 numbers (x, y of 89 points) back to a list of points */
const unpack = (a) => Array.from({ length: a.length / 2 }, (_, i) => [a[2 * i], a[2 * i + 1]]);
const plain = (w) => w && { word: w.word, sure: w.sure, top3: w.top3, options: w.options, from: w.from, to: w.to, hands: w.hands, place: w.place };

const breathe = () => new Promise((ok) => setTimeout(ok));

async function handle(m) {
  if (m.type === "load") return load();
  if (!reader) return;
  if (m.type === "start") { reader.start(m.settings); skipped = 0; scoredT = -1e9; }
  if (m.type === "frame") {
    await breathe(); // let the pictures that came meanwhile in, so `waiting` is right
    const behind = --waiting >= MAX_BEHIND, skip = behind || m.t - scoredT < MIN_GAP_MS;
    if (behind) skipped++;
    if (!skip) scoredT = m.t;
    for (const w of await reader.push(unpack(m.points), m.up, m.t, skip)) postMessage({ type: "word", id: m.id, word: plain(w) });
    if (!skip) postMessage({ type: "soon", id: m.id, words: reader.soon().map(plain) });
  }
  if (m.type === "end") {
    const { words, guess } = reader.finish();
    for (const w of words) postMessage({ type: "word", id: m.id, word: plain(w) });
    postMessage({ type: "end", id: m.id, guess: plain(guess), skipped });
  }
}
// one message after the other: a picture is only looked at when the one before is done
onmessage = (e) => {
  if (e.data.type === "frame") waiting++;
  queue = queue.then(() => handle(e.data)).catch((err) => postMessage({ type: "error", message: err?.message ?? String(err) }));
};
