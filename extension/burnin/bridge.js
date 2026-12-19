// Runs in the extension's own (isolated) world on meet.google.com.
// It reads the popup settings from chrome.storage and passes them to page_hook.js,
// which runs inside the page itself and cannot read chrome.storage.
const DEFAULTS = { burnOn: false, caption: "", voiceOn: false, voiceMode: "mix" };

function send(settings) {
  window.postMessage({ source: "scribe-ext", type: "settings", settings }, "*");
}

// The popup's "Say it in Meet now" button changes voiceSay; then we send the saved clip to the page.
function sendClip() {
  chrome.storage.local.get({ voiceClip: null }, ({ voiceClip }) => {
    if (!voiceClip) return console.log("[Scribe] no saved voice clip; use the voice check page first");
    const bytes = Uint8Array.from(atob(voiceClip.b64), (c) => c.charCodeAt(0));
    const samples = new Float32Array(bytes.buffer);
    window.postMessage({ source: "scribe-ext", type: "speak", samples, rate: voiceClip.rate, label: voiceClip.label, sentAt: Date.now() }, "*");
  });
}

chrome.storage.local.get(DEFAULTS, send);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.voiceSay) return sendClip();
  // only resend settings when one of them changed (the engine writes its status often)
  if (!Object.keys(changes).some((k) => k in DEFAULTS)) return;
  chrome.storage.local.get(DEFAULTS, send);
});
// page_hook.js asks again in case it started after our first message
window.addEventListener("message", (e) => {
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "hello") {
    chrome.storage.local.get(DEFAULTS, send);
  }
});

// ---- week 6: the Scribe engine runs in a small box in this Meet tab while "Scribe in Meet" is on.
// (A hidden background page was slowed down by Chrome until it froze; a visible tab is not.)
let box = null;
function syncEngine({ scribeOn, camera, delegate }) {
  if (window !== window.top) return;
  if (!scribeOn) { box?.remove(); box = null; return; }
  const src = chrome.runtime.getURL(`offscreen/engine.html?c=${camera}&d=${delegate}`);
  if (box && box.dataset.src === src) return;
  box?.remove();
  box = document.createElement("iframe");
  box.dataset.src = src;
  box.src = src;
  box.allow = "camera";
  box.title = "Scribe";
  Object.assign(box.style, { position: "fixed", left: "12px", bottom: "96px", width: "192px", height: "166px",
    border: "2px solid #f07b22", borderRadius: "8px", zIndex: 2147483647, background: "#111" });
  (document.body || document.documentElement).appendChild(box);
}
const ENGINE_KEYS = { scribeOn: false, camera: "640x480", delegate: "CPU" };
const startEngine = () => chrome.storage.local.get(ENGINE_KEYS, syncEngine);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startEngine); else startEngine();
chrome.storage.onChanged.addListener((c) => {
  if (c.cameraOk && box) { box.remove(); box = null; } // camera was just allowed: start again
  if (c.cameraOk || Object.keys(c).some((k) => k in ENGINE_KEYS)) startEngine();
});
