// "My signs" in the Scribe panel: add / remove signs, teach, redo, switch on, reload, sign test in three ways.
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
await feed(2); check("top 3 guesses are shown over the camera picture", (await f.evaluate(() => document.querySelectorAll("#think div").length)) === 3); await shot("think");
check("off at first: all 250 signs", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "off");
await f.click("#mOpen");
await f.fill("#mAdd", "Thank You"); await f.click("#mForm button"); check("a sign already on the list is refused", /already/.test(await text("#mMsg")));
await f.fill("#mAdd", "pizzaaa"); await f.click("#mForm button"); check("an unknown sign is refused", /doesn't know/.test(await text("#mMsg")));
await f.fill("#mAdd", "Dog"); await f.click("#mForm button"); check("a known sign is added", (await stored("mySigns")).list.includes("dog"));
for (const s of ["dog", "tomorrow", "sleep", "think", "mom", "dad", "drink", "water"]) await f.click(`#mList button[title^="Remove ${s} "]`);
check("signs can be removed", (await stored("mySigns")).list.join() === "hello,thankyou,please", (await stored("mySigns")).list.join());
await f.click(".mSwitch"); check("list only until signs are taught", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "list"); await shot("menu");
await feed(3); check("only a sign from the list can win", ["hello", "thankyou", "please"].includes((await stored("engineLog")).filter((x) => x.word).at(-1).word));
// teach: 3 signs x 3; each sign gets its own movement
const shape = { hello: 0.5, thankyou: 2, please: 4 };
await f.click("#mTeach"); await meet.waitForTimeout(400); await shot("teach");
const teachOne = async () => { // wait for the prompt, then "sign" (a fed sign counts as started 0.9 s ago, so it needs a little time)
  await f.waitForFunction(() => /^Sign /.test(document.getElementById("mBig").textContent)); const w = (await text("#mBig")).replace("Sign ", "").toLowerCase(); await meet.waitForTimeout(1200); await feed(shape[w]); return w; };
const n = async () => Object.values((await stored("mySigns")).taught).flat().length;
await teachOne(); await feed(1); check("one movement is saved once, not twice", (await n()) === 1, await n());
await f.click("#mRedo"); await meet.waitForTimeout(200); check("Redo last removes the example", (await n()) === 0, await n());
for (let k = 0; k < 9; k++) { await teachOne(); await meet.waitForTimeout(200); }
await meet.waitForTimeout(1400);
check("9 examples saved, teaching ends", (await n()) === 9 && !(await visible("#mRun")), await n());
check("taught signs are used", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "taught"); await shot("taught");
check("nothing is captioned while teaching", !(await stored("caption")));
let right = 0; for (const [w, sh] of Object.entries(shape)) { await feed(sh); if ((await stored("engineLog")).filter((x) => x.word).at(-1).word === w) right++; }
check("the taught movements are recognised as the taught signs", right === 3, `${right}/3`);
await f.click("#mUseRow"); check("teaching can be switched off", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "list"); await f.click("#mUseRow");
await f.click("#mClose"); check("the panel is back to normal", await visible(".caption"));
await open(); check("the list and teaching survive a reload", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "taught");
await f.click("#testBtn"); await f.click("#tSigns"); await meet.waitForTimeout(2300);
for (let k = 0; k < 2; k++) { await feed(shape[(await f.evaluate(() => __scribeEngine.tester.want))]); await meet.waitForTimeout(3900); }
await f.click("#tStop"); await shot("test");
const [dl] = await Promise.all([meet.waitForEvent("download"), f.click("#tSave")]);
const file = path.join(os.tmpdir(), "scribe_my_results.json"); await dl.saveAs(file); const res = JSON.parse(fs.readFileSync(file, "utf8"));
check("the sign test asks only for listed signs and compares 3 ways", res.signs.length === 2 && res.signs.every((r) => r.want in shape && r.ways.all250 && r.ways.list && r.ways.taught), JSON.stringify(res.summary.signs.ways));
// examples of another model must not be used
await pop.evaluate(async () => { const { mySigns } = await chrome.storage.local.get("mySigns"); mySigns.model = "other"; await chrome.storage.local.set({ mySigns }); });
await open(); check("examples taught with another model are ignored", (await f.evaluate(() => __scribeEngine.mySigns.mode)) === "list");
check("no page errors", !errs.length, errs.join(" | "));
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); await ctx.close(); process.exit(bad ? 1 : 0);
