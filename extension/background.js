// Week 6: the Scribe engine runs in a small box inside the Meet tab (added by burnin/bridge.js).
// The background script only helps with the switch and the camera permission.

chrome.storage.onChanged.addListener((c) => {
  // Scribe switched off: clear the caption and the status
  if (c.scribeOn?.newValue === false) chrome.storage.local.set({ engineStatus: { state: "off", at: Date.now() }, caption: "" });
  // The engine box couldn't get the camera: open a normal tab that asks for it
  const st = c.engineStatus?.newValue;
  if (st?.state === "error" && /Permission|NotAllowed/i.test(st.error || "")) {
    chrome.tabs.query({ url: chrome.runtime.getURL("pages/camera.html") }).then((tabs) => {
      if (!tabs.length) chrome.tabs.create({ url: chrome.runtime.getURL("pages/camera.html") });
    });
  }
});

// Built-in AI helper: the Meet box asks here when Meet doesn't let it use Chrome's built-in AI.
// A hidden Scribe page (offscreen document) makes the sentence instead.
let helperReady = null;
async function openHelper() {
  if (await chrome.offscreen.hasDocument?.()) return;
  await chrome.offscreen.createDocument({ url: "pages/ai_helper.html", reasons: ["WORKERS"],
    justification: "Makes caption sentences with Chrome's built-in AI when the Meet page doesn't allow it" });
}
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.to !== "bg" || m.type !== "aiSentence") return;
  (async () => {
    try {
      helperReady ??= openHelper().finally(() => { helperReady = null; });
      await helperReady;
      reply(await chrome.runtime.sendMessage({ to: "ai", glosses: m.glosses }));
    } catch (e) { reply({ error: String(e?.message || e) }); }
  })();
  return true; // answer comes later
});
