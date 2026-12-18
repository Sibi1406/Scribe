// Runs in the extension's own (isolated) world on meet.google.com.
// It reads the popup settings from chrome.storage and passes them to page_hook.js,
// which runs inside the page itself and cannot read chrome.storage.
const DEFAULTS = { burnOn: false, caption: "HELLO", voiceOn: false, voiceMode: "mix" };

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
