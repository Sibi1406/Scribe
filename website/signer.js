// Draws a signer the way Scribe sees one: MediaPipe-style points for the face,
// lips, shoulders and one signing hand, animated on a <canvas>.
// Usage: Signer(canvas, { mode: () => "full" | "scan" })
(function () {
  const TAU = Math.PI * 2;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Hand: 21 points relative to the wrist, palm facing the camera, fingers up.
  // Order follows MediaPipe: wrist, thumb 1-4, index 5-8, middle 9-12, ring 13-16, pinky 17-20.
  const HAND = [
    [0, 0],
    [-12, -7], [-20, -17], [-25, -25], [-29, -33],
    [-10, -29], [-13, -42], [-14, -50], [-15, -57],
    [-1, -31], [-1, -45], [-1, -54], [-1, -62],
    [8, -29], [10, -42], [11, -50], [12, -56],
    [16, -25], [20, -35], [22, -41], [24, -47],
  ];
  const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
  const TIPS = [4, 8, 12, 16, 20];

  // Key poses of the hand: wrist x, y (in a 640 x 400 frame), turn (deg), size, spread (0 = fingers together).
  // HELLO: flat hand from the forehead moving out. THANK YOU: flat hand from the chin moving forward and down.
  const KEYS = [
    { t: 0.0, x: 392, y: 152, r: -18, s: 1.55, sp: 0.25 },
    { t: 0.9, x: 470, y: 168, r: 12, s: 1.6, sp: 0.35 },
    { t: 1.6, x: 470, y: 168, r: 12, s: 1.6, sp: 0.35 },
    { t: 2.5, x: 350, y: 262, r: -8, s: 1.5, sp: 0.1 },
    { t: 2.9, x: 350, y: 262, r: -8, s: 1.5, sp: 0.1 },
    { t: 3.8, x: 430, y: 300, r: 38, s: 1.6, sp: 0.15 },
    { t: 4.6, x: 430, y: 300, r: 38, s: 1.6, sp: 0.15 },
    { t: 5.6, x: 392, y: 152, r: -18, s: 1.55, sp: 0.25 },
  ];
  const LOOP = KEYS[KEYS.length - 1].t;
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

  function poseAt(time) {
    const t = time % LOOP;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1].t <= t) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const p = ease(Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t)));
    const L = (k) => a[k] + (b[k] - a[k]) * p;
    return { x: L("x"), y: L("y"), r: L("r"), s: L("s"), sp: L("sp") };
  }

  function handPoints(pose) {
    const c = Math.cos((pose.r * Math.PI) / 180), s = Math.sin((pose.r * Math.PI) / 180);
    return HAND.map(([x, y], i) => {
      // squeeze fingers towards the middle finger when spread is low
      const finger = i === 0 ? -1 : Math.floor((i - 1) / 4);
      if (finger >= 1) {
        const k = (i - 1) % 4; // 0 = knuckle ... 3 = tip
        x = x * (0.55 + 0.45 * pose.sp * (1 + k * 0.4));
      }
      x *= pose.s; y *= pose.s;
      return [pose.x + x * c - y * s, pose.y + x * s + y * c];
    });
  }

  // Face, lips and body points (static, they only breathe a little).
  const FACE = [];
  for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; FACE.push([320 + Math.sin(a) * 64, 168 - Math.cos(a) * 84 * (a > Math.PI / 2 && a < 1.5 * Math.PI ? 1.02 : 1)]); }
  const EYES = [];
  [[293, 150], [347, 150]].forEach(([cx, cy]) => { for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; EYES.push([cx + Math.cos(a) * 13, cy + Math.sin(a) * 5]); } });
  const BROWS = [];
  [[293, 134], [347, 134]].forEach(([cx, cy]) => { for (let i = 0; i < 5; i++) BROWS.push([cx - 16 + i * 8, cy - Math.sin((i / 4) * Math.PI) * 4]); });
  const NOSE = [[320, 152], [320, 166], [320, 180], [312, 190], [320, 193], [328, 190]];
  const LIPS_OUT = [], LIPS_IN = [];
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; LIPS_OUT.push([320 + Math.cos(a) * 24, 214 + Math.sin(a) * (a < Math.PI ? 9 : 7)]); }
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; LIPS_IN.push([320 + Math.cos(a) * 17, 214 + Math.sin(a) * 2.5]); }
  const SH_L = [218, 330], SH_R = [422, 330], EL_L = [176, 430], EL_R = [500, 372];

  window.Signer = function (canvas, opts = {}) {
    const ctx = canvas.getContext("2d");
    const mode = opts.mode || (() => "full");
    let w = 0, h = 0, dpr = 1, running = false, visible = true, t0 = performance.now();
    const trails = TIPS.map(() => []);

    function size() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width; h = r.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }

    function draw(now) {
      const time = (now - t0) / 1000;
      const m = mode();
      // fit the 640 x 400 scene, cover style
      const k = Math.max(w / 640, h / 400);
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w - 640 * k) / 2, dpr * (h - 400 * k) / 2);
      ctx.clearRect(-200, -200, 1040, 800);

      const bg = ctx.createRadialGradient(320, 150, 10, 320, 200, 420);
      bg.addColorStop(0, "#1A2348"); bg.addColorStop(1, "#070B1C");
      ctx.fillStyle = bg; ctx.fillRect(-200, -200, 1040, 800);

      const breathe = Math.sin(time * 1.4) * 1.2;
      const dimBody = m === "scan" ? 0.16 : 1;

      // body lines
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      const pose = poseAt(time);
      const hand = handPoints(pose);
      ctx.strokeStyle = `rgba(190, 200, 230, ${0.28 * dimBody})`; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(EL_L[0], EL_L[1]); ctx.lineTo(SH_L[0], SH_L[1] + breathe); ctx.lineTo(SH_R[0], SH_R[1] + breathe);
      ctx.lineTo(EL_R[0], EL_R[1]); ctx.lineTo(hand[0][0], hand[0][1]);
      ctx.stroke();

      // face mesh: faint web from the outline to the features
      ctx.strokeStyle = `rgba(160, 175, 215, ${0.07 * dimBody})`; ctx.lineWidth = 0.8;
      ctx.beginPath();
      FACE.forEach((p, i) => { const q = FACE[(i + 1) % FACE.length]; ctx.moveTo(p[0], p[1] + breathe * .4); ctx.lineTo(q[0], q[1] + breathe * .4); if (i % 3 === 0) { const f = NOSE[i % NOSE.length]; ctx.moveTo(p[0], p[1] + breathe * .4); ctx.lineTo(f[0], f[1] + breathe * .4); } });
      ctx.stroke();

      const dots = (list, r, a) => { ctx.fillStyle = `rgba(225, 232, 250, ${a * dimBody})`; ctx.beginPath(); list.forEach(([x, y]) => { ctx.moveTo(x + r, y + breathe * .4); ctx.arc(x, y + breathe * .4, r, 0, TAU); }); ctx.fill(); };
      dots(FACE, 1.4, 0.55); dots(EYES, 1.1, 0.5); dots(BROWS, 1.1, 0.45); dots(NOSE, 1.2, 0.45);
      dots([SH_L, SH_R].map(([x, y]) => [x, y + breathe]), 3, 0.8);
      dots([EL_R], 2.6, 0.7);

      // lips in teal (Scribe reads 40 lip points)
      ctx.fillStyle = `rgba(60, 207, 192, ${0.85 * dimBody})`;
      ctx.beginPath(); [...LIPS_OUT, ...LIPS_IN].forEach(([x, y]) => { ctx.moveTo(x + 1.3, y + breathe * .4); ctx.arc(x, y + breathe * .4, 1.3, 0, TAU); }); ctx.fill();

      // fingertip trails
      if (m === "full" && !reduce) {
        TIPS.forEach((ti, j) => {
          const tr = trails[j]; tr.push(hand[ti]); if (tr.length > 16) tr.shift();
          for (let n = 1; n < tr.length; n++) {
            ctx.strokeStyle = `rgba(60, 207, 192, ${(n / tr.length) * 0.35})`; ctx.lineWidth = 1.6 * (n / tr.length);
            ctx.beginPath(); ctx.moveTo(tr[n - 1][0], tr[n - 1][1]); ctx.lineTo(tr[n][0], tr[n][1]); ctx.stroke();
          }
        });
      }

      // hand skeleton with glow
      const ha = m === "scan" ? 0.2 : 1;
      ctx.save();
      ctx.shadowColor = `rgba(60, 207, 192, ${0.9 * ha})`; ctx.shadowBlur = 14;
      const g = ctx.createLinearGradient(hand[0][0], hand[0][1], hand[12][0], hand[12][1]);
      g.addColorStop(0, `rgba(43, 179, 166, ${ha})`); g.addColorStop(1, `rgba(168, 255, 244, ${ha})`);
      ctx.strokeStyle = g; ctx.lineWidth = 2.4;
      ctx.beginPath(); BONES.forEach(([a, b]) => { ctx.moveTo(hand[a][0], hand[a][1]); ctx.lineTo(hand[b][0], hand[b][1]); }); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = `rgba(255, 255, 255, ${ha})`;
      ctx.beginPath(); hand.forEach(([x, y], i) => { const r = TIPS.includes(i) ? 3.4 : i === 0 ? 3.6 : 2.1; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }); ctx.fill();

      // camera scan line while points are being found
      if (m === "scan") {
        const y = ((time * 120) % 520) - 60;
        const sg = ctx.createLinearGradient(0, y - 40, 0, y);
        sg.addColorStop(0, "rgba(60, 207, 192, 0)"); sg.addColorStop(1, "rgba(60, 207, 192, .22)");
        ctx.fillStyle = sg; ctx.fillRect(0, y - 40, 640, 40);
        ctx.fillStyle = "rgba(168, 255, 244, .6)"; ctx.fillRect(0, y, 640, 1);
      }
    }

    function loop(now) {
      if (!running) return;
      draw(now);
      requestAnimationFrame(loop);
    }
    function start() { if (running || reduce || !visible) return; running = true; requestAnimationFrame(loop); }
    function stop() { running = false; }

    size();
    draw(performance.now() + 1500);
    new ResizeObserver(() => { size(); draw(performance.now()); }).observe(canvas);
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); }).observe(canvas);
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
    return { redraw: () => draw(performance.now()) };
  };
})();
