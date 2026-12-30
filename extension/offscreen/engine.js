// Scribe engine (week 6). Runs in a small box that Scribe adds to the Meet tab (a hidden background page
// was slowed down by Chrome until it froze, so it now lives in the visible Meet tab).
//   camera -> MediaPipe Holistic -> sign cutter -> preprocessing -> hybrid model (TF.js WASM)
//   -> words -> (pause) -> sentence (on-device AI or rules) -> Meet caption (burn-in) -> voice
// It talks to the Meet tab only through chrome.storage (caption, voiceClip/voiceSay), like the live page.
import { FilesetResolver, HolisticLandmarker } from "../lib/mediapipe/vision_bundle.mjs";
import { resultToFrame, select, dominantFlip, features89, SEQ_LEN, N_FEATURES } from "../common/preprocess.js";
import { Segmenter } from "../common/segmenter.js";
import { raised89, StillTracker, classify89, oneHandTwice, fillGap, GAP_MS } from "../common/recognizer.js";
import { Language, bestRow, meOrMy, saysSomething, standsAlone } from "../common/language.js";
import { makeSentence, aiStatus, aiStart, glossToWords, wordText } from "../common/sentence.js";
import { Tester } from "./test_mode.js";
import { MySigns } from "./my_signs_ui.js";
import { FlowClient } from "./flow_client.js";
import { openCamera } from "./camera_source.js";
import { helpersFor, startPool, runPool } from "./mp_pool.js";

// The engine runs in a small extension frame inside the Meet tab (week 6.1), so it can use chrome.storage.
const store = {
  get: (defaults) => chrome.storage.local.get(defaults),
  set: (values) => chrome.storage.local.set(values),
  onChanged: { addListener: (f) => chrome.storage.onChanged.addListener((c, area) => area === "local" && f(c)) },
};

const S = {               // settings (from the popup, chrome.storage)
  threshold: 0.5, gapMs: 500, line: 0.9, sentenceMode: "ai",
  voiceOn: false, camera: "640x480", delegate: "CPU",
  // the hands are down: how long until the words become a sentence (many words = the sentence is probably complete)
  pauseMs: 2500, longPauseMs: 1000, longWords: 3,
  captionMs: 5000, captionWordMs: 400, // how long a sentence stays on the video: 5 s + 0.4 s for every word
  idleMs: 4000,          // the hands are still up, but no new word for this long: make the sentence too
  flowing: true,         // read words one after another without a pause (needs the flowing model)
};
const st = { state: "starting", fps: 0, mpMs: 0, modelMs: 0, words: [], sentence: "", sentenceBy: "", lastWord: "", error: "" };
const log = (...a) => console.log("[Scribe engine]", ...a);
let landmarker, pool = null, model, labels, language, seg, camera, running = true;
let lastWordT = 0, sentenceTimer = null, paused = false;
const fpsTimes = [], mpTimes = [];

async function loadSettings() {
  const s = await store.get({ threshold: 50, gapMs: 500, line: 0.9, sentenceMode: "ai", voiceOn: false, camera: "640x480", delegate: "CPU", flowing: true });
  Object.assign(S, s, { threshold: s.threshold / 100 });
  if (seg) seg.o.GAP_MS = single.o.GAP_MS = S.gapMs;
}
store.onChanged.addListener((c) => {
  if (["threshold", "gapMs", "line", "sentenceMode", "voiceOn", "flowing"].some((k) => k in c)) loadSettings();
});

let lastPush = 0;
function publish(force = false) {
  const now = performance.now();
  if (!force && now - lastPush < 500) return;
  lastPush = now;
  store.set({ engineStatus: { ...st, fps: fpsTimes.length, mpMs: Math.round(median(mpTimes)), at: Date.now() } });
}
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

/** The caption on the video that everyone in the call sees: only finished sentences. The guessed words stay in Scribe's panel.
 *  A sentence stays long enough to read it, then it goes away. */
let captionTimer = null;
function setCaption(text) {
  clearTimeout(captionTimer); captionTimer = null;
  store.set({ caption: text });
  if (text) captionTimer = setTimeout(() => setCaption(""), S.captionMs + S.captionWordMs * text.split(/\s+/).length);
}

