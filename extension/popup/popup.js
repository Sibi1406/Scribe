const DEFAULTS = { threshold: 50, scribeOn: false, sentenceMode: "ai", burnOn: false, caption: "", voiceOn: false, voiceHear: false, voiceMode: "mix", engineStatus: null };
const $ = (id) => document.getElementById(id);
const page = (p) => chrome.runtime.getURL(p);

function showStatus(s, on) {
  if (!on) return ($("status").textContent = "Off. Switch it on, then join a call in Meet, Teams or Zoom in this browser.");
  if (!s || s.state === "off" || Date.now() - (s.at || 0) > 10000) return ($("status").textContent = "Waiting for a call. Join one in this browser and the Scribe panel appears on the left.\n(Meeting tab opened before switching on? Reload it once.)");
  const age = (Date.now() - (s.at || 0)) / 1000;
  const lines = [];
  if (s.state === "error") {
    lines.push("Problem: " + s.error);
    if (/Permission|NotAllowed/i.test(s.error)) lines.push("Fix: a tab \"Scribe needs your camera\" opens by itself. Click Allow there. Scribe then starts again on its own.");
  } else {
    lines.push(`● In a call: ${s.state === "signing" ? "signing…" : "ready"} · ${s.fps || 0} fps${age > 5 ? " (no update for " + Math.round(age) + " s)" : ""}`);
    if (s.seen) lines.push(`Camera sees: body ${s.seen.body}%, hands ${s.seen.hand}%, hands above line ${s.seen.raised}%`);
    if (s.lastWord) lines.push("Last sign: " + s.lastWord);
    if (s.words?.length && !s.sentence) lines.push("Words: " + s.words.join(" "));
    if (s.sentence) lines.push(`Sentence: "${s.sentence}" (${s.sentenceBy})`);
    if (s.error) lines.push("Note: " + s.error);
  }
  $("status").textContent = lines.join("\n");
}

chrome.storage.local.get(DEFAULTS, (s) => {
  for (const k of ["scribeOn", "burnOn", "voiceOn", "voiceHear"]) $(k).checked = s[k];
  $("threshold").value = s.threshold; $("thrVal").textContent = s.threshold;
  $("sentenceMode").value = s.sentenceMode; $("voiceMode").value = s.voiceMode; $("caption").value = s.caption;
  showStatus(s.engineStatus, s.scribeOn);
});
chrome.storage.onChanged.addListener((c) => {
  if (c.engineStatus || c.scribeOn) chrome.storage.local.get(DEFAULTS, (s) => showStatus(s.engineStatus, s.scribeOn));
});

$("scribeOn").addEventListener("change", (e) => {
  const on = e.target.checked;
  // switching Scribe on also switches the caption on (that is the whole point)
  chrome.storage.local.set(on ? { scribeOn: true, burnOn: true, caption: "", engineStatus: null } : { scribeOn: false });
  if (on) $("burnOn").checked = true;
});
$("threshold").addEventListener("input", (e) => { $("thrVal").textContent = e.target.value; chrome.storage.local.set({ threshold: +e.target.value }); });
$("getLog").addEventListener("click", async () => {
  const { engineLog = [], selfView = null } = await chrome.storage.local.get(["engineLog", "selfView"]);
  const blob = new Blob([JSON.stringify({ at: new Date().toISOString(), version: chrome.runtime.getManifest().version, selfView, log: engineLog }, null, 2)], { type: "application/json" });
  Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `scribe_meet_log_${Date.now()}.json` }).click();
});
$("burnOn").addEventListener("change", (e) => chrome.storage.local.set({ burnOn: e.target.checked }));
$("voiceOn").addEventListener("change", (e) => chrome.storage.local.set({ voiceOn: e.target.checked }));
$("voiceHear").addEventListener("change", (e) => chrome.storage.local.set({ voiceHear: e.target.checked }));
$("voiceMode").addEventListener("change", (e) => chrome.storage.local.set({ voiceMode: e.target.value }));
$("sentenceMode").addEventListener("change", (e) => chrome.storage.local.set({ sentenceMode: e.target.value }));
$("caption").addEventListener("input", (e) => chrome.storage.local.set({ caption: e.target.value }));
$("say").addEventListener("click", () => chrome.storage.local.set({ voiceSay: Date.now() }));
$("camera").addEventListener("click", () => chrome.tabs.create({ url: page("pages/camera.html") }));
$("sentence").addEventListener("click", () => chrome.tabs.create({ url: page("pages/sentence_check.html") }));
$("live").addEventListener("click", () => chrome.windows.create({ url: page("pages/live.html"), type: "popup", width: 1100, height: 820 }));
$("voice").addEventListener("click", () => chrome.tabs.create({ url: page("pages/voice_check.html") }));
$("landmarks").addEventListener("click", () => chrome.tabs.create({ url: page("pages/landmarks.html") }));
$("tfjs").addEventListener("click", () => chrome.tabs.create({ url: page("pages/tfjs_check.html") }));
$("ver").textContent = "v" + chrome.runtime.getManifest().version;
