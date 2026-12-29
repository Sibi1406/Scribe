// Runs in the extension's own (isolated) world on the meeting sites in manifest.json, in every frame of the page.
// The Scribe panel lives in the page itself (the top frame). Zoom's meeting is in a frame inside the page: there this
// file only passes messages between page_hook.js and the top frame.
// It reads the popup settings from chrome.storage and passes them to page_hook.js,
// which runs inside the page itself and cannot read chrome.storage.
for (let id = 0; id < 100;) { id = setTimeout(() => {}, 0); clearTimeout(id); } // keep clear of timers that Teams cancels by mistake (see page_hook.js)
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
  // only the frame that is in the call speaks (other tabs and frames of meeting sites may be open too)
  if (changes.voiceSay) return liveHere ? sendClip() : undefined;
  // only resend settings when one of them changed (the engine writes its status often)
  if (!Object.keys(changes).some((k) => k in DEFAULTS)) return;
  chrome.storage.local.get(DEFAULTS, send);
});
// page_hook.js asks again in case it started after our first message
window.addEventListener("message", (e) => {
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "hello") {
    chrome.storage.local.get(DEFAULTS, send);
  }
  // how your own video is shown on this site (for the saved log)
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "selfView") chrome.storage.local.set({ selfView: e.data.info });
  // what happened to the last spoken sentence (shown in the Scribe panel log)
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "voiceReport") {
    chrome.storage.local.set({ voiceReport: { text: String(e.data.text), at: Date.now() } });
  }
});

// ---- week 6: the Scribe panel (engine + controls) floats over the meeting page while you are in a call.
// It starts when the site opens your camera/mic and goes away by itself when you leave the call.
// (A hidden background page was slowed down by Chrome until it froze; a visible tab is not.)
const PANEL = { w: 288, h: 468, miniW: 66, miniH: 52 };
let box = null, inCall = false, leaveTimer = null, pos = null, mini = false;
// Only one meeting tab may use Scribe at a time (one camera reader, one caption). The newest call wins.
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
  if (!TOP) return;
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

// ---- which frames of this page use the camera or mic
const TOP = window === window.top;
let liveHere = 0;               // tracks used by this frame
const liveFrames = new Map();   // top frame only: window of the frame -> tracks it uses
let pictureFor = null;          // top frame only: the frame that was last asked for a camera picture
const inPage = (w) => { for (; w; w = w.parent) { if (w === window) return true; if (w === w.parent) return false; } return false; };
if (TOP) setInterval(() => { // a frame that was removed can't say that its call ended
  for (const [w, n] of liveFrames) if (n && w.closed) callNews(w, 0);
}, 1000);
else addEventListener("pagehide", () => window.top.postMessage({ scribeFrame: "call", live: 0 }, "*"));

window.addEventListener("message", (e) => {
  const d = e.data;
  if (e.source === window && d?.source === "scribe-page") {
    if (d.type === "call") {
      liveHere = d.live;
      if (TOP) callNews(window, d.live); else window.top.postMessage({ scribeFrame: "call", live: d.live }, "*");
    }
    if (d.type === "picture") {
      if (TOP) box?.contentWindow?.postMessage({ scribePicture: d.picture }, "*", [d.picture]);
      else window.top.postMessage({ scribeFrame: "picture", picture: d.picture }, "*", [d.picture]);
    }
  } else if (TOP && e.source !== window && d?.scribeFrame && inPage(e.source)) { // from bridge.js in a frame
    if (d.scribeFrame === "call") callNews(e.source, Number(d.live) || 0);
    if (d.scribeFrame === "picture" && e.source === pictureFor && d.picture instanceof ImageBitmap)
      box?.contentWindow?.postMessage({ scribePicture: d.picture }, "*", [d.picture]);
  } else if (!TOP && e.source === window.top && d?.scribeAsk === "picture") askPicture(d.width);
});
const askPicture = (width) => window.postMessage({ source: "scribe-ext", type: "wantPicture", width }, "*");
// The panel is ready for the next camera picture: ask the frame that is in the call.
function panelWantsPicture(width) {
  pictureFor = [...liveFrames].find(([, n]) => n > 0)?.[0] ?? null;
  if (pictureFor === window) askPicture(width);
  else pictureFor?.postMessage({ scribeAsk: "picture", width }, "*");
}

function callNews(frame, tracks) {
  if (tracks) liveFrames.set(frame, tracks); else liveFrames.delete(frame);
  clearTimeout(leaveTimer);
  if (liveFrames.size) {
    // a newly joined call takes Scribe over from any other meeting tab
    if (!inCall) { inCall = true; chrome.storage.local.set({ engineOwner: TAB_ID }); }
  }
  // wait a moment: sites briefly stop the camera when you switch cameras
  else leaveTimer = setTimeout(() => { inCall = false; release(); startEngine(); }, 3000);
}

window.addEventListener("message", (e) => {
  // the panel asks to be moved or minimised
  if (box && e.source === box.contentWindow && e.data?.scribePanel) {
    const m = e.data.scribePanel;
    if (m === "picture") panelWantsPicture(e.data.width);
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
