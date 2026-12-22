import { chromium } from "playwright-core";
const ext = "/home/user/scribe/extension";
const ctx = await chromium.launchPersistentContext("/tmp/pt/mr" + Date.now(), { executablePath: "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0;background:#202124">
<div style="position:absolute;left:40px;top:40px;width:560px;height:315px;scale:-1 1"><div><div><div><div style="width:560px;height:315px"><video id=self autoplay muted style="width:100%;height:100%;object-fit:cover"></video></div></div></div></div></div>
<video id=other autoplay muted style="position:absolute;left:640px;top:40px;width:560px;height:315px;object-fit:cover"></video><script>
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:1280,height:720}}); const v=s.getVideoTracks()[0];
 const p=new MediaStreamTrackProcessor({track:v.clone()}), g=new MediaStreamTrackGenerator({kind:'video'}); p.readable.pipeTo(g.writable); document.getElementById('self').srcObject=new MediaStream([g]); document.getElementById('other').srcObject=new MediaStream([v]); };</script></body>` }));
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`);
await pop.evaluate(() => chrome.storage.local.set({ burnOn: true, caption: "Mom is drinking water." }));
const meet = await ctx.newPage(); meet.on("console", m => /self-view/.test(m.text()) && console.log(m.text())); await meet.setViewportSize({ width: 1240, height: 400 });
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(2500);
await meet.screenshot({ path: "/tmp/pt/mirror.png" });
console.log("covers:", await meet.evaluate(() => document.querySelectorAll("[data-scribe-cover]").length));
await pop.evaluate(() => chrome.storage.local.set({ caption: "" })); await meet.waitForTimeout(800);
console.log("covers after clear:", await meet.evaluate(() => document.querySelectorAll("[data-scribe-cover]").length));
await ctx.close();
