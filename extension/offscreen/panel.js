// Controls of the floating Scribe panel. Settings live in chrome.storage (the popup shows the same ones).
(() => {
  const $ = (id) => document.getElementById(id);
  const post = (m) => parent.postMessage(m, "*");

  // ---- drag the panel by its top bar (the Meet page moves the frame)
  // The frame follows the pointer, so the grab point stays at the same place inside the frame:
  // every move we ask the page to shift the frame by (pointer - grab point).
  let grab = null, moved = 0;
  $("bar").addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    grab = [e.clientX, e.clientY]; moved = 0;
    post({ scribePanel: "dragStart", gx: e.clientX, gy: e.clientY });
    $("bar").setPointerCapture(e.pointerId);
  });
  $("bar").addEventListener("pointermove", (e) => {
    if (!grab) return;
    const dx = e.clientX - grab[0], dy = e.clientY - grab[1];
    moved += Math.abs(dx) + Math.abs(dy);
    if (dx || dy) post({ scribePanel: "drag", dx, dy });
  });
  const endDrag = () => {
    if (grab) post({ scribePanel: "dragEnd" });
    // a click (not a drag) on the small edge button opens the panel
    if (grab && moved < 4 && document.body.classList.contains("mini")) { setMini(false); post({ scribePanel: "mini", on: false, fromEdge: true }); }
    grab = null;
  };
  $("bar").addEventListener("pointerup", endDrag);
  // the page says: the edge button was clicked (the click ended on the page's drag cover)
  addEventListener("message", (e) => { if (e.source === parent && e.data?.scribeOpen) { grab = null; setMini(false); post({ scribePanel: "mini", on: false, fromEdge: true }); } });
  $("bar").addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && document.body.classList.contains("mini")) { setMini(false); post({ scribePanel: "mini", on: false, fromEdge: true }); } });
  $("bar").addEventListener("pointercancel", endDrag);

  // ---- make small / big
  const setMini = (on) => { document.body.classList.toggle("mini", on); $("bar").title = on ? "Scribe: click to open, drag up or down to move" : "Drag to move"; $("bar").tabIndex = on ? 0 : -1; };
  $("miniBtn").onclick = () => { const on = !document.body.classList.contains("mini"); setMini(on); post({ scribePanel: "mini", on }); };

  // ---- switches
  const KEYS = { burnOn: true, voiceOn: false, sentenceMode: "ai", threshold: 50, panelMini: false };
  function show(s) {
    $("chipCaption").classList.toggle("on", !!s.burnOn);
    $("chipVoice").classList.toggle("on", !!s.voiceOn);
    $("aiOn").checked = s.sentenceMode === "ai";
    $("thr").value = s.threshold; $("thrVal").textContent = s.threshold + "%";
  }
  chrome.storage.local.get(KEYS, (s) => { show(s); setMini(!!s.panelMini); });
  chrome.storage.onChanged.addListener((c) => { if (Object.keys(c).some((k) => k in KEYS)) chrome.storage.local.get(KEYS, show); });
  $("chipCaption").onclick = () => chrome.storage.local.get(KEYS, (s) => chrome.storage.local.set({ burnOn: !s.burnOn }));
  $("chipVoice").onclick = () => chrome.storage.local.get(KEYS, (s) => chrome.storage.local.set({ voiceOn: !s.voiceOn }));
  $("aiOn").onchange = (e) => chrome.storage.local.set({ sentenceMode: e.target.checked ? "ai" : "rules" });
  // settings and tests stay out of the way until you ask for them
  $("moreBtn").onclick = () => { const on = document.body.classList.toggle("showmore"); $("moreBtn").setAttribute("aria-expanded", on); $("moreBtn").textContent = on ? "Less" : "More"; if (on) $("logBtn").scrollIntoView({ block: "end" }); };
  $("thr").oninput = (e) => { $("thrVal").textContent = e.target.value + "%"; chrome.storage.local.set({ threshold: +e.target.value }); };

  $("logBtn").onclick = async () => {
    const { engineLog = [], selfView = null } = await chrome.storage.local.get(["engineLog", "selfView"]);
    const blob = new Blob([JSON.stringify({ at: new Date().toISOString(), version: chrome.runtime.getManifest().version, selfView, log: engineLog, movements: window.scribeMovements ?? [] })], { type: "application/json" });
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `scribe_meet_log_${Date.now()}.json` }).click();
  };
})();
