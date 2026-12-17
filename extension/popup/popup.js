const DEFAULTS = { burnOn: false, caption: "HELLO", voiceOn: false, voiceMode: "mix" };
const $ = (id) => document.getElementById(id);
chrome.storage.local.get(DEFAULTS, (s) => {
  $("burnOn").checked = s.burnOn; $("caption").value = s.caption;
  $("voiceOn").checked = s.voiceOn; $("voiceMode").value = s.voiceMode;
});
$("burnOn").addEventListener("change", (e) => chrome.storage.local.set({ burnOn: e.target.checked }));
$("caption").addEventListener("input", (e) => chrome.storage.local.set({ caption: e.target.value }));
$("voiceOn").addEventListener("change", (e) => chrome.storage.local.set({ voiceOn: e.target.checked }));
$("voiceMode").addEventListener("change", (e) => chrome.storage.local.set({ voiceMode: e.target.value }));
$("say").addEventListener("click", () => chrome.storage.local.set({ voiceSay: Date.now() }));
$("live").addEventListener("click", () => chrome.windows.create({ url: chrome.runtime.getURL("pages/live.html"), type: "popup", width: 1100, height: 820 }));
$("voice").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("pages/voice_check.html") }));
$("landmarks").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("pages/landmarks.html") }));
$("tfjs").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("pages/tfjs_check.html") }));
