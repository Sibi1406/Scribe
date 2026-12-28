// Which signs Scribe looks for: every sign it knows (the default), the built-in Meeting list, or your own list.
// Saved in chrome.storage.local ("mySigns"): {use: "all" | "meeting" | "list", list, since}. Never uploaded.
import { DEFAULT_LIST, MAX_SIGNS, MEETING, READY_LISTS, buildMine } from "../common/my_signs.js";
import { wordText } from "../common/sentence.js";

const $ = (id) => document.getElementById(id);

const SINCE = "0.9"; // from this version on, "All signs" is the default: an older choice of "Meeting" (the old default) is changed once

export class MySigns {
  /** isTesting() = true while a week 7 test is running (the list can't be opened then) */
  constructor(isTesting) {
    this.data = { use: "all", list: [...DEFAULT_LIST], since: SINCE };
    this.nameToId = {}; this.names = []; this.mine = null;
    $("mOpen").onclick = () => { if (!isTesting()) { this.use("list"); document.body.classList.add("mysigns"); this.render(); } };
    $("mClose").onclick = () => document.body.classList.remove("mysigns");
    for (const b of document.querySelectorAll(".which button")) b.onclick = () => this.use(b.dataset.use);
    $("mReady").onchange = (e) => { if (e.target.value) this.useReady(e.target.value); e.target.value = ""; };
    $("mForm").onsubmit = (e) => { e.preventDefault(); this.add($("mAdd").value); };
  }

  async init(names) {
    this.names = names; this.nameToId = Object.fromEntries(names.map((n, i) => [n, i]));
    this.everyday = buildMine(MEETING, this.nameToId)?.ids ?? []; // with all signs on, these get a bonus when no sign is clear (flow.js)
    $("mNames").replaceChildren(...[...names].sort().map((n) => Object.assign(document.createElement("option"), { value: n })));
    $("mReady").replaceChildren(new Option("Use a ready-made list…", ""), ...Object.keys(READY_LISTS)
      .filter((k) => READY_LISTS[k].filter((s) => s in this.nameToId).length >= 2).map((k) => new Option(k, k)));
    const { mySigns } = await chrome.storage.local.get("mySigns");
    const use = mySigns?.use ?? (mySigns?.on ? "list" : "all"), old = mySigns && mySigns.since !== SINCE;
    if (mySigns) this.data = { use: old && use === "meeting" ? "all" : use, list: mySigns.list ?? this.data.list, since: SINCE };
    if (old) this.save(); // saved by an older version (v0.7.0 also kept examples of your own signing: this deletes them)
    else this.refresh();
  }
  refresh() {
    const list = buildMine(this.data.use === "meeting" ? MEETING : this.data.list, this.nameToId);
    this.mine = this.data.use === "all" ? null : list;
    this.variants = { list }; // the sign test also judges every try with the list, whatever is switched on (see test_mode.js)
    this.render();
  }
  save() { chrome.storage.local.set({ mySigns: this.data }); this.refresh(); }
  /** "meeting" | "list" | "off" (all signs) */
  get mode() { return this.mine ? this.data.use : "off"; }
  use(which) { this.data.use = which; this.save(); }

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
    for (const b of document.querySelectorAll(".which button")) b.setAttribute("aria-checked", b.dataset.use === this.data.use);
    $("whichNote").textContent = { meeting: `Only ${this.mine?.names.length ?? 0} words for calls. Fewer mistakes.`, list: `Only your ${this.mine?.names.length ?? 0} signs`,
      all: `All ${this.names.length} signs Scribe knows` }[this.data.use];
    $("mList").replaceChildren(...this.data.list.map((s) => {
      const b = Object.assign(document.createElement("button"), { className: "sign", textContent: wordText(s), title: `Remove ${wordText(s)} from the list` });
      b.onclick = () => this.remove(s);
      return b;
    }));
  }
}
