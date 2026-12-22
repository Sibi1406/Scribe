// Runs in the extension's own (isolated) world on meet.google.com.
// It reads the popup settings from chrome.storage and passes them to page_hook.js,
// which runs inside the page itself and cannot read chrome.storage.
const DEFAULTS = { burnOn: false, caption: "", voiceOn: false, voiceMode: "mix", voiceHear: false };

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
  // what happened to the last spoken sentence (shown in the Scribe panel log)
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "voiceReport") {
    chrome.storage.local.set({ voiceReport: { text: String(e.data.text), at: Date.now() } });
  }
});

// ---- week 6: the Scribe panel (engine + controls) floats over Meet while you are in a call.
// It starts when Meet opens your camera/mic and goes away by itself when you leave the call.
// (A hidden background page was slowed down by Chrome until it froze; a visible tab is not.)
const PANEL = { w: 288, h: 468, miniW: 66, miniH: 52 };
let box = null, inCall = false, leaveTimer = null, pos = null, mini = false;
// Only one Meet tab may use Scribe at a time (one camera reader, one caption). The newest call wins.
const TAB_ID = Math.random().toString(36).slice(2);
let owner = null;

function place() {
  if (!box) return;
  const w = mini ? PANEL.miniW : PANEL.w, h = mini ? PANEL.miniH : Math.min(PANEL.h, innerHeight - 24);
  pos ??= { x: 16, y: innerHeight - h - 96 };
  // small = a round button stuck to the right edge of the window (only up/down can change)
  const x = mini ? innerWidth - w : Math.max(4, Math.min(pos.x, innerWidth - w - 4));
  pos.y = Math.max(4, Math.min(pos.y, innerHeight - h - 4));
  Object.assign(box.style, { left: x + "px", top: pos.y + "px", width: w + "px", height: h + "px",
    borderRadius: mini ? "26px 0 0 26px" : "16px" });
}

function syncEngine({ scribeOn, camera, delegate, panelPos, panelMini, engineOwner }) {
  if (window !== window.top) return;
  owner = engineOwner;
  if (scribeOn && inCall && !owner) { chrome.storage.local.set({ engineOwner: TAB_ID }); return; } // claim, then sync again
  if (!scribeOn || !inCall || owner !== TAB_ID) {
    if (box) chrome.storage.local.set({ engineStatus: { state: "off", at: Date.now() } });
    box?.remove(); box = null; return;
  }
  const src = chrome.runtime.getURL(`offscreen/engine.html?c=${camera}&d=${delegate}`);
  if (box && box.dataset.src === src) return;
  box?.remove();
  if (panelPos && !pos) pos = panelPos;
  mini = !!panelMini;
  box = document.createElement("iframe");
  box.dataset.src = src;
  box.src = src;
  box.allow = "camera; language-model"; // language-model = Chrome built-in AI (a frame needs it allowed)
  box.title = "Scribe";
  Object.assign(box.style, { position: "fixed", border: "0", borderRadius: "16px", zIndex: 2147483647,
    background: "transparent", colorScheme: "normal", boxShadow: "0 12px 32px rgba(20,12,40,.35)" });
  (document.body || document.documentElement).appendChild(box);
  place();
}
const ENGINE_KEYS = { scribeOn: false, camera: "640x480", delegate: "CPU" };
const startEngine = () => chrome.storage.local.get({ ...ENGINE_KEYS, panelPos: null, panelMini: false, engineOwner: null }, syncEngine);
function release() { if (owner === TAB_ID) chrome.storage.local.set({ engineOwner: null }); }
addEventListener("pagehide", release);
chrome.storage.onChanged.addListener((c) => {
  if (c.cameraOk && box) { box.remove(); box = null; } // camera was just allowed: start again
  if (c.scribeOn?.newValue && inCall) chrome.storage.local.set({ engineOwner: TAB_ID }); // switched on mid-call
  if (c.cameraOk || "engineOwner" in c || Object.keys(c).some((k) => k in ENGINE_KEYS)) startEngine();
});
addEventListener("resize", place);

window.addEventListener("message", (e) => {
  // call started / ended (from page_hook.js)
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "call") {
    clearTimeout(leaveTimer);
    if (e.data.live > 0) {
      // a newly joined call takes Scribe over from any other Meet tab
      if (!inCall) { inCall = true; chrome.storage.local.set({ engineOwner: TAB_ID }); }
    }
    // wait a moment: Meet briefly stops the camera when you switch cameras
    else leaveTimer = setTimeout(() => { inCall = false; release(); startEngine(); }, 3000);
  }
  // the panel asks to be moved or minimised
  if (box && e.source === box.contentWindow && e.data?.scribePanel) {
    const m = e.data.scribePanel;
    if (m === "dragStart") startOverlay(e.data.gx, e.data.gy);
    if (m === "drag") { if (!mini) pos.x += e.data.dx; pos.y += e.data.dy; place(); }
    if (m === "dragEnd") { endOverlay(); chrome.storage.local.set({ panelPos: pos }); }
    if (m === "mini") {
      mini = !!e.data.on;
      // opening from the edge button: put the panel next to it
      if (!mini && e.data.fromEdge) pos.x = innerWidth - PANEL.w - 16;
      place(); chrome.storage.local.set({ panelMini: mini, panelPos: pos });
    }
  }
});
window.postMessage({ source: "scribe-ext", type: "askCall" }, "*");

// While dragging, a see-through cover over the page catches the mouse when it leaves the panel,
// so the panel keeps following it.
let cover = null;
function startOverlay(gx, gy) {
  endOverlay();
  let moved = 0;
  cover = document.createElement("div");
  Object.assign(cover.style, { position: "fixed", inset: "0", zIndex: 2147483647, cursor: "grabbing", background: "transparent" });
  cover.addEventListener("pointermove", (ev) => {
    const r = box.getBoundingClientRect();
    const dx = ev.clientX - (r.left + gx), dy = ev.clientY - (r.top + gy);
    moved += Math.abs(dx) + Math.abs(dy);
    if (!mini) pos.x += dx; pos.y += dy; place();
  });
  cover.addEventListener("pointerup", () => {
    endOverlay(); chrome.storage.local.set({ panelPos: pos });
    if (moved < 4 && mini) box?.contentWindow.postMessage({ scribeOpen: true }, "*");
  });
  (document.body || document.documentElement).appendChild(cover);
}
function endOverlay() { cover?.remove(); cover = null; }
