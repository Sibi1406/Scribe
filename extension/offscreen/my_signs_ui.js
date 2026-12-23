// "My signs" screen of the panel: choose a short list of signs and switch it on or off.
// Saved in chrome.storage.local ("mySigns"): {on, list}. Never uploaded.
import { DEFAULT_LIST, MAX_SIGNS, READY_LISTS, buildMine } from "../common/my_signs.js";
import { wordText } from "../common/sentence.js";

const $ = (id) => document.getElementById(id);

export class MySigns {
  /** isTesting() = true while a week 7 test is running (the list can't be opened then) */
  constructor(isTesting) {
    this.data = { on: false, list: [...DEFAULT_LIST] };
    this.nameToId = {}; this.names = []; this.mine = null;
    $("mOpen").onclick = () => { if (!isTesting()) { document.body.classList.add("mysigns"); this.render(); } };
    $("mClose").onclick = () => document.body.classList.remove("mysigns");
    $("mOn").onchange = (e) => { this.data.on = e.target.checked; this.save(); };
    $("mReady").onchange = (e) => { if (e.target.value) this.useReady(e.target.value); e.target.value = ""; };
    $("mForm").onsubmit = (e) => { e.preventDefault(); this.add($("mAdd").value); };
  }

  async init(names) {
    this.names = names; this.nameToId = Object.fromEntries(names.map((n, i) => [n, i]));
    $("mNames").replaceChildren(...[...names].sort().map((n) => Object.assign(document.createElement("option"), { value: n })));
    $("mReady").replaceChildren(new Option("Use a ready-made list…", ""), ...Object.keys(READY_LISTS)
      .filter((k) => READY_LISTS[k].filter((s) => s in this.nameToId).length >= 2).map((k) => new Option(k, k)));
    const { mySigns } = await chrome.storage.local.get("mySigns");
    if (mySigns) this.data = { on: !!mySigns.on, list: mySigns.list ?? this.data.list };
    if (mySigns && "taught" in mySigns) this.save(); // v0.7.0 also saved examples of your own signing: delete them
    else this.refresh();
  }
  refresh() {
    const list = buildMine(this.data.list, this.nameToId);
    this.mine = this.data.on ? list : null;
    this.variants = { list }; // the sign test also judges every try with the list, whatever is switched on (see test_mode.js)
    this.render();
  }
  save() { chrome.storage.local.set({ mySigns: this.data }); this.refresh(); }
  /** "off" (all signs) | "list" */
  get mode() { return this.mine ? "list" : "off"; }

  add(text) {
    const n = text.trim().toLowerCase().replace(/\s+/g, "");
    const name = this.names.find((x) => x.toLowerCase() === n) ?? this.names.find((x) => wordText(x).toLowerCase().replace(/\s+/g, "") === n); // "my" finds minemy
    const msg = !name ? `Scribe doesn't know "${text.trim()}"` : this.data.list.includes(name) ? `${wordText(name)} is already on the list`
      : this.data.list.length >= MAX_SIGNS ? `The list is full (${MAX_SIGNS})` : "";
    if (!msg) { this.data.list.push(name); $("mAdd").value = ""; this.save(); }
    $("mMsg").textContent = msg;
  }
  /** Swap the whole list for a ready-made one. */
  useReady(title) {
    this.data.list = READY_LISTS[title].filter((s) => s in this.nameToId).slice(0, MAX_SIGNS);
    this.save();
    $("mMsg").textContent = `${title}: ${this.data.list.length} signs`;
  }
  remove(name) {
    if (this.data.list.length <= 2) { $("mMsg").textContent = "Keep at least 2 signs on the list"; return; }
    this.data.list = this.data.list.filter((s) => s !== name); $("mMsg").textContent = ""; this.save();
  }

  render() {
    $("mOpen").classList.toggle("on", !!this.mine);
    $("mOn").checked = this.data.on;
    $("mList").replaceChildren(...this.data.list.map((s) => {
      const b = Object.assign(document.createElement("button"), { className: "sign", textContent: wordText(s), title: `Remove ${wordText(s)} from the list` });
      b.onclick = () => this.remove(s);
      return b;
    }));
  }
}
