// Week 7: guided tests inside the Scribe panel. They measure Scribe in a real Meet call:
//  1. Sign test     - each sign is asked for several times; is the word right, and how fast?
//  2. Idle test     - 2 minutes of normal talking without signing; how many wrong captions appear?
//  3. Sentence test - a few short sentences; is the sentence right, and how long until caption and voice?
// ("all250" in the results = judged against every sign the model knows; the name is from the first 250-sign model.)
// Results are kept in chrome.storage ("testResults") and can be downloaded as one JSON file.

import { glossToWords, wordText } from "../common/sentence.js";

export const TEST_SIGNS = ["hello", "thankyou", "please", "water", "drink", "tomorrow", "sleep", "think", "mom", "dad"];
export const ROUNDS = 5;
export const TEST_SENTENCES = [["hello", "mom"], ["please", "drink", "water"], ["thankyou", "dad"], ["mom", "sleep"], ["dad", "think"]];
/** Used instead when the Meeting words are chosen. */
export const MEETING_SENTENCES = [["nice", "meet", "you"], ["please", "help", "me"], ["good", "idea"], ["hello", "team"], ["thankyou", "team"]];
const IDLE_MS = 120000;
const SIGN_WAIT_MS = 8000;      // no sign seen within this time = "missed"
const SENTENCE_WAIT_MS = 45000; // give up on a sentence after this

const now = () => performance.now();
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);
const p90 = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * 0.9))] : null);
const pct = (x, n) => (n ? +((100 * x) / n).toFixed(1) : null);
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

/** Right / wrong word shown for each way of judging, on the same tries (a missed sign counts as neither).
 *  A way is left out unless every noticed try has it. */
export function compareWays(s) {
  const seen = s.filter((r) => r.got), out = {};
  for (const k of ["all250", "list"]) {
    if (!seen.length || !seen.every((r) => r.ways?.[k])) continue;
    const shown = seen.filter((r) => r.ways[k].conf >= r.threshold);
    out[k] = { rightPct: pct(shown.filter((r) => r.ways[k].word === r.want).length, s.length), wrongPct: pct(shown.filter((r) => r.ways[k].word !== r.want).length, s.length) };
  }
  return out;
}

/** engine = { clearWords(), setCaption(text), info() -> {fps, mpMs, threshold, voiceOn, sentenceMode, version} } */
export class Tester {
  constructor(engine) {
    this.e = engine;
    this.mode = null; // "signs" | "idle" | "sentences" | null
    this.results = { signs: [], idle: null, sentences: [] };
    chrome.storage.local.get({ testResults: null }, ({ testResults }) => { if (testResults) this.results = { ...this.results, ...testResults }; this.render(); });
    this.$ = (id) => document.getElementById(id);
    this.$("testBtn").onclick = () => this.open();
    this.$("tClose").onclick = () => this.close();
    this.$("tSigns").onclick = () => this.startSigns();
    this.$("tIdle").onclick = () => this.startIdle();
    this.$("tSent").onclick = () => this.startSentences();
    this.$("tStop").onclick = () => this.stop("stopped");
    this.$("tSkip").onclick = () => this.skip();
    this.$("tSave").onclick = () => this.download();
    this.$("tReset").onclick = () => { if (this.mode) return; this.results = { signs: [], idle: null, sentences: [] }; this.save(); this.render(); };
  }

  /** words / sentences / captions are switched off during the sign and idle tests */
  get blocksWords() { return this.mode === "signs" || this.mode === "idle"; }

  open() { document.body.classList.add("testing"); this.render(); }
  close() { if (this.mode) this.stop("stopped"); document.body.classList.remove("testing"); }
  save() { chrome.storage.local.set({ testResults: this.results }); }
  say(big, small = "") { this.$("tBig").textContent = big; this.$("tSmall").textContent = small; }
  info() { return this.e.info(); }

