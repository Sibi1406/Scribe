// Scribe engine (week 6). Runs in a small box that Scribe adds to the Meet tab (a hidden background page
// was slowed down by Chrome until it froze, so it now lives in the visible Meet tab).
//   camera -> MediaPipe Holistic -> sign cutter -> preprocessing -> hybrid model (TF.js WASM)
//   -> words -> (pause) -> sentence (on-device AI or rules) -> Meet caption (burn-in) -> voice
// It talks to the Meet tab only through chrome.storage (caption, voiceClip/voiceSay), like the live page.
import { FilesetResolver, HolisticLandmarker } from "../lib/mediapipe/vision_bundle.mjs";
import { resultToFrame, select, dominantFlip, features89, SEQ_LEN, N_FEATURES } from "../common/preprocess.js";
import { Segmenter, handRaised } from "../common/segmenter.js";
import { makeSentence } from "../common/sentence.js";

// The engine runs in a small extension frame inside the Meet tab (week 6.1), so it can use chrome.storage.
const store = {
  get: (defaults) => chrome.storage.local.get(defaults),
  set: (values) => chrome.storage.local.set(values),
  onChanged: { addListener: (f) => chrome.storage.onChanged.addListener((c, area) => area === "local" && f(c)) },
};

const S = {               // settings (from the popup, chrome.storage)
  threshold: 0.5, gapMs: 500, line: 0.9, sentenceMode: "ai", sentencePauseMs: 2000,
  voiceOn: false, camera: "640x480", delegate: "CPU",
};
const st = { state: "starting", fps: 0, mpMs: 0, modelMs: 0, words: [], sentence: "", sentenceBy: "", lastWord: "", error: "" };
const log = (...a) => console.log("[Scribe engine]", ...a);
let landmarker, model, labels, seg, track, running = true;
let lastWordT = 0, sentenceTimer = null, paused = false;
const fpsTimes = [], mpTimes = [];

async function loadSettings() {
  const s = await store.get({ threshold: 50, gapMs: 500, line: 0.9, sentenceMode: "ai", voiceOn: false, camera: "640x480", delegate: "CPU" });
  Object.assign(S, s, { threshold: s.threshold / 100 });
  if (seg) seg.o.GAP_MS = S.gapMs;
}
store.onChanged.addListener((c) => {
  if (["threshold", "gapMs", "line", "sentenceMode", "voiceOn"].some((k) => k in c)) loadSettings();
});

let lastPush = 0;
function publish(force = false) {
  const now = performance.now();
  if (!force && now - lastPush < 500) return;
  lastPush = now;
  store.set({ engineStatus: { ...st, fps: fpsTimes.length, mpMs: Math.round(median(mpTimes)), at: Date.now() } });
}
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

function setCaption(text) { store.set({ caption: text }); }

// ------------------------------------------------------------------ start
async function start() {
  await loadSettings();
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  tf.wasm.setWasmPaths(chrome.runtime.getURL("lib/tfjs/"));
  await tf.setBackend("wasm"); await tf.ready();
  model = await tf.loadGraphModel(chrome.runtime.getURL("model/model.json"));
  labels = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json();
  const w = model.predict(tf.zeros([1, SEQ_LEN, N_FEATURES])); await w.data(); w.dispose();

  const fileset = await FilesetResolver.forVisionTasks(chrome.runtime.getURL("lib/mediapipe/wasm"));
  const make = (delegate) => HolisticLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: chrome.runtime.getURL("lib/mediapipe/holistic_landmarker.task"), delegate },
    runningMode: "VIDEO",
  });
  try { landmarker = await make(S.delegate); } catch (e) { log("GPU failed, using CPU", e?.message); landmarker = await make("CPU"); }

  const [cw, ch] = S.camera.split("x").map(Number);
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: cw, height: ch }, audio: false });
  track = stream.getVideoTracks()[0];
  seg = new Segmenter({ GAP_MS: S.gapMs, MIN_HAND_FRAMES: 5 });
  setCaption(""); // no old sentence from the last call
  st.state = "waiting";
  publish(true);
  log("running", track.label);
  frameLoop();
}

