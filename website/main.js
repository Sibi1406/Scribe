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

  // How to use: the step in the middle of the screen drives the browser window.
  const stage = document.getElementById("stage");
  const url = document.getElementById("win-url");
  const list = document.getElementById("how-steps");
  const steps = list ? list.querySelectorAll("li") : [];
  const dots = document.querySelectorAll(".dots i");
  const setStep = (li) => {
    if (stage.dataset.step === li.dataset.step) return;
    steps.forEach((s) => s.classList.toggle("is-on", s === li));
    stage.dataset.step = li.dataset.step;
    dots.forEach((d, i) => d.classList.toggle("on", i === li.dataset.step - 1));
    if (url.textContent !== li.dataset.url) { url.textContent = li.dataset.url; url.classList.remove("swap"); void url.offsetWidth; url.classList.add("swap"); }
  };
  if (dots[0]) dots[0].classList.add("on");
  const stepper = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) setStep(e.target); });
  }, { rootMargin: matchMedia("(max-width: 1000px)").matches ? "-68% 0px -24% 0px" : "-45% 0px -45% 0px" });
  steps.forEach((s) => stepper.observe(s));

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
      await wait(1200);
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

  // ---------- effects ----------
  const fine = window.matchMedia("(pointer: fine)").matches;
  const root = document.documentElement;

  // Headings: split into words that rise one after another.
  document.querySelectorAll(".split").forEach((h) => {
    const words = h.textContent.trim().split(/\s+/);
    h.setAttribute("aria-label", h.textContent.trim());
    h.innerHTML = words.map((w, i) => `<span class="wd" aria-hidden="true"><span style="--i:${i}">${w}</span></span>`).join(" ");
    if (reduce) { h.classList.add("is-in"); return; }
    revealer.observe(h);
  });

  // Marquee: copy each row once so it loops without a gap.
  document.querySelectorAll(".mq").forEach((row) => {
    const t = row.querySelector(".mq-track");
    row.append(t.cloneNode(true));
  });

  // Scroll progress, the steps rail and the closing icon, in one frame loop.
  const bar = document.querySelector(".progress");
  const fill = document.querySelector(".rail-fill");
  const rail = document.querySelector(".rail");
  const closeIcon = document.querySelector(".close-icon");
  let ticking = false;
  const frame = () => {
    ticking = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.setProperty("--p", (scrollY / Math.max(1, max)).toFixed(4));
    if (list && fill) {
      const ns = list.querySelectorAll(".n");
      const a = ns[0].getBoundingClientRect(), b = ns[ns.length - 1].getBoundingClientRect(), l = list.getBoundingClientRect();
      const top = a.top + a.height / 2 - l.top, len = b.top + b.height / 2 - a.top - a.height / 2;
      rail.style.top = top + "px"; rail.style.height = len + "px";
      const p = Math.min(1, Math.max(0, (innerHeight * .5 - (a.top + a.height / 2)) / Math.max(1, len)));
      fill.style.setProperty("--p", p.toFixed(3));
    }
    if (closeIcon && !reduce) {
      const r = closeIcon.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, 1 - (r.top - innerHeight * .2) / (innerHeight * .8)));
      closeIcon.style.setProperty("--cr", ((1 - p) * -200).toFixed(1));
      closeIcon.style.setProperty("--cs", (.6 + .4 * p).toFixed(3));
    }
  };
  const onFrame = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  frame();
  addEventListener("scroll", onFrame, { passive: true });
  addEventListener("resize", onFrame);

  // Sentence pairs: letters scramble, then settle into the English sentence.
  const pool = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const scrambleObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      scrambleObs.unobserve(e.target);
      const el = e.target, text = el.textContent;
      el.setAttribute("aria-label", text);
      el.innerHTML = [...text].map((c) => `<span class="ch" aria-hidden="true">${c}</span>`).join("");
      const chars = el.querySelectorAll(".ch");
      const t0 = performance.now(), per = 28, run = 380;
      const step = (t) => {
        let done = true;
        chars.forEach((ch, i) => {
          const real = text[i];
          const settle = t0 + 150 + i * per + run;
          if (t >= settle || real === " ") { ch.textContent = real; ch.classList.remove("is-scr"); }
          else { done = false; if (t > t0 + i * per) { ch.textContent = pool[(Math.random() * 26) | 0]; ch.classList.add("is-scr"); } }
        });
        if (!done) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }, { rootMargin: "0px 0px -15% 0px" });
  if (!reduce) document.querySelectorAll(".pairs .english").forEach((el) => scrambleObs.observe(el));

  if (fine && !reduce) {
    // Hero: the call and the light follow the pointer a little.
    const hero = document.querySelector(".hero");
    hero.addEventListener("pointermove", (e) => {
      const r = hero.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5;
      hero.style.setProperty("--px", px.toFixed(3));
      hero.style.setProperty("--py", py.toFixed(3));
      hero.style.setProperty("--rx", (py * -8).toFixed(2) + "deg");
      hero.style.setProperty("--ry", (px * 10).toFixed(2) + "deg");
    });
    hero.addEventListener("pointerleave", () => ["--px", "--py", "--rx", "--ry"].forEach((k) => hero.style.removeProperty(k)));

    // The browser window in "How to use" tilts too.
    const how = document.querySelector(".how-sticky");
    if (how) {
      how.addEventListener("pointermove", (e) => {
        const r = how.getBoundingClientRect();
        stage.style.setProperty("--rx", (((e.clientY - r.top) / r.height - .5) * -6).toFixed(2) + "deg");
        stage.style.setProperty("--ry", (((e.clientX - r.left) / r.width - .5) * 8).toFixed(2) + "deg");
      });
      how.addEventListener("pointerleave", () => { stage.style.removeProperty("--rx"); stage.style.removeProperty("--ry"); });
    }

    // Magnetic buttons.
    document.querySelectorAll(".btn").forEach((b) => {
      b.addEventListener("pointermove", (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty("--mx", ((e.clientX - r.left - r.width / 2) * .25).toFixed(1) + "px");
        b.style.setProperty("--my", ((e.clientY - r.top - r.height / 2) * .35).toFixed(1) + "px");
      });
      b.addEventListener("pointerleave", () => { b.style.removeProperty("--mx"); b.style.removeProperty("--my"); });
    });

    // Cards: a light that follows the pointer.
    document.querySelectorAll(".pairs li, .facts div, .qa details, .hero-num").forEach((c) => {
      c.classList.add("glow");
      c.addEventListener("pointermove", (e) => {
        const r = c.getBoundingClientRect();
        c.style.setProperty("--gx", (e.clientX - r.left) + "px");
        c.style.setProperty("--gy", (e.clientY - r.top) + "px");
      });
    });

    // Pointer dot that grows over links and buttons.
    const dot = document.querySelector(".cursor-dot");
    let dx = -100, dy = -100, tx = -100, ty = -100;
    addEventListener("pointermove", (e) => {
      tx = e.clientX; ty = e.clientY;
      root.classList.add("has-dot");
      dot.classList.toggle("is-big", !!e.target.closest("a, button, summary"));
    }, { passive: true });
    document.addEventListener("pointerleave", () => root.classList.remove("has-dot"));
    const follow = () => {
      dx += (tx - dx) * .22; dy += (ty - dy) * .22;
      dot.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      requestAnimationFrame(follow);
    };
    follow();
  }
})();