  // ---------------------------------------------------------------- 1. sign test
  startSigns() {
    this.mode = "signs";
    this.queue = [];
    // the first 10 signs of your own list ("My signs"; the same 10 test signs until you change it)
    const saved = this.info().savedList, signs = (saved?.length ? saved : TEST_SIGNS).slice(0, 10);
    for (let r = 0; r < ROUNDS; r++) this.queue.push(...shuffle(signs));
    this.total = this.queue.length; this.done = 0;
    this.results.signs = [];
    this.e.clearWords(); this.e.setCaption("");
    this.render(); this.nextSign();
  }
  nextSign() {
    clearTimeout(this.timer);
    if (this.mode !== "signs") return;
    if (!this.queue.length) return this.finish();
    this.want = this.queue.shift();
    this.askedAt = null; this.readyAt = now();
    this.say(`Get ready: ${wordText(this.want).toUpperCase()}`, `${this.done + 1} of ${this.total}. Hands down first.`);
    this.timer = setTimeout(() => {
      this.askedAt = now();
      this.say(`Sign ${wordText(this.want).toUpperCase()} now`, `${this.done + 1} of ${this.total}. Then drop your hands or hold still.`);
      this.timer = setTimeout(() => this.recordSign(null), SIGN_WAIT_MS);
    }, 2000);
  }
  recordSign(g) {
    clearTimeout(this.timer);
    this.readyAt = null;
    const i = this.info();
    const r = { want: this.want, got: g?.word ?? null, conf: g?.conf ?? null, top3: g?.top3 ?? [], used: g ? g.used ?? g.conf >= i.threshold : false,
      reason: g?.reason ?? "missed", frames: g?.frames ?? 0, part: g?.part ?? null, signMs: g?.signMs ?? null,
      mySigns: i.mySigns, threshold: i.threshold,
      // the same try judged both ways: all signs / word list only
      ways: g ? { all250: g.base, ...g.others } : null,
      delayMs: g?.delayMs ?? null, modelMs: g?.modelMs ?? null, fps: i.fps, mpMs: i.mpMs, at: new Date().toISOString() };
    this.results.signs.push(r); this.done++; this.save();
    const ok = r.got === r.want && r.used;
    this.say(ok ? `✓ ${wordText(r.want)}` : r.got ? `✗ saw ${wordText(r.got)}` : "✗ nothing seen", r.got ? `${Math.round(r.conf * 100)}% sure` : "Try a bit slower next time");
    this.timer = setTimeout(() => this.nextSign(), 1500);
  }

  // ---------------------------------------------------------------- 2. idle test
  startIdle() {
    this.mode = "idle";
    this.idleStart = now();
    this.results.idle = { ms: 0, pieces: [], fpsStart: this.info().fps };
    this.e.clearWords(); this.e.setCaption("");
    this.render();
    const tick = () => {
      if (this.mode !== "idle") return;
      const left = Math.max(0, IDLE_MS - (now() - this.idleStart));
      this.results.idle.ms = Math.round(now() - this.idleStart);
      const n = this.results.idle.pieces.filter((p) => p.used).length;
      this.say(`Talk, don't sign: ${Math.ceil(left / 1000)} s`, `Move like in a normal call (talk, nod, touch your face). Wrong words so far: ${n}`);
      if (left <= 0) return this.finish();
      this.timer = setTimeout(tick, 250);
    };
    tick();
  }