// ------------------------------------------------------------------ start
async function start() {
  await loadSettings();
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  tf.wasm.setWasmPaths(chrome.runtime.getURL("lib/tfjs/"));
  await tf.setBackend("wasm"); await tf.ready();
  model = await tf.loadGraphModel(chrome.runtime.getURL("model/model.json"));
  labels = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json();
  const w = model.predict(tf.zeros([1, SEQ_LEN, N_FEATURES])); await w.data(); w.dispose();
  const names = Object.keys(labels).sort((a, b) => a - b).map((k) => labels[k]);
  language = new Language(names);
  await mySigns.init(names);
  try { log(await flow.load(labels) ? "flowing signing ready" : "no flowing model: one sign at a time"); } catch (e) { log("flowing signing is off:", e?.message); }

  // v0.9.13: MediaPipe runs in 2-3 helper threads on alternate pictures (about twice the pictures a second).
  // If the helpers can't start, MediaPipe runs here as before.
  try { pool = await startPool(helpersFor(), S.delegate); log(`MediaPipe in ${pool.length} helpers`); }
  catch (e) {
    log("MediaPipe helpers failed, running it here:", e?.message); pool = null;
    const fileset = await FilesetResolver.forVisionTasks(chrome.runtime.getURL("lib/mediapipe/wasm"));
    const make = (delegate) => HolisticLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: chrome.runtime.getURL("lib/mediapipe/holistic_landmarker.task"), delegate },
      runningMode: "VIDEO",
    });
    try { landmarker = await make(S.delegate); } catch (e) { log("GPU failed, using CPU", e?.message); landmarker = await make("CPU"); }
  }

  const [cw, ch] = S.camera.split("x").map(Number);
  camera = await openCamera(cw, ch);
  // Tuned on 750 real test-person clips replayed at 7-10 fps (v0.6.12): start on 1 raised-hand frame,
  // keep a piece if it has hands for ~0.25 s, end after 0.25 s of still hands (0.3 s window).
  const cut = { GAP_MS: S.gapMs, START_FRAMES: 1, MIN_HAND_FRAMES: 2, ...SIGN_CUT };
  seg = new Segmenter(cut); single = new Segmenter(cut);
  setCaption(""); // no old sentence from the last call
  st.state = "waiting";
  publish(true);
  log("running", camera.label);
  frameLoop();
}

// Always the newest picture: the ones that came while MediaPipe was busy are dropped (camera_source.js).
async function frameLoop() {
  const canvas = new OffscreenCanvas(2, 2), ctx = canvas.getContext("2d");
  if (pool) return runPool(pool, {
    next: () => camera.next(),
    running: () => running,
    onError: (m) => { st.error = m; log(m); },
    onResult: (res, now, pic, ms) => {
      if (canvas.width !== pic.width || canvas.height !== pic.height) { canvas.width = pic.width; canvas.height = pic.height; }
      ctx.drawImage(pic, 0, 0);
      mpTimes.push(ms); if (mpTimes.length > 60) mpTimes.shift();
      fpsTimes.push(now); while (now - fpsTimes[0] > 1000) fpsTimes.shift();
      onFrame(res, now, canvas);
      publish();
    },
  });
  while (running) {
    const frame = await camera.next();
    if (!frame) break;
    try {
      const w = frame.displayWidth ?? frame.width, h = frame.displayHeight ?? frame.height;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.drawImage(frame, 0, 0);
      const now = performance.now();
      const t0 = performance.now();
      const res = landmarker.detectForVideo(canvas, now);
      mpTimes.push(performance.now() - t0); if (mpTimes.length > 60) mpTimes.shift();
      fpsTimes.push(now); while (now - fpsTimes[0] > 1000) fpsTimes.shift();
      onFrame(res, now, canvas);
    } catch (e) { st.error = e.message; log(e); }
    finally { frame.close(); }
    publish();
  }
}

const still = new StillTracker(300);

