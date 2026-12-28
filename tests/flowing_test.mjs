// Flowing signing in a pretend Meet call: plays saved hand points into the live engine at real speed.
//   node flowing_test.mjs <extension folder with model/ and model_flow/> <streams.json> [how many sentences]
// streams.json = [{kind, words, frames: [[x, y] x 89], t: [time of each picture in ms] (left out = 10 pictures a second)}, ...]. It is made from ASL Citizen
// videos, whose licence forbids sharing them, so it is NOT in this repository.
import { chromium } from "playwright-core";
import fs from "fs";
const [ext, file, many = "8"] = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(file)), take = (kind, n) => all.filter((s) => s.kind === kind).slice(0, n);
const ctx = await chromium.launchPersistentContext("/tmp/pt/flow" + process.pid, { executablePath: "/usr/bin/google-chrome", headless: true, viewport: { width: 1280, height: 720 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
await ctx.route("https://meet.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body style="background:#202124"><video id=v autoplay muted style="width:640px;margin-left:300px"></video><script>
window.join = async () => { const s = await navigator.mediaDevices.getUserMedia({audio:true, video:{width:640,height:480}}); v.srcObject = new MediaStream([s.getVideoTracks()[0]]); };</script>` }));
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker"), id = sw.url().split("/")[2];
const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`);
await pop.evaluate(() => chrome.storage.local.set({ sentenceMode: "rules", threshold: 50 })); await pop.click("#scribeOn + i");
const meet = await ctx.newPage(), errors = []; meet.on("pageerror", (e) => errors.push(e.message));
await meet.goto("https://meet.google.com/a"); await meet.evaluate(() => join()); await meet.waitForTimeout(1500);
const f = meet.frames().find((x) => /engine.html/.test(x.url()));
await f.waitForFunction(() => /fps/.test(document.getElementById("fps").textContent), null, { timeout: 60000 });
const results = [], check = (name, ok, info = "") => { results.push(ok); console.log(ok ? "PASS" : "FAIL", name, info); };
check("the flowing model is running", await f.evaluate(() => __scribeEngine.flow.ready));
await f.evaluate(() => { __scribeEngine.stopCamera(); __scribeEngine.mySigns.use("all"); window.empty = Array.from({ length: 89 }, () => [NaN, NaN]); });

/** Plays 1.2 s with the hands down (Scribe measures the camera speed there), one stream at real speed, then 0.8 s hands down. Returns the words and when each one came. */
const play = (s, { every = 100, stopAt = null, then = null } = {}) => f.evaluate(async ({ frames, t, every, stopAt, then }) => {
  const e = __scribeEngine, start = performance.now(), came = [];
  e.newSentence();
  const body = frames[0].map((p, i) => (i >= 61 && i <= 67 ? p : [NaN, NaN])); // shoulders only: the hands are down
  const lead = t ? 0 : Math.round(1200 / every), rows = [...Array(lead).fill(body), ...frames, ...Array(Math.round(800 / every)).fill(body)];
  let n = 0, busy = 0;
  for (let i = 0; i < rows.length; i++) {
    await new Promise((ok) => setTimeout(ok, Math.max(0, start + (t?.[i] ?? (t?.at(-1) ?? 0) + (i - (t?.length ?? 0) + 1) * every) - performance.now())));
    if (stopAt !== null && stopAt + lead === i) document.getElementById(then).click();
    const t0 = performance.now();
    e.feed(rows[i].map((p) => p.map((v) => v ?? NaN)), performance.now());
    busy = Math.max(busy, performance.now() - t0);
    while (n < e.st.words.length) { came.push({ word: e.st.words[n++], atPicture: i - lead }); }
  }
  await new Promise((ok) => setTimeout(ok, 500));
  while (n < e.st.words.length) came.push({ word: e.st.words[n++], atPicture: rows.length - lead });
  return { came, words: [...e.st.words], pictures: frames.length, busy, state: e.st.state, last: e.st.lastWord };
}, { frames: s.frames, t: s.t, every, stopAt, then });
const edits = (a, b) => { const d = a.map((_, i) => [i + 1]); d.unshift([...Array(b.length + 1).keys()]); d.forEach((r, i) => { r[0] = i; });
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1])); return d[a.length][b.length]; };

