import { chromium } from "playwright-core";
const ext = "/home/user/scribe/extension";
const ctx = await chromium.launchPersistentContext("/tmp/pt/w10" + Date.now(), { executablePath: "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><body style="margin:0;background:#202124"><video id=v autoplay muted style="width:640px;margin-left:300px"></video><script>
window.vt=null; window.at=null;
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:640,height:480}}); at=s.getAudioTracks()[0]; vt=s.getVideoTracks()[0]; const v=document.getElementById('v'); v.srcObject=new MediaStream([vt]); await v.play(); };
window.camOff = () => { vt.stop(); };
window.camOn = async () => { const s = await navigator.mediaDevices.getUserMedia({video:{width:640,height:480}}); vt=s.getVideoTracks()[0]; const v=document.getElementById('v'); v.srcObject=new MediaStream([vt]); await v.play(); };
window.leave = () => { vt?.stop(); at?.stop(); };</script></body></html>` }));
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`);
await pop.click("#scribeOn + i");
const results = [];
const check = (name, ok, info = "") => { results.push([ok ? "PASS" : "FAIL", name, info]); };
const panelOf = (pg) => pg.frames().find(fr => /engine.html/.test(fr.url()));
const meet = await ctx.newPage(); await meet.setViewportSize({ width: 1280, height: 720 });
const errs = []; meet.on("pageerror", e => errs.push(e.message));
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(2000);
check("panel appears on join", !!panelOf(meet));
await panelOf(meet).waitForFunction(() => /fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 });
// camera off (mic stays) -> panel stays
await meet.evaluate(() => camOff()); await meet.waitForTimeout(4000);
check("panel stays when camera turned off (mic on)", !!panelOf(meet));
await meet.evaluate(() => camOn()); await meet.waitForTimeout(1500);
check("panel still there after camera back on", !!panelOf(meet));
// switch camera quickly (stop + new within 0.3 s), also mic re-open
const src0 = panelOf(meet)?.url();
await meet.evaluate(async () => { vt.stop(); at.stop(); await new Promise(r => setTimeout(r, 300)); await join(); }); await meet.waitForTimeout(4000);
check("no restart when Meet switches devices", panelOf(meet) && panelOf(meet).url() === src0 && await panelOf(meet).evaluate(() => /fps/.test(document.getElementById("fps").textContent)));
// long run of words without a pause
const f = panelOf(meet);
await pop.evaluate(() => chrome.storage.local.set({ threshold: 1 })); await meet.waitForTimeout(300);
const words = ["hello","mom","dad","fish","moon","airplane","yesterday","grandpa","dog","cat","milk","water","pizza","store","home","bed"];
await f.evaluate((ws) => { const st = __scribeEngine.st; st.words = ws; st.sentence = ""; }, words);
await pop.evaluate((ws) => chrome.storage.local.set({ caption: ws.join(" ").toUpperCase() + " …" }), words);
await meet.waitForTimeout(800); await meet.screenshot({ path: "/tmp/pt/long.png" });
// voice on without the model -> does the panel say so?
await f.click("#chipVoice"); await f.evaluate(() => { __scribeEngine.st.words = ["hello"]; __scribeEngine.st.sentence = ""; }); await f.evaluate(() => __scribeEngine.finishSentence()); await meet.waitForTimeout(1500);
const hint = await f.textContent("#hint"), stTxt = await f.textContent("#stateText");
check("panel tells you when voice can't work", /voice/i.test(hint + stTxt), `hint="${hint}" state="${stTxt}"`);
await f.click("#chipVoice");
// a long run of words becomes a sentence by itself after 6 words
await f.evaluate(async () => { const e = __scribeEngine; e.st.words = []; e.st.sentence = ""; });
const fr = (sh) => { const frames = []; for (let t = 0; t < 20; t++) { const f = Array.from({ length: 543 }, () => [NaN, NaN, NaN]);
  for (let i = 0; i < 468; i++) f[i] = [0.5 + 0.05 * Math.cos(i), 0.3 + 0.05 * Math.sin(i), 0];
  f[489] = [0.5, 0.3, 0]; f[500] = [0.6, 0.5, 0]; f[501] = [0.4, 0.5, 0]; f[502] = [0.65, 0.7, 0]; f[503] = [0.35, 0.7, 0]; f[504] = [0.6, 0.6, 0]; f[505] = [0.4, 0.6, 0];
  for (let i = 0; i < 21; i++) f[522 + i] = [0.3 + 0.01 * i + 0.01 * t + sh, 0.4 - 0.005 * i - sh, 0]; frames.push(f); } return frames; };
await f.evaluate(async () => { // six signs, then one more from the pretend hands (no clear sign, so it adds nothing)
  const e = __scribeEngine, l = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json(), num = (w) => +Object.keys(l).find((k) => l[k] === w); e.newSentence();
  for (const w of ["hello", "mom", "dad", "fish", "moon", "cat"]) { const o = [[num(w), 0.9]], t = performance.now(); e.gotSign({ word: w, conf: 0.9, top3: o, options: o, frames: 8, reason: "test", startT: t - 900, endT: t, lastMoveT: t }); }
});
await f.evaluate(`__scribeEngine.classifyFrames(${JSON.stringify(fr(0))})`);
await meet.waitForTimeout(600);
const sw6 = await f.evaluate(() => ({ words: __scribeEngine.st.words.length, sentence: __scribeEngine.st.sentence }));
check("long run of words becomes a sentence by itself", !!sw6.sentence && sw6.words <= 7, JSON.stringify(sw6));
// second Meet tab in a call
const meet2 = await ctx.newPage(); await meet2.setViewportSize({ width: 1280, height: 720 });
await meet2.goto("https://meet.google.com/b"); await meet2.evaluate(() => join()); await meet2.waitForTimeout(3000);
check("only the newest Meet call runs Scribe", !panelOf(meet) && !!panelOf(meet2), `tab1 ${!!panelOf(meet)} tab2 ${!!panelOf(meet2)}`);
await meet2.evaluate(() => leave()); await meet2.waitForTimeout(4000);
await meet.bringToFront(); await meet.waitForTimeout(1500);
check("first tab panel ok after second call ends", !!panelOf(meet));
// switch Scribe off mid-call, then on again
await pop.bringToFront(); await pop.click("#scribeOn + i"); await meet.waitForTimeout(1200);
const cap = (await pop.evaluate(() => chrome.storage.local.get("caption"))).caption;
check("switch off mid-call removes panel + clears caption", !panelOf(meet) && cap === "", `caption="${cap}"`);
await pop.click("#scribeOn + i"); await meet.waitForTimeout(2000);
check("switch on again mid-call brings panel back", !!panelOf(meet));
// small window keeps panel visible
await meet.setViewportSize({ width: 700, height: 420 }); await meet.waitForTimeout(500);
const bb = await (await meet.$("iframe")).boundingBox();
check("panel stays inside a small window", bb && bb.x >= 0 && bb.y >= 0 && bb.x + bb.width <= 700 && bb.y + bb.height <= 420, JSON.stringify(bb));
await meet.setViewportSize({ width: 1280, height: 720 });
// reload page while in call
await meet.reload(); await meet.waitForTimeout(1500);
check("no panel after reload until call re-joined", !panelOf(meet));
await meet.evaluate(() => join()); await meet.waitForTimeout(2500);
check("panel back after re-join", !!panelOf(meet));
// leave
await meet.evaluate(() => leave()); await meet.waitForTimeout(4500);
check("panel gone after leaving", !panelOf(meet));
check("no page errors", errs.length === 0, errs.join(" | "));
for (const r of results) console.log(r.join("  "));
await ctx.close();
