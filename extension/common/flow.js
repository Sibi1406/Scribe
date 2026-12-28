// Flowing signing: finds the words inside one long movement, so you don't have to pause after every sign.
//
// While the hands move, the model scores many short windows (0.4 to 2 seconds). WordPicker then picks the best row
// of windows that don't overlap: a window earns (pictures) x (how sure - least) - cost. A word is fixed when it ended
// `wait` pictures ago, or when the movement is over. Python twin: find_words() in the week 8 notebook (flowing.py).

import { dominantFlip, features89, N_FEATURES } from "./preprocess.js";
import { windowSure } from "./my_signs.js";

export const SECONDS = [0.4, 0.6, 0.8, 1.1, 1.4, 2.0];

/** Window lengths in pictures for this camera speed. */
export const lengths = (fps, seconds = SECONDS) =>
  [...new Set(seconds.map((s) => Math.max(3, Math.floor(s * fps + 0.5))))].sort((a, b) => a - b);

export class WordPicker {
  constructor({ least = 0.4, cost = 1, wait = 4 } = {}) { Object.assign(this, { least, cost, wait }); this.reset(); }

  reset() {
    this.n = 0;         // pictures so far
    this.fixed = 0;     // everything before this picture already has its word
    this.best = [0];    // best[j] = what the best row earns up to picture j
    this.back = [null]; // back[j] = the window that ends at j in that row, or null
    this.by = [[]];     // by[j] = useful windows that end at j
  }

  _fill(j) {
    this.best[j] = this.best[j - 1]; this.back[j] = null;
    for (const w of this.by[j]) {
      if (w.from >= this.fixed && this.best[w.from] + w.gain > this.best[j]) { this.best[j] = this.best[w.from] + w.gain; this.back[j] = w; }
    }
  }

  _row() {
    const out = [];
    for (let j = this.n; j > this.fixed;) { const w = this.back[j]; if (w) { out.push(w); j = w.from; } else j--; }
    return out.reverse();
  }

  /** One more picture. windows = the scored windows that end with it: [{from, sure, ...anything}, ...], from = its first picture.
   *  Returns the windows whose word is now fixed (usually none or one). */
  push(windows) {
    const j = ++this.n;
    this.by[j] = windows.map((w) => ({ ...w, to: j, gain: (j - w.from) * (w.sure - this.least) - this.cost })).filter((w) => w.gain > 0);
    this._fill(j);
    const out = [];
    for (;;) {
      const first = this._row()[0];
      if (!first || j - first.to < this.wait) return out;
      out.push(first);
      this.fixed = first.to; this.best[first.to] = 0; this.back[first.to] = null;
      for (let i = first.to + 1; i <= j; i++) this._fill(i); // look again at what came after the fixed word
    }
  }

  /** The movement is over: returns the words that are left. */
  finish() { const out = this._row(); this.reset(); return out; }
}

/** Reads one movement picture by picture. predict(features, how many windows) returns the model's numbers for all of them.
 *  only = numbers of the signs on the "My signs" list, or null for all signs. */
export class FlowReader {
  constructor(predict, { pictures = 32, seconds = SECONDS } = {}) { Object.assign(this, { predict, pictures, seconds }); this.start(); }

  start({ least, cost, fps = 10, only = null } = {}) {
    this.frames = []; this.up = []; this.lastUp = -1; this.guess = null; this.only = only;
    this.sizes = lengths(fps, this.seconds);
    this.picker = new WordPicker({ least, cost, wait: Math.round(0.4 * fps) });
  }

  /** One more picture (89 points); up = a hand is above the signing line. Returns the words that are now sure.
   *  skip = keep the picture but don't score the windows that end here (when the laptop can't keep up). */
  async push(frame, up, skip = false) {
    this.frames.push(frame); this.up.push(up);
    const n = this.frames.length;
    if (up) this.lastUp = n - 1;
    const from = skip || n - 1 - this.lastUp > 1 ? [] // too busy, or the hands are down
      : this.sizes.map((size) => n - size).filter((a) => a >= 0 && this.up.slice(a).filter(Boolean).length >= Math.max(2, 0.5 * (n - a)));
    if (!from.length) return this.picker.push([]);
    const step = this.pictures * N_FEATURES, x = new Float32Array(from.length * step);
    from.forEach((a, k) => x.set(features89(dominantFlip(this.frames.slice(a)), this.pictures), k * step));
    const all = await this.predict(x, from.length), count = all.length / from.length;
    const windows = from.map((a, k) => ({ from: a, ...this._best(all.subarray(k * count, (k + 1) * count)) }));
    for (const w of windows) if (!this.guess || w.sure > this.guess.sure) this.guess = { ...w, to: n };
    return this.picker.push(windows);
  }

  /** The movement is over: the last words, and the surest window of all (also when it was not sure enough to be a word). */
  finish() { return { words: this.picker.finish(), guess: this.guess }; }

  _best(p) {
    const ids = this.only ?? p.keys(), top = []; // the 3 best signs
    for (const i of ids) { if (top.length < 3 || p[i] > top[2][1]) { top.push([i, p[i]]); top.sort((a, b) => b[1] - a[1]); top.length = Math.min(3, top.length); } }
    if (this.only) for (const w of top) w[1] = windowSure(w[1]); // the order stays the same
    return { word: top[0][0], sure: top[0][1], top3: top };
  }
}
