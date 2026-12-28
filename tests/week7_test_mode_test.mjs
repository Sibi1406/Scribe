import { chromium } from "playwright-core";
import fs from "fs";
const ext = "/home/user/scribe/extension";
const ctx = await chromium.launchPersistentContext("/tmp/pt/w7" + Date.now(), { executablePath: "/usr/bin/google-chrome", headless: true, acceptDownloads: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0;background:#202124"><video id=v autoplay muted style="width:640px;margin-left:300px"></video><script>
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:640,height:480}}); document.getElementById('v').srcObject=s; };</script></body>` }));
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`);
await pop.click("#scribeOn + i");
const meet = await ctx.newPage(); await meet.setViewportSize({ width: 1280, height: 760 });
const errs = []; meet.on("pageerror", e => errs.push(e.message));
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(2000);
const f = meet.frames().find(fr => /engine.html/.test(fr.url()));
f.on?.("console", () => {});
await f.waitForFunction(() => /fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 });
const fr = (sh) => { const frames = []; for (let t = 0; t < 20; t++) { const f = Array.from({ length: 543 }, () => [NaN, NaN, NaN]);
  for (let i = 0; i < 468; i++) f[i] = [0.5 + 0.05 * Math.cos(i), 0.3 + 0.05 * Math.sin(i), 0];
  f[489] = [0.5, 0.3, 0]; f[500] = [0.6, 0.5, 0]; f[501] = [0.4, 0.5, 0]; f[502] = [0.65, 0.7, 0]; f[503] = [0.35, 0.7, 0]; f[504] = [0.6, 0.6, 0]; f[505] = [0.4, 0.6, 0];
  for (let i = 0; i < 21; i++) f[522 + i] = [0.3 + 0.01 * i + 0.01 * t * sh, 0.4 - 0.005 * i - sh * 0.1, 0]; frames.push(f); } return frames; };
const feed = (sh) => f.evaluate(`__scribeEngine.classifyFrames(${JSON.stringify(fr(sh))})`);
const show = async (name) => { await meet.screenshot({ path: `/tmp/pt/w7_${name}.png`, clip: { x: 0, y: 200, width: 330, height: 560 } }); };
await f.click("#moreBtn"); await f.click("#testBtn"); await meet.waitForTimeout(300); await show("menu");
// 1. sign test: 3 tries, then stop
await f.click("#tSigns"); await meet.waitForTimeout(2300); await show("sign");
for (let k = 0; k < 3; k++) { await feed(k + 1); await meet.waitForTimeout(1700); await meet.waitForTimeout(2300); }
const n1 = await f.evaluate(() => __scribeEngine.tester.results.signs.length);
await f.click("#tStop");
const capDuring = (await pop.evaluate(() => chrome.storage.local.get("caption"))).caption;
// 2. idle: 6 s with two pieces
await f.click("#tIdle"); await meet.waitForTimeout(1000); await feed(2); await feed(3); await meet.waitForTimeout(5500); await show("idle"); await f.click("#tStop");
// 3. sentence test: two words then wait for the sentence
await pop.evaluate(() => chrome.storage.local.set({ threshold: 1, sentenceMode: "rules" })); await meet.waitForTimeout(300);
await f.click("#tSent"); await meet.waitForTimeout(500); await show("sentence");
await feed(1); await meet.waitForTimeout(200); await feed(4); await meet.waitForTimeout(3500);
const n3 = await f.evaluate(() => __scribeEngine.tester.results.sentences.length);
await f.click("#tStop"); await meet.waitForTimeout(300); await show("summary");
const [dl] = await Promise.all([meet.waitForEvent("download"), f.click("#tSave")]);
await dl.saveAs("/tmp/pt/w7_results.json"); const p = "/tmp/pt/w7_results.json"; const res = JSON.parse(fs.readFileSync(p, "utf8"));
console.log("signs recorded", n1, "caption during sign test", JSON.stringify(capDuring), "sentences", n3);
console.log(JSON.stringify(res.summary, null, 1).slice(0, 1500));
console.log("sentence[0]", JSON.stringify(res.sentences[0]));
console.log("errors", errs);
await ctx.close();
