// Plays the hero caption the way Scribe shows it in Meet:
// sign words appear one by one, then the finished sentence replaces them.
(function () {
  const el = document.getElementById("caption-text");
  if (!el) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; // keep the final sentence

  const scenes = [
    { words: ["HELLO", "THANKYOU"], sentence: "Hello, thank you!" },
    { words: ["MOM", "GO", "STORE"], sentence: "Mom is going to the store." },
    { words: ["YESTERDAY", "DAD", "DRINK", "MILK"], sentence: "Yesterday, Dad drank milk." },
  ];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function showWords(list) {
    el.innerHTML = "";
    const w = document.createElement("span");
    w.className = "words";
    w.textContent = list.join(" ");
    const c = document.createElement("span");
    c.className = "cursor";
    el.append(w, c);
  }

  async function run() {
    for (;;) {
      for (const s of scenes) {
        for (let i = 1; i <= s.words.length; i++) {
          showWords(s.words.slice(0, i));
          await wait(900);
        }
        await wait(1400);          // the two-second pause that ends a sentence
        el.textContent = s.sentence;
        await wait(3200);
      }
    }
  }
  run();
})();
