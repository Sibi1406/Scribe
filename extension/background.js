// Starts and stops the hidden Scribe engine page when the popup's main switch (scribeOn) changes.
const ENGINE = "offscreen/engine.html";

async function engineOpen() {
  const ctxs = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  return ctxs.length > 0;
}

async function sync() {
  const { scribeOn } = await chrome.storage.local.get({ scribeOn: false });
  const open = await engineOpen();
  if (scribeOn && !open) {
    await chrome.offscreen.createDocument({
      url: ENGINE,
      reasons: ["USER_MEDIA"],
      justification: "Reads the camera to recognise sign language for live captions",
    });
  } else if (!scribeOn && open) {
    await chrome.offscreen.closeDocument();
    await chrome.storage.local.set({ engineStatus: { state: "off", at: Date.now() }, caption: "" });
  }
}

// The engine page can't use chrome.storage itself: we read/write for it and forward changes.
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.to !== "bg") return;
  if (m.op === "get") { chrome.storage.local.get(m.defaults).then(reply); return true; }
  if (m.op === "set") { chrome.storage.local.set(m.values).then(() => reply(true)); return true; }
});

chrome.storage.onChanged.addListener((c) => {
  engineOpen().then((open) => open && chrome.runtime.sendMessage({ to: "engine", changes: c }).catch(() => {}));
  if ("scribeOn" in c) sync().catch((e) => console.warn("[Scribe] engine", e));
  if ("camera" in c || "delegate" in c) {
    // these need a restart of the engine
    engineOpen().then((open) => open && chrome.offscreen.closeDocument().then(sync));
  }
});
// The hidden engine page can't show Chrome's "Allow camera" box, so when it is refused
// we open a normal tab that asks, then restart the engine.
let askedCamera = false;
chrome.storage.onChanged.addListener((c) => {
  const st = c.engineStatus?.newValue;
  if (st?.state === "error" && /Permission|NotAllowed/i.test(st.error || "") && !askedCamera) {
    askedCamera = true;
    chrome.tabs.create({ url: chrome.runtime.getURL("pages/camera.html") });
  }
  if (c.cameraOk) {
    askedCamera = false;
    engineOpen().then((open) => (open ? chrome.offscreen.closeDocument() : null)).then(sync);
  }
  if (c.scribeOn?.newValue === false) askedCamera = false;
});

chrome.runtime.onStartup.addListener(() => sync());
chrome.runtime.onInstalled.addListener(() => sync());
