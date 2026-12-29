// Meet's "Framing" zooms and shifts the camera picture AFTER Scribe has written the caption on it.
// Checks that the self-view then shows one readable caption (the cover hides the mirrored one),
// and that the caption is not cut off in the zoomed picture that others get.
// Run: node tests/selfview_framing_test.mjs [extension folder] [screenshot folder] [camera.mjpeg]
import { createRequire } from "module";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("playwright-core")); }
const ext = process.argv[2] || fileURLToPath(new URL("../extension", import.meta.url));
const shots = process.argv[3] || "/tmp";
const scene = process.argv[4]; // optional .mjpeg used as the camera
const ctx = await chromium.launchPersistentContext(`${shots}/profile${Date.now()}${process.pid}`, { channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(scene ? [`--use-file-for-fake-video-capture=${scene}`] : [])] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0;background:#202124">
<div style="position:absolute;left:20px;top:20px;width:640px;height:360px;transform:scaleX(-1)"><video id=self autoplay muted style="width:100%;height:100%;object-fit:cover"></video></div>
<video id=other autoplay muted style="position:absolute;left:680px;top:20px;width:640px;height:360px;object-fit:cover"></video><script>
window.crop = { z: 1, x: 0, y: 0 }; // zoom, and the left/top of the kept part (0..1 of what is cut away)
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:1280,height:720}}); const v=s.getVideoTracks()[0];
 const p=new MediaStreamTrackProcessor({track:v}), g=new MediaStreamTrackGenerator({kind:'video'}); let c, x;
 p.readable.pipeThrough(new TransformStream({ transform(f, out) { const w=f.displayWidth, h=f.displayHeight, k=window.crop;
   if (!c || c.width !== w) { c = new OffscreenCanvas(w,h); x = c.getContext('2d'); }
   x.drawImage(f, -k.x*(k.z-1)*w, -k.y*(k.z-1)*h, w*k.z, h*k.z); out.enqueue(new VideoFrame(c,{timestamp:f.timestamp})); f.close(); } })).pipeTo(g.writable);
 self.srcObject=new MediaStream([g]); other.srcObject=new MediaStream([g.clone()]); };
const self = document.getElementById('self'), other = document.getElementById('other');</script></body>` }));
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${sw.url().split("/")[2]}/popup/popup.html`);
const say = (caption) => pop.evaluate((c) => chrome.storage.local.set({ burnOn: true, caption: c }), caption);
await say("");
const meet = await ctx.newPage(); meet.on("console", (m) => /self-view/.test(m.text()) && console.log("   ", m.text())); meet.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
await meet.setViewportSize({ width: 1340, height: 400 });
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(1500);

// The cover in the self-view is one plain dark colour. It must sit in the middle, a little above the bottom, and hold the
// same white letters at the same place as the others' view: then it lies exactly over the mirrored caption.
async function look(name) {
  const png = (await meet.screenshot({ path: `${shots}/${name}.png` })).toString("base64");
  return pop.evaluate(async (b64) => {
    const im = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const c = new OffscreenCanvas(im.width, im.height), x = c.getContext("2d"); x.drawImage(im, 0, 0);
    const a = x.getImageData(20, 20, 640, 360).data, b = x.getImageData(680, 20, 640, 360).data;
    const is = (d, k, v) => d[k] === v && d[k + 1] === v && d[k + 2] === v;
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (let y = 0; y < 360; y++) { let run = 0; for (let i = 0; i < 640; i++) { if (is(a, (y * 640 + i) * 4, 24)) { if (++run >= 30) { x0 = Math.min(x0, i - run + 1); x1 = Math.max(x1, i); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } else run = 0; } }
    if (x1 < 0) return { cover: null, same: 0, mid: 0 };
    // share of the self-view's letters that have a white letter within 2 points in the others' view
    let both = 0, any = 0;
    const white = (d, i, y) => { const k = (y * 640 + i) * 4; return d[k] > 150 && d[k + 2] > 150; };
    for (let y = y0; y <= y1; y++) for (let i = x0; i <= x1; i++) { if (!white(a, i, y)) continue; any++; let hit = false;
      for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2 && !hit; dx++) hit = white(b, i + dx, y + dy); if (hit) both++; }
    return { cover: [x0, y0, x1, y1], mid: (x0 + x1) / 2, bottom: y1, same: +(both / any).toFixed(2) };
  }, png);
}
const good = (r) => r.cover && Math.abs(r.mid - 320) < 6 && r.bottom > 320 && r.bottom < 345 && r.same > 0.95;
let failed = 0;
const cases = [["plain", 1, 0, 0], ["like_sibi", 1.11, 0.1, 0], ["left_high", 1.3, 0.1, 0], ["right_mid", 1.5, 0.8, 0.5], ["far_away", 1.9, 0.6, 0.2], ["back_to_plain", 1, 0, 0]];
const texts = ["Nice to meet you.", "Nice to meet you.", "Mom is drinking water.", "Can you help me with this please, I want to finish the work today.", "Hello grandpa, please drink water.", "Thank you."];
for (const [i, [name, z, x, y]] of cases.entries()) {
  await say(""); await meet.evaluate((c) => { window.crop = c; }, { z, x, y }); await meet.waitForTimeout(700);
  await say(texts[i]); await meet.waitForTimeout(4000);
  const r = await look(name), ok = good(r);
  if (!ok) failed++;
  console.log(ok ? "PASS" : "FAIL", name, JSON.stringify(r));
}
// "Reframe" pressed while a caption is showing: how long are there two captions?
await meet.evaluate(() => { window.crop = { z: 1.25, x: 0.3, y: 0.1 }; });
const t0 = Date.now(); let r, took;
do { await meet.waitForTimeout(150); r = await look("reframe"); if (good(r)) took ??= Date.now() - t0; else took = undefined; } while (Date.now() - t0 < 5000);
if (!good(r)) failed++;
console.log(good(r) ? "PASS" : "FAIL", "reframe", JSON.stringify(r), "right again after", took, "ms");
await ctx.close();
console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
