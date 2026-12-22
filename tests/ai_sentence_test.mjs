import { chromium } from "playwright-core";
const ext = "/home/user/scribe/extension";
const ctx = await chromium.launchPersistentContext("/tmp/pt/ai" + Date.now(), { executablePath: "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body><video id=v autoplay muted></video><script>
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:640,height:480}}); document.getElementById('v').srcObject=s; };</script></body>` }));
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`);
await pop.click("#scribeOn + i");
const meet = await ctx.newPage(); const errs = []; meet.on("pageerror", e => errs.push(e.message));
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(2000);
const f = meet.frames().find(fr => /engine.html/.test(fr.url()));
console.log("iframe allow:", await meet.evaluate(() => document.querySelector("iframe")?.allow));
await f.waitForFunction(() => /fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 });
await f.evaluate(() => { __scribeEngine.st.words = ["mom", "drink", "water"]; __scribeEngine.st.sentence = ""; });
await f.evaluate(() => __scribeEngine.finishSentence());
const { engineLog } = await pop.evaluate(() => chrome.storage.local.get("engineLog"));
console.log(JSON.stringify(engineLog.at(-1)));
console.log("errors", errs);
await ctx.close();