const handLog = []; // last ~2 s: [handSeen, handRaised, bodySeen]
const $ = (id) => document.getElementById(id);
const view = $("view"), vctx = view.getContext("2d"), info = $("info");
function ui() {
  const state = st.state === "error" ? "error" : paused ? "paused" : st.state === "signing" ? "signing" : st.state === "starting" ? "starting" : "ready";
  $("dot").className = "dot " + state;
  $("stateText").textContent = { error: "Problem: " + st.error, paused: "Paused", signing: "Signing…", starting: "Starting…", ready: "Ready" }[state];
  $("fps").textContent = st.state === "starting" || st.state === "error" ? "" : `${fpsTimes.length} fps`;
  const seen = st.seen;
  $("hint").textContent = paused ? "Paused. Click Resume to sign again."
    : /^voice/.test(st.error) ? st.error.replace(/^voice: /, "") : st.error === "camera frames stopped" ? "The camera stopped sending pictures"
    : st.state === "starting" ? "Loading the sign model…"
    : performance.now() - unsureAt < 3000 && st.state !== "signing" ? unsureWord ? `Did you sign "${unsureWord}"? If yes, sign it again` : "Not sure about that sign. Try it again, a bit slower"
    : rest && seen && seen.raised > 50 ? "Hands resting? Lower them once, then sign"
    : seen && seen.body < 30 ? "Move back so your face and shoulders are in view"
    : seen && seen.hand > 30 && seen.raised < 10 ? "Raise your hands above the green line"
    : "";
  const early = soonWords();
  if (early.length) showWords(st.sentence ? [] : st.words, early);
  else if (st.sentence) { $("words").textContent = glossToWords(st.words).join(" "); $("sentence").textContent = st.sentence; }
  else if (st.words.length) showWords(st.words, []);
  else if ($("words").querySelector("i")) $("words").textContent = "…"; // the grey word is taken back
  if (st.lastWord && st.lastWord.startsWith("?")) $("words").title = "Last unsure guess: " + st.lastWord;
}
/** All words of the sentence, with the ones that are not fixed yet. [] when they add nothing. */
function soonWords() {
  if (!soon.length || paused || tester.blocksWords) return [];
  const before = st.sentence ? [] : st.words;
  const row = bestRow(language, [...(st.sentence || (!st.words.length && performance.now() - lastSignT > 6000) ? [] : signs), ...soon], limits()).filter(Boolean), all = meOrMy(row).filter((w, i, a) => w !== a[i - 1]);
  return all.join(" ") === before.join(" ") ? [] : all;
}
/** sure = the fixed words. early = all words as they look now: the ones after the fixed words are grey. */
function showWords(sure, early) {
  const all = early.length ? early : sure, same = all.findIndex((w, i) => w !== sure[i]), k = same < 0 ? all.length : same, grey = document.createElement("i");
  grey.textContent = glossToWords(all.slice(k)).join(" ");
  $("words").replaceChildren(glossToWords(all.slice(0, k)).join(" ") + (k && k < all.length ? " " : ""), grey, " …");
  $("sentence").textContent = "";
}
setInterval(ui, 300);
$("pauseBtn").onclick = () => {
  paused = !paused;
  $("pauseBtn").textContent = paused ? "Resume" : "Pause";
  $("pauseBtn").classList.toggle("paused", paused);
  rest = true;
  if (paused) { dropMovements(); clearTimeout(sentenceTimer); sentenceTimer = null; setCaption(""); }
  else if (st.words.length && !st.sentence) sentenceSoon(); // finish the words from before the pause
  ui();
};
$("clearBtn").onclick = () => {
  dropMovements(); newSentence(); setCaption(""); // wordsVersion: drop a sentence still being made
  $("words").textContent = "Raise your hands above the green line and sign"; $("sentence").textContent = ""; publish(true);
};
let lastDraw = 0;
function drawPreview(src, res, lineY, now) {
  if (now - lastDraw < 100) return; // 10 times a second is enough for a preview
  lastDraw = now;
  const w = view.width, h = view.height;
  vctx.save(); vctx.translate(w, 0); vctx.scale(-1, 1); // mirror, like Meet's self view
  vctx.drawImage(src, 0, 0, w, h);
  if (lineY != null) { vctx.strokeStyle = "#0f0"; vctx.setLineDash([6, 4]); vctx.lineWidth = 2; vctx.beginPath(); vctx.moveTo(0, lineY * h); vctx.lineTo(w, lineY * h); vctx.stroke(); }
  vctx.fillStyle = "#ff0";
  for (const hand of [res.leftHandLandmarks?.[0], res.rightHandLandmarks?.[0]]) for (const p of hand ?? []) vctx.fillRect(p.x * w - 2, p.y * h - 2, 4, 4);
  vctx.restore();
}

