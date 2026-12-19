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
