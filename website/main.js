// Scribe landing page motion. Everything is readable without this file.
(function () {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Navigation gets a glass background once the page scrolls.
  const nav = document.getElementById("nav");
  const lightSections = document.querySelectorAll(".sentences, .privacy, .faq");
  const onScroll = () => {
    nav.classList.toggle("is-scrolled", window.scrollY > 20);
    const y = nav.offsetHeight / 2;
    const onLight = [...lightSections].some((sec) => { const r = sec.getBoundingClientRect(); return r.top <= y && r.bottom >= y; });
    nav.classList.toggle("on-light", onLight);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // Reveal blocks as they enter, with a small stagger between siblings.
  const reveals = document.querySelectorAll("section:not(.hero) .reveal");
  const groups = new Map();
  reveals.forEach((el) => {
    const parent = el.parentElement;
    const i = groups.get(parent) || 0;
    el.style.setProperty("--stagger", (i * 0.08).toFixed(2) + "s");
    groups.set(parent, i + 1);
  });
  const revealer = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add("is-in");
      if (e.target.matches(".hero-num")) countUp(e.target.querySelector("[data-count]"));
      revealer.unobserve(e.target);
    });
  }, { rootMargin: "0px 0px -12% 0px" });
  reveals.forEach((el) => revealer.observe(el));

  // The big number counts up once.
  function countUp(el) {
    if (!el || reduce) return;
    const end = parseFloat(el.dataset.count);
    const t0 = performance.now(), dur = 1600;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 4);
      el.textContent = (end * eased).toFixed(1);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Statement: words light up as you read down the page.
  const big = document.getElementById("big-words");
  if (big && !reduce) {
    const words = big.textContent.trim().split(/\s+/);
    big.innerHTML = words.map((w) => `<span class="w">${w}</span>`).join(" ");
    const spans = big.querySelectorAll(".w");
    const light = () => {
      const r = big.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh * 0.85 - r.top) / (r.height + vh * 0.35)));
      const n = Math.round(p * spans.length);
      spans.forEach((s, i) => s.classList.toggle("is-lit", i < n));
    };
    light();
    window.addEventListener("scroll", light, { passive: true });
    window.addEventListener("resize", light);
  }

  // How it works: the step in the middle of the screen drives the picture.
  const stage = document.getElementById("stage");
  const label = document.getElementById("stage-label");
  const steps = document.querySelectorAll(".how-steps li");
  const stepper = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      steps.forEach((s) => s.classList.toggle("is-on", s === e.target));
      stage.dataset.step = e.target.dataset.step;
      label.textContent = e.target.dataset.label;
    });
  }, { rootMargin: "-45% 0px -45% 0px" });
  steps.forEach((s) => stepper.observe(s));

  // Point-cloud signers (signer.js)
  if (window.Signer) {
    const hero = document.getElementById("signer-hero");
    if (hero) Signer(hero);
    const st = document.getElementById("signer-stage");
    if (st) Signer(st, { mode: () => (stage.dataset.step === "1" ? "scan" : "full") });
  }

  // Hero caption: words appear one by one, then the finished sentence.
  const cap = document.getElementById("caption-text");
  if (cap && !reduce) {
    const scenes = [
      { words: ["HELLO", "THANKYOU"], sentence: "Hello, thank you!" },
      { words: ["MOM", "GO", "STORE"], sentence: "Mom is going to the store." },
      { words: ["YESTERDAY", "DAD", "DRINK", "MILK"], sentence: "Yesterday, Dad drank milk." },
    ];
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const showWords = (list) => {
      cap.innerHTML = "";
      const w = document.createElement("span");
      w.className = "words";
      list.forEach((word, i) => {
        const s = document.createElement("span");
        if (i === list.length - 1) s.className = "fresh";
        s.textContent = word;
        if (i) w.append(" ");
        w.append(s);
      });
      const c = document.createElement("span");
      c.className = "cursor";
      cap.append(w, c);
    };
    (async () => {
      await wait(2600);
      for (;;) {
        for (const s of scenes) {
          for (let i = 1; i <= s.words.length; i++) { showWords(s.words.slice(0, i)); await wait(850); }
          await wait(1300);
          cap.innerHTML = `<span class="fresh">${s.sentence}</span>`;
          await wait(3400);
        }
      }
    })();
  }
})();
