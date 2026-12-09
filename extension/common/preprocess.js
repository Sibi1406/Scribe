// Scribe shared preprocessing (browser side).
// This is a line-by-line copy of scribe_prep.py. If you change one, change the other
// and re-run the parity check in the week-1 notebook.

export const ROWS_PER_FRAME = 543; // face 468 + left hand 21 + pose 33 + right hand 21
export const FACE0 = 0, LH0 = 468, POSE0 = 489, RH0 = 522;
export const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 146, 91, 181, 84, 17,
  314, 405, 321, 375, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 95, 88,
  178, 87, 14, 317, 402, 318, 324, 308];
export const POSE = [0, 11, 12, 13, 14, 15, 16];
const range = (n) => Array.from({ length: n }, (_, i) => i);
export const KEEP = [
  ...LIPS.map((i) => FACE0 + i),
  ...range(21).map((i) => LH0 + i),
  ...POSE.map((i) => POSE0 + i),
  ...range(21).map((i) => RH0 + i),
];
export const N_POINTS = KEEP.length; // 89
export const P_NOSE = 61, P_LSH = 62, P_RSH = 63;
export const SEQ_LEN = 64;
export const USE_Z = false;
export const N_COORDS = USE_Z ? 3 : 2;
export const N_FEATURES = N_POINTS * N_COORDS * 2; // 356

/** HolisticLandmarker result -> one Kaggle-style frame: array of 543 [x,y,z] (NaN = missing). */
export function resultToFrame(res) {
  const frame = Array.from({ length: ROWS_PER_FRAME }, () => [NaN, NaN, NaN]);
  const put = (lms, start, count) => {
    if (!lms) return;
    for (let i = 0; i < count && i < lms.length; i++) frame[start + i] = [lms[i].x, lms[i].y, lms[i].z];
  };
  put(res.faceLandmarks?.[0], FACE0, 468); // the browser model gives 478 (adds irises); Kaggle has 468
  put(res.leftHandLandmarks?.[0], LH0, 21);
  put(res.poseLandmarks?.[0], POSE0, 33);
  put(res.rightHandLandmarks?.[0], RH0, 21);
  return frame;
}

/** frames: array of 543x3 frames -> array of 89x3 frames */
export function select(frames) {
  return frames.map((f) => KEEP.map((k) => f[k]));
}

function nanmean(vals) {
  let s = 0, c = 0;
  for (const v of vals) if (Number.isFinite(v)) { s += v; c++; }
  return c ? s / c : NaN;
}
function nanstd(vals) {
  const m = nanmean(vals);
  let s = 0, c = 0;
  for (const v of vals) if (Number.isFinite(v)) { s += (v - m) ** 2; c++; }
  return c ? Math.sqrt(s / c) : NaN;
}

/** (frames, 89, 3) -> (frames, 89, N_COORDS) centred on the shoulders, scaled per axis. */
export function normalize(seq) {
  const C = N_COORDS;
  const mid = [];
  for (let c = 0; c < C; c++) mid.push(nanmean(seq.map((f) => (f[P_LSH][c] + f[P_RSH][c]) / 2)));
  let sw = nanmean(seq.map((f) => Math.abs(f[P_LSH][0] - f[P_RSH][0])));
  let sh = nanmean(seq.map((f) => Math.abs(mid[1] - f[P_NOSE][1])));
  if (!mid.every(Number.isFinite) || !Number.isFinite(sw) || sw < 1e-3) {
    const all = [];
    for (let c = 0; c < C; c++) mid[c] = nanmean(seq.flatMap((f) => f.map((p) => p[c])));
    for (const f of seq) for (const p of f) all.push(p[0], p[1]);
    sw = sh = nanstd(all);
  }
  if (!Number.isFinite(sh) || sh < 1e-3) sh = sw;
  for (let c = 0; c < C; c++) if (!Number.isFinite(mid[c])) mid[c] = 0;
  const scale = [sw, sh, sw].slice(0, C).map((s) => (Number.isFinite(s) && s > 1e-3 ? s : 1));
  return seq.map((f) => f.map((p) => range(C).map((c) => (p[c] - mid[c]) / scale[c])));
}

/** Full pipeline: frames (each 543x3) -> Float32Array(SEQ_LEN * N_FEATURES), row-major. */
export function features(frames543, length = SEQ_LEN) {
  return features89(select(frames543), length);
}

/** Same as features() but starts from the 89-point subset (e.g. after dominantFlip). */
export function features89(seq89, length = SEQ_LEN) {
  let pos = normalize(seq89);
  let n = pos.length;
  if (n > length) {
    const idx = range(length).map((i) => Math.round((i * (n - 1)) / (length - 1)));
    pos = idx.map((i) => pos[i]);
    n = length;
  }
  const P = N_POINTS * N_COORDS;
  const out = new Float32Array(length * P * 2);
  const clean = (v) => (Number.isFinite(v) ? v : 0);
  for (let t = 0; t < n; t++) {
    let j = 0;
    for (let p = 0; p < N_POINTS; p++) {
      for (let c = 0; c < N_COORDS; c++, j++) {
        const v = pos[t][p][c];
        out[t * 2 * P + j] = clean(v);
        out[t * 2 * P + P + j] = t > 0 ? clean(v - pos[t - 1][p][c]) : 0;
      }
    }
  }
  return out;
}

// ---- mirroring (left <-> right), same as scribe_prep.mirror -----------------------------
const LIP_PAIRS = [[61, 291], [185, 409], [40, 270], [39, 269], [37, 267], [146, 375], [91, 321],
  [181, 405], [84, 314], [78, 308], [191, 415], [80, 310], [81, 311], [82, 312],
  [95, 324], [88, 318], [178, 402], [87, 317]];
const POSE_PAIRS = [[11, 12], [13, 14], [15, 16]];
export const MIRROR_PERM = (() => {
  const perm = range(N_POINTS);
  const swap = (a, b) => { perm[a] = b; perm[b] = a; };
  for (const [a, b] of LIP_PAIRS) swap(LIPS.indexOf(a), LIPS.indexOf(b));
  for (const [a, b] of POSE_PAIRS) swap(61 + POSE.indexOf(a), 61 + POSE.indexOf(b));
  for (let i = 0; i < 21; i++) swap(40 + i, 68 + i);
  return perm;
})();

/** Flip a (frames, 89, 3) subset left<->right. */
export function mirror(seq89) {
  return seq89.map((f) => MIRROR_PERM.map((k) => [1 - f[k][0], f[k][1], f[k][2]]));
}

// ---- signing-hand flip (added in week 2), same as scribe_prep.dominant_flip ---------------
export function handCounts(seq89) {
  const seen = (f, a, b) => f.slice(a, b).some((p) => Number.isFinite(p[0]));
  let lh = 0, rh = 0;
  for (const f of seq89) { if (seen(f, 40, 61)) lh++; if (seen(f, 68, 89)) rh++; }
  return [lh, rh];
}

/** Mirror the clip if the left hand is seen in more frames than the right hand. */
export function dominantFlip(seq89) {
  const [lh, rh] = handCounts(seq89);
  return lh > rh ? mirror(seq89) : seq89;
}
