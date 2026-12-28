// Signed words (glosses) -> one English sentence.
// 1st choice: Chrome's built-in on-device AI (Prompt API, Gemini Nano). Nothing leaves the laptop.
// Backup: simple rules (always available, instant).

// Dataset names that are not normal English words
const FIX = {
  thankyou: "thank you", hesheit: "he/she/it", frenchfries: "french fries", glasswindow: "window",
  callonphone: "call", fireman: "firefighter", TV: "TV", yourself: "yourself", owie: "ouch",
  minemy: "my", weus: "we", grandpa: "grandpa", grandma: "grandma", haveto: "have to", backyard: "backyard", icecream: "ice cream",
};
/** A sign's name as people should read it (caption, panel, AI): "minemy" -> "my". */
export const wordText = (gloss) => FIX[gloss] ?? gloss.replace(/_/g, " ");
const GREETINGS = new Set(["hello", "bye", "thank you", "please", "yes", "no"]);
const QUESTION = new Set(["who", "what", "where", "why", "when", "how", "which"]);

export function glossToWords(glosses) {
  return glosses.map(wordText);
}

/** Rule-based sentence: clean words, drop repeats, capital letter, sensible punctuation. */
export function ruleSentence(glosses) {
  const words = glossToWords(glosses).filter((w, i, a) => i === 0 || w !== a[i - 1]);
  if (!words.length) return "";
  const parts = [];
  let cur = [];
  for (const w of words) {
    if (GREETINGS.has(w)) { if (cur.length) parts.push(cur.join(" ")); parts.push(w); cur = []; }
    else cur.push(w);
  }
  if (cur.length) parts.push(cur.join(" "));
  const q = words.some((w) => QUESTION.has(w));
  let s = parts.join(", ");
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return s + (q ? "?" : GREETINGS.has(words[words.length - 1]) && words.length <= 2 ? "!" : ".");
}

const SYSTEM = `You turn American Sign Language glosses into one short, natural English sentence.
Glosses are signed words in ASL order, without small words like "is", "the", "a".
Rules: keep the meaning, add only small grammar words, do not invent new facts, use at most 15 words,
reply with the sentence only.`;
const EXAMPLES = [
  ["hello thank you", "Hello, thank you!"],
  ["mom go store", "Mom is going to the store."],
  ["we hungry", "We are hungry."],
  ["hello nice meet you", "Hello, nice to meet you!"],
  ["today we discuss new project", "Today we will discuss the new project."],
  ["sorry me late", "Sorry, I am late."],
  ["you agree my idea", "Do you agree with my idea?"],
  ["where dog", "Where is the dog?"],
  ["dad sleep bed", "Dad is sleeping in bed."],
  ["please help me", "Please help me."],
];

let session = null;

/** "available" | "downloadable" | "downloading" | "unavailable" | "missing" (no API in this Chrome) */
export async function aiStatus() {
  if (typeof LanguageModel === "undefined") return "missing";
  try {
    return await LanguageModel.availability({ expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] });
  } catch { return "unavailable"; }
}

/** Create the AI session. Call from a button click the first time (Chrome needs a click to download). */
let starting = null; // one start at a time (warm-up and the first sentence can ask together)
export function aiStart(onProgress) {
  if (session) return Promise.resolve(session);
  return (starting ??= aiCreate(onProgress).finally(() => { starting = null; }));
}
async function aiCreate(onProgress) {
  const initialPrompts = [{ role: "system", content: SYSTEM }];
  for (const [g, s] of EXAMPLES) initialPrompts.push({ role: "user", content: g }, { role: "assistant", content: s });
  session = await LanguageModel.create({
    initialPrompts, temperature: 0.2, topK: 3,
    expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }],
    monitor(m) { m.addEventListener("downloadprogress", (e) => onProgress?.(e.loaded)); },
  });
  return session;
}

/** Best sentence for these glosses. mode = "ai" | "rules".
 *  helper(glosses) = optional backup that asks the AI somewhere else (used when this page can't use it).
 *  signal = an AbortSignal: stops the AI when the sentence isn't needed any more (then the text is "").
 *  Returns {text, by, ms, ai} (ai = why the AI was or wasn't used, for the log). */
export async function makeSentence(glosses, mode = "ai", helper = null, signal = undefined) {
  const t0 = performance.now();
  let ai = "off";
  if (mode === "ai" && glosses.length < 2) ai = "not needed for one word"; // the AI made up a sentence around it ("meet" -> "Let's meet.")
  else if (mode === "ai") {
    try {
      ai = session ? "available" : await aiStatus();
      if (!session && ai === "available") await aiStart();
      if (session) {
        const s = await session.clone(); // fresh copy with the examples, so sentences don't leak into each other
        let text = (await s.prompt(glossToWords(glosses).join(" "), { signal })).trim().split("\n")[0].replace(/^["']|["']$/g, "");
        s.destroy?.();
        if (text && text.split(/\s+/).length <= 25) return { text, by: "on-device AI", ms: performance.now() - t0, ai };
      }
    } catch (e) { if (signal?.aborted) return { text: "", by: "stopped", ms: performance.now() - t0, ai: "stopped" }; ai = "error: " + (e?.message || e); console.warn("[Scribe] AI sentence failed", e); }
    if (helper) {
      try {
        const r = await helper(glosses);
        if (r?.text && r.by === "on-device AI") return { text: r.text, by: "on-device AI (helper page)", ms: performance.now() - t0, ai: `${ai} here, helper ${r.ai}` };
        ai = `${ai} here, helper ${r?.ai ?? r?.error ?? "no answer"}`;
      } catch (e) { ai = `${ai} here, helper failed: ${e?.message || e}`; }
    }
  }
  return { text: ruleSentence(glosses), by: "rules", ms: performance.now() - t0, ai };
}
