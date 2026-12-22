// Hidden helper page (opened by background.js): makes a sentence with Chrome's built-in AI
// for the Meet box, in case Meet doesn't let the box use the AI itself.
import { makeSentence } from "../common/sentence.js";

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.to !== "ai") return;
  makeSentence(m.glosses, "ai").then(reply, (e) => reply({ error: String(e?.message || e) }));
  return true;
});
