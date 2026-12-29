// Does Scribe work on meeting sites that are built differently from Meet? Pretend pages, a pretend camera and mic:
//   teams = the call is in the page itself;  zoom = the call is in a frame inside the page, with Zoom's strict security headers;
//   locked = a site that forbids other frames to use the camera, so the panel must get its pictures from the page.
// Run: node tests/sites_test.mjs [extension folder] [only: teams|zoom|locked|framed]
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PW || import.meta.url)("playwright");
const ext = process.argv[2] || fileURLToPath(new URL("../extension", import.meta.url));
const ISOLATED = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" };
const LOCKED = { "permissions-policy": "camera=(self), microphone=(self)", "content-security-policy": "frame-src 'self'" };
const SITES = {
  teams: { url: "https://teams.cloud.microsoft/", headers: {}, framed: false },
  teamslive: { url: "https://teams.live.com/light-meetings/launch", headers: {}, framed: false },
  zoom: { url: "https://app.zoom.us/wc/123/join", headers: ISOLATED, framed: true },
  locked: { url: "https://teams.microsoft.com/v2/", headers: LOCKED, framed: false },
  framed: { url: "https://app.zoom.us/wc/124/join", headers: { ...ISOLATED, ...LOCKED }, framed: true }, // both problems at once
};
const CALL = `<!doctype html><body style="margin:0;background:#202124"><video id=self autoplay muted playsinline style="width:640px;transform:scaleX(-1)"></video><script>
let stream, copy;
window.join = async () => { for (let i = 1; i < 20; i++) clearTimeout(i); /* Teams really does this, by mistake */ stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 1280, height: 720 } }); self_.srcObject = new MediaStream(stream.getVideoTracks()); };
const self_ = document.getElementById("self");
// many sites keep a copy and stop the first track
window.keepCopyOnly = () => { copy = stream.getTracks().map((t) => t.clone()); stream.getTracks().forEach((t) => t.stop()); self_.srcObject = new MediaStream(copy.filter((t) => t.kind === "video")); };
window.leave = () => { [...stream.getTracks(), ...(copy ?? [])].forEach((t) => t.stop()); };
// what the others see: the share of near-black and near-white points where the caption belongs, and the loudness of the mic
window.sent = async () => {
  const v = document.createElement("video"); v.muted = true; v.srcObject = new MediaStream([(copy ?? stream.getTracks()).find((t) => t.kind === "video")]); await v.play(); await new Promise((r) => setTimeout(r, 400));
  const c = new OffscreenCanvas(v.videoWidth, v.videoHeight), x = c.getContext("2d"); x.drawImage(v, 0, 0);
  const d = x.getImageData(0, c.height * 0.78, c.width, c.height * 0.15).data; let white = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245) white++;
  return { w: c.width, white: white / (d.length / 4) };
};
</script></body>`;
const results = [];
const check = (site, name, ok, info = "") => { results.push(ok); console.log(ok ? "PASS" : "FAIL", site, "|", name, info); };

for (const [name, site] of Object.entries(SITES)) {
  if (process.argv[3] && process.argv[3] !== name) continue;
  const ctx = await chromium.launchPersistentContext(mkdtempSync("/tmp/scribe-sites-"), { executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const origin = new URL(site.url).origin;
  await ctx.route(origin + "/**", (r) => r.fulfill({ contentType: "text/html", headers: site.headers,
    body: site.framed && !r.request().url().endsWith("/inner") ? `<!doctype html><body style="margin:0"><iframe id="webclient" src="/wc/inner" allow="camera; microphone" style="border:0;width:100vw;height:100vh"></iframe></body>` : CALL }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const store = (v) => sw.evaluate((x) => chrome.storage.local.set(x), v), read = (k) => sw.evaluate((x) => chrome.storage.local.get(x), k);
  await store({ scribeOn: true, burnOn: true, voiceOn: false });
  const page = await ctx.newPage(), errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(site.url); await page.waitForTimeout(800);
  const call = site.framed ? page.frames().find((f) => f.url().endsWith("/inner")) : page.mainFrame();
  const panels = () => page.frames().filter((f) => /offscreen\/engine\.html/.test(f.url()));
  check(name, "no panel before the call", panels().length === 0);
  if (site.framed) { // Zoom paints your video mirrored by itself; its setting must start as "off", and a later choice in Zoom must stay
    const mirror = await call.evaluate(() => {
      const key = "ZWFzeS04NDUxMjM0NTY3OA", read = () => JSON.parse(atob(sessionStorage.getItem(key) || "e30")).isMirrorMyVideo; // "easy-84512345678"
      const first = read(); sessionStorage.setItem(key, btoa(JSON.stringify({ isMirrorMyVideo: true })));
      return [first, read(), sessionStorage.getItem("other")];
    });
    check(name, "Zoom's own mirroring starts switched off, and Zoom's switch still works", mirror.join() === "false,true,", mirror.join());
  }
  await call.evaluate(() => join()); await page.waitForTimeout(1500);
  check(name, "one panel when the call starts, in the page itself", panels().length === 1 && panels()[0].parentFrame() === page.mainFrame());
  const ready = await panels()[0].waitForFunction(() => /\d+ fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 }).then(() => true, () => false);
  await page.waitForTimeout(3000);
  check(name, "the panel gets camera pictures", ready, (await panels()[0].textContent("#fps")) + " " + (await panels()[0].textContent("#stateText")));
  const seen = await panels()[0].evaluate(() => { const c = document.getElementById("view"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; return new Set(d.filter((_, i) => i % 4 === 1)).size; });
  check(name, "they are real pictures, not empty ones", seen > 5, `${seen} shades`);
  const before = await call.evaluate(() => sent());
  await store({ caption: "MMMM WWWW MMMM WWWW" }); await page.waitForTimeout(500);
  const after = await call.evaluate(() => sent());
  check(name, "others see the caption", after.white > before.white + 0.01, `${before.white.toFixed(3)} -> ${after.white.toFixed(3)}`);
  check(name, "own mirrored view gets a readable caption", (await call.evaluate(() => getComputedStyle(document.getElementById("self")).scale)) === "-1 1");
  // voice: one spoken sentence, exactly one report, from the frame in the call
  const n = 24000, bytes = new Uint8Array(new Float32Array(n).fill(0.2).buffer);
  await store({ voiceOn: true, voiceReport: null, voiceClip: { b64: Buffer.from(bytes).toString("base64"), rate: 24000, label: "test" } }); await page.waitForTimeout(300);
  await store({ voiceSay: Date.now() }); await page.waitForTimeout(1200);
  const report = (await read("voiceReport")).voiceReport?.text ?? "";
  check(name, "the voice goes into the call", /^played into the call/.test(report), report);
  await store({ voiceOn: false });
  // the site keeps a copy of the tracks and stops the first ones: the call must go on
  await call.evaluate(() => keepCopyOnly()); await page.waitForTimeout(4500);
  const copy = await call.evaluate(() => sent());
  check(name, "still in the call when the site keeps only a copy", panels().length === 1 && copy.w > 0 && copy.white > before.white + 0.01, `white ${copy.white.toFixed(3)}`);
  if (site.framed) await page.evaluate(() => document.getElementById("webclient").remove()); else await call.evaluate(() => leave());
  await page.waitForTimeout(5000);
  check(name, "the panel goes away after the call", panels().length === 0);
  check(name, "no page errors", errors.length === 0, errors.join(" | "));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  await ctx.close();
}
console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