function onFrame(res, now, src) {
  const f = oneHandTwice(select([resultToFrame(res)])[0], src.width / src.height); // the 89 points Scribe uses
  const { hand, raised, lineY } = raised89(f, S.line);
  drawPreview(src, res, lineY, now);
  if (paused) return;
  processFrame(f, now, { hand, raised, body: !!res.poseLandmarks?.length });
}

// Hands that rest on the face or the chest don't sign. So Scribe starts to read when it has seen your hands down once (after
// opening the call, or Resume), and stops when raised hands don't move for REST_MS, until they were down again.
const REST_MS = 3000, DOWN_MS = 300, restCheck = new StillTracker(600);
let rest = true, downSince = null, quietSince = null;
function resting(f, raised, now) {
  const quiet = restCheck.push(f, now);
  downSince = raised ? null : downSince ?? now;
  quietSince = raised && quiet ? quietSince ?? now : null;
  if (rest) { if (downSince !== null && now - downSince >= DOWN_MS) rest = false; }
  else if (!seg.signing && quietSince !== null && now - quietSince >= REST_MS) { rest = true; log("the hands are resting"); }
  return rest;
}

function processFrame(f, now, { hand, raised, body }) {
  handLog.push([hand, raised, body]);
  if (handLog.length > 20) handLog.shift();
  const pct = (i) => Math.round((100 * handLog.filter((h) => h[i]).length) / handLog.length);
  st.seen = { hand: pct(0), raised: pct(1), body: pct(2) };
  seg.o.MIN_HAND_FRAMES = single.o.MIN_HAND_FRAMES = Math.max(2, Math.round(0.25 * (fpsTimes.length || 8))); // ~0.25 s of hands at any speed
  pictureTimes.push(now); if (pictureTimes.length > 8) pictureTimes.shift();
  if (resting(f, raised, now)) { if (seg.signing) { seg.reset(); single.reset(); still.hist = []; st.state = "waiting"; } return; }
  const was = st.state;
  if (!seg.signing) { // the next movement: read it as flowing signing, or cut out one sign
    flowing = S.flowing && flow.ready;
    Object.assign(seg.o, flowing ? FLOW_CUT : SIGN_CUT);
  }
  const wasSigning = seg.signing, isStill = still.push(f, now), done = seg.push(f, raised, now, isStill);
  if (flowing) followMovement(f, raised, now, wasSigning, isStill);
  st.state = seg.signing ? "signing" : "waiting";
  if (st.state === "signing" && was !== "signing" && sentenceTimer) { clearTimeout(sentenceTimer); sentenceTimer = null; }
  // hands came down again but nothing new was added (an unsure guess): still finish the sentence after the pause
  if (was === "signing" && st.state !== "signing" && st.words.length && !st.sentence && !sentenceTimer)
    sentenceSoon();
  // the hands are still up, but nothing new was understood for a while
  if (seg.signing && st.words.length && !st.sentence && now - lastWordT > S.idleMs) { lastWordT = now; finishSentence(true); }
  if (done && !flowing) classify(done);
}

// ------------------------------------------------------------------ flowing signing
// One sign at a time: a short stop or 3 seconds ends the sign. Flowing: only a clear stop ends the movement,
// because the words are found while the hands still move.
const SIGN_CUT = { STILL_MS: 250, MAX_MS: 3000 }, FLOW_CUT = { STILL_MS: 700, MAX_MS: 60000 };
let flowing = false;    // how the current movement is read
let single, pieces = []; // the same movement, also cut into single signs: read when flowing signing finds no word in it
const flow = new FlowClient({
  onWord: heard,
  onSoon: (words) => { soon = words.filter((w) => w.sure >= limits().lone).map((w) => ({ options: w.options.map(([i, v]) => [labels[i], v]) })); ui(); },
  onEnd: async ({ guess, words, pieces }) => {
    try {
      if (words || paused) return;
      for (const p of pieces) await classify({ ...p, reason: p.reason + ", one sign" });
      if (!pieces.length && guess) heard({ ...guess, options: [] }); // nothing was sure enough: show the best guess as "?"
    } finally { reading = Math.max(0, reading - 1); soon = []; prepareSentence(); ui(); }
  },
  onProblem: (message) => { log("flowing signing stopped:", message); reading = 0; soon = []; seg.reset(); },
});
let reading = 0; // movements that are over, but whose last words are still being worked out
function dropMovements() { flow.drop(); reading = 0; soon = []; }
let soon = []; // signs of the running movement that are not fixed yet: the panel shows them in grey

