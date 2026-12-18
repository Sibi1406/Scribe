// Week 5: camera -> MediaPipe Holistic -> sign cutter -> preprocessing -> hybrid model (TF.js, WASM) -> word.
import { FilesetResolver, HolisticLandmarker } from "../lib/mediapipe/vision_bundle.mjs";
import { resultToFrame, select, dominantFlip, features89, SEQ_LEN, N_FEATURES } from "../common/preprocess.js";
import { Segmenter } from "../common/segmenter.js";

const $ = (id) => document.getElementById(id);
const view = $("view"), ctx = view.getContext("2d");
const video = document.createElement("video");
video.muted = true; video.playsInline = true;

let landmarker = null, model = null, labels = null, seg = null;
let busy = false, lastPreview = 0, lastVideoTime = -1;
const history = [], log = [];
const fpsTimes = [], mpMs = [], modelMs = [], delayMs = [];
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const keep = (a, v, n = 60) => { a.push(v); if (a.length > n) a.shift(); };

// ---------------------------------------------------------------- setup
async function setup() {
  const st = $("stats");
  st.textContent = "Loading the sign model...";
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  tf.wasm.setWasmPaths(chrome.runtime.getURL("lib/tfjs/"));
  await tf.setBackend("wasm"); await tf.ready();
  model = await tf.loadGraphModel(chrome.runtime.getURL("model/model.json"));
  labels = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json();
  const warm = model.predict(tf.zeros([1, SEQ_LEN, N_FEATURES])); await warm.data(); warm.dispose();

  st.textContent = "Loading MediaPipe (first time takes a few seconds)...";
  const fileset = await FilesetResolver.forVisionTasks(chrome.runtime.getURL("lib/mediapipe/wasm"));
  const make = (delegate) => HolisticLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: chrome.runtime.getURL("lib/mediapipe/holistic_landmarker.task"), delegate },
    runningMode: "VIDEO",
  });
  const want = $("delegate").value;
  try { landmarker = await make(want); }
  catch (e) { console.warn("[Scribe live] GPU failed, using CPU", e); landmarker = await make("CPU"); $("delegate").value = "CPU"; }

  const [w, h] = $("size").value.split("x").map(Number);
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: w, height: h }, audio: false });
  video.srcObject = stream;
  await video.play();
  view.width = video.videoWidth; view.height = video.videoHeight;
  seg = new Segmenter({ GAP_MS: Number($("gap").value) });
  setState("waiting");
  loop();
}

// ---------------------------------------------------------------- per frame
function dots(lms, color, r = 3) {
  if (!lms) return;
  ctx.fillStyle = color;
  for (const p of lms) { ctx.beginPath(); ctx.arc(p.x * view.width, p.y * view.height, r, 0, 7); ctx.fill(); }
}

function loop() {
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const t0 = performance.now();
    const res = landmarker.detectForVideo(video, now);
    keep(mpMs, performance.now() - t0);
    keep(fpsTimes, now, 200); while (fpsTimes.length && now - fpsTimes[0] > 1000) fpsTimes.shift();

    ctx.drawImage(video, 0, 0, view.width, view.height);
    dots(res.poseLandmarks?.[0]?.slice(0, 17), "#ffd400", 3);
    dots(res.leftHandLandmarks?.[0], "#00e0ff", 3);
    dots(res.rightHandLandmarks?.[0], "#ff3df0", 3);

    const hand = handRaised(res);
    const done = seg.push(resultToFrame(res), hand, now);
    setState(seg.signing ? "signing" : "waiting");
    if (done) classify(done, false);
    else if (seg.signing && now - lastPreview > 400 && !busy) { lastPreview = now; classify({ frames: seg.current() }, true); }
    showStats();
  }
  if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(loop);
  else requestAnimationFrame(loop);
}

// A hand only counts as "signing" when its wrist is above the signing line
// (shoulder height + LINE x shoulder width). Hands resting on the desk or lap are ignored,
// so a sign ends when the hands go down, even if they are still in view.
function handRaised(res) {
  const hands = [res.leftHandLandmarks?.[0], res.rightHandLandmarks?.[0]].filter(Boolean);
  if (!hands.length) return false;
  const pose = res.poseLandmarks?.[0];
  const ls = pose?.[11], rs = pose?.[12];
  if (!ls || !rs) return true; // no shoulders seen: fall back to "any hand"
  const midY = (ls.y + rs.y) / 2, sw = Math.abs(ls.x - rs.x);
  const lineY = midY + Number($("line").value) * sw;
  ctx.strokeStyle = "rgba(0,255,120,0.8)"; ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, lineY * view.height); ctx.lineTo(view.width, lineY * view.height); ctx.stroke();
  ctx.setLineDash([]);
  return hands.some((h) => h[0].y < lineY);
}

