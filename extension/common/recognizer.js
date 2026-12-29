// Shared live-recognition helpers (used by the Meet engine and by the replay test page).
// All work on 89-point frames (the points Scribe keeps, see preprocess.js KEEP).
import { dominantFlip, features89, SEQ_LEN, N_FEATURES, P_LSH, P_RSH } from "./preprocess.js";
import { judge } from "./my_signs.js";

export const LH_WRIST = 40, RH_WRIST = 68; // wrist positions inside the 89 points
const ok = (p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** Is a hand seen / above the "signing line" (shoulders + line x shoulder width)? */
export function raised89(f, line = 0.9) {
  const hands = [f[LH_WRIST], f[RH_WRIST]].filter(ok);
  const ls = f[P_LSH], rs = f[P_RSH];
  if (!ok(ls) || !ok(rs)) return { hand: hands.length > 0, raised: hands.length > 0, lineY: null };
  const lineY = (ls[1] + rs[1]) / 2 + line * Math.abs(ls[0] - rs[0]);
  return { hand: hands.length > 0, raised: hands.some((h) => h[1] < lineY), lineY };
}

/** A fast hand is lost for a few pictures (a blurred picture, a slow camera). When it is back, the lost pictures get the straight line
 *  between the last and the new position. frames = the 89 points of each picture, changed in place; the newest picture is the last one.
 *  back(k) = is picture k recent enough? */
export function fillGap(frames, back) {
  const n = frames.length - 1;
  for (const at of [LH_WRIST, RH_WRIST]) {
    if (n < 2 || !ok(frames[n][at]) || ok(frames[n - 1][at])) continue;
    let a = n - 1;
    while (a >= 0 && !ok(frames[a][at])) a--;
    if (a < 0 || !back(a)) continue;
    for (let k = a + 1; k < n; k++) {
      const w = (k - a) / (n - a);
      frames[k] = frames[k].map((p, i) => (i >= at && i < at + 21 ? [0, 1].map((c) => (1 - w) * frames[a][i][c] + w * frames[n][i][c]) : p));
    }
  }
}
export const GAP_MS = 450; // longer gaps are not filled: the hand really was away

/** MediaPipe sometimes sees one hand twice and puts both hands on the same spot. Keeps the one that is nearer to its own
 *  wrist of the body. f = the 89 points of one picture (x, y in 0..1); ratio = width / height of the picture. */
export function oneHandTwice(f, ratio = 4 / 3) {
  const far = (a, b) => Math.hypot((a[0] - b[0]) * ratio, a[1] - b[1]), size = (at) => far(f[at + 9], f[at]);
  if (!ok(f[LH_WRIST]) || !ok(f[RH_WRIST])) return f;
  let apart = 0;
  for (let i = 0; i < 21; i++) apart += far(f[LH_WRIST + i], f[RH_WRIST + i]) / 21;
  if (apart >= 0.35 * Math.max(size(LH_WRIST), size(RH_WRIST))) return f;
  const l = ok(f[66]) ? far(f[LH_WRIST], f[66]) : Infinity, r = ok(f[67]) ? far(f[RH_WRIST], f[67]) : Infinity; // 66, 67 = left and right wrist of the body
  const drop = r < l ? LH_WRIST : RH_WRIST;
  return f.map((p, i) => (i >= drop && i < drop + 21 ? [NaN, NaN] : p));
}

/** What the hands do in these pictures: hands = how many are seen (2 = both in at least 30% of the pictures), place = where they are on average (from the middle of the
 *  shoulders), moved = how far a hand or a finger moves. Both in shoulder widths. */
export function handsOf(frames) {
  const wide = frames.filter((f) => ok(f[P_LSH]) && ok(f[P_RSH])).map((f) => Math.abs(f[P_LSH][0] - f[P_RSH][0]));
  const sw = wide.length ? wide.reduce((a, b) => a + b, 0) / wide.length || 0.2 : 0.2;
  let moved = 0, two = 0, x = 0, y = 0, n = 0;
  for (const at of [LH_WRIST, RH_WRIST]) {
    const seen = frames.filter((f) => ok(f[at]));
    if (seen.length < 2) continue;
    for (let j = 0; j < 21; j++) {
      const xs = seen.map((f) => f[at + j][0]), ys = seen.map((f) => f[at + j][1]);
      moved = Math.max(moved, (Math.max(...xs) - Math.min(...xs)) / sw, (0.75 * (Math.max(...ys) - Math.min(...ys))) / sw); // pictures are 4:3
    }
  }
  for (const f of frames) {
    const hands = [f[LH_WRIST], f[RH_WRIST]].filter(ok);
    if (hands.length === 2) two++;
    if (!hands.length || !ok(f[P_LSH]) || !ok(f[P_RSH])) continue;
    x += (hands.reduce((a, h) => a + h[0], 0) / hands.length - (f[P_LSH][0] + f[P_RSH][0]) / 2) / sw;
    y += (hands.reduce((a, h) => a + h[1], 0) / hands.length - (f[P_LSH][1] + f[P_RSH][1]) / 2) / sw;
    n++;
  }
  return { moved, hands: two >= 0.3 * frames.length ? 2 : 1, place: n ? [x / n, y / n] : null };
}

/** Are the hands holding still? Wrist spread over the last windowMs, in shoulder widths. */
export class StillTracker {
  constructor(windowMs = 450, limit = 0.12) { this.windowMs = windowMs; this.limit = limit; this.hist = []; }
  push(f, t) {
    const ls = f[P_LSH], rs = f[P_RSH];
    const sw = ok(ls) && ok(rs) ? Math.abs(ls[0] - rs[0]) || 0.2 : 0.2;
    this.hist.push({ t, w: [f[LH_WRIST], f[RH_WRIST]], sw });
    while (this.hist.length && t - this.hist[0].t > this.windowMs) this.hist.shift();
    if (this.hist.length < 3) return false;
    let spread = 0, seen = false;
    for (const k of [0, 1]) {
      const pts = this.hist.map((h) => h.w[k]).filter(ok);
      if (pts.length < 2) continue;
      seen = true;
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      spread = Math.max(spread, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    }
    // a hand seen in fewer than 2 recent frames has only just appeared: that is not "holding still"
    return seen && spread / sw < this.limit;
  }
}

/** The model's numbers for several windows, one window after the other. In TF.js wasm that is about 3 times faster than
 *  all windows in one go (10 ms against 37 ms each), with the same answers. x = all windows behind each other. */
export async function predictEach(tf, model, x, count, pictures) {
  const step = x.length / count;
  let all = null;
  for (let k = 0; k < count; k++) {
    const t = tf.tensor(x.subarray(k * step, (k + 1) * step), [1, pictures, N_FEATURES]), y = model.predict(t), out = await y.data();
    tf.dispose([t, y]);
    (all ??= new Float32Array(count * out.length)).set(out, k * out.length);
  }
  return all;
}

/** Classify one cut-out sign. Long pieces: also try start / middle / end parts and keep the surest.
 *  mine = "My signs" list (see my_signs.js) or null for all signs.
 *  Returns {best, conf, probs, frames (the part that was read), part, top3: [[index, p], ...], base: {best, conf}, others}.
 *  base = what the model says without a list; also = {name: list, ...} judges the same sign with other lists too
 *  (returned as others = {name: {best, conf}}), so the ways can be compared on exactly the same signing. */
export async function classify89(tf, model, frames, { windows = true, mine = null, also = null } = {}) {
  const n = frames.length, parts = [frames], names = ["whole"];
  if (windows && n >= 12) {
    const k = Math.max(8, Math.round(n * 0.6)), m = Math.floor((n - k) / 2);
    parts.push(frames.slice(0, k), frames.slice(m, m + k), frames.slice(n - k));
    names.push("start", "middle", "end");
  }
  const feats = parts.map((fr) => features89(dominantFlip(fr)));
  const flat = new Float32Array(parts.length * SEQ_LEN * N_FEATURES);
  feats.forEach((a, j) => flat.set(a, j * SEQ_LEN * N_FEATURES));
  const all = await predictEach(tf, model, flat, parts.length, SEQ_LEN);
  const C = all.length / parts.length, probsOf = (j) => all.slice(j * C, j * C + C);
  let pick = 0, bestConf = -1;
  for (let j = 0; j < parts.length; j++) {
    let m = 0; for (let i = 0; i < C; i++) if (all[j * C + i] > m) m = all[j * C + i];
    if (m > bestConf) { bestConf = m; pick = j; }
  }
  const probs = probsOf(pick);
  const order = [...probs.keys()].sort((a, b) => probs[b] - probs[a]);
  const base = { best: order[0], conf: probs[order[0]] };
  const best12 = (list) => list.slice(0, 12).map(([i, v]) => [i, v]); // for the neighbour check (language.js)
  // the part of the sign (whole / start / middle / end) where this list fits best
  const judgeAll = (list) => {
    let win = null, part = 0;
    for (let j = 0; j < parts.length; j++) { const r = judge(list, probsOf(j)); if (!win || r.score > win.score) { win = r; part = j; } }
    return { win, part };
  };
  const others = {};
  for (const [name, list] of Object.entries(also ?? {})) if (list) { const { win } = judgeAll(list); others[name] = { best: win.order[0][0], conf: win.sure }; }
  if (!mine) return { ...base, probs, frames: parts[pick], part: names[pick], top3: order.slice(0, 3).map((i) => [i, probs[i]]), options: best12(order.map((i) => [i, probs[i]])), base, others };
  const { win, part: wj } = judgeAll(mine);
  return { best: win.order[0][0], conf: win.sure, probs: probsOf(wj), frames: parts[wj], part: names[wj], top3: win.order.slice(0, 3), options: best12(win.order), base, others };
}
