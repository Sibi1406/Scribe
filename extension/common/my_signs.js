// "My signs": the user picks a short list of signs and can teach Scribe their own way of signing them.
//  - Word list: the model still gives a score to all 250 signs, but only the signs on the list can win.
//  - Teaching:  for every example the user records we keep the model's 192-number "fingerprint" of the sign
//               (the layer just before the answer). A new sign is compared with those fingerprints.
// No retraining: the model stays the same, and the examples never leave the laptop (chrome.storage.local).
// Mix and calibration were set on the 750 Kaggle test-person clips (tests/my_signs_eval.py). There, the word list
// gave nearly all of the gain; one taught example per sign added little or nothing. So teaching is optional.

export const MIX_MODEL = 0.5, MIX_TAUGHT = 1 / 0.2;       // score = 0.5 * log(model) + 5 * similarity
const SURE = { taught: [1.72, 0], list: [1.26, 4] };      // sure = sigmoid(a * score + b)
export const EXAMPLES = 3;                                // examples asked per sign
export const MAX_SIGNS = 30;
export const DEFAULT_LIST = ["hello", "thankyou", "please", "water", "drink", "tomorrow", "sleep", "think", "mom", "dad"];

export const unit = (v) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return Array.from(v, (x) => x / n); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Average fingerprint of the examples of one sign. */
export function prototype(examples) {
  const sum = new Array(examples[0].length).fill(0);
  for (const e of examples) unit(e).forEach((x, i) => { sum[i] += x; });
  return unit(sum);
}

/** Ready-to-use list. nameToId: sign name -> model output number; taught: {sign: [example, ...]}.
 *  Teaching is used only when every sign on the list has examples, so all signs are judged the same way. */
export function buildMine(list, taught, nameToId) {
  const names = [...new Set(list)].filter((n) => n in nameToId);
  if (!names.length) return null;
  const all = names.every((n) => taught?.[n]?.length);
  return { names, ids: names.map((n) => nameToId[n]), protos: all ? names.map((n) => prototype(taught[n])) : null };
}

/** Pick the best sign of the list. probs = the model's 250 numbers, emb = the fingerprint (null if not available).
 *  Returns {score, sure, order: [[id, share], ...]} best first. */
export function judge(mine, probs, emb) {
  const useTaught = !!(mine.protos && emb);
  const e = useTaught ? unit(emb) : null;
  const s = mine.ids.map((id, k) => {
    const q = Math.log(probs[id] + 1e-6);
    return useTaught ? MIX_MODEL * q + MIX_TAUGHT * dot(e, mine.protos[k]) : q;
  });
  const top = Math.max(...s), [a, b] = useTaught ? SURE.taught : SURE.list;
  const sure = (x) => 1 / (1 + Math.exp(-(a * x + b)));
  const order = mine.ids.map((id, k) => [id, sure(s[k])]).sort((x, y) => y[1] - x[1]);
  return { score: top, sure: sure(top), order, taught: useTaught };
}
