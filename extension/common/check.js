// The last check before a sign becomes a word: "is this really that sign, or a sign Scribe doesn't know?"
// A model always answers with one of its signs, also for a movement it has never learned. For a real word, both of Scribe's
// models agree and the neighbouring moments say the same. A small formula (logistic regression, learned from ASL Citizen
// videos of the 3 validation people) turns this into one number: how likely the word is right, 0..1.

const logit = (p) => { const q = Math.min(0.9999, Math.max(0.0001, p)); return Math.log(q / (1 - q)); };
const chance = (weights, x) => 1 / (1 + Math.exp(-x.reduce((s, v, i) => s + v * weights[i], weights[x.length])));

// weights for: score, next best score, share, length, second opinion, how far below the best sign of all, everyday word; then the start value
const WINDOW = [0.586, -0.378, 0.519, 0.812, 0.137, 0.458, 0.52, -2.333];
const LIST = [0.898, -0.146, 0.707, 1.147, 0.087, -0.901, 0, -1.084]; // the same when only the signs of a list can win
const SINGLE = [0.324, 0.656, 0.004, -0.667];

/** A word found by the flowing model. p = its score there, next = the score of the second best sign, second = the word's score in the main model,
 *  share = its average score in all windows around the same moment, size = length of the window in tenths of a second.
 *  p and next can hold a bonus (see _best() in flow.js); raw = p without it, best = the best score of all signs there.
 *  everyday = it is one of the words people use in a call; list = only the signs of a list could win. */
export const windowChance = ({ p, next, raw, best, second, share, size, everyday, list }) =>
  chance(list ? LIST : WINDOW, [logit(p), logit(next), logit(share), Math.log(size), logit(second), logit(best) - logit(raw), everyday ? 1 : 0]);

/** A sign that was cut out and read by the main model. p, next = as above, second = the word's score in the flowing model. */
export const singleChance = ({ p, next, second }) => chance(SINGLE, [logit(p), logit(second), logit(next)]);

/** The guesses for bestRow() in language.js: the best one gets `sure`, the others less, as in the model. */
export const scaled = (options, sure) => options.map(([i, v]) => [i, (sure * v) / (options[0][1] || 1)]);
