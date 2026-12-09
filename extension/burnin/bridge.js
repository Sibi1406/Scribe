// Runs in the extension's own (isolated) world on meet.google.com.
// It reads the popup settings from chrome.storage and passes them to page_hook.js,
// which runs inside the page itself and cannot read chrome.storage.
const DEFAULTS = { burnOn: false, caption: "HELLO" };

function send(settings) {
  window.postMessage({ source: "scribe-ext", type: "settings", settings }, "*");
}

chrome.storage.local.get(DEFAULTS, send);
chrome.storage.onChanged.addListener(() => chrome.storage.local.get(DEFAULTS, send));
// page_hook.js asks again in case it started after our first message
window.addEventListener("message", (e) => {
  if (e.source === window && e.data?.source === "scribe-page" && e.data.type === "hello") {
    chrome.storage.local.get(DEFAULTS, send);
  }
});