// The hand, mouth and shoulder points of the last 40 movements (no pictures). They stay in this tab's memory and
// leave it only when you click "Save log", so wrong words can be studied afterwards.
const lastMovements = (window.scribeMovements = []);
let movement = null;
const pictureTimes = []; // of the last pictures (ms)
function oneMore(f, raised, t) {
  flow.push(f, raised, t);
  movement.t.push(Math.round(t)); movement.up.push(+raised); movement.points.push(f.map((p) => (Number.isFinite(p[0]) ? [+p[0].toFixed(3), +p[1].toFixed(3)] : 0)));
}

function followMovement(f, raised, now, wasSigning, isStill) {
  if (!wasSigning) { single.reset(); single.pre = seg.signing ? seg.frames.slice(0, -1) : []; pieces = []; }
  const piece = seg.signing || wasSigning ? single.push(f, raised, now, isStill) : null;
  if (piece) pieces.push(piece);
  if (!wasSigning && seg.signing) {
    flow.start({ extra: 0.6 * (S.threshold - 0.5), only: mySigns.mine?.ids ?? null, everyday: mySigns.everyday });
    const first = seg.frames; // also has the pictures from just before the start
    const times = pictureTimes.slice(-first.length);
    movement = { at: new Date().toISOString(), t: [], up: [], points: [] };
    first.forEach((p, i) => oneMore(p, raised89(p, S.line).raised, times[i] ?? now));
  } else if (wasSigning) oneMore(f, raised, now);
  if (wasSigning && !seg.signing) { reading++; flow.end(pieces); lastMovements.push(movement); if (lastMovements.length > 40) lastMovements.shift(); }
}

function heard(w) {
  if (paused) return;
  const top3 = w.top3.map(([i, v]) => [i, v]);
  gotSign({ word: labels[w.word], conf: w.sure, top3, options: w.options, hands: w.hands, place: w.place, frames: w.frames, reason: "flowing", part: "window", startT: w.startT, endT: w.endT, lastMoveT: w.endT });
}

// ------------------------------------------------------------------ model
const engineLog = [];
// week 7 test mode (Test button in the panel)
const tester = new Tester({
  clearWords: () => { newSentence(); publish(true); },
  setCaption,
  info: () => ({ fps: fpsTimes.length, mpMs: Math.round(median(mpTimes)), threshold: S.threshold, voiceOn: S.voiceOn, sentenceMode: S.sentenceMode,
    delegate: S.delegate, camera: S.camera, version: chrome.runtime.getManifest().version,
    flowing: S.flowing && flow.ready, mySigns: mySigns.mode, myList: mySigns.mine?.names ?? null, savedList: mySigns.variants?.list?.names ?? mySigns.data.list }),
});
const mySigns = new MySigns(() => !!tester.mode);
// top 3 guesses over the camera picture for a few seconds
let thinkTimer = null, unsureAt = -1e9, unsureWord = ""; // unsureAt = when Scribe last saw a sign it wasn't sure about
function showThinking(top3, sure) {
  $("think").replaceChildren(...top3.map(([i, v], k) => {
    const row = document.createElement("div"), bar = document.createElement("i"), name = document.createElement("span"), pc = document.createElement("span");
    row.className = k === 0 && sure ? "sure" : ""; bar.style.width = `${Math.round(v * 100)}%`; name.textContent = wordText(labels[i]); pc.textContent = `${Math.round(v * 100)}%`;
    row.append(bar, name, pc); return row;
  }));
  clearTimeout(thinkTimer); thinkTimer = setTimeout(() => $("think").replaceChildren(), 4000);
}
const MAX_WORDS = 6; // longer runs make poor sentences and captions
async function classify(segment) {
  const t0 = performance.now(), frames = [], most = Math.max(2, Math.round((GAP_MS / 1000) * (fpsTimes.length || 8)));
  for (const f of segment.frames) { frames.push(f); fillGap(frames, (k) => frames.length - 1 - k <= most); }
  const r = await classify89(tf, model, frames, { mine: mySigns.mine, also: tester.mode === "signs" ? mySigns.variants : null });
  segment.part = r.part;
  st.modelMs = Math.round(performance.now() - t0);
  const base = { word: labels[r.base.best], conf: +r.base.conf.toFixed(3) }; // the model without a list, for comparison
  const others = Object.fromEntries(Object.entries(r.others).map(([k, v]) => [k, { word: labels[v.best], conf: +v.conf.toFixed(3) }]));
  gotSign({ word: labels[r.best], conf: r.conf, top3: r.top3, options: r.options, base, others, frames: segment.frames.length, handFrames: segment.handFrames,
    reason: segment.reason, part: segment.part, startT: segment.startT, endT: segment.endT, lastMoveT: segment.lastMoveT });
}

