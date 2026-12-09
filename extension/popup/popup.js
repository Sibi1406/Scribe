const DEFAULTS = { burnOn: false, caption: "HELLO" };
const $ = (id) => document.getElementById(id);
chrome.storage.local.get(DEFAULTS, (s) => { $("burnOn").checked = s.burnOn; $("caption").value = s.caption; });
$("burnOn").addEventListener("change", (e) => chrome.storage.local.set({ burnOn: e.target.checked }));
$("caption").addEventListener("input", (e) => chrome.storage.local.set({ caption: e.target.value }));
$("landmarks").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("pages/landmarks.html") }));
$("tfjs").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("pages/tfjs_check.html") }));
