// Replay test: real sign clips -> simulated live camera stream -> the same cutter / stillness / model code
// the Meet engine uses. Finds where live recognition breaks (speed, resting hands, signs in a row).
import { SEQ_LEN, N_FEATURES } from "../common/preprocess.js";
import { Segmenter } from "../common/segmenter.js";
import { raised89, StillTracker, classify89, fingerprintNode, LH_WRIST, RH_WRIST } from "../common/recognizer.js";
import { buildMine } from "../common/my_signs.js";

const out = document.getElementById("out");
const say = (s) => { out.textContent += s + "\n"; console.log("[replay]", s); };
let tfReady = null, model, labels, nameToIdx;

async function setup() {
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false);
  tf.wasm.setWasmPaths(chrome.runtime.getURL("lib/tfjs/"));
  await tf.setBackend("wasm"); await tf.ready();
  model = await tf.loadGraphModel(chrome.runtime.getURL("model/model.json"));
  const lab = await (await fetch(chrome.runtime.getURL("model/labels.json"))).json();
  labels = Object.keys(lab).sort((a, b) => a - b).map((k) => lab[k]);
  nameToIdx = Object.fromEntries(labels.map((n, i) => [n, i]));
}

export async function loadPack(blobOrUrl) {
  const blob = typeof blobOrUrl === "string" ? await (await fetch(blobOrUrl)).blob() : blobOrUrl;
  const gz = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const stream = gz[0] === 0x1f && gz[1] === 0x8b ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob.stream();
  const pack = JSON.parse(await new Response(stream).text());
  for (const c of pack.clips) c.frames = c.frames.map((f) => f.map((p) => [p[0] ?? NaN, p[1] ?? NaN]));
  return pack;
}

// ---------------------------------------------------------------- simulated camera
const HAND = [...Array(21).keys()].flatMap((i) => [LH_WRIST + i, RH_WRIST + i]);
const hasHand = (f) => Number.isFinite(f[LH_WRIST][0]) || Number.isFinite(f[RH_WRIST][0]);
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
const jitter = (f, sd = 0.002) => f.map((p) => [p[0] + gauss() * sd, p[1] + gauss() * sd]);
function handsDown(f) { const g = f.map((p) => [...p]); for (const i of HAND) g[i] = [NaN, NaN]; return g; }
function resample(frames, fps, srcFps = 30) {
  const out = [];
  for (let i = 0; ; i++) { const k = Math.round((i * srcFps) / fps); if (k >= frames.length) break; out.push(frames[k]); }
  return out.length >= 2 ? out : frames.slice(0, 2);
}
const repeat = (f, n, jit = true) => Array.from({ length: n }, () => (jit ? jitter(f) : f));

/** One "person": rest, then signs with a gap between them, then rest. gap = "down" | "still" */
function buildStream(clips, fps, gap, { lead = 1.0, between = 0.7, tail = 1.6 } = {}) {
  const n = (s) => Math.max(1, Math.round(s * fps));
  const frames = [];
  clips.forEach((c, j) => {
    const sign = resample(c.frames, fps);
    const firstHand = sign.find(hasHand) ?? sign[0], lastHand = [...sign].reverse().find(hasHand) ?? sign[sign.length - 1];
    const before = gap === "down" ? handsDown(sign[0]) : firstHand;
    frames.push(...repeat(before, n(j === 0 ? lead : between / 2)));
    frames.push(...sign);
    const after = gap === "down" ? handsDown(sign[sign.length - 1]) : lastHand;
    frames.push(...repeat(after, n(j === clips.length - 1 ? tail : between / 2)));
  });
  return frames;
}