let wrong = 0, total = 0, early = 0, shown = 0, busy = 0;
for (const s of take("sentences", Number(many))) {
  const r = await play(s), got = r.words; // the final row: a neighbour can correct an earlier word
  wrong += edits(s.words, got); total += s.words.length; shown += got.length; early += r.came.filter((c) => c.atPicture < r.pictures).length; busy = Math.max(busy, r.busy);
  console.log("  ", s.words.join(" "), "->", got.join(" ") || "-");
}
check("most words of the sentences are right", wrong / total < 0.4, `word error ${(100 * wrong / total).toFixed(0)}% of ${total} words`);
check("words appear while you are still signing", early > 0, `${early} of ${shown}`);
check("the camera loop is not held up", busy < 50, `slowest picture ${busy.toFixed(1)} ms`);

const strange = take("unknown", 12); let wrongWords = 0; // signs Scribe doesn't know
for (const u of strange) { const r = await play(u); await meet.waitForTimeout(500); const w = await f.evaluate(() => __scribeEngine.st.words.join(" ")); if (w) { wrongWords++; console.log("   unknown sign ->", w); } }
if (strange.length) check("signs Scribe doesn't know rarely show a word", wrongWords / strange.length <= 0.34, `${wrongWords} of ${strange.length}`);

const single = take("single", 1)[0], sentence = take("sentences", 1)[0];
await play(sentence); await f.waitForFunction(() => __scribeEngine.st.sentence, null, { timeout: 6000 }).catch(() => {});
check("a sentence is made after the pause", !!(await f.evaluate(() => __scribeEngine.st.sentence)), await f.evaluate(() => __scribeEngine.st.sentence));
const cleared = await play(sentence, { stopAt: sentence.frames.length - 2, then: "clearBtn" });
check("Clear forgets the movement", (await f.evaluate(() => __scribeEngine.st.words.length)) === 0, JSON.stringify(cleared.came.map((c) => c.word)));
await play(sentence, { stopAt: 6, then: "pauseBtn" });
check("nothing is read while paused", (await f.evaluate(() => __scribeEngine.st.words.length)) === 0);
await f.click("#pauseBtn"); await meet.waitForTimeout(700);
await f.evaluate((list) => { __scribeEngine.mySigns.data = { use: "list", list }; __scribeEngine.mySigns.save(); }, ["hello", "mom", "dad", ...sentence.words.slice(1)]);
const listed = (await play(sentence)).came.map((c) => c.word);
check("My signs: only signs on the list can appear", listed.length > 0 && !listed.includes(sentence.words[0]), listed.join(" "));
await f.evaluate(() => { __scribeEngine.mySigns.use("all"); });
await pop.evaluate(() => chrome.storage.local.set({ flowing: false })); await meet.waitForTimeout(400);
await play(single);
check("switched off: one sign at a time, as before", (await f.evaluate(async () => (await chrome.storage.local.get("engineLog")).engineLog.filter((x) => x.word).at(-1).reason)) !== "flowing");
await pop.evaluate(() => chrome.storage.local.set({ flowing: true })); await meet.waitForTimeout(400);
await f.evaluate(() => __scribeEngine.flow.worker.dispatchEvent(new ErrorEvent("error", { message: "test: the worker stopped" })));
await play(single);
check("if the worker stops, single signs still work", (await f.evaluate(async () => (await chrome.storage.local.get("engineLog")).engineLog.filter((x) => x.word).at(-1).reason)) !== "flowing");
check("no page errors", !errors.length, errors.join(" | "));
console.log(results.every(Boolean) ? "ALL PASS" : "SOME FAILED"); await ctx.close();
