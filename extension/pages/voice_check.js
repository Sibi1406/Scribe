// Week-4 voice spike: on-device text-to-speech with MediaPipe tasks-audio 1.4.0.
// The model is downloaded once and kept in the Cache API, so later runs work offline.
import { FilesetResolver, TextToSpeech } from "../lib/mediapipe-audio/audio_bundle.mjs";

const DEFAULT_URL = "https://huggingface.co/litert-community/phonon-31m-en/resolve/main/phonon_int8.litertlm";
const CACHE = "scribe-voice-models";
const $ = (id) => document.getElementById(id);
const out = $("out");
const log = (s) => { out.textContent += s + "\n"; console.log("[Scribe voice]", s); };

let tts = null;
let last = null; // { samples: Float32Array, sampleRateHz }

$("url").value = localStorage.getItem("scribeVoiceUrl") || DEFAULT_URL;

// Download with a progress line, or read it from the cache if we already have it.
async function getModelBytes(url) {
  const cache = await caches.open(CACHE);
  let res = await cache.match(url);
  if (res) { log("Model found in the browser cache (no download)."); return new Uint8Array(await res.arrayBuffer()); }
  log("Downloading the voice model (first time only)...");
  res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const parts = []; let got = 0, lastPct = -10;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    const pct = total ? Math.floor((got / total) * 100) : -1;
    if (pct >= lastPct + 10) { log(`  ${pct}%  (${(got / 1e6).toFixed(0)} MB)`); lastPct = pct; }
  }
  const bytes = new Uint8Array(got); let o = 0;
  for (const p of parts) { bytes.set(p, o); o += p.length; }
  await cache.put(url, new Response(bytes, { headers: { "content-type": "application/octet-stream" } }));
  log(`Downloaded ${(got / 1e6).toFixed(1)} MB and saved it in the cache.`);
  return bytes;
}

$("load").onclick = async () => {
  try {
    const url = $("url").value.trim();
    localStorage.setItem("scribeVoiceUrl", url);
    const t0 = performance.now();
    const bytes = await getModelBytes(url);
    const files = await FilesetResolver.forAudioTasks(chrome.runtime.getURL("lib/mediapipe-audio/wasm"));
    tts?.close();
    tts = await TextToSpeech.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: bytes, delegate: "CPU" }, // CPU: the GPU is busy with MediaPipe Holistic
    });
    log(`Voice model ready in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    try {
      const voices = await tts.listVoices();
      log("Voices: " + voices.map((v) => v.voiceId ?? v.id ?? JSON.stringify(v)).join(", "));
    } catch { /* not every model lists voices */ }
  } catch (e) { log("PROBLEM loading the model: " + (e?.message || e)); }
};

$("say").onclick = async () => {
  if (!tts) return log("Press 'Load voice model' first.");
  try {
    const t0 = performance.now();
    const r = await tts.synthesize($("text").value || "Hello");
    const ms = performance.now() - t0;
    last = { samples: r.samples, sampleRateHz: r.sampleRateHz };
    const secs = r.samples.length / r.sampleRateHz;
    log(`Made ${secs.toFixed(2)} s of speech in ${ms.toFixed(0)} ms (${r.sampleRateHz} Hz). ` +
        (ms < 500 ? "Fast enough (target under 500 ms)." : "Slower than the 500 ms target."));
    play(last);
  } catch (e) { log("PROBLEM making speech: " + (e?.message || e)); }
};

function play({ samples, sampleRateHz }) {
  const ctx = new AudioContext();
  const buf = ctx.createBuffer(1, samples.length, sampleRateHz);
  buf.copyToChannel(samples, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf; src.connect(ctx.destination); src.start();
  src.onended = () => ctx.close();
}

// chrome.storage cannot hold a Float32Array, so store it as base64 text (1 s of speech is about 130 KB).
function toBase64(f32) {
  const b = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
async function saveClip(clip, label) {
  await chrome.storage.local.set({ voiceClip: { b64: toBase64(clip.samples), rate: clip.sampleRateHz, label } });
  log(`Saved "${label}" for Meet (${(clip.samples.length / clip.sampleRateHz).toFixed(2)} s).`);
}

$("save").onclick = () => (last ? saveClip(last, $("text").value || "Hello") : log("Press 'Say it here' first."));

$("beep").onclick = () => {
  const rate = 24000, n = rate * 0.6, s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = 0.4 * Math.sin((2 * Math.PI * 880 * i) / rate) * Math.min(1, i / 600, (n - i) / 600);
  last = { samples: s, sampleRateHz: rate };
  play(last);
  saveClip(last, "test beep");
};