// ---------------------------------------------------------------- model
async function classify(segment, preview) {
  if (preview && busy) return;
  busy = true;
  try {
    const t0 = performance.now();
    const x89 = dominantFlip(select(segment.frames));
    const feat = features89(x89);
    const x = tf.tensor(feat, [1, SEQ_LEN, N_FEATURES]);
    const y = model.predict(x);
    const p = await y.data();
    tf.dispose([x, y]);
    const ms = performance.now() - t0;
    const top = [...p.keys()].sort((a, b) => p[b] - p[a]).slice(0, 3).map((i) => ({ sign: labels[i], p: p[i] }));
    if (preview) { $("preview").textContent = `while signing: maybe "${top[0].sign}" (${(top[0].p * 100).toFixed(0)}%)`; return; }
    keep(modelMs, ms);
    const delay = performance.now() - segment.endT + Number($("gap").value); // from the last hand frame to the word
    keep(delayMs, delay);
    onResult(segment, top, ms, delay);
  } catch (e) { console.error("[Scribe live]", e); }
  finally { busy = false; }
}

function onResult(segment, top, ms, delay) {
  const thr = Number($("thr").value) / 100;
  const accepted = top[0].p >= thr;
  const secs = (segment.endT - segment.startT) / 1000;
  $("preview").textContent = "";
  $("top3").textContent = top.map((t, i) => `${i + 1}. ${t.sign.padEnd(14)} ${(t.p * 100).toFixed(1)}%`).join("\n");
  const norm = (w) => w.toLowerCase().replace(/[^a-z]/g, ""); // "Thank you" == "thankyou"
  const expect = norm($("expect").value);
  if (accepted) {
    $("word").textContent = top[0].sign;
    $("conf").textContent = `${(top[0].p * 100).toFixed(0)}% sure, ${segment.frames.length} frames in ${secs.toFixed(1)} s`;
    history.push(top[0].sign);
    if (history.length > 12) history.shift();
    $("history").textContent = history.join(" ");
    if ($("toMeet").checked) chrome.storage.local.set({ caption: history.slice(-3).join(" ").toUpperCase() });
    if ($("speak").checked) speak(top[0].sign);
  } else {
    $("word").textContent = "?";
    $("conf").textContent = `not sure (best guess "${top[0].sign}" ${(top[0].p * 100).toFixed(0)}%), try again`;
  }
  const entry = {
    time: new Date().toISOString(), expected: expect || null, top3: top.map((t) => [t.sign, +t.p.toFixed(4)]),
    accepted, frames: segment.frames.length, seconds: +secs.toFixed(2), fps: +(segment.frames.length / Math.max(secs, 0.01)).toFixed(1),
    end_reason: segment.reason, model_ms: +ms.toFixed(1), delay_ms: Math.round(delay),
    mediapipe_ms_median: +median(mpMs).toFixed(1),
  };
  if (expect) {
    entry.correct_top1 = norm(top[0].sign) === expect;
    entry.correct_top3 = top.some((t) => norm(t.sign) === expect);
  }
  log.push(entry);
  showScore();
}

function showScore() {
  const tests = log.filter((e) => e.expected);
  if (!tests.length) return ($("score").textContent = "");
  const t1 = tests.filter((e) => e.correct_top1).length, t3 = tests.filter((e) => e.correct_top3).length;
  const last = tests[tests.length - 1];
  $("score").innerHTML = `Last: <b class="${last.correct_top1 ? "ok" : "bad"}">${last.correct_top1 ? "RIGHT" : "WRONG"}</b> ` +
    `&nbsp; Total: ${t1}/${tests.length} right (${((t1 / tests.length) * 100).toFixed(0)}%), top-3 ${t3}/${tests.length}`;
}

