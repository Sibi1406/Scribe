// Neighbour words correct a wrong word, and the sentence comes by itself after the hands go down or stop.
//   node sentence_timing_test.mjs <extension folder with model/>
import { chromium } from "playwright-core";
const [ext] = process.argv.slice(2);
const ctx = await chromium.launchPersistentContext("/tmp/pt/timing" + process.pid, { executablePath: "/usr/bin/google-chrome", headless: true, viewport: { width: 1280, height: 720 },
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
await f.evaluate(() => { __scribeEngine.stopCamera(); });

/** Gives the engine recognised signs, 300 ms apart: [[["college", 0.3], ["nice", 0.02]], ...]. Returns the words after each one, the sentence and how long it took after the last sign. */
const sign = (list) => f.evaluate(async (list) => {
  const e = __scribeEngine, labels = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json(), num = Object.fromEntries(Object.entries(labels).map(([k, v]) => [v, +k])), steps = [];
  e.newSentence();
  let last = 0;
  for (const options of list) {
    const o = options.map(([w, s]) => [num[w], s]), t = last = performance.now();
    e.gotSign({ word: options[0][0], conf: options[0][1], top3: o.slice(0, 3), options: o, frames: 8, reason: "test", startT: t - 900, endT: t, lastMoveT: t });
    steps.push(e.st.words.join(" ")); await new Promise((ok) => setTimeout(ok, 300));
  }
  while (!e.st.sentence && performance.now() - last < 6000) await new Promise((ok) => setTimeout(ok, 30));
  return { steps, words: e.st.words.join(" "), sentence: e.st.sentence, after: Math.round(performance.now() - last) };
}, list);

// everything that is ever put on the video
await pop.evaluate(() => { window.shown = []; chrome.storage.onChanged.addListener((c) => { if (c.caption) shown.push(c.caption.newValue); }); });
let r = await sign([[["college", 0.3], ["internet", 0.03], ["nice", 0.02]], [["meet", 0.35], ["where", 0.02]], [["you", 0.6]]]);
check("a neighbour corrects an earlier word", r.words === "nice meet you", r.steps.join(" > "));
check("3 words: the sentence comes about 1 s after the last one", r.sentence && r.after > 900 && r.after < 1500, `${r.after} ms: ${r.sentence}`);
r = await sign([[["please", 0.76]], [["help", 0.24]], [["minemy", 0.57], ["please", 0.03]]]);
check("MY at the end of \"help my\" becomes ME", r.words === "please help me", `${r.words}: ${r.sentence}`);
r = await sign([[["hello", 0.9]]]);
check("1 word: a longer wait for the next sign", r.sentence && r.after > 2300 && r.after < 3100, `${r.after} ms: ${r.sentence}`);
r = await sign([[["giraffe", 0.8], ["yes", 0.02]], [["airplane", 0.9]]]);
check("clear signs stay, also when they don't usually go together", r.words === "giraffe airplane", r.words);
// words that nobody signed (from Sibi's logs of 29 Dec 2026)
r = await sign([[["know", 0.69]], [["hello", 0.71]], [["dad", 0.6]]]);
check("KNOW from the hand on its way to HELLO is left out", r.words === "hello dad", r.words);
r = await sign([[["your", 0.67]], [["name", 0.82]], [["what", 0.74]], [["want", 0.71]]]);
check("WANT from the hands going down is left out", r.words === "your name what", r.words);
r = await sign([[["wolf", 0.43]]]);
check("an unsure rare word is no word", !r.words && !r.sentence, r.words);
r = await sign([[["know", 0.73]]]);
check("KNOW alone (a hand resting on the head) is no sentence", !r.sentence, r.words);
r = await sign([[["owl", 0.2], ["clown", 0.03]]]);
check("an unsure sign that stands alone gives no word and no sentence", !r.words && !r.sentence, r.words);

r = await sign([[["help", 0.2]], [["help", 0.17]], [["help", 0.22]]]);
const hint = await f.evaluate(async () => { const e = __scribeEngine; e.newSentence(); e.st.error = ""; const l = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json(), n = +Object.keys(l).find((k) => l[k] === "help"), t = performance.now();
  e.gotSign({ word: "help", conf: 0.3, top3: [[n, 0.3]], options: [[n, 0.3]], frames: 8, reason: "test", startT: t - 900, endT: t, lastMoveT: t }); await new Promise((ok) => setTimeout(ok, 350)); return document.getElementById("hint").textContent; });
check("an unsure guess is named, so you can sign it again", /help/.test(hint), hint);
check("the same unsure sign tried 3 times counts together", r.words === "help", r.steps.join(" > "));
r = await sign([[["please", 0.9]], [["help", 0.8]], [["minemy", 0.3]], [["please", 0.22]]]);
check("a weak repeat, and a weak MY next to PLEASE, are left out", r.words === "please help", r.words);
const gap = await f.evaluate(async () => {
  const { fillGap } = await import("/common/recognizer.js"), picture = (x) => Array.from({ length: 89 }, (_, i) => (i >= 68 && x !== null ? [x, 0.5] : [NaN, NaN])), frames = [];
  for (const x of [0.1, null, null, 0.4]) { frames.push(picture(x)); fillGap(frames, () => true); }
  const far = []; for (const x of [0.1, null, 0.4]) { far.push(picture(x)); fillGap(far, () => false); }
  return { filled: frames.map((p) => +p[68][0].toFixed(2)), other: Number.isNaN(frames[1][40][0]), far: Number.isNaN(far[1][68][0]) };
});
check("a hand that is lost for a moment is filled in, a longer gap is not", gap.filled.join() === "0.1,0.2,0.3,0.4" && gap.other && gap.far, gap.filled.join(" "));

// the call sees only the finished sentence, and it goes away after a while. The guessed words are in the panel only.
await pop.evaluate(() => { shown.length = 0; }); await f.evaluate(() => { __scribeEngine.S.captionMs = 700; __scribeEngine.S.captionWordMs = 100; });
r = await sign([[["please", 0.9]], [["help", 0.8]], [["me", 0.9]]]); await pop.waitForTimeout(300);
const panel = await f.evaluate(() => [document.getElementById("words").textContent, document.getElementById("sentence").textContent]), atOnce = await pop.evaluate(() => [...shown]); await pop.waitForTimeout(1400);
const all = await pop.evaluate(() => [...shown]);
check("only the finished sentence goes on the video", atOnce.length === 1 && atOnce[0] === r.sentence, JSON.stringify(atOnce));
check("the panel shows the words and the sentence", /please help me/i.test(panel[0]) && panel[1] === r.sentence, panel.join(" | "));
check("the sentence leaves the video after a while", all.length === 2 && all[1] === "", JSON.stringify(all));
await f.evaluate(() => { __scribeEngine.S.captionMs = 1500; __scribeEngine.S.captionWordMs = 0; });
await sign([[["hello", 0.9]], [["friend", 0.9]], [["good", 0.9]]]); await pop.evaluate(() => { shown.length = 0; });
await f.evaluate(() => { __scribeEngine.S.longPauseMs = 800; }); r = await sign([[["please", 0.9]], [["help", 0.8]], [["me", 0.9]]]); await pop.waitForTimeout(900);
const next = await pop.evaluate(() => [...shown]); check("a new sentence is not cleared by the old one's timer", next.at(-1) === r.sentence, JSON.stringify(next));
await f.evaluate(() => { __scribeEngine.S.longPauseMs = 1000; });

// a word that is not fixed yet is already in the panel (grey), and goes away again when it changes
const early = await f.evaluate(async () => {
  const e = __scribeEngine, l = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json(), n = (w) => +Object.keys(l).find((k) => l[k] === w), box = document.getElementById("words"), t = performance.now();
  const looks = (w, sure) => e.flow.onSoon([{ word: n(w), sure, options: [[n(w), sure]] }]), see = () => [box.textContent, box.querySelector("i")?.textContent ?? ""];
  e.newSentence(); looks("please", 0.3); const unsure = see(); looks("please", 0.8); const one = see();
  e.gotSign({ word: "please", conf: 0.8, top3: [[n("please"), 0.8]], options: [[n("please"), 0.8]], frames: 8, reason: "test", startT: t - 900, endT: t, lastMoveT: t }); const fixed = see();
  looks("help", 0.7); const two = see(); e.flow.onSoon([]); const back = see(), words = e.st.words.join(" "); e.newSentence();
  return { unsure, one, fixed, two, back, words };
});
check("words show early in grey, and only sure ones", early.unsure[1] === "" && early.one[1] === "please" && early.fixed.join() === "please …," && early.two.join() === "please help …,help" && early.back[0] === "please …" && early.words === "please", JSON.stringify(early));

// the AI works while Scribe waits for a next sign, so its time isn't added to the pause (a pretend AI that needs 0.8 s)
await f.evaluate(() => { window.asked = []; window.LanguageModel = { availability: async () => "available", create: async () => ({ clone: async () => ({ destroy() {}, prompt: (text, { signal } = {}) => new Promise((ok, no) => {
  asked.push(text); setTimeout(() => ok("AI: " + text), 800); signal?.addEventListener("abort", () => no(new DOMException("stopped", "AbortError"))); }) }) }) }; __scribeEngine.S.sentenceMode = "ai"; });
r = await sign([[["please", 0.9]], [["help", 0.8]], [["me", 0.9]]]);
check("the AI sentence comes with the pause, not after it", r.sentence === "AI: please help me" && r.after < 1500, `${r.after} ms: ${r.sentence}`);
r = await sign([[["hello", 0.9]], [["friend", 0.9]]]);
check("the next sentence is a new one", r.sentence === "AI: hello friend", r.sentence);
await f.evaluate(() => { __scribeEngine.S.sentenceMode = "rules"; });

// the hands stay up and keep moving, but no new word comes: the sentence still comes
r = await f.evaluate(async () => {
  const e = __scribeEngine; e.newSentence();
  const body = Array.from({ length: 89 }, (_, i) => ({ 61: [0.5, 0.3], 62: [0.65, 0.55], 63: [0.35, 0.55], 64: [0.7, 0.8], 65: [0.3, 0.8], 66: [0.65, 0.5], 67: [0.35, 0.5] }[i] ?? [NaN, NaN]));
  const t0 = performance.now(); let given = 0, up = false;
  for (let i = 0; performance.now() - t0 < 9000 && !e.st.sentence; i++) {
    const x = 0.35 + 0.1 * Math.sin(i), hand = body.map((p, k) => (k >= 68 ? [x + (k % 5) * 0.01, 0.5 + (k % 4) * 0.01] : p)); hand[67] = [x, 0.5];
    e.feed(hand, performance.now()); up ||= e.st.state === "signing";
    if (!given && up) { e.S.threshold = 0.5; given = performance.now(); const l = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json(), n = +Object.keys(l).find((k) => l[k] === "hello");
      e.gotSign({ word: "hello", conf: 0.9, top3: [[n, 0.9]], options: [[n, 0.9]], frames: 8, reason: "test", startT: given - 900, endT: given, lastMoveT: given }); }
    await new Promise((ok) => setTimeout(ok, 100));
  }
  return { up, state: e.st.state, words: e.st.words.join(" "), sentence: e.st.sentence, after: Math.round(performance.now() - given) };
});
check("hands stay up without a new word: the sentence still comes", r.up && r.sentence && r.after > 3500, JSON.stringify(r));
check("no page errors", !errors.length, errors.join(" | "));
console.log(results.every(Boolean) ? "ALL PASS" : "SOME FAILED"); await ctx.close();