async function runStream(frames, fps, cfg) {
  const seg = new Segmenter({ GAP_MS: cfg.gapMs ?? 500, MIN_HAND_FRAMES: cfg.minHandMs ? Math.max(2, Math.round((cfg.minHandMs * fps) / 1000)) : cfg.minHand,
    STILL_MS: cfg.stillMs, MIN_SIGN_MS: cfg.minSignMs, MAX_MS: cfg.maxMs, START_FRAMES: cfg.startFrames ?? 2 });
  const still = new StillTracker(cfg.stillWinMs ?? cfg.stillMs, cfg.stillLimit);
  const words = [], all = [];
  let t = 0;
  const handle = async (s) => {
    if (cfg.onPiece) return cfg.onPiece(s); // only cut, don't classify
    const r = await classify89(tf, model, s.frames, { windows: cfg.windows });
    all.push({ word: labels[r.best], conf: +r.conf.toFixed(3), reason: s.reason, n: s.frames.length });
    if (cfg.debug) console.log("[replay] seg", s.reason, s.frames.length, s.handFrames, labels[r.best], r.conf.toFixed(2));
    if (r.conf >= cfg.threshold && words[words.length - 1] !== labels[r.best]) words.push(labels[r.best]);
  };
  let dropped = 0;
  for (const f of frames) {
    t += 1000 / fps;
    const { raised } = raised89(f, cfg.line);
    const done = seg.push(f, raised, t, cfg.useStill ? still.push(f, t) : undefined);
    if (done) await handle(done);
  }
  return { words, all };
}

// ---------------------------------------------------------------- tests
// BEFORE = settings of v0.6.10-0.6.11; BASE = tuned settings the Meet engine uses from v0.6.12
export const BEFORE = { threshold: 0.5, line: 0.9, useStill: true, stillMs: 450, stillLimit: 0.12, minSignMs: 600, minHand: 5, maxMs: 3000, windows: true };
export const BASE = { ...BEFORE, minHandMs: 250, startFrames: 1, stillWinMs: 300, stillMs: 250 };

export async function runAll(pack, { fpsList = [30, 15, 10, 7], cfg = BASE, maxClips = Infinity, sentences = 120 } = {}) {
  tfReady ??= setup(); await tfReady;
  const clips = pack.clips.filter((c) => c.sign in nameToIdx).slice(0, maxClips);
  const report = { cfg, clips: clips.length, byFps: {}, failures: {} };
  for (const fps of fpsList) {
    const r = { whole: 0, wholeWin: 0, raisedFrac: 0, down: { exact: 0, found: 0, extra: 0, missed: 0 }, still: { exact: 0, found: 0, extra: 0, missed: 0 }, sent: { exact: 0, wordsRight: 0, words: 0, n: 0 } };
    const fails = {};
    for (const c of clips) {
      const sign = resample(c.frames, fps);
      // 1) the clip alone, perfectly cut (upper limit)
      const w = await classify89(tf, model, sign, { windows: false });
      if (labels[w.best] === c.sign) r.whole++;
      const ww = await classify89(tf, model, sign, { windows: cfg.windows });
      if (labels[ww.best] === c.sign) r.wholeWin++;
      r.raisedFrac += sign.filter((f) => raised89(f, cfg.line).raised).length / sign.length;
      // 2) live stream: hands down between signs, and hands held up and still
      for (const gap of ["down", "still"]) {
        const { words, all } = await runStream(buildStream([c], fps, gap), fps, cfg);
        (report.raw ??= []).push({ fps, gap, sign: c.sign, segs: all.map((a) => [a.word, a.conf, a.reason[6] ?? "", a.n]) });
        const m = r[gap];
        if (words.length === 1 && words[0] === c.sign) m.exact++;
        if (words.includes(c.sign)) m.found++;
        m.extra += words.filter((x) => x !== c.sign).length;
        if (!words.length) m.missed++;
        if (!words.includes(c.sign)) (fails[c.sign] ??= []).push(`${gap}:${words.join("+") || "-"}`);
      }
    }
    // 3) three signs in a row, hands held still between them
    seed = 7;
    for (let i = 0; i < Math.min(sentences, clips.length); i++) {
      const trio = [0, 1, 2].map(() => clips[Math.floor(rnd() * clips.length)]);
      const { words, all } = await runStream(buildStream(trio, fps, "still"), fps, cfg);
      const want = trio.map((c) => c.sign);
      (report.rawSent ??= []).push({ fps, want, segs: all.map((a) => [a.word, a.conf]) });
      r.sent.n++; r.sent.words += 3;
      if (JSON.stringify(words) === JSON.stringify(want)) r.sent.exact++;
      r.sent.wordsRight += want.filter((x, k) => words.includes(x)).length;
    }
    const N = clips.length, pc = (x) => +((100 * x) / N).toFixed(1);
    report.byFps[fps] = {
      clipAlone: pc(r.whole), clipAloneWindows: pc(r.wholeWin), framesAboveLine: pc(r.raisedFrac),
      handsDown: { exact: pc(r.down.exact), found: pc(r.down.found), missed: pc(r.down.missed), extraWordsPerSign: +(r.down.extra / N).toFixed(2) },
      handsStill: { exact: pc(r.still.exact), found: pc(r.still.found), missed: pc(r.still.missed), extraWordsPerSign: +(r.still.extra / N).toFixed(2) },
      threeSigns: { allRight: +((100 * r.sent.exact) / r.sent.n).toFixed(1), wordsFound: +((100 * r.sent.wordsRight) / r.sent.words).toFixed(1) },
    };
    report.failures[fps] = fails;
    say(`fps ${fps}: ${JSON.stringify(report.byFps[fps])}`);
  }
  return report;
}

