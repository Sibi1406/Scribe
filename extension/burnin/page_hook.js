// Runs INSIDE the meeting page (world: MAIN), before the site's own code: Google Meet, Microsoft Teams, Zoom and
// the other sites in manifest.json. It runs in every frame, because Zoom's meeting sits in a frame inside the page.
// It wraps navigator.mediaDevices.getUserMedia (comments say "Meet" for whichever site it is):
//  - burn-in on: Meet receives a copy of the camera video with the caption drawn on it,
//    so everyone in the call sees the caption.
//  - voice on (week 4): Meet receives a copy of the microphone with Scribe's spoken words mixed in,
//    so everyone in the call hears them. Mode "mix" = your mic + voice, "only" = voice only.
(() => {
  if (window.__scribeHooked) return;
  window.__scribeHooked = true;

  const state = { burnOn: false, caption: "", voiceOn: false, voiceMode: "mix", ready: false };
  const mixes = new Set(); // one entry per microphone track Meet opened through Scribe
  // Week 6: count the camera/mic tracks Meet is using. >0 = you are in a call (or its preview screen),
  // 0 = you left; bridge.js starts and stops the Scribe panel from this.
  const liveTracks = new Set();
  const callState = () => window.postMessage({ source: "scribe-page", type: "call", live: liveTracks.size }, "*");
  function trackLive(t) { liveTracks.add(t); callState(); }
  function trackDone(t) { if (liveTracks.delete(t)) callState(); }
  const log = (...a) => console.log("[Scribe]", ...a);

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "scribe-ext") return;
    if (e.data.type === "settings") {
      Object.assign(state, e.data.settings, { ready: true });
      log("settings", JSON.stringify(e.data.settings));
      for (const m of mixes) m.micGain.gain.value = state.voiceMode === "only" || !m.original.enabled ? 0 : 1;
    }
    if (e.data.type === "askCall") callState();
    if (e.data.type === "wantPicture") pictureWidth = e.data.width;
    if (e.data.type === "speak") speak(e.data.samples, e.data.rate, e.data.label, e.data.sentAt);
    if (e.data.type === "caption") state.caption = String(e.data.text ?? ""); // used by later weeks
  });
  window.postMessage({ source: "scribe-page", type: "hello" }, "*");

  // ---- drawing -------------------------------------------------------------
  // Splits the caption into at most 2 lines that fit the video width; shrinks the font if needed.
  function layoutCaption(ctx, text, w, h) {
    let size = Math.round(h * 0.06); // 0.6.13: a bit smaller (was 0.08)
    const maxW = w * 0.9;
    for (let tries = 0; tries < 6; tries++) {
      ctx.font = `bold ${size}px Arial, sans-serif`;
      const words = text.split(/\s+/).filter(Boolean);
      const lines = [];
      let line = "";
      for (const word of words) {
        const test = line ? line + " " + word : word;
        if (line && ctx.measureText(test).width > maxW) { lines.push(line); line = word; } else line = test;
      }
      if (line) lines.push(line);
      if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size };
      size = Math.round(size * 0.85);
      if (tries === 5) return { lines: lines.slice(-2), size }; // still too long: keep the newest words
    }
  }

  // The part of the camera picture that is still visible after the site has zoomed it (Meet's "Framing"), in camera
  // pixels. null = all of it. The self-view fix below measures it; the caption is written inside this part.
  let view = null;
  const camera = { w: 0, h: 0 }; // size of the pictures the caption is written on

  function drawCaption(ctx, fullW, fullH, solid = false) {
    const text = String(state.caption || "").trim();
    if (!state.burnOn || !text) return;
    const part = view && camera.w === fullW && camera.h === fullH ? view : { x: 0, y: 0, w: fullW, h: fullH };
    ctx.save();
    ctx.translate(part.x, part.y);
    drawCaptionIn(ctx, text, part.w, part.h, solid);
    ctx.restore();
  }
  function drawCaptionIn(ctx, text, w, h, solid) {
    const { lines, size } = layoutCaption(ctx, text, w, h);
    const pad = Math.round(size * 0.4), gap = Math.round(size * 0.25);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = tw + pad * 2, bh = lines.length * size + (lines.length - 1) * gap + pad * 2;
    const x = (w - bw) / 2, y = h - bh - Math.round(h * 0.08); // a bit higher, so cropped video tiles still show it
    ctx.fillStyle = solid ? "rgb(24,24,24)" : "rgba(0,0,0,0.65)"; // solid = self-view cover hides the mirrored text under it
    const edge = solid ? size * 0.12 : 0; // the cover is a hair bigger, so no rim of the mirrored box shows
    ctx.fillRect(x - edge, y - edge, bw + edge * 2, bh + edge * 2);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    lines.forEach((l, i) => ctx.fillText(l, w / 2, y + pad + i * (size + gap)));
    ctx.textAlign = "start";
  }

  // Some sites don't let the Scribe panel open the camera. Then it asks for pictures (offscreen/camera_source.js), and
  // gets the next one here, before the caption is drawn on it.
  let pictureWidth = 0;
  function sendPicture(canvas, w, h) {
    if (!pictureWidth) return;
    const width = Math.min(pictureWidth, w), small = new OffscreenCanvas(width, Math.round((h * width) / w));
    pictureWidth = 0;
    small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
    const picture = small.transferToImageBitmap();
    window.postMessage({ source: "scribe-page", type: "picture", picture }, "*", [picture]);
  }

  // Preferred way (Chrome): read frames with MediaStreamTrackProcessor, write with
  // MediaStreamTrackGenerator. Keeps running when the Meet tab is in the background.
  function burnInWithBreakout(track) {
    const processor = new MediaStreamTrackProcessor({ track });
    const generator = new MediaStreamTrackGenerator({ kind: "video" });
    let canvas = null, ctx = null;
    const transformer = new TransformStream({
      transform(frame, controller) {
        const w = frame.displayWidth, h = frame.displayHeight;
        if (!canvas || canvas.width !== w || canvas.height !== h) {
          canvas = new OffscreenCanvas(w, h);
          ctx = canvas.getContext("2d");
        }
        camera.w = w; camera.h = h;
        ctx.drawImage(frame, 0, 0, w, h);
        sendPicture(canvas, w, h);
        drawCaption(ctx, w, h);
        const out = new VideoFrame(canvas, { timestamp: frame.timestamp, duration: frame.duration ?? undefined });
        frame.close();
        controller.enqueue(out);
      },
    });
    processor.readable.pipeThrough(transformer).pipeTo(generator.writable).catch((e) => log("pipe ended", e?.message));
    return generator;
  }

  // Fallback: draw into a <canvas> and use canvas.captureStream().
  function burnInWithCanvas(track) {
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    video.play().catch(() => {});
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const s = track.getSettings();
    canvas.width = s.width || 1280; canvas.height = s.height || 720;
    const fps = s.frameRate || 30;
    const timer = setInterval(() => {
      if (track.readyState === "ended") return clearInterval(timer);
      if (video.videoWidth && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      }
      camera.w = canvas.width; camera.h = canvas.height;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (video.videoWidth) sendPicture(canvas, canvas.width, canvas.height);
      drawCaption(ctx, canvas.width, canvas.height);
    }, 1000 / fps);
    return canvas.captureStream(fps).getVideoTracks()[0];
  }

  function wrapTrack(original) {
    const useBreakout = "MediaStreamTrackProcessor" in window && "MediaStreamTrackGenerator" in window;
    const out = useBreakout ? burnInWithBreakout(original) : burnInWithCanvas(original);
    log("burn-in active using", useBreakout ? "MediaStreamTrackProcessor" : "canvas.captureStream");
    follow(out, original, { onCopy: (t) => selfTracks.add(t) });
    return out;
  }

  // Makes our track `out` behave like the real camera or mic track `original`.
  // Sites also make copies (clone) of it, for the self-view or a preview, and may stop one copy and keep using another.
  // So the real camera or mic is only switched off when the last copy is stopped.
  function follow(out, original, { onCopy, onEnd } = {}) {
    const copies = new Map(); // track -> its real stop()
    const finish = () => { for (const stop of copies.values()) stop(); copies.clear(); trackDone(out); onEnd?.(); };
    const dress = (t) => {
      copies.set(t, t.stop.bind(t));
      onCopy?.(t);
      t.stop = () => {
        const stop = copies.get(t);
        if (!stop) return;
        copies.delete(t); stop();
        if (!copies.size) { original.stop(); finish(); }
      };
      const clone = t.clone.bind(t);
      t.clone = () => { const c = clone(); if (copies.has(t)) dress(c); return c; };
      // The site asks the track about itself; answer with the real device's details.
      t.getSettings = () => original.getSettings();
      t.getCapabilities = () => (original.getCapabilities ? original.getCapabilities() : {});
      t.getConstraints = () => original.getConstraints();
      t.applyConstraints = (c) => original.applyConstraints(c);
      Object.defineProperty(t, "label", { get: () => original.label });
    };
    dress(out);
    original.addEventListener("ended", finish);
    trackLive(out);
  }

  // ---- self-view fix --------------------------------------------------------
  // Meet shows YOUR video mirrored (like a mirror), so the caption burned into it reads backwards for you.
  // Others get the normal video and read it fine. So on your screen only, Scribe lays the same caption
  // box, the right way round, exactly over the mirrored one. Nothing changes in what others see.
  const selfTracks = new Set();
  const covers = new Map(); // video element -> {wrap, canvas}
  const mirrored = (el) => { // flipped left-right by CSS on the element or any parent
    let flip = false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement || e.getRootNode?.().host) {
      const cs = getComputedStyle(e);
      const m = cs.transform && cs.transform !== "none" && cs.transform.match(/matrix(3d)?\(([^,]+)/);
      if (m && parseFloat(m[2]) < 0) flip = !flip;
      const sc = cs.scale && cs.scale !== "none" ? parseFloat(cs.scale) : 1; // CSS "scale: -1 1"
      if (sc < 0) flip = !flip;
    }
    return flip;
  };
  function contentRect(v) { // where the picture is drawn inside the element (object-fit cover / contain / fill)
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth || v.width, vh = v.videoHeight || v.height;
    const fit = getComputedStyle(v).objectFit;
    const k = fit === "cover" ? Math.max(r.width / vw, r.height / vh) : fit === "contain" || fit === "scale-down" ? Math.min(r.width / vw, r.height / vh) : null;
    if (!k) return { r, x: 0, y: 0, w: r.width, h: r.height, vw, vh };
    const w = vw * k, h = vh * k;
    return { r, x: (r.width - w) / 2, y: (r.height - h) / 2, w, h, vw, vh };
  }
  // ---- finding the zoom ----
  // Meet's "Framing" (on by default) zooms and shifts the picture AFTER Scribe has written the caption on it. Then the
  // mirrored caption isn't where the cover is (you see two captions), and it can be cut off for everybody.
  // So Scribe looks for its own caption in the self-view: white letters in a dark box, whose shape it knows.
  // Result: zoom z and shift x, y, so that picture point = z * camera point + shift (both scaled to LOOK_W wide).
  const LOOK_W = 480, GOOD = 75; // GOOD = the score (0..100) from which it is surely the caption
  function captionPoints() { // some points on the letters, and some in the box between them
    const W = LOOK_W, H = Math.round((LOOK_W * camera.h) / camera.w);
    const c = new OffscreenCanvas(W, H), ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "rgb(0,0,255)"; ctx.fillRect(0, 0, W, H); // blue = outside the box
    ctx.scale(W / camera.w, W / camera.w);
    drawCaption(ctx, camera.w, camera.h, true);
    const d = ctx.getImageData(0, 0, W, H).data, ink = [], box = [];
    for (let i = 0; i < W * H; i++) {
      const red = d[i * 4], blue = d[i * 4 + 2];
      if (red > 200) ink.push(i); else if (red < 40 && blue < 60) box.push(i);
    }
    const pick = (list, n) => { // spread over the whole caption, in a mixed order
      const out = [];
      for (let i = 0; i < n && list.length; i++) { const at = list[Math.floor(((i * 0.618034) % 1) * list.length)]; out.push(at % W, Math.floor(at / W)); }
      return out;
    };
    return { W, H, ink: pick(ink, 160), box: pick(box, 160) };
  }
  function picture(v) { // the self-view as it is now, small and grey
    const vw = v.videoWidth || v.width, vh = v.videoHeight || v.height;
    const W = LOOK_W, H = Math.round((LOOK_W * vh) / vw);
    const ctx = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    return { W, H, g };
  }
  // How many of the points that are still in the picture are right: letters bright, box dark (0..1; 0 if too many are cut off).
  function share(pic, pts, n, z, x, y, bright) {
    let right = 0, seen = 0;
    for (let i = 0; i < n * 2; i += 2) {
      const px = Math.round(pts[i] * z + x), py = Math.round(pts[i + 1] * z + y);
      if (px < 0 || py < 0 || px >= pic.W || py >= pic.H) continue;
      if (pic.g[py * pic.W + px] > 125 === bright) right++;
      seen++;
    }
    return seen < n * 0.6 ? 0 : right / seen;
  }
  function score(pic, pts, n, z, x, y) { // 0 = like chance, 100 = every point is right
    const a = share(pic, pts.ink, n, z, x, y, true);
    return a < 0.6 ? 0 : Math.max(0, (a + share(pic, pts.box, n, z, x, y, false) - 1) * 100);
  }
  const smallest = (pic, pts) => Math.max(1, pic.H / pts.H); // the picture is always filled
  function plain(pic, pts) { const z = smallest(pic, pts); return { z, x: (pic.W - pts.W * z) / 2, y: (pic.H - pts.H * z) / 2 }; }
  // Tries every zoom and shift, in short pieces so the call stays smooth, then makes the best one exact.
  async function findZoom(pic, pts) {
    let best = { s: 0 }, pause = performance.now() + 8;
    const z0 = smallest(pic, pts);
    for (let z = z0; z < z0 * 2.6; z *= 1.012) {
      for (let y = pic.H - pts.H * z; y <= 0.01; y += 2) {
        for (let x = pic.W - pts.W * z; x <= 0.01; x += 2) {
          if (score(pic, pts, 16, z, x, y) < 30) continue;
          const s = score(pic, pts, 160, z, x, y);
          if (s > best.s) best = { s, z, x, y };
        }
        if (performance.now() > pause) { await new Promise((ok) => setTimeout(ok, 4)); pause = performance.now() + 8; }
      }
    }
    if (!best.s) return null;
    for (let step = 1; step > 0.1; step /= 2) for (let again = true; again;) {
      again = false;
      const b = best;
      for (const dz of [-1, 0, 1]) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        const z = b.z * (1 + dz * 0.006 * step), x = b.x + dx * step - (z - b.z) * pts.W / 2, y = b.y + dy * step - (z - b.z) * pts.H * 0.8;
        const s = score(pic, pts, 160, z, x, y);
        if (s > best.s + 0.01) { best = { s, z, x, y }; again = true; }
      }
    }
    return best.s >= GOOD ? best : null;
  }
  // zoom -> the visible part of the camera picture, in camera pixels (null = nearly everything)
  function visiblePart(f, pic, pts) {
    const k = camera.w / LOOK_W, x = Math.max(0, -f.x / f.z), y = Math.max(0, -f.y / f.z);
    const w = Math.min(pts.W - x, pic.W / f.z), h = Math.min(pts.H - y, pic.H / f.z);
    return w > pts.W * 0.99 && h > pts.H * 0.99 ? null : { x: x * k, y: y * k, w: w * k, h: h * k };
  }
  const look = { busy: false, zoom: null, text: "", since: 0, next: 0, tries: 0, found: 0 };
  async function checkZoom(v) {
    const now = performance.now();
    if (look.busy || now < look.next || !camera.w) return;
    if (look.text !== state.caption) { look.text = state.caption; look.since = now; look.tries = 0; }
    if (now - look.since < 300) return; // a new caption needs a moment to come through the site
    look.busy = true;
    look.next = now + 400;
    const same = () => look.text === state.caption && state.burnOn;
    const move = (part) => { view = part; look.since = performance.now(); };
    try {
      const pts = captionPoints(), pic = picture(v);
      if (!pts.ink.length || !pts.box.length) return;
      const fits = (f) => f && score(pic, pts, 160, f.z, f.x, f.y) >= GOOD;
      if (fits(look.zoom)) { look.tries = 0; return; }
      let f = plain(pic, pts);
      f.s = score(pic, pts, 160, f.z, f.x, f.y);
      if (!fits(f)) f = await findZoom(pic, pts);
      if (!same()) return;
      if (f) { look.zoom = f; look.tries = 0; look.found++; move(visiblePart(f, pic, pts)); return; }
      // Not found: perhaps it is cut off completely. Write it nearer the middle once, and look again there.
      look.tries++;
      if (look.tries === 2) move({ x: camera.w * 0.25, y: camera.h * 0.1, w: camera.w * 0.5, h: camera.h * 0.5 });
      if (look.tries === 4) { look.zoom = null; move(null); }
      if (look.tries >= 4) look.next = performance.now() + 5000;
    } catch (e) { look.next = now + 10000; log("self-view zoom:", e?.message); } finally { look.busy = false; }
  }

  // Your self-view = a mirrored <video> (or <canvas>, if Meet draws it itself). Meet never mirrors other people.
  let lastReport = 0;
  function fixSelfView() {
    const seen = new Set(), on = liveTracks.size && state.burnOn && String(state.caption || "").trim();
    const report = on && performance.now() - lastReport > 5000 ? { videos: 0, mirrored: 0, mine: 0, covered: 0 } : null;
    let main = null, mainSize = 0; // the biggest self-view: the zoom is measured there
    if (on) for (const v of document.querySelectorAll("video, canvas")) {
      const isVideo = v.tagName === "VIDEO";
      if (isVideo && report) report.videos++;
      if (isVideo ? !v.videoWidth : v.width < 160) continue;
      const box = v.getBoundingClientRect();
      if (box.width < 80 || box.height < 45) continue;
      const flip = mirrored(v);
      if (report && isVideo) { if (flip) report.mirrored++; if (v.srcObject?.getVideoTracks?.().some((t) => selfTracks.has(t))) report.mine++; }
      if (!flip || (!isVideo && !selfTracks.size)) continue;
      seen.add(v);
      if (box.width * box.height > mainSize) { main = v; mainSize = box.width * box.height; }
      let c = covers.get(v);
      if (!c) {
        const wrap = document.createElement("div"), canvas = document.createElement("canvas");
        wrap.dataset.scribeCover = "1";
        Object.assign(wrap.style, { position: "fixed", overflow: "hidden", pointerEvents: "none", zIndex: 2147483000 });
        Object.assign(canvas.style, { position: "absolute" });
        wrap.appendChild(canvas); document.documentElement.appendChild(wrap);
        covers.set(v, (c = { wrap, canvas, key: "" }));
      }
      const { r, x, y, w, h, vw, vh } = contentRect(v), dpr = window.devicePixelRatio || 1;
      Object.assign(c.wrap.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      const key = [r.left, r.top, r.width, r.height, vw, vh, state.caption, dpr, JSON.stringify([view, look.zoom, camera])].join("|");
      if (key === c.key) continue;
      c.key = key;
      Object.assign(c.canvas.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
      c.canvas.width = Math.round(w * dpr); c.canvas.height = Math.round(h * dpr);
      const ctx = c.canvas.getContext("2d");
      ctx.setTransform(c.canvas.width / vw, 0, 0, c.canvas.height / vh, 0, 0);
      // Same box and text as the burned one, not mirrored, and zoomed the way the site zoomed the picture.
      if (!camera.w) { drawCaption(ctx, vw, vh, true); continue; }
      const k = vw / LOOK_W, f = look.zoom || { z: Math.max(1, (vh / vw) / (camera.h / camera.w)) };
      const z = (f.z * LOOK_W * k) / camera.w; // camera pixels -> self-view pixels
      const tx = f.x === undefined ? (vw - camera.w * z) / 2 : f.x * k, ty = f.y === undefined ? (vh - camera.h * z) / 2 : f.y * k;
      // On screen the picture is flipped, so a box left of the middle is seen right of the middle.
      const part = view || { x: 0, w: camera.w }, middle = (part.x + part.w / 2) * z + tx;
      ctx.translate(vw - 2 * middle + tx, ty);
      ctx.scale(z, z);
      drawCaption(ctx, camera.w, camera.h, true);
    }
    if (main) checkZoom(main);
    if (!liveTracks.size && (view || look.zoom)) { view = null; look.zoom = null; } // the next call starts fresh
    for (const [v, c] of covers) if (!seen.has(v)) { c.wrap.remove(); covers.delete(v); }
    if (report) { report.covered = covers.size; report.zoom = look.zoom ? +look.zoom.z.toFixed(2) : null; report.fit = Math.round(look.zoom?.s ?? 0); lastReport = performance.now(); log("self-view", JSON.stringify(report)); }
  }
  setInterval(fixSelfView, 100);

  // ---- voice ---------------------------------------------------------------
  // mic -> micGain --\
  //                    +--> MediaStreamAudioDestination --> the audio track Meet sends
  // spoken clip -----/
  function wrapAudioTrack(original) {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const dest = ctx.createMediaStreamDestination();
    const micGain = ctx.createGain();
    micGain.gain.value = state.voiceMode === "only" ? 0 : 1;
    ctx.createMediaStreamSource(new MediaStream([original])).connect(micGain).connect(dest);
    const mix = { ctx, dest, micGain, original };
    mixes.add(mix);
    const out = dest.stream.getAudioTracks()[0];
    follow(out, original, { onEnd: () => { mixes.delete(mix); ctx.close().catch(() => {}); } });
    // Meet mutes by setting enabled=false on the track it holds; pass that to the real mic too.
    Object.defineProperty(out, "enabled", {
      get: () => original.enabled,
      set: (v) => { original.enabled = v; micGain.gain.value = v && state.voiceMode !== "only" ? 1 : 0; },
    });
    log("voice mixing active, mode", state.voiceMode, "sample rate", ctx.sampleRate);
    return out;
  }

  // tells Scribe (panel log) what happened to each spoken sentence
  const report = (text) => { log(text); window.postMessage({ source: "scribe-page", type: "voiceReport", text }, "*"); };
  async function speak(samples, rate, label, sentAt) {
    const live = [...mixes].filter((m) => m.original.readyState === "live");
    if (!state.voiceOn) return report("not played: Voice is switched off");
    if (!live.length) return report("not played: turn on your microphone in the call to use the voice. Already on? Reload the call's tab");
    for (const m of live) {
      if (m.ctx.state !== "running") await m.ctx.resume().catch(() => {});
      const buf = m.ctx.createBuffer(1, samples.length, rate); // Web Audio resamples 24 kHz to the call rate
      buf.copyToChannel(samples, 0);
      const src = m.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(m.dest);
      if (state.voiceHear && m === live[0]) src.connect(m.ctx.destination); // "let me hear it too": laptop speakers
      src.start();
    }
    const delay = sentAt ? Date.now() - sentAt : NaN;
    const audio = live.map((m) => m.ctx.state).join(",");
    const micOn = live.some((m) => m.original.enabled);
    report(`played into the call (${(samples.length / rate).toFixed(1)} s, mic tracks ${live.length}, audio ${audio}` +
      `, call mic ${micOn ? "ON" : "MUTED - others can't hear it, unmute in the call"}${state.voiceHear ? ", also on your speakers" : ""})`);
    window.__scribeLastSpeak = { label, at: performance.now(), handoverMs: delay, tracks: live.length };
  }

  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) return log("no mediaDevices; hook not installed");
  const realGUM = md.getUserMedia.bind(md);

  async function waitForSettings() {
    for (let i = 0; i < 20 && !state.ready; i++) await new Promise((r) => setTimeout(r, 50));
  }

  md.getUserMedia = async function (constraints) {
    const stream = await realGUM(constraints);
    await waitForSettings();
    // Week 6: the camera is always routed through Scribe too (the caption is only drawn when it is
    // switched on), so Scribe can be switched on after Meet has opened the camera.
    const burn = !!constraints?.video;
    // Week 6: the mic is always routed through Scribe's mixer (it just passes your voice through),
    // so the voice switch can be turned on in the middle of a call without reloading Meet.
    const talk = !!constraints?.audio;
    if (!burn && !talk) return stream;
    const tracks = stream.getTracks().map((t) =>
      t.kind === "video" && burn ? wrapTrack(t) : t.kind === "audio" && talk ? wrapAudioTrack(t) : t);
    return new MediaStream(tracks);
  };
  log("getUserMedia hook installed");
})();
