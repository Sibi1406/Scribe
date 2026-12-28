// The engine's side of flowing signing: sends every picture of a movement to flow_worker.js and gets the words back.
// If the flowing model is missing or its worker stops, `ready` is false and the engine cuts out single signs as before.

const START_WAIT_MS = 30000;
const BEST_FPS = 10; // the model learned at 7.5 and 10 pictures a second; a faster camera gives every 2nd (3rd, ...) picture

export class FlowClient {
  /** onWord(word) = a word is sure; onEnd({guess, words, pieces}) = the movement is over (guess = the surest window, or null; words = how many were sure).
   *  Both also give startT / endT (when that sign was made). onProblem(message) = the worker stopped. */
  constructor({ onWord, onEnd, onProblem }) {
    Object.assign(this, { onWord, onEnd, onProblem });
    this.ready = false; this.info = null; this.worker = null;
    this.id = 0; this.moves = new Map(); // movements the worker is still reading: id -> {times, words}
  }

  /** labels = the signs of the main model; the flowing model must know the same ones. */
  async load(labels) {
    const get = async (file) => (await fetch(chrome.runtime.getURL("model_flow/" + file))).json();
    let info, own;
    try { [info, own] = await Promise.all([get("model_info.json"), get("labels.json")]); } catch { return false; } // no flowing model in this version
    if (JSON.stringify(own) !== JSON.stringify(labels)) throw new Error("the flowing model knows other signs than the main model");
    this.info = info;
    this.worker = new Worker(chrome.runtime.getURL("offscreen/flow_worker.js"));
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the flowing model didn't start")), START_WAIT_MS);
      this.worker.onerror = (e) => { clearTimeout(timer); this._stop(e.message || "the worker stopped"); reject(new Error(e.message)); };
      this.worker.onmessage = ({ data: m }) => {
        if (m.type === "ready") { clearTimeout(timer); this.ready = true; resolve(); }
        else if (m.type === "error") { clearTimeout(timer); this._stop(m.message); reject(new Error(m.message)); }
        else this._answer(m);
      };
      this.worker.postMessage({ type: "load" });
    }).catch((e) => { this._stop(e.message); throw e; });
    return true;
  }

  /** Settings measured at the camera speed closest to this one. A window earns points for every picture,
   *  so the cost of a word grows with the camera speed too (else a fast camera would give extra words). */
  settingsFor(fps) {
    const near = Object.keys(this.info.settings).reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
    const { least, cost } = this.info.settings[near];
    return { least, cost: cost * fps / near };
  }

  /** A movement starts. extra = added to `least` (the "sure" slider); only = numbers of the signs on the list, or null. */
  start({ fps, extra = 0, only = null }) {
    this.every = Math.max(1, Math.round(fps / BEST_FPS)); this.seen = 0;
    fps /= this.every;
    const { least, cost } = this.settingsFor(fps);
    this.moves.set(++this.id, { times: [], words: 0 });
    this.worker.postMessage({ type: "start", id: this.id, settings: { least: Math.min(0.95, Math.max(0.05, least + extra)), cost, fps, only } });
  }
  push(frame, up, t) {
    if (this.seen++ % this.every) return;
    this.moves.get(this.id)?.times.push(t);
    this.worker.postMessage({ type: "frame", id: this.id, up, points: new Float32Array(frame.flatMap((p) => [p[0], p[1]])) });
  }
  /** The movement is over. pieces = the same movement cut into single signs, given back in onEnd. */
  end(pieces = []) {
    const move = this.moves.get(this.id);
    if (move) move.pieces = pieces;
    this.worker.postMessage({ type: "end", id: this.id });
  }
  /** Forget everything signed so far (Pause and Clear buttons). */
  drop() { this.moves.clear(); }

  _answer(m) {
    const move = this.moves.get(m.id);
    if (!move) return; // dropped
    const timed = (w) => w && { ...w, frames: w.to - w.from, startT: move.times[w.from], endT: move.times[w.to - 1] };
    if (m.type === "word") { move.words++; this.onWord(timed(m.word)); }
    if (m.type === "end") { this.moves.delete(m.id); this.onEnd({ guess: timed(m.guess), words: move.words, pieces: move.pieces, skipped: m.skipped }); }
  }
  _stop(message) {
    const was = this.ready;
    this.ready = false; this.moves.clear(); this.worker?.terminate();
    if (was) this.onProblem(message);
  }
}