/** "My signs" test, through the same live cutter. For one test person: take K signs that have 2+ clips, teach
 *  Scribe with ONE clip of each, then play the other clips (known) and clips of signs that are not on the list
 *  (unknown). Compares all 250 signs / word list only / list + teaching on exactly the same pieces. */
export async function runMine(pack, { person, K = 10, draws = 6, fps = 10, cfg = BASE, unknown = 40 } = {}) {
  tfReady ??= setup(); await tfReady;
  const node = fingerprintNode(await (await fetch(chrome.runtime.getURL("model/model.json"))).json());
  if (!node) throw new Error("fingerprint layer not found");
  seed = person;
  const pick = (a, n) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b.slice(0, n); };
  const clips = pack.clips.filter((c) => c.person === person), pieces = new Map();
  for (const c of clips) { const cut = []; await runStream(buildStream([c], fps, "down"), fps, { ...cfg, onPiece: (s) => cut.push(s) }); pieces.set(c, cut); }
  const bySign = {}; for (const c of clips) (bySign[c.sign] ??= []).push(c);
  const ok = Object.keys(bySign).filter((s) => bySign[s].length > 1);
  const out = {}; const zero = () => ({ known: 0, right: 0, wrong: 0, nothing: 0, unknown: 0, letIn: 0 });
  for (const m of ["off", "list", "taught"]) out[m] = zero();
  for (let d = 0; d < draws; d++) {
    const list = pick(ok, K), taught = {}, tests = [];
    for (const s of list) { // the taught clip goes in whole (a missed cut would only repeat the question)
      const [ex, ...rest] = pick(bySign[s], 9);
      taught[s] = [[...(await classify89(tf, model, resample(ex.frames, fps), { windows: false, node })).emb]];
      tests.push(...rest.map((c) => [c, s]));
    }
    tests.push(...pick(clips.filter((c) => !list.includes(c.sign)), unknown).map((c) => [c, null]));
    const modes = { off: null, list: buildMine(list, {}, nameToIdx), taught: buildMine(list, taught, nameToIdx) };
    for (const [c, want] of tests) for (const [m, mine] of Object.entries(modes)) {
      const shown = [];
      for (const s of pieces.get(c)) { const r = await classify89(tf, model, s.frames, { mine, node }); if (r.conf >= cfg.threshold) shown.push(labels[r.best]); }
      const o = out[m];
      if (want) { o.known++; if (shown.includes(want)) o.right++; if (shown.some((x) => x !== want)) o.wrong++; if (!shown.length) o.nothing++; }
      else { o.unknown++; if (m === "off" ? shown.some((x) => list.includes(x)) : shown.length) o.letIn++; }
    }
  }
  const notCut = clips.filter((c) => !pieces.get(c).length).length;
  return { person, K, fps, signsAvailable: ok.length, clips: clips.length, notCut, ...out };
}

document.getElementById("run").onclick = async () => {
  const f = document.getElementById("file").files[0];
  if (!f) return say("Choose the file first.");
  out.textContent = "Loading…\n";
  const pack = await loadPack(f);
  say(`${pack.clips.length} clips loaded. Running (a few minutes)…`);
  const rep = await runAll(pack);
  window.__replayReport = rep;
  say("\nDone.");
};
window.__replay = { loadPack, runAll, runMine, BASE, BEFORE, buildStream, runStream };