/** One sign was recognised (from a cut-out sign or from flowing signing). conf = the model's score. */
function gotSign({ word, conf, top3: best3, options, base, others, frames, handFrames, reason, part, startT, endT, lastMoveT, hands, place }) {
  const used = options.length > 0 && conf >= limits().lone; // sure enough to be a word without any help from its neighbours
  showThinking(best3, used);
  log(`sign: ${word} ${(conf * 100).toFixed(0)}% (${frames} frames, ${reason})`);
  // keep the last 100 guesses (with top 3) so the popup can download them as a log
  const top3 = best3.map(([i, v]) => `${labels[i]} ${(v * 100).toFixed(0)}%`);
  engineLog.push({ at: new Date().toISOString(), word, conf: +conf.toFixed(3), top3, mySigns: mySigns.mode, base, frames, handFrames, part,
    ms: Math.round((endT ?? 0) - (startT ?? 0)), late: Math.round(performance.now() - (endT ?? performance.now())), reason, used, fps: fpsTimes.length, mpMs: Math.round(median(mpTimes)) });
  if (engineLog.length > 100) engineLog.shift();
  store.set({ engineLog });
  const doneT = performance.now();
  tester.onGuess({ word, conf, used, top3, base, others, reason, frames, part, signMs: Math.round(endT - startT),
    delayMs: Math.round(doneT - (lastMoveT ?? endT)), modelMs: st.modelMs, startT, doneT });
  if (tester.blocksWords) { st.lastWord = `${word} (${(conf * 100).toFixed(0)}%)`; publish(true); return; } // sign / idle test: no captions
  if (st.sentence || leftAlone) newSentence(); // the last sentence is done: a new one starts
  if (!st.words.length && doneT - lastSignT > 6000) signs = []; // old unsure signs don't belong to this try
  lastSignT = doneT;
  signs.push({ options: options.map(([i, v]) => [labels[i], v]), hands, place, t: endT ?? doneT }); soon = [];
  const before = st.words.join(" ");
  readRow();
  if (st.words.join(" ") === before) { // nothing new: an unsure sign, or the same word again
    if (!used) { unsureAt = performance.now(); unsureWord = options.length && conf >= limits().lone / 2 ? wordText(word) : ""; st.lastWord = `? (${word} ${(conf * 100).toFixed(0)}%)`; }
    publish(true); return;
  }
  wordsVersion++;
  const now = st.words[st.words.length - 1];
  if (now) tester.onWord(now, performance.now());
  st.lastWord = `${now ?? word} (${(conf * 100).toFixed(0)}%)`;
  engineLog[engineLog.length - 1].words = st.words.join(" "); // all words so far, after the neighbour check
  lastWordT = performance.now();
  publish(true); ui();
  clearTimeout(sentenceTimer);
  sentenceTimer = null;
  if (flowing && seg.signing && st.words.length < MAX_WORDS) return; // still signing: processFrame starts the pause when the hands stop
  sentenceSoon();
}

// ------------------------------------------------------------------ words of the current sentence
let lastSignT = -1e9, leftAlone = false; // leftAlone = the pause is over, but the words say nothing on their own
let signs = []; // every sign of this sentence with its best guesses: [{options: [[word, score], ...]}, ...]
/** How sure a word must be. lone = a sign on its own, doubt = a sign between other words. The "sure" slider (normally 50%) moves both.
 *  On a real signer's log, going lower than this mostly added wrong words. */
