// "My signs" screen of the panel: choose the signs, teach Scribe your way of signing them, switch it on or off.
// Saved in chrome.storage.local ("mySigns"): {on, list, useTaught, taught: {sign: [fingerprint, ...]}, model}. Never uploaded.
import { DEFAULT_LIST, EXAMPLES, MAX_SIGNS, buildMine } from "../common/my_signs.js";

const WAIT_MS = 10000; // no sign seen within this time: ask again
const $ = (id) => document.getElementById(id);

export class MySigns {
  /** engine = { clearWords(), setCaption(text), isTesting() } */
  constructor(engine) {
    this.e = engine;
    this.data = { on: false, list: [...DEFAULT_LIST], useTaught: true, taught: {}, model: "" };
    this.nameToId = {}; this.names = []; this.teaching = null; this.mine = null;
    $("mOpen").onclick = () => { if (!engine.isTesting()) { document.body.classList.add("mysigns"); this.render(); } };
    $("mClose").onclick = () => { this.stopTeaching(); document.body.classList.remove("mysigns"); };
    $("mOn").onchange = (e) => { this.data.on = e.target.checked; this.save(); };
    $("mUse").onchange = (e) => { this.data.useTaught = e.target.checked; this.save(); };
    $("mForm").onsubmit = (e) => { e.preventDefault(); this.add($("mAdd").value); };
    $("mTeach").onclick = () => this.startTeaching(this.data.list.filter((s) => !this.isTaught(s)));
    $("mAgain").onclick = () => { this.data.taught = {}; this.save(); this.startTeaching([...this.data.list]); };
    $("mStop").onclick = () => this.stopTeaching();
    $("mRedo").onclick = () => this.redo();
  }

  /** modelTag: examples taught with another model are not used (their fingerprints would mean nothing). */
  async init(names, modelTag) {
    this.names = names; this.nameToId = Object.fromEntries(names.map((n, i) => [n, i])); this.modelTag = modelTag;
    $("mNames").replaceChildren(...[...names].sort().map((n) => Object.assign(document.createElement("option"), { value: n })));
    const { mySigns } = await chrome.storage.local.get("mySigns");
    if (mySigns) this.data = { ...this.data, ...mySigns };
    if (this.data.model !== modelTag) { this.data.taught = {}; this.data.model = modelTag; }
    this.refresh();
  }
  refresh() {
    const d = this.data, taught = d.list.every((s) => this.isTaught(s)) ? d.taught : {};
    this.mine = d.on ? buildMine(d.list, d.useTaught ? taught : {}, this.nameToId) : null;
    // the sign test judges every try in both ways, whatever is switched on (see test_mode.js)
    const full = buildMine(d.list, taught, this.nameToId);
    this.variants = { list: buildMine(d.list, {}, this.nameToId), taught: full?.protos ? full : null };
    this.render();
  }
  save() { chrome.storage.local.set({ mySigns: this.data }); this.refresh(); }
  isTaught(s) { return (this.data.taught[s]?.length ?? 0) >= EXAMPLES; }
  /** "off" (all 250 signs) | "list" (word list only) | "taught" */
  get mode() { return !this.mine ? "off" : this.mine.protos ? "taught" : "list"; }

  add(text) {
    const n = text.trim().toLowerCase().replace(/\s+/g, "");
    const name = this.names.find((x) => x.toLowerCase() === n);
    const msg = !name ? `Scribe doesn't know "${text.trim()}"` : this.data.list.includes(name) ? `${name} is already on the list`
      : this.data.list.length >= MAX_SIGNS ? `The list is full (${MAX_SIGNS})` : "";
    if (!msg) { this.data.list.push(name); $("mAdd").value = ""; this.save(); }
    $("mMsg").textContent = msg;
  }
  remove(name) {
    if (this.data.list.length <= 2) { $("mMsg").textContent = "Keep at least 2 signs on the list"; return; }
    this.data.list = this.data.list.filter((s) => s !== name); delete this.data.taught[name]; $("mMsg").textContent = ""; this.save();
  }

  // ---------------------------------------------------------------- teaching
  startTeaching(signs) {
    if (!signs.length) return;
    this.e.clearWords(); this.e.setCaption("");
    // go round the list instead of the same sign 3 times in a row, so the examples differ a little
    const queue = [];
    for (let r = 0; r < EXAMPLES; r++) for (const s of signs) if ((this.data.taught[s]?.length ?? 0) <= r) queue.push(s);
    this.teaching = { queue, total: queue.length, done: 0, want: null, readyAt: null, last: null };
    this.render(); this.next();
  }
  next() {
    clearTimeout(this.timer);
    const t = this.teaching;
    if (!t) return;
    if (!t.queue.length) { this.stopTeaching(); $("mMsg").textContent = "✓ Done. Scribe has learnt your signing."; return; }
    t.want = t.queue[0]; t.readyAt = performance.now();
    this.ask();
  }
  ask(note = "") {
    const t = this.teaching;
    $("mBig").textContent = `Sign ${t.want.toUpperCase()}`;
    $("mSmall").textContent = note || `${t.done + 1} of ${t.total}. Then drop your hands.`;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask("I didn't see it. Keep your hand above the green line and sign again."), WAIT_MS);
  }
  /** a cut-out sign from the engine while teaching: p = {emb, startT} */
  onPiece(p) {
    const t = this.teaching;
    if (!t || t.readyAt == null || !(p.startT >= t.readyAt + 200) || !p.emb) return;
    clearTimeout(this.timer);
    t.readyAt = null; t.queue.shift(); t.done++; t.last = t.want;
    (this.data.taught[t.want] ??= []).push(Array.from(p.emb, (x) => +x.toFixed(4)));
    this.save();
    $("mBig").textContent = `✓ ${t.want}`; $("mSmall").textContent = "Saved. Wrong movement? Click Redo last.";
    this.timer = setTimeout(() => this.next(), 1300);
  }
  redo() {
    const t = this.teaching;
    if (!t?.last) return;
    this.data.taught[t.last].pop(); if (!this.data.taught[t.last].length) delete this.data.taught[t.last];
    t.queue.unshift(t.last); t.done--; t.last = null; this.save(); this.next();
  }
  stopTeaching() { clearTimeout(this.timer); this.teaching = null; this.render(); }

  render() {
    const d = this.data, left = d.list.filter((s) => !this.isTaught(s)).length;
    $("mOpen").classList.toggle("on", !!this.mine);
    $("mMenu").hidden = !!this.teaching; $("mRun").hidden = !this.teaching;
    $("mOn").checked = d.on; $("mUse").checked = d.useTaught; $("mUseRow").hidden = left > 0;
    $("mList").replaceChildren(...d.list.map((s) => {
      const b = Object.assign(document.createElement("button"), { className: "sign" + (this.isTaught(s) ? " ok" : ""), textContent: s, title: `Remove ${s} from the list` });
      b.onclick = () => this.remove(s);
      return b;
    }));
    $("mState").textContent = left === 0 ? "All signs taught."
      : `Teaching is optional: ${d.list.length - left} of ${d.list.length} taught. It is used once all are taught.`;
    $("mTeach").textContent = left && left < d.list.length ? `Teach the other ${left}` : "Teach my signing";
    $("mTeach").hidden = left === 0; $("mAgain").hidden = !Object.keys(d.taught).length;
  }
}
