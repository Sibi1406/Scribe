// The last check before a sign becomes a word: "is this really that sign, or a sign Scribe doesn't know?"
// A model always answers with one of its signs, also for a movement it has never learned. For a real word, both of Scribe's
// models agree and the neighbouring moments say the same. A small formula (logistic regression, learned from ASL Citizen
// videos of the 3 validation people) turns this into one number: how likely the word is right, 0..1.

const logit = (p) => { const q = Math.min(0.9999, Math.max(0.0001, p)); return Math.log(q / (1 - q)); };
const chance = (weights, x) => 1 / (1 + Math.exp(-x.reduce((s, v, i) => s + v * weights[i], weights[x.length])));

const WINDOW = [0.552, 0.176, 0.463, 0.85, -0.482, -3.268];
const SINGLE = [0.324, 0.656, 0.004, -0.667];

/** A word found by the flowing model. p = its score there, next = the score of the second best sign, second = the word's score in the main model,
 *  share = its average score in all windows around the same moment, size = length of the window in tenths of a second. */
export const windowChance = ({ p, next, second, share, size }) => chance(WINDOW, [logit(p), logit(second), logit(share), Math.log(size), logit(next)]);

/** A sign that was cut out and read by the main model. p, next = as above, second = the word's score in the flowing model. */
export const singleChance = ({ p, next, second }) => chance(SINGLE, [logit(p), logit(second), logit(next)]);

/** The guesses for bestRow() in language.js: the best one gets `sure`, the others less, as in the model. */
export const scaled = (options, sure) => options.map(([i, v]) => [i, (sure * v) / (options[0][1] || 1)]);