const limits = () => ({ lone: Math.min(0.95, 0.8 * S.threshold), doubt: Math.min(0.9, 0.4 * S.threshold) });
/** Reads all signs of the sentence again: a new word can correct the ones before it ("college meet" -> "nice meet"). */
function readRow(ended = false) { st.words = rowOf(ended); }
function rowOf(ended) {
  const row = bestRow(language, signs, { ended, ...limits() }).filter(Boolean);
  return meOrMy(row, ended).filter((w, i, a) => w !== a[i - 1]);
}
function newSentence() {
  clearTimeout(sentenceTimer); sentenceTimer = null;
  prepared?.stop.abort(); prepared = null;
  leftAlone = false; signs = []; st.words = []; st.sentence = ""; wordsVersion++; // wordsVersion: drop a sentence still being made
}
/** The sentence comes after a short pause. A long run of words is turned into a sentence straight away. */
function sentenceSoon() {
  const n = st.words.length;
  clearTimeout(sentenceTimer);
  sentenceTimer = n ? setTimeout(finishSentence, n >= MAX_WORDS ? 0 : n >= S.longWords ? S.longPauseMs : S.pauseMs) : null;
  prepareSentence();
}

/** The AI needs 2-3 seconds. So it starts as soon as the hands are down, while Scribe still waits for a next sign.
 *  If another word comes, this sentence is thrown away. */
let prepared = null; // {key: the words, answer: promise, stop: AbortController}
function prepareSentence() {
  if (paused || st.sentence || !saysSomething(st.words) || seg.signing || reading || S.sentenceMode !== "ai") return;
  askSentence(signs.length ? rowOf(true) : st.words);
}
function askSentence(words) {
  const key = words.join(" ");
  if (prepared?.key === key) return prepared.answer;
  prepared?.stop.abort();
  const stop = new AbortController();
  return (prepared = { key, stop, answer: makeSentence([...words], S.sentenceMode, aiHelper, stop.signal) }).answer;
}

// If Meet doesn't let this box use Chrome's built-in AI, the background opens a hidden Scribe page that can.
const aiHelper = (glosses) => chrome.runtime.sendMessage({ to: "bg", type: "aiSentence", glosses });

let wordsVersion = 0, makingFor = -1; // which word list a sentence is being made for
async function finishSentence(handsUp = false) {
  sentenceTimer = null;
  if (!st.words.length || st.sentence || paused) return;
  if (seg.signing && st.words.length < MAX_WORDS && handsUp !== true) return;
  if (reading && !seg.signing) { sentenceTimer = setTimeout(finishSentence, 200); return; } // the last word is still being worked out
  const before = st.words.join(" ");
  if (signs.length) readRow(true); // now the last word is known to be the last
  if (!st.words.length) return;
  if (st.words.join(" ") !== before) wordsVersion++;
  const version = wordsVersion, words = [...st.words];
  if (!saysSomething(words) || !standsAlone(words)) { leftAlone = true; return; } // "my" or "know" alone is no sentence: it stays in the panel until the next sign
  if (makingFor === version) return; // already being made for exactly these words
  makingFor = version;
  const { text, by, ms, ai } = await askSentence(words);
  if (paused) { makingFor = -1; return; }
  if (!text) { makingFor = -1; return; } // stopped
  if (version !== wordsVersion || st.sentence) return; // more words came meanwhile: a newer sentence will be made
  makingFor = -1;
  st.sentence = text; st.sentenceBy = `${by}, ${Math.round(ms)} ms`;
  log(`sentence (${st.sentenceBy}, AI: ${ai}): ${text}`);
  engineLog.push({ at: new Date().toISOString(), sentence: text, from: words, by: st.sentenceBy, ai, voice: S.voiceOn ? "on" : "off" });
  store.set({ engineLog });
  setCaption(text);
  publish(true);
  tester.onSentence(text, by, ai, ms, performance.now());
  if (S.voiceOn) speak(text);
}

