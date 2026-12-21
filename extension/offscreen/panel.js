// Controls of the floating Scribe panel. Settings live in chrome.storage (the popup shows the same ones).
(() => {
  const $ = (id) => document.getElementById(id);
  const post = (m) => parent.postMessage(m, "*");

  // ---- drag the panel by its top bar (the Meet page moves the frame)
  // The frame follows the pointer, so the grab point stays at the same place inside the frame:
  // every move we ask the page to shift the frame by (pointer - grab point).
  let grab = null;
  $("bar").addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    grab = [e.clientX, e.clientY];
    $("bar").setPointerCapture(e.pointerId);
  });
  $("bar").addEventListener("pointermove", (e) => {
    if (!grab) return;
    const dx = e.clientX - grab[0], dy = e.clientY - grab[1];
    if (dx || dy) post({ scribePanel: "drag", dx, dy });
  });
  const endDrag = () => { if (grab) post({ scribePanel: "dragEnd" }); grab = null; };
  $("bar").addEventListener("pointerup", endDrag);
  $("bar").addEventListener("pointercancel", endDrag);

  // ---- make small / big
  const setMini = (on) => { document.body.classList.toggle("mini", on); $("miniBtn").textContent = on ? "+" : "–"; $("miniBtn").title = on ? "Show the panel" : "Make small"; };
  $("miniBtn").onclick = () => { const on = !document.body.classList.contains("mini"); setMini(on); post({ scribePanel: "mini", on }); };

  // ---- switches
  const KEYS = { burnOn: true, voiceOn: false, sentenceMode: "ai", threshold: 50, panelMini: false };
  function show(s) {
    $("chipCaption").classList.toggle("on", !!s.burnOn);
    $("chipVoice").classList.toggle("on", !!s.voiceOn);
    $("chipAi").classList.toggle("on", s.sentenceMode === "ai");
    $("thr").value = s.threshold; $("thrVal").textContent = s.threshold + "%";
  }
  chrome.storage.local.get(KEYS, (s) => { show(s); setMini(!!s.panelMini); });
  chrome.storage.onChanged.addListener((c) => { if (Object.keys(c).some((k) => k in KEYS)) chrome.storage.local.get(KEYS, show); });
  $("chipCaption").onclick = () => chrome.storage.local.get(KEYS, (s) => chrome.storage.local.set({ burnOn: !s.burnOn }));
  $("chipVoice").onclick = () => chrome.storage.local.get(KEYS, (s) => chrome.storage.local.set({ voiceOn: !s.voiceOn }));
  $("chipAi").onclick = () => chrome.storage.local.get(KEYS, (s) => chrome.storage.local.set({ sentenceMode: s.sentenceMode === "ai" ? "rules" : "ai" }));
  $("thr").oninput = (e) => { $("thrVal").textContent = e.target.value + "%"; chrome.storage.local.set({ threshold: +e.target.value }); };

  $("logBtn").onclick = async () => {
    const { engineLog = [] } = await chrome.storage.local.get("engineLog");
    const blob = new Blob([JSON.stringify({ at: new Date().toISOString(), version: chrome.runtime.getManifest().version, log: engineLog }, null, 2)], { type: "application/json" });
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `scribe_meet_log_${Date.now()}.json` }).click();
  };
})();