// ---------------------------------------------------------------- voice (optional)
let tts = null, ttsLoading = null;
async function loadTts() {
  const { FilesetResolver: AF, TextToSpeech } = await import("../lib/mediapipe-audio/audio_bundle.mjs");
  const url = localStorage.getItem("scribeVoiceUrl") ||
    "https://huggingface.co/litert-community/phonon-31m-en/resolve/main/phonon_int8.litertlm";
  const res = await (await caches.open("scribe-voice-models")).match(url);
  if (!res) throw new Error("voice model not downloaded yet: open the voice check page and press Load voice model once");
  const bytes = new Uint8Array(await res.arrayBuffer());
  const files = await AF.forAudioTasks(chrome.runtime.getURL("lib/mediapipe-audio/wasm"));
  tts = await TextToSpeech.createFromOptions(files, { baseOptions: { modelAssetBuffer: bytes, delegate: "CPU" } });
  await tts.synthesize("ok"); // warm-up, so the first real word is faster
}
async function speak(word) {
  try {
    if (!tts) { ttsLoading ??= loadTts(); await ttsLoading; }
    const r = await tts.synthesize(word);
    const b = new Uint8Array(r.samples.buffer, r.samples.byteOffset, r.samples.byteLength);
    let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    await chrome.storage.local.set({ voiceClip: { b64: btoa(s), rate: r.sampleRateHz, label: word } });
    await chrome.storage.local.set({ voiceSay: Date.now() });
  } catch (e) { $("conf").textContent = "Voice: " + e.message; ttsLoading = null; }
}

// ---------------------------------------------------------------- display
function setState(s) {
  const el = $("state");
  if (el.dataset.s === s) return;
  el.dataset.s = s;
  el.className = s === "signing" ? "signing" : "";
  el.textContent = s === "signing" ? "signing..." : s === "waiting" ? "waiting for a sign (hands in view)" : s;
}

function showStats() {
  const fps = fpsTimes.length;
  $("stats").textContent =
    `camera + MediaPipe: ${fps} fps   MediaPipe ${median(mpMs).toFixed(0)} ms/frame (${$("delegate").value}, ${view.width}x${view.height})\n` +
    `sign model: ${isNaN(median(modelMs)) ? "-" : median(modelMs).toFixed(0) + " ms"} (TF.js WASM)   ` +
    `delay from hands down to word: ${isNaN(median(delayMs)) ? "-" : median(delayMs).toFixed(0) + " ms"} (includes the ${$("gap").value} ms wait)\n` +
    `signs recognised: ${log.length}` + (fps && fps < 10 ? "   NOTE: under 10 fps, try 480x360 or close other tabs" : "");
}

function download() {
  const meta = {
    created: new Date().toISOString(), userAgent: navigator.userAgent,
    camera: `${view.width}x${view.height}`, delegate: $("delegate").value,
    threshold: Number($("thr").value), gap_ms: Number($("gap").value),
    median_mediapipe_ms: median(mpMs), median_model_ms: median(modelMs), median_delay_ms: median(delayMs),
  };
  const blob = new Blob([JSON.stringify({ meta, results: log }, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `scribe_live_log_${Date.now()}.json`;
  a.click();
}

// ---------------------------------------------------------------- buttons
$("start").onclick = () => {
  $("start").disabled = $("size").disabled = $("delegate").disabled = true;
  setup().catch((e) => { $("stats").textContent = "Error: " + e.message; console.error(e); });
};
$("mirror").onchange = (e) => view.classList.toggle("mirror", e.target.checked);
$("gap").onchange = (e) => { if (seg) seg.o.GAP_MS = Number(e.target.value); };
$("clear").onclick = () => { history.length = 0; $("history").textContent = ""; $("word").textContent = ""; if ($("toMeet").checked) chrome.storage.local.set({ caption: "" }); };
$("save").onclick = download;
$("toMeet").onchange = (e) => { if (e.target.checked) chrome.storage.local.set({ burnOn: true }); };
$("speak").onchange = (e) => { if (e.target.checked) { chrome.storage.local.set({ voiceOn: true }); ttsLoading ??= loadTts().catch((err) => { $("conf").textContent = "Voice: " + err.message; ttsLoading = null; }); } };

// for automated tests only
window.__scribeLive = { classifyFrames: (frames) => classify({ frames, startT: performance.now() - 1000, endT: performance.now(), reason: "test" }, false), log };
