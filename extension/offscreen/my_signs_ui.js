// "My signs" screen of the panel: choose a short list of signs and switch it on or off.
// Saved in chrome.storage.local ("mySigns"): {on, list}. Never uploaded.
import { DEFAULT_LIST, MAX_SIGNS, buildMine } from "../common/my_signs.js";

const $ = (id) => document.getElementById(id);

export class MySigns {
  /** isTesting() = true while a week 7 test is running (the list can't be opened then) */
  constructor(isTesting) {
    this.data = { on: false, list: [...DEFAULT_LIST] };
    this.nameToId = {}; this.names = []; this.mine = null;
    $("mOpen").onclick = () => { if (!isTesting()) { document.body.classList.add("mysigns"); this.render(); } };
    $("mClose").onclick = () => document.body.classList.remove("mysigns");
    $("mOn").onchange = (e) => { this.data.on = e.target.checked; this.save(); };
    $("mForm").onsubmit = (e) => { e.preventDefault(); this.add($("mAdd").value); };
  }

  async init(names) {
    this.names = names; this.nameToId = Object.fromEntries(names.map((n, i) => [n, i]));
    $("mNames").replaceChildren(...[...names].sort().map((n) => Object.assign(document.createElement("option"), { value: n })));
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
  /** "off" (all 250 signs) | "list" */
  get mode() { return this.mine ? "list" : "off"; }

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
    this.data.list = this.data.list.filter((s) => s !== name); $("mMsg").textContent = ""; this.save();
  }

  render() {
    $("mOpen").classList.toggle("on", !!this.mine);
    $("mOn").checked = this.data.on;
    $("mList").replaceChildren(...this.data.list.map((s) => {
      const b = Object.assign(document.createElement("button"), { className: "sign", textContent: s, title: `Remove ${s} from the list` });
      b.onclick = () => this.remove(s);
      return b;
    }));
  }
}
