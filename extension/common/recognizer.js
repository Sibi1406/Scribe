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

/** Name of the layer just before the answer (the sign's "fingerprint"), read from the model file; null if not found. */
export function fingerprintNode(modelJson) {
  const nodes = modelJson?.modelTopology?.node ?? [];
  return nodes.find((n) => /probs[^/]*\/(BiasAdd|MatMul)$/.test(n.name))?.input?.[0] ?? null;
}

/** Classify one cut-out sign. Long pieces: also try start / middle / end parts and keep the surest.
 *  mine = "My signs" list (see my_signs.js) or null for all 250 signs; node = fingerprintNode().
 *  Returns {best, conf, probs, part, top3: [[index, p], ...], emb, base: {best, conf}}.
 *  base = what the 250-sign model alone says; also = {name: list, ...} judges the same sign with other lists too
 *  (returned as others = {name: {best, conf}}), so the ways can be compared on exactly the same signing. */
export async function classify89(tf, model, frames, { windows = true, mine = null, node = null, also = null } = {}) {
  const n = frames.length, parts = [frames], names = ["whole"];
  if (windows && n >= 12) {
    const k = Math.max(8, Math.round(n * 0.6)), m = Math.floor((n - k) / 2);
    parts.push(frames.slice(0, k), frames.slice(m, m + k), frames.slice(n - k));
    names.push("start", "middle", "end");
  }
  const feats = parts.map((fr) => features89(dominantFlip(fr)));
  const flat = new Float32Array(parts.length * SEQ_LEN * N_FEATURES);
  feats.forEach((a, j) => flat.set(a, j * SEQ_LEN * N_FEATURES));
  const x = tf.tensor(flat, [parts.length, SEQ_LEN, N_FEATURES]);
  const outs = node ? model.execute({ [model.inputs[0].name]: x }, [model.outputs[0].name, node]) : [model.predict(x)];
  const all = await outs[0].data(), embs = node ? await outs[1].data() : null;
  tf.dispose([x, ...outs]);
  const C = all.length / parts.length, D = embs ? embs.length / parts.length : 0;
  const probsOf = (j) => all.slice(j * C, j * C + C), embOf = (j) => (embs ? embs.slice(j * D, j * D + D) : null);
  let pick = 0, bestConf = -1;
  for (let j = 0; j < parts.length; j++) {
    let m = 0; for (let i = 0; i < C; i++) if (all[j * C + i] > m) m = all[j * C + i];
    if (m > bestConf) { bestConf = m; pick = j; }
  }
  const probs = probsOf(pick);
  const order = [...probs.keys()].sort((a, b) => probs[b] - probs[a]);
  const base = { best: order[0], conf: probs[order[0]] };
  // the part of the sign (whole / start / middle / end) where this list fits best
  const judgeAll = (list) => {
    let win = null, part = 0;
    for (let j = 0; j < parts.length; j++) { const r = judge(list, probsOf(j), embOf(j)); if (!win || r.score > win.score) { win = r; part = j; } }
    return { win, part };
  };
  const others = {};
  for (const [name, list] of Object.entries(also ?? {})) if (list) { const { win } = judgeAll(list); others[name] = { best: win.order[0][0], conf: win.sure }; }
  if (!mine) return { ...base, probs, part: names[pick], top3: order.slice(0, 3).map((i) => [i, probs[i]]), emb: embOf(0), base, others };
  const { win, part: wj } = judgeAll(mine);
  return { best: win.order[0][0], conf: win.sure, probs: probsOf(wj), part: names[wj], top3: win.order.slice(0, 3), emb: embOf(0), base, others, taught: win.taught };
}