// Frames come straight from the camera track. maxBufferSize 1 = always the newest frame (old ones are dropped).
async function frameLoop() {
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
  const canvas = new OffscreenCanvas(2, 2), ctx = canvas.getContext("2d");
  while (running) {
    const { value: frame, done } = await reader.read();
    if (done) break;
    try {
      if (canvas.width !== frame.displayWidth) { canvas.width = frame.displayWidth; canvas.height = frame.displayHeight; }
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

// Are the hands holding still? Wrist positions over the last STILL window, measured in shoulder widths.
const wristHist = [];
function handsStill(res, now) {
  const pose = res.poseLandmarks?.[0];
  const sw = pose?.[11] && pose?.[12] ? Math.abs(pose[11].x - pose[12].x) || 0.2 : 0.2;
  const w = [res.leftHandLandmarks?.[0]?.[0], res.rightHandLandmarks?.[0]?.[0]];
  wristHist.push({ t: now, w });
  while (wristHist.length && now - wristHist[0].t > 450) wristHist.shift();
  if (wristHist.length < 3) return false;
  let spread = 0;
  for (const k of [0, 1]) {
    const pts = wristHist.map((h) => h.w[k]).filter(Boolean);
    if (pts.length < 2) continue;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    spread = Math.max(spread, (Math.max(...xs) - Math.min(...xs)) / sw, (Math.max(...ys) - Math.min(...ys)) / sw);
  }
  return spread < 0.12; // moved less than about 1/8 of a shoulder width
}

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
    : st.state === "starting" ? "Loading the sign model…"
    : seen && seen.body < 30 ? "Move back so your face and shoulders are in view"
    : seen && seen.hand > 30 && seen.raised < 10 ? "Raise your hands above the green line"
    : "";
  if (st.sentence) { $("words").textContent = st.words.join(" "); $("sentence").textContent = st.sentence; }
  else if (st.words.length) { $("words").textContent = st.words.join(" ") + " …"; $("sentence").textContent = ""; }
  if (st.lastWord && st.lastWord.startsWith("?")) $("words").title = "Last unsure guess: " + st.lastWord;
}
setInterval(ui, 300);
$("pauseBtn").onclick = () => {
  paused = !paused;
  $("pauseBtn").textContent = paused ? "Resume" : "Pause";
  $("pauseBtn").classList.toggle("paused", paused);
  if (paused) { clearTimeout(sentenceTimer); setCaption(""); }
  ui();
};
$("clearBtn").onclick = () => {
  clearTimeout(sentenceTimer); st.words = []; st.sentence = ""; setCaption("");
  $("words").textContent = "Sign with your hands above the green line"; $("sentence").textContent = ""; publish(true);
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
  const { raised, lineY } = handRaised(res, S.line);
  drawPreview(src, res, lineY, now);
  if (paused) return;
  handLog.push([!!(res.leftHandLandmarks?.length || res.rightHandLandmarks?.length), raised, !!res.poseLandmarks?.length]);
  if (handLog.length > 20) handLog.shift();
  const pct = (i) => Math.round((100 * handLog.filter((h) => h[i]).length) / handLog.length);
  st.seen = { hand: pct(0), raised: pct(1), body: pct(2) };
  const done = seg.push(resultToFrame(res), raised, now, handsStill(res, now));
  const was = st.state;
  st.state = seg.signing ? "signing" : "waiting";
  if (st.state === "signing" && was !== "signing" && sentenceTimer) { clearTimeout(sentenceTimer); sentenceTimer = null; }
  if (done) classify(done);
}

// ------------------------------------------------------------------ model
const engineLog = [];
async function classify(segment) {
  const t0 = performance.now();
  // A long piece may hold rest + sign: also try its first, middle and last parts and keep the surest guess.
  const f = segment.frames, n = f.length;
  const parts = [f];
  if (n >= 12) { const k = Math.max(8, Math.round(n * 0.6)); parts.push(f.slice(0, k), f.slice(Math.floor((n - k) / 2), Math.floor((n - k) / 2) + k), f.slice(n - k)); }
  const feats = parts.map((fr) => features89(dominantFlip(select(fr))));
  const x = tf.tensor(feats.flatMap((a) => Array.from(a)), [parts.length, SEQ_LEN, N_FEATURES]);
  const y = model.predict(x);
  const all = await y.data();
  tf.dispose([x, y]);
  let pick = 0, bestConf = -1;
  const C = all.length / parts.length;
  for (let j = 0; j < parts.length; j++) { const row = all.subarray(j * C, j * C + C); const m = Math.max(...row); if (m > bestConf) { bestConf = m; pick = j; } }
  const p = all.subarray(pick * C, pick * C + C);
  segment.part = ["whole", "start", "middle", "end"][pick];
  st.modelMs = Math.round(performance.now() - t0);
  let best = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
  const word = labels[best], conf = p[best];
  log(`sign: ${word} ${(conf * 100).toFixed(0)}% (${segment.frames.length} frames, ${segment.reason})`);
  // keep the last 100 guesses (with top 3) so the popup can download them as a log
  const top3 = [...p].map((v, i) => [i, v]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([i, v]) => `${labels[i]} ${(v * 100).toFixed(0)}%`);
  engineLog.push({ at: new Date().toISOString(), word, conf: +conf.toFixed(3), top3, frames: segment.frames.length, handFrames: segment.handFrames, part: segment.part,
    ms: Math.round((segment.endT ?? 0) - (segment.startT ?? 0)), reason: segment.reason, used: conf >= S.threshold, fps: fpsTimes.length, mpMs: Math.round(median(mpTimes)) });
  if (engineLog.length > 100) engineLog.shift();
  store.set({ engineLog });
  if (conf < S.threshold) { st.lastWord = `? (${word} ${(conf * 100).toFixed(0)}%)`; publish(true); return; }
  if (st.sentence) { st.words = []; st.sentence = ""; }          // a new sentence starts
  if (st.words[st.words.length - 1] !== word) st.words.push(word); // ignore an accidental repeat
  st.lastWord = `${word} (${(conf * 100).toFixed(0)}%)`;
  lastWordT = performance.now();
  setCaption(st.words.join(" ").toUpperCase() + " …");
  publish(true);
  clearTimeout(sentenceTimer);
  sentenceTimer = setTimeout(finishSentence, S.sentencePauseMs); // pause after the last word = sentence done
}

async function finishSentence() {
  sentenceTimer = null;
  if (!st.words.length || seg.signing || paused) return;
  const { text, by, ms } = await makeSentence(st.words, S.sentenceMode);
  st.sentence = text; st.sentenceBy = `${by}, ${Math.round(ms)} ms`;
  log(`sentence (${st.sentenceBy}): ${text}`);
  engineLog.push({ at: new Date().toISOString(), sentence: text, from: [...st.words], by: st.sentenceBy });
  store.set({ engineLog });
  setCaption(text);
  publish(true);
  if (S.voiceOn) speak(text);
}

// ------------------------------------------------------------------ voice
let tts = null, ttsLoading = null;
async function loadTts() {
  const { FilesetResolver: AF, TextToSpeech } = await import("../lib/mediapipe-audio/audio_bundle.mjs");
  const voiceUrl = localStorage.getItem("scribeVoiceUrl") || "https://huggingface.co/litert-community/phonon-31m-en/resolve/main/phonon_int8.litertlm";
  const res = await (await caches.open("scribe-voice-models")).match(voiceUrl);
  if (!res) throw new Error("voice model not downloaded yet (open the voice check page once)");
  const files = await AF.forAudioTasks(chrome.runtime.getURL("lib/mediapipe-audio/wasm"));
  tts = await TextToSpeech.createFromOptions(files, { baseOptions: { modelAssetBuffer: new Uint8Array(await res.arrayBuffer()), delegate: "CPU" } });
  await tts.synthesize("ok"); // warm-up: the first real sentence starts faster
  log("voice ready");
}
async function speak(text) {
  try {
    if (!tts) { ttsLoading ??= loadTts(); await ttsLoading; }
    const t0 = performance.now();
    const r = await tts.synthesize(text);
    const b = new Uint8Array(r.samples.buffer, r.samples.byteOffset, r.samples.byteLength);
    let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    await store.set({ voiceClip: { b64: btoa(s), rate: r.sampleRateHz, label: text } });
    await store.set({ voiceSay: Date.now() });
    st.voiceMs = Math.round(performance.now() - t0);
    publish(true);
  } catch (e) { st.error = "voice: " + e.message; ttsLoading = null; publish(true); }
}
store.onChanged.addListener((c) => { if (c.voiceOn?.newValue && !tts) ttsLoading ??= loadTts().catch((e) => { st.error = "voice: " + e.message; ttsLoading = null; }); });

setInterval(() => { if (st.state !== "starting" && st.state !== "error" && fpsTimes.length && performance.now() - fpsTimes[fpsTimes.length - 1] > 3000) {
  st.error = "camera frames stopped"; publish(true);
  // The GPU setting froze MediaPipe in tests: fall back to CPU (the Scribe box restarts by itself).
  if (S.delegate === "GPU") { log("frames stopped on GPU, switching to CPU"); store.set({ delegate: "CPU" }); }
} }, 2000);

start().then(() => { if (S.voiceOn) ttsLoading ??= loadTts().catch((e) => { st.error = "voice: " + e.message; ttsLoading = null; }); })
  .catch((e) => { st.state = "error"; st.error = e.message; publish(true); log("start failed", e); });

// for automated tests only
globalThis.__scribeEngine = { st, classifyFrames: (frames) => classify({ frames, reason: "test" }), finishSentence };
