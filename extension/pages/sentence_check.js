import { aiStatus, aiStart, makeSentence, ruleSentence } from "../common/sentence.js";

const $ = (id) => document.getElementById(id);
// all of these words are in Scribe's 250 signs
const TESTS = ["hello thankyou", "mom go store", "dog hungry", "dad sleep bed", "where mom",
               "grandma like pizza", "yesterday dad drink milk", "why sad"];
const results = [];

const MEANING = {
  available: "READY. Sentences will be made by the on-device AI.",
  downloadable: "Your laptop can run it, but the AI model is not downloaded yet. Click button 1.",
  downloading: "Downloading the AI model… keep Chrome open. Click button 1 to see progress.",
  unavailable: "Your laptop or Chrome can't run the on-device AI (it needs a strong laptop: 16 GB RAM or a 4 GB+ graphics card, and ~22 GB free disk). Scribe will use simple rules. That is OK.",
  missing: "This Chrome has no built-in AI (needs Chrome 138 or newer on Windows, Mac or Linux). Scribe will use simple rules. That is OK.",
};

async function refresh(extra = "") {
  const s = await aiStatus();
  $("status").textContent = `Chrome version: ${navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? "?"}\nOn-device AI: ${s}\n${MEANING[s] ?? ""}${extra ? "\n" + extra : ""}`;
  return s;
}

$("start").onclick = async () => {
  try {
    await aiStart((p) => refresh(`Download: ${Math.round(p * 100)}%`));
    await refresh("AI session ready.");
  } catch (e) { await refresh("Could not start: " + e.message); }
};

async function runOne(text) {
  const glosses = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const ai = await makeSentence(glosses, "ai");
  const row = { glosses: glosses.join(" "), rules: ruleSentence(glosses), ai: ai.by === "rules" ? "(not available)" : ai.text, aiMs: Math.round(ai.ms), by: ai.by };
  results.push(row);
  $("rows").insertAdjacentHTML("beforeend",
    `<tr><td>${row.glosses}</td><td>${row.rules}</td><td>${row.ai}</td><td>${row.by === "rules" ? "-" : row.aiMs + " ms"}</td></tr>`);
}
$("run").onclick = async () => { for (const t of TESTS) await runOne(t); };
$("one").onclick = () => runOne($("mine").value);
$("save").onclick = () => {
  const blob = new Blob([JSON.stringify({ chrome: navigator.userAgent, at: new Date().toISOString(), results }, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `scribe_sentence_check_${Date.now()}.json` });
  a.click();
};
refresh();