  // ---------------------------------------------------------------- 3. sentence test
  startSentences() {
    this.mode = "sentences";
    const list = this.info().myList;
    this.sq = [...TEST_SENTENCES, ...MEETING_SENTENCES].filter((s) => !list || s.every((w) => list.includes(w))).slice(0, 5);
    if (!this.sq.length) { this.mode = null; this.$("tSummary").textContent = `Add these signs to My list first: ${[...new Set(TEST_SENTENCES.flat())].join(", ")}`; return; }
    this.nSent = this.sq.length; this.results.sentences = [];
    this.render(); this.nextSentence();
  }
  nextSentence() {
    clearTimeout(this.timer);
    if (this.mode !== "sentences") return;
    if (!this.sq.length) return this.finish();
    const want = this.sq.shift();
    this.e.clearWords(); this.e.setCaption("");
    this.cur = { want, words: [], sentence: null, by: null, ai: null, lastWordAt: null, sentenceAt: null, aiMs: null, voiceMadeAt: null, voicePlayedAt: null, voiceReport: null, startedAt: now() };
    this.say(glossToWords(want).join("  ").toUpperCase(), `Sentence ${this.nSent - this.sq.length} of ${this.nSent}. Sign the words one by one, drop your hands after each, then wait.`);
    this.timer = setTimeout(() => this.recordSentence(), SENTENCE_WAIT_MS);
  }
  recordSentence() {
    clearTimeout(this.timer); clearTimeout(this.voiceTimer);
    const c = this.cur, i = this.info();
    if (!c) return;
    this.cur = null;
    const ms = (a, b) => (a != null && b != null ? Math.round(b - a) : null);
    this.results.sentences.push({ want: c.want, words: c.words, sentence: c.sentence, by: c.by, ai: c.ai,
      wordsRight: c.want.filter((w) => c.words.includes(w)).length, allWords: c.words.join(" ") === c.want.join(" "),
      aiMs: c.aiMs, captionAfterLastWordMs: ms(c.lastWordAt, c.sentenceAt), voiceMakeMs: ms(c.sentenceAt, c.voiceMadeAt),
      voiceAfterSentenceMs: ms(c.sentenceAt, c.voicePlayedAt), voiceReport: c.voiceReport, voiceOn: i.voiceOn, sentenceMode: i.sentenceMode,
      fps: i.fps, at: new Date().toISOString() });
    this.save();
    this.say(c.sentence ? `“${c.sentence}”` : "No sentence came", c.sentence ? `from: ${glossToWords(c.words).join(" ")}` : `words seen: ${glossToWords(c.words).join(" ") || "none"}`);
    this.timer = setTimeout(() => this.nextSentence(), 2500);
  }

  // ---------------------------------------------------------------- hooks from the engine
  /** g = {word, conf, top3, reason, frames, part, signMs, delayMs, modelMs, startT, doneT} */
  onGuess(g) {
    // a sign that started after this word was shown counts (also if you started during "Get ready")
    if (this.mode === "signs" && this.readyAt != null && g.startT >= this.readyAt + 300) this.recordSign(g);
    if (this.mode === "idle") this.results.idle.pieces.push({ word: g.word, conf: g.conf, used: g.used ?? g.conf >= this.info().threshold, reason: g.reason, base: g.base, mySigns: this.info().mySigns, at: Math.round(now() - this.idleStart) });
  }
  /** a word was added to the sentence (sentence test only) */
  onWord(word, t) { if (this.mode === "sentences" && this.cur) { this.cur.words.push(word); this.cur.lastWordAt = t; } }
  onSentence(text, by, ai, aiMs, t) {
    const c = this.cur;
    if (this.mode !== "sentences" || !c || c.sentence) return;
    Object.assign(c, { sentence: text, by, ai, aiMs: Math.round(aiMs), sentenceAt: t });
    if (!this.info().voiceOn) return this.recordSentence();
    this.voiceTimer = setTimeout(() => this.recordSentence(), 20000); // wait for the voice
  }
  onVoiceMade(t) { if (this.cur?.sentence && !this.cur.voiceMadeAt) this.cur.voiceMadeAt = t; }
  onVoiceReport(text, t) {
    const c = this.cur;
    if (!c?.sentence || c.voicePlayedAt) return;
    c.voiceReport = text;
    if (/^played/.test(text)) c.voicePlayedAt = t;
    this.recordSentence();
  }

  skip() {
    if (this.mode === "signs") this.recordSign(null);
    else if (this.mode === "sentences") this.recordSentence();
  }
  stop(why) { clearTimeout(this.timer); clearTimeout(this.voiceTimer); if (this.mode === "sentences" && this.cur) this.recordSentence(); this.mode = null; this.say(why === "stopped" ? "Stopped" : "Done"); this.save(); this.render(); }
  finish() { this.stop("done"); }

