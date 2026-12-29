// Meet mirrors your own video, and its "Framing" zooms the picture AFTER Scribe has written the caption on it.
// Checks that your own view is then exactly what the others see: one caption, the right way round, nothing on top,
// for several ways a site can mirror a video, and that everything is put back when captions are switched off.
// Run: node tests/selfview_framing_test.mjs [extension folder] [screenshot folder]
import { createRequire } from "module";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("playwright-core")); }
const ext = process.argv[2] || fileURLToPath(new URL("../extension", import.meta.url));
const shots = process.argv[3] || "/tmp";
const ctx = await chromium.launchPersistentContext(`${shots}/profile${Date.now()}${process.pid}`, { channel: "chromium", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const flips = { // how the site mirrors: style of the parent, style of the video
  parent: ["transform:scaleX(-1)", ""], self: ["", "transform:scaleX(-1)"], rotate: ["", "transform:rotateY(180deg)"],
  scale: ["", "scale:-1 1"], parent_scale: ["scale:-1 1", ""], edge: ["", "transform-origin:0 0;transform:translateX(100%) scaleX(-1)"],
  animated: ["", "transform:scaleX(-1);transition:all .5s"], other: ["", ""] };
const names = Object.keys(flips), W = 320, H = 180;
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="margin:0;background:#202124">
${names.map((n, i) => `<div style="position:absolute;overflow:hidden;left:${(i % 4) * (W + 10)}px;top:${Math.floor(i / 4) * (H + 10)}px;width:${W}px;height:${H}px;${flips[n][0]}"><video id="${n}" autoplay muted style="width:100%;height:100%;object-fit:cover;${flips[n][1]}"></video></div>`).join("")}<script>
window.crop = { z: 1, x: 0, y: 0 };
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:1280,height:720}}); const v=s.getVideoTracks()[0];
 const p=new MediaStreamTrackProcessor({track:v}), g=new MediaStreamTrackGenerator({kind:'video'}); let c, x;
 p.readable.pipeThrough(new TransformStream({ transform(f, out) { const w=f.displayWidth, h=f.displayHeight, k=window.crop;
   if (!c) { c = new OffscreenCanvas(w,h); x = c.getContext('2d'); }
   x.drawImage(f, -k.x*(k.z-1)*w, -k.y*(k.z-1)*h, w*k.z, h*k.z); out.enqueue(new VideoFrame(c,{timestamp:f.timestamp})); f.close(); } })).pipeTo(g.writable);
 for (const e of document.querySelectorAll("video")) e.srcObject = new MediaStream([g]); };</script></body>` }));
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${sw.url().split("/")[2]}/popup/popup.html`);
const set = (o) => pop.evaluate((v) => chrome.storage.local.set(v), o);
await set({ burnOn: true, caption: "Nice to meet you." });
const meet = await ctx.newPage(); let errors = 0; meet.on("pageerror", (e) => { errors++; console.log("PAGE ERROR", e.message); });
await meet.setViewportSize({ width: 4 * (W + 10), height: 2 * (H + 10) });
await meet.goto("https://meet.google.com/a");
const styles = () => meet.evaluate(() => [...document.querySelectorAll("video")].map((v) => { const c = getComputedStyle(v); return [c.scale, c.translate, c.transition, c.transform].join(); }).join("|"));
const untouched = await styles();
await meet.evaluate(() => join()); await meet.waitForTimeout(1500);

// Letters (white) of each view compared with the others' view, at the same place and also mirrored.
async function look(name) {
  const png = (await meet.screenshot({ path: `${shots}/${name}.png` })).toString("base64");
  return pop.evaluate(async ([b64, n, W, H]) => {
    const im = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const x = new OffscreenCanvas(im.width, im.height).getContext("2d"); x.drawImage(im, 0, 0);
    const view = (i) => { const d = x.getImageData((i % 4) * (W + 10), Math.floor(i / 4) * (H + 10), W, H).data; return (a, b) => { const k = (b * W + a) * 4; return a >= 0 && b >= 0 && a < W && b < H && d[k] > 150 && d[k + 2] > 150; }; };
    const near = (f, a, b) => { for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) if (f(a + p, b + q)) return true; return false; };
    const others = view(n - 1); let total = 0; for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) if (others(a, b)) total++;
    return [...Array(n - 1).keys()].map((i) => { const v = view(i); let mine = 0, same = 0; for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) if (v(a, b)) { mine++; if (near(others, a, b)) same++; } return { mine, total, same: +(same / (mine || 1)).toFixed(2) }; });
  }, [png, names.length, W, H]);
}
let failed = 0;
const check = (ok, ...info) => { if (!ok) failed++; console.log(ok ? "PASS" : "FAIL", ...info); };
for (const [name, z, x, y] of [["plain", 1, 0, 0], ["like_sibi", 1.11, 0.1, 0], ["right_mid", 1.15, 0.8, 0.5], ["bottom", 1.5, 0.5, 1]]) {
  await meet.evaluate((c) => { window.crop = c; }, { z, x, y }); await meet.waitForTimeout(700);
  (await look(name)).forEach((r, i) => check(r.total > 50 && r.same > 0.95 && Math.abs(r.mine / r.total - 1) < 0.15, name, names[i], JSON.stringify(r)));
}
const steady = await styles(); await meet.waitForTimeout(1000);
check((await styles()) === steady, "stays steady");
await set({ burnOn: false }); await meet.waitForTimeout(800);
check((await styles()) === untouched, "put back when captions are off");
check(!errors, "no page errors");
await ctx.close();
console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
