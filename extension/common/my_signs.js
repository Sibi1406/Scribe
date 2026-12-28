// "My signs": the user picks a short list of signs. The model still gives a score to every sign it knows, but
// only the signs on the list can win. The model itself stays the same, and the list never leaves the laptop (chrome.storage.local).

// How sure = sigmoid(a * log(model score) + b). Calibrated on the 750 Kaggle test-person clips.
const SURE = [1.26, 4];
/** The same for the short windows of flowing signing. Stricter, because a movement has many windows that fit no sign. */
export const windowSure = (p) => 1 / (1 + Math.exp(-(1.26 * Math.log(p + 1e-6) + 2)));
export const MAX_SIGNS = 30;
export const DEFAULT_LIST = ["hello", "thankyou", "please", "water", "drink", "tomorrow", "sleep", "think", "mom", "dad"];
/** The built-in "Meeting" list: the words people need in a call. Signs this model doesn't know are left out. */
export const MEETING = ["hello", "nice", "meet", "you", "me", "minemy", "name", "welcome", "good", "today", "tomorrow", "weus", "team", "project", "work", "meeting",
  "idea", "problem", "understand", "know", "agree", "disagree", "help", "need", "want", "share", "sorry", "thankyou", "please", "yes", "no", "what", "when", "how",
  "ready", "start", "finish", "plan", "change", "again"];
/** Ready-made lists for "My list" (at most MAX_SIGNS each). */
export const READY_LISTS = {
  "Meeting words": MEETING.filter((s) => !["me", "tomorrow", "know", "want", "what", "when", "how", "plan", "change", "again"].includes(s)),
  "10 test signs": DEFAULT_LIST,
};

/** Ready-to-use list, or null if the model knows none of these signs. nameToId: sign name -> model output number. */
export function buildMine(list, nameToId) {
  const names = [...new Set(list)].filter((n) => n in nameToId);
  return names.length ? { names, ids: names.map((n) => nameToId[n]) } : null;
}

/** Pick the best sign of the list. probs = the score of every sign.
 *  Returns {score, sure, order: [[id, how sure], ...]} best first. */
export function judge(mine, probs) {
  const [a, b] = SURE, sure = (x) => 1 / (1 + Math.exp(-(a * x + b)));
  const s = mine.ids.map((id) => Math.log(probs[id] + 1e-6)), top = Math.max(...s);
  const order = mine.ids.map((id, k) => [id, sure(s[k])]).sort((x, y) => y[1] - x[1]);
  return { score: top, sure: sure(top), order };
}