  // ---------------------------------------------------------------- results
  summary() {
    const s = this.results.signs, out = { signs: null, idle: null, sentences: null };
    if (s.length) {
      const right = s.filter((r) => r.got === r.want && r.used).length;
      const per = {};
      for (const r of s) { const p = (per[r.want] ??= { tries: 0, right: 0, saw: {} }); p.tries++; if (r.got === r.want && r.used) p.right++; else p.saw[r.got ?? "-"] = (p.saw[r.got ?? "-"] || 0) + 1; }
      const delays = s.filter((r) => r.delayMs != null).map((r) => r.delayMs);
      out.signs = { tries: s.length, rightPct: pct(right, s.length),
        rightAnyConfPct: pct(s.filter((r) => r.got === r.want).length, s.length),
        mySigns: s.at(-1).mySigns ?? "off",
        ways: compareWays(s),
        top3Pct: pct(s.filter((r) => r.top3.some((t) => t.split(" ")[0] === r.want)).length, s.length),
        wrongCaptionPct: pct(s.filter((r) => r.got && r.got !== r.want && r.used).length, s.length),
        missedPct: pct(s.filter((r) => !r.got).length, s.length),
        noCaptionPct: pct(s.filter((r) => r.got && !r.used).length, s.length),
        delayMsMedian: median(delays), delayMsP90: p90(delays),
        modelMsMedian: median(s.filter((r) => r.modelMs != null).map((r) => r.modelMs)),
        fpsMedian: median(s.map((r) => r.fps)), mediapipeMsMedian: median(s.map((r) => r.mpMs)), perSign: per };
    }
    const id = this.results.idle;
    if (id && id.ms > 5000) {
      const min = id.ms / 60000, wrong = id.pieces.filter((p) => p.used).length;
      out.idle = { minutes: +min.toFixed(2), piecesCut: id.pieces.length, wrongWords: wrong, wrongWordsPerMinute: +(wrong / min).toFixed(2), words: id.pieces.filter((p) => p.used).map((p) => p.word) };
    }
    const se = this.results.sentences;
    if (se.length) {
      const got = (k) => se.map((x) => x[k]).filter((v) => v != null);
      out.sentences = { tries: se.length, allWordsRightPct: pct(se.filter((x) => x.allWords).length, se.length),
        wordsRightPct: pct(se.reduce((a, x) => a + x.wordsRight, 0), se.reduce((a, x) => a + x.want.length, 0)),
        sentenceMadePct: pct(se.filter((x) => x.sentence).length, se.length), byAiPct: pct(se.filter((x) => /AI/.test(x.by || "")).length, se.length),
        aiMsMedian: median(got("aiMs")), captionAfterLastWordMsMedian: median(got("captionAfterLastWordMs")),
        voiceMakeMsMedian: median(got("voiceMakeMs")), voiceAfterSentenceMsMedian: median(got("voiceAfterSentenceMs")),
        voicePlayedPct: pct(se.filter((x) => /^played/.test(x.voiceReport || "")).length, se.length) };
    }
    return out;
  }
  render() {
    const sm = this.summary(), busy = !!this.mode;
    this.$("tMenu").hidden = busy; this.$("tRun").hidden = !busy;
    const L = [];
    if (sm.signs) L.push(`Sign test: ${sm.signs.rightPct}% right (${sm.signs.tries} tries), delay ${sm.signs.delayMsMedian ?? "-"} ms`);
    const W = sm.signs?.ways;
    if (W?.list) L.push(`Same tries: all signs ${W.all250.rightPct}%, my list ${W.list.rightPct}%`);
    if (sm.idle) L.push(`Idle test: ${sm.idle.wrongWords} wrong words in ${sm.idle.minutes} min`);
    if (sm.sentences) L.push(`Sentence test: ${sm.sentences.allWordsRightPct}% all words right, caption ${sm.sentences.captionAfterLastWordMsMedian ?? "-"} ms after last word`);
    this.$("tSummary").textContent = L.join("\n") || "No results yet.";
  }
  download() {
    const i = this.info();
    const data = { what: "Scribe week 7 test results", at: new Date().toISOString(), version: i.version,
      settings: { threshold: i.threshold, sentenceMode: i.sentenceMode, voiceOn: i.voiceOn, mySigns: i.mySigns, myList: i.myList, flowing: i.flowing, delegate: i.delegate, camera: i.camera },
      summary: this.summary(), ...this.results };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `scribe_week7_results_${Date.now()}.json` }).click();
  }
}