// ------------------------------------------------------------------ voice
let tts = null, ttsLoading = null;
async function loadTts() {
  const { FilesetResolver: AF, TextToSpeech } = await import("../lib/mediapipe-audio/audio_bundle.mjs");
  const voiceUrl = localStorage.getItem("scribeVoiceUrl") || "https://huggingface.co/litert-community/phonon-31m-en/resolve/main/phonon_int8.litertlm";
  const res = await (await caches.open("scribe-voice-models")).match(voiceUrl);
  if (!res) throw new Error("the voice model is not downloaded yet. Open Scribe menu > Checks > Voice check once");
  const files = await AF.forAudioTasks(chrome.runtime.getURL("lib/mediapipe-audio/wasm"));
  tts = await TextToSpeech.createFromOptions(files, { baseOptions: { modelAssetBuffer: new Uint8Array(await res.arrayBuffer()), delegate: "CPU" } });
  await tts.synthesize("ok"); // warm-up: the first real sentence starts faster
  log("voice ready");
}
async function speak(text) {
  try {
    if (!tts) { ttsLoading ??= loadTts(); await ttsLoading; }
    if (!tts) throw new Error("the voice model is not downloaded yet. Open Scribe menu > Checks > Voice check once");
    const t0 = performance.now();
    const r = await tts.synthesize(text);
    const b = new Uint8Array(r.samples.buffer, r.samples.byteOffset, r.samples.byteLength);
    let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    await store.set({ voiceClip: { b64: btoa(s), rate: r.sampleRateHz, label: text } });
    await store.set({ voiceSay: Date.now() });
    st.voiceMs = Math.round(performance.now() - t0);
    tester.onVoiceMade(performance.now());
    engineLog.push({ at: new Date().toISOString(), voice: `sent to Meet (${(r.samples.length / r.sampleRateHz).toFixed(1)} s of speech, made in ${st.voiceMs} ms)` });
    store.set({ engineLog });
    publish(true);
  } catch (e) {
    st.error = "voice: " + e.message; ttsLoading = null; publish(true);
    engineLog.push({ at: new Date().toISOString(), voice: "problem: " + e.message }); store.set({ engineLog });
  }
}
store.onChanged.addListener((c) => {
  if (!c.voiceReport?.newValue) return;
  const text = c.voiceReport.newValue.text;
  engineLog.push({ at: new Date().toISOString(), voice: "Meet: " + text }); store.set({ engineLog });
  tester.onVoiceReport(text, performance.now());
  if (/not played|MUTED/.test(text)) { st.error = "voice: " + text.replace(/^not played: /, ""); publish(true); }
});
store.onChanged.addListener((c) => { if (c.voiceOn && !c.voiceOn.newValue && /^voice/.test(st.error)) st.error = ""; });
store.onChanged.addListener((c) => { if (c.voiceOn?.newValue && !tts) ttsLoading ??= loadTts().catch((e) => { st.error = "voice: " + e.message; ttsLoading = null; }); });

setInterval(() => { if (st.state !== "starting" && st.state !== "error" && fpsTimes.length && performance.now() - fpsTimes[fpsTimes.length - 1] > 3000) {
  st.error = "camera frames stopped"; publish(true);
  // The GPU setting froze MediaPipe in tests: fall back to CPU (the Scribe box restarts by itself).
  if (S.delegate === "GPU") { log("frames stopped on GPU, switching to CPU"); store.set({ delegate: "CPU" }); }
} }, 2000);

// Warm up the built-in AI while you get ready: the first sentence took ~30 s on Sibi's laptop (model loading).
const warmAi = () => S.sentenceMode === "ai" && aiStatus().then((a) => a === "available" && aiStart())
  .then(() => log("AI ready")).catch((e) => log("AI warm-up failed", e?.message));
start().then(() => { warmAi(); if (S.voiceOn) ttsLoading ??= loadTts().catch((e) => { st.error = "voice: " + e.message; ttsLoading = null; }); })
  .catch((e) => { st.state = "error"; st.error = e.message; publish(true); log("start failed", e); });

// for automated tests only
globalThis.__scribeEngine = {
  st, finishSentence, newSentence, gotSign, S, tester, mySigns, flow,
  classifyFrames: (frames) => { const t = performance.now(); return classify({ frames: frames[0]?.length === 543 ? select(frames) : frames, reason: "test", startT: t - 900, endT: t, lastMoveT: t - 400 }); },
  stopCamera: () => { running = false; fpsTimes.length = 0; }, // then only fed pictures count
  feed: (f89, t) => {
    if (!running) { fpsTimes.push(t); while (t - fpsTimes[0] > 1000) fpsTimes.shift(); }
    const r = raised89(f89, S.line); processFrame(f89, t, { ...r, body: true });
  },
};
