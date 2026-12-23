// Long-run test: 240 signs and 80 sentences (about 20 minutes of signing) pushed through the Meet panel in 2 minutes.
// Checks that memory, stored data and camera speed stay steady, and that the panel still works at the end.
import { chromium } from "playwright-core";
import os from "os"; import path from "path"; import { fileURLToPath } from "url";
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../extension");
const ctx = await chromium.launchPersistentContext(`${os.tmpdir()}/scribe_long_${Date.now()}`, { executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--js-flags=--expose-gc", "--enable-precise-memory-info"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body><video id=v autoplay muted style="width:640px;margin-left:300px"></video><script>
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:640,height:480}}); document.getElementById('v').srcObject=s; };</script></body>` }));
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker"), id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`); await pop.click("#scribeOn + i");
await pop.evaluate(() => chrome.storage.local.set({ sentenceMode: "rules", threshold: 20 }));
const meet = await ctx.newPage(); const errs = []; meet.on("pageerror", (e) => errs.push(e.message));
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(2000);
const f = meet.frames().find((x) => /engine.html/.test(x.url()));
await f.waitForFunction(() => /fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 });
await f.evaluate(() => { const m = __scribeEngine.mySigns; m.data.on = true; m.save(); });
const fr = (sh) => Array.from({ length: 20 }, (_, t) => { const p = Array.from({ length: 543 }, () => [NaN, NaN, NaN]);
  for (let i = 0; i < 468; i++) p[i] = [0.5 + 0.05 * Math.cos(i), 0.3 + 0.05 * Math.sin(i), 0];
  Object.assign(p, { 489: [0.5, 0.3, 0], 500: [0.6, 0.5, 0], 501: [0.4, 0.5, 0], 502: [0.65, 0.7, 0], 503: [0.35, 0.7, 0], 504: [0.6, 0.6, 0], 505: [0.4, 0.6, 0] });
  for (let i = 0; i < 21; i++) p[522 + i] = [0.3 + 0.01 * i + 0.01 * t * sh, 0.4 - 0.005 * i - sh * 0.1, 0]; return p; });
await f.evaluate((s) => { window.__fr = s; }, [1, 2, 3, 4, 5, 6].map(fr));
const look = () => f.evaluate(async () => { const a = +document.getElementById("fps").textContent.split(" ")[0]; gc?.(); await new Promise((r) => setTimeout(r, 300)); gc?.();
  return { tensors: tf.memory().numTensors, tfMB: +(tf.memory().numBytes / 1e6).toFixed(2), heapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(1), storeKB: Math.round((await chrome.storage.local.getBytesInUse()) / 1024), nodes: document.querySelectorAll("*").length, fps: a }; });
const work = (n) => f.evaluate(async (n) => { let sent = 0; for (let i = 0; i < n; i++) { await __scribeEngine.classifyFrames(__fr[i % 6]); if (i % 3 === 2) { await __scribeEngine.finishSentence?.(); sent++; } } return sent; }, n);
const t0 = Date.now(), log = []; await work(40); await meet.waitForTimeout(1500); log.push(await look());
for (let k = 0; k < 4; k++) { await work(50); await meet.waitForTimeout(1500); log.push(await look()); }
console.table(log); const a = log[0], b = log.at(-1);
let bad = 0; const check = (n, ok) => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", n); };
check("no leaked model memory", b.tensors === a.tensors);
check("page memory grows less than 15 MB", b.heapMB - a.heapMB < 15);
check("stored data stays under 1 MB", b.storeKB < 1024);
check("no pile-up of page elements", b.nodes <= a.nodes + 10);
check("camera speed holds (at least 70% of the start)", b.fps >= 0.7 * a.fps);
check("still reads signs at the end", await f.evaluate(async () => { __scribeEngine.st.lastWord = ""; await __scribeEngine.classifyFrames(__fr[0]); return !!__scribeEngine.st.lastWord; }));
check("no page errors", !errs.length); console.log(errs.join("\n"), `${Math.round((Date.now() - t0) / 1000)} s`);
await ctx.close(); process.exit(bad ? 1 : 0);
