import { FilesetResolver, HolisticLandmarker } from "../lib/mediapipe/vision_bundle.mjs";
import { resultToFrame, features, SEQ_LEN, N_FEATURES } from "../common/preprocess.js";

const $ = (id) => document.getElementById(id);
const view = $("view"), ctx = view.getContext("2d");
const video = document.createElement("video");
video.muted = true; video.playsInline = true;

let landmarker = null, recording = null;
const clips = [];
const fpsTimes = [];
let lastVideoTime = -1;

async function setup() {
  $("stats").textContent = "Loading MediaPipe (first time takes a few seconds)...";
  const fileset = await FilesetResolver.forVisionTasks(chrome.runtime.getURL("lib/mediapipe/wasm"));
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: chrome.runtime.getURL("lib/mediapipe/holistic_landmarker.task"), delegate },
    runningMode: "VIDEO",
  });
  try { landmarker = await HolisticLandmarker.createFromOptions(fileset, opts("GPU")); }
  catch (e) { console.warn("GPU failed, using CPU", e); landmarker = await HolisticLandmarker.createFromOptions(fileset, opts("CPU")); }
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
  video.srcObject = stream;
  await video.play();
  view.width = video.videoWidth; view.height = video.videoHeight;
  $("rec").disabled = false;
  requestAnimationFrame(loop);
}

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
    const ms = performance.now() - t0;
    fpsTimes.push(now); while (fpsTimes.length && now - fpsTimes[0] > 1000) fpsTimes.shift();

    ctx.drawImage(video, 0, 0, view.width, view.height); // NOT mirrored: same as what Meet sends
    dots(res.faceLandmarks?.[0], "rgba(200,200,200,0.5)", 1);
    dots(res.poseLandmarks?.[0], "#ffd400", 4);
    dots(res.leftHandLandmarks?.[0], "#00e0ff", 4);   // MediaPipe "left hand"
    dots(res.rightHandLandmarks?.[0], "#ff3df0", 4);  // MediaPipe "right hand"

    const frame = resultToFrame(res);
    if (recording) {
      recording.frames.push(frame);
      if (now >= recording.end) finishClip();
    }
    const nose = res.poseLandmarks?.[0]?.[0];
    const side = (h) => (h && nose ? (h[0].x < nose.x ? "image-LEFT side" : "image-RIGHT side") : "-");
    $("stats").textContent =
      `fps ${fpsTimes.length}   detect ${ms.toFixed(1)} ms\n` +
      `face ${res.faceLandmarks?.[0]?.length ?? 0} pts   pose ${res.poseLandmarks?.[0]?.length ?? 0} pts\n` +
      `"left_hand"  (blue)  : ${res.leftHandLandmarks?.[0] ? "seen, wrist on " + side(res.leftHandLandmarks[0]) : "not seen"}\n` +
      `"right_hand" (pink)  : ${res.rightHandLandmarks?.[0] ? "seen, wrist on " + side(res.rightHandLandmarks[0]) : "not seen"}\n` +
      `clips recorded: ${clips.length}`;
  }
  requestAnimationFrame(loop);
}

function startClip() {
  let n = 3;
  $("rec").disabled = true;
  const tick = () => {
    if (n > 0) { $("countdown").textContent = `Get ready... ${n--}`; setTimeout(tick, 700); return; }
    $("countdown").textContent = "SIGN NOW";
    const now = performance.now();
    recording = { sign: $("sign").value.trim() || "unknown", start: now, end: now + Number($("secs").value) * 1000, frames: [] };
  };
  tick();
}

function finishClip() {
  const r = recording; recording = null;
  const secs = (performance.now() - r.start) / 1000;
  const feat = features(r.frames);
  clips.push({
    sign: r.sign, fps: +(r.frames.length / secs).toFixed(1),
    width: video.videoWidth, height: video.videoHeight,
    // Kaggle layout: frames x 543 x [x,y,z]; null = not detected
    frames: r.frames.map((f) => f.map((p) => p.map((v) => (Number.isFinite(v) ? +v.toFixed(5) : null)))),
    // the browser preprocessing output, so the notebook can check Python == JS
    js_features: { seq_len: SEQ_LEN, n_features: N_FEATURES, data: Array.from(feat, (v) => +v.toFixed(6)) },
  });
  $("countdown").textContent = `Saved clip ${clips.length} (${r.frames.length} frames, ${(r.frames.length / secs).toFixed(0)} fps)`;
  $("save").textContent = `Download all clips (${clips.length})`;
  $("save").disabled = false; $("rec").disabled = false;
}

function download() {
  const meta = { created: new Date().toISOString(), userAgent: navigator.userAgent, mediapipe: "tasks-vision 1.3.0 HolisticLandmarker" };
  const blob = new Blob([JSON.stringify({ meta, clips })], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `scribe_recording_${Date.now()}.json`;
  a.click();
}

$("start").onclick = () => { $("start").disabled = true; setup().catch((e) => { $("stats").textContent = "Error: " + e.message; console.error(e); }); };
$("rec").onclick = startClip;
$("save").onclick = download;
