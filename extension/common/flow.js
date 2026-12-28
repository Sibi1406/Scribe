// Flowing signing: finds the words inside one long movement, so you don't have to pause after every sign.
//
// While the hands move, the model scores many short windows (0.4 to 2 seconds). WordPicker then picks the best row
// of windows that don't overlap: a window earns (length) x (how sure - least) - cost. A word is fixed when it ended
// `wait` ms ago, or when the movement is over. Python twin: find_words() in the week 8 notebook (flowing.py).

import { dominantFlip, features89, N_FEATURES } from "./preprocess.js";
import { windowSure } from "./my_signs.js";
import { windowChance, scaled } from "./check.js";
import { fillGap, GAP_MS } from "./recognizer.js";

export const SECONDS = [0.4, 0.6, 0.8, 1.1, 1.4, 2.0];

const CLEAR = 0.5; // a sign with this score is clear: it needs no help from the everyday words
const PER_SECOND = 10; // window lengths are counted in tenths of a second, so the settings mean the same at every camera speed

export class WordPicker {
  constructor({ least = 0.1, cost = 0.5, wait = 400 } = {}) { Object.assign(this, { least, cost, wait }); this.reset(); }

  reset() {
    this.n = 0;         // pictures so far
    this.fixed = 0;     // everything before this picture already has its word
    this.best = [0];    // best[j] = what the best row earns up to picture j
    this.back = [null]; // back[j] = the window that ends at j in that row, or null
    this.by = [[]];     // by[j] = useful windows that end at j
    this.t = [0];       // t[j] = time of picture j (ms)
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

  /** One more picture. windows = the scored windows that end with it: [{from, size, sure, ...anything}, ...],
   *  from = its first picture, size = its length in tenths of a second. t = the time of this picture (ms).
   *  Returns the windows whose word is now fixed (usually none or one). */
  push(windows, t) {
    const j = ++this.n;
    this.t[j] = t;
    this.by[j] = windows.map((w) => ({ ...w, to: j, gain: w.size * (w.sure - this.least) - this.cost })).filter((w) => w.gain > 0);
    this._fill(j);
    const out = [];
    for (;;) {
      const first = this._row()[0];
      if (!first || t - this.t[first.to] < this.wait) return out;
      out.push(first);
      this.fixed = first.to; this.best[first.to] = 0; this.back[first.to] = null;
      for (let i = first.to + 1; i <= j; i++) this._fill(i); // look again at what came after the fixed word
    }
  }

  /** The movement is over: returns the words that are left. */
  finish() { const out = this._row(); this.reset(); return out; }
}

/** Reads one movement picture by picture. predict(features, how many windows) returns the model's numbers for all of them.
 *  only = numbers of the signs on the "My signs" list, or null for all signs.
 *  second(frames) = what the main model says about the same pictures: a second opinion on every word that was found. */
export class FlowReader {
  constructor(predict, { pictures = 32, seconds = SECONDS, second = null } = {}) { Object.assign(this, { predict, pictures, seconds, second }); this.start(); }

  start({ least, cost, only = null, everyday = [] } = {}) {
    this.frames = []; this.up = []; this.t = []; this.lastUp = -1; this.guess = null; this.only = only; this.everyday = new Set(everyday); // everyday = numbers of the words people use in a call: they get a bonus when no sign is clear
    this.seen = []; // every scored window of the last seconds: {from, to, p = the scores of all signs}
    this.picker = new WordPicker({ least, cost });
  }

  /** Windows that end at the newest picture: [{from, size}, ...]. They are cut by TIME: the camera gets much slower
   *  while the hands are in view (15 -> 6 pictures a second on a small laptop), so counting pictures would be wrong. */
  _windows() {
    const n = this.frames.length, t = this.t, k = Math.min(5, n - 1);
    if (n < 3) return [];
    const gap = (t[n - 1] - t[n - 1 - k]) / k, long = (a) => t[n - 1] - t[a] + gap, starts = new Set();
    for (const s of this.seconds) {
      if (long(0) < s * 1000 - gap / 2) break; // the movement is still shorter than this window
      let a = n - 3; // at least 3 pictures
      while (a > 0 && Math.abs(long(a - 1) - s * 1000) <= Math.abs(long(a) - s * 1000)) a--;
      starts.add(a);
    }
    return [...starts].map((from) => ({ from, size: long(from) / 1000 * PER_SECOND }));
  }

  /** One more picture (89 points); up = a hand is above the signing line; t = its time in ms. Returns the words that are now sure.
   *  skip = keep the picture but don't score the windows that end here (when the laptop can't keep up). */
  async push(frame, up, t, skip = false) {
    this.frames.push(frame); this.up.push(up); this.t.push(t);
    fillGap(this.frames, (k) => t - this.t[k] <= GAP_MS);
    const n = this.frames.length;
    if (up) this.lastUp = n - 1;
    const cut = skip || n - 1 - this.lastUp > 1 ? [] // too busy, or the hands are down
      : this._windows().filter(({ from }) => this.up.slice(from).filter(Boolean).length >= Math.max(2, 0.5 * (n - from)));
    if (!cut.length) return this._check(this.picker.push([], t));
    const step = this.pictures * N_FEATURES, x = new Float32Array(cut.length * step);
    cut.forEach((w, k) => x.set(features89(dominantFlip(this.frames.slice(w.from)), this.pictures), k * step));
    const all = await this.predict(x, cut.length), count = all.length / cut.length;
    const windows = cut.map((w, k) => {
      const p = all.slice(k * count, (k + 1) * count);
      this.seen.push({ from: w.from, to: n, p });
      return { ...w, ...this._best(p) };
    });
    while (this.seen[0].to < n - 100) this.seen.shift();
    for (const w of windows) if (!this.guess || w.sure > this.guess.sure) this.guess = { ...w, to: n };
    return this._check(this.picker.push(windows, t));
  }

  /** The movement is over: the last words, and the surest window of all (also when it was not sure enough to be a word). */
  async finish() { return { words: await this._check(this.picker.finish()), guess: this.guess }; }

  /** Adds `chance` to every word: how likely it is right, and not a sign Scribe doesn't know (see check.js). */
  async _check(words) {
    for (const w of words) {
      const id = w.word, middle = (w.from + w.to) / 2, near = this.seen.filter((s) => s.from <= middle && s.to >= middle), own = near.find((s) => s.from === w.from && s.to === w.to);
      const share = near.reduce((sum, s) => sum + s.p[id], 0) / near.length, next = w.top3[1]?.[1] ?? 0;
      const second = this.second ? (await this.second(this.frames.slice(w.from, w.to)))[id] : own.p[id];
      w.chance = windowChance({ p: w.top3[0][1], next, raw: own.p[id], best: Math.max(...own.p), second, share, size: w.size, everyday: this.everyday.has(id), list: !!this.only });
      w.options = scaled(w.options, w.chance);
    }
    return words;
  }

  /** options = the 12 best signs, for the neighbour check (see bestRow() in language.js) */
  _best(p) {
    const clear = !this.only && Math.max(...p) >= CLEAR;
    const options = [...(this.only ?? p.keys())].map((i) => [i, this.only ? windowSure(p[i]) : !clear && this.everyday.has(i) ? Math.max(p[i], windowSure(p[i])) : p[i]]).sort((a, b) => b[1] - a[1]).slice(0, 12), top = options.slice(0, 3).map((w) => [...w]);
    return { word: top[0][0], sure: top[0][1], top3: top, options };
  }
}
