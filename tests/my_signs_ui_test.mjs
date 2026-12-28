// "My signs" in the Scribe panel: add / remove signs, switch on, reload, sign test judged both ways.
// node tests/my_signs_ui_test.mjs [folder for screenshots]
import { chromium } from "playwright-core";
import fs from "fs"; import os from "os"; import path from "path"; import { fileURLToPath } from "url";
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../extension"), shots = process.argv[2];
const ctx = await chromium.launchPersistentContext(`${os.tmpdir()}/scribe_msui_${Date.now()}`, { executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, acceptDownloads: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0;background:#202124"><video id=v autoplay muted style="width:640px;margin-left:300px"></video><script>
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:640,height:480}}); document.getElementById('v').srcObject=s; };</script></body>` }));
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker"), id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`); await pop.click("#scribeOn + i");
const stored = (k) => pop.evaluate((k) => chrome.storage.local.get(k).then((o) => o[k]), k);
const meet = await ctx.newPage(); await meet.setViewportSize({ width: 1280, height: 760 });
const errs = []; meet.on("pageerror", (e) => errs.push(e.message));
let f;
const open = async () => {
  await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join());
  await meet.waitForSelector("iframe", { timeout: 20000 }); await meet.waitForTimeout(1500);
  f = meet.frames().find((x) => /engine.html/.test(x.url()));
  await f.waitForFunction(() => /fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 });
};
const fr = (sh) => { const out = []; for (let t = 0; t < 20; t++) { const p = Array.from({ length: 543 }, () => [NaN, NaN, NaN]);
  for (let i = 0; i < 468; i++) p[i] = [0.5 + 0.05 * Math.cos(i), 0.3 + 0.05 * Math.sin(i), 0];
  p[489] = [0.5, 0.3, 0]; p[500] = [0.6, 0.5, 0]; p[501] = [0.4, 0.5, 0]; p[502] = [0.65, 0.7, 0]; p[503] = [0.35, 0.7, 0]; p[504] = [0.6, 0.6, 0]; p[505] = [0.4, 0.6, 0];
  for (let i = 0; i < 21; i++) p[522 + i] = [0.3 + 0.01 * i + 0.01 * t * sh, 0.4 - 0.005 * i - sh * 0.1, 0]; out.push(p); } return out; };
const feed = (sh) => f.evaluate(`__scribeEngine.classifyFrames(${JSON.stringify(fr(sh))})`);
const shot = (n) => shots && meet.screenshot({ path: path.join(shots, `my_${n}.png`), clip: { x: 0, y: 180, width: 330, height: 580 } });
let bad = 0; const check = (name, ok, extra = "") => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", name, extra); };
const text = (s) => f.evaluate((s) => document.querySelector(s).textContent, s);
const visible = (s) => f.evaluate((s) => !!document.querySelector(s).getClientRects().length, s);

await open();
check("simple at first: no tests or settings in sight", !(await visible("#testBtn")) && !(await visible("#thr")) && !(await visible("#fps"))); await shot("simple");
await f.click("#moreBtn"); await feed(2); check("top 3 guesses are shown over the camera picture", (await f.evaluate(() => document.querySelectorAll("#think div").length)) === 3); await shot("think");
check("all signs are used at first", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "off");
await f.click(".which [data-use=meeting]"); check("the Meeting words can be chosen", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "meeting");
await f.click("#mOpen");
await f.fill("#mAdd", "Thank You"); await f.click("#mForm button"); check("a sign already on the list is refused", /already/.test(await text("#mMsg")));
await f.fill("#mAdd", "pizzaaa"); await f.click("#mForm button"); check("an unknown sign is refused", /doesn't know/.test(await text("#mMsg")));
await f.fill("#mAdd", "Dog"); await f.click("#mForm button"); check("a known sign is added", (await stored("mySigns")).list.includes("dog"));
for (const s of ["dog", "tomorrow", "sleep", "think", "mom", "dad", "drink", "water"]) await f.click(`#mList button[title^="Remove ${s} "]`);
check("signs can be removed", (await stored("mySigns")).list.join() === "hello,thankyou,please", (await stored("mySigns")).list.join());
check("changing the list switches to it", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "list"); await shot("menu");
let fromList = 0; for (const sh of [0.5, 2, 3, 4]) { await feed(sh); if (["hello", "thankyou", "please"].includes((await stored("engineLog")).filter((x) => x.word).at(-1).word)) fromList++; }
check("only a sign from the list can win", fromList === 4, `${fromList}/4`);
await f.click("#mClose"); check("the panel is back to normal", await visible(".caption"));
await open(); check("the list survives a reload", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "list" && (await stored("mySigns")).list.length === 3);
await f.click("#moreBtn"); await f.click("#testBtn"); await f.click("#tSigns"); await meet.waitForTimeout(2300);
for (let k = 0; k < 2; k++) { await feed(2); await meet.waitForTimeout(3900); }
await f.click("#tStop"); await shot("test");
const [dl] = await Promise.all([meet.waitForEvent("download"), f.click("#tSave")]);
const file = path.join(os.tmpdir(), "scribe_my_results.json"); await dl.saveAs(file); const res = JSON.parse(fs.readFileSync(file, "utf8"));
check("the sign test asks only for listed signs and judges both ways", res.signs.length === 2 && res.signs.every((r) => ["hello", "thankyou", "please"].includes(r.want) && Object.keys(r.ways).join() === "all250,list"), JSON.stringify(res.summary.signs.ways));
// coming from v0.7.0: the list and the switch stay, the saved examples of your own signing are deleted
await pop.evaluate(() => chrome.storage.local.set({ mySigns: { on: true, list: ["mom", "dad"], useTaught: true, taught: { mom: [[1, 2]], dad: [[3, 4]] }, model: "x" } }));
await open(); const after = await stored("mySigns");
check("an update from v0.7.0 keeps the list and deletes the old examples", JSON.stringify(Object.entries(after).sort()) === JSON.stringify([["list", ["mom", "dad"]], ["since", "0.9"], ["use", "list"]]), JSON.stringify(after));
check("the list still works after that update", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "list");
// coming from v0.8.1, where "Meeting" was the default: all signs are switched on once, and choosing Meeting again stays
await pop.evaluate(() => chrome.storage.local.set({ mySigns: { use: "meeting", list: ["mom", "dad"] } })); await open();
check("an update from v0.8.1 switches all signs on", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "off");
await f.click(".which [data-use=meeting]"); await open(); check("choosing Meeting again stays", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "meeting");
await f.click("#moreBtn"); await f.click("#testBtn"); await f.click("#tClose"); await f.click("#mOpen");
check("nothing about teaching is left in the panel", !/\bteach(ing)?\b|taught|my signing/i.test(await f.evaluate(() => document.body.innerHTML)));
// ready-made lists
await f.selectOption("#mReady", "Meeting words");
const known = await f.evaluate(() => __scribeEngine.mySigns.names), meeting = (await stored("mySigns")).list;
check("the ready-made meeting list is used (only signs this model knows)", meeting.length >= 2 && meeting.length <= 30 && meeting.includes("minemy") && meeting.every((s) => known.includes(s)), `${meeting.length} signs`);
check("signs are shown as normal words", (await f.evaluate(() => [...document.querySelectorAll("#mList button")].map((b) => b.textContent))).includes("my")); await shot("meeting");
await f.fill("#mAdd", "my"); await f.click("#mForm button"); check("typing a normal word finds the sign", /my is already/.test(await text("#mMsg")), await text("#mMsg"));
check("no page errors", !errs.length, errs.join(" | "));
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); await ctx.close(); process.exit(bad ? 1 : 0);
