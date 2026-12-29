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
  // Teams cancels "timer number 1" of the page by mistake (clearTimeout(1)), and that was Scribe's own timer: your video was
  // never turned the right way round there. So Scribe leaves the first 100 timer numbers unused.
  for (let id = 0; id < 100;) { id = setTimeout(() => {}, 0); clearTimeout(id); }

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

  function drawCaption(ctx, w, h) {
    const text = String(state.caption || "").trim();
    if (!state.burnOn || !text) return;
    const { lines, size } = layoutCaption(ctx, text, w, h);
    const pad = Math.round(size * 0.4), gap = Math.round(size * 0.25);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = tw + pad * 2, bh = lines.length * size + (lines.length - 1) * gap + pad * 2;
    const x = (w - bw) / 2, y = h - bh - Math.round(h * 0.08); // a bit higher, so cropped video tiles still show it
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(x, y, bw, bh);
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
  // Meet shows YOUR video mirrored (like a mirror), so the caption written on it reads backwards for you.
  // Others get the normal video and read it fine. So on your screen only, Scribe turns your own video the normal way
  // round: you see exactly what the others see, with the one caption that is in the video. Because nothing is laid on
  // top, it stays right when the site zooms or moves the picture (Meet's "Framing"), and it costs the laptop nothing.
  const selfTracks = new Set();
  const turned = new Map(); // your own video on the page -> its inline style before Scribe turned it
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
  function turnBack(v) {
    const old = turned.get(v);
    turned.delete(v);
    for (const name of ["scale", "translate", "transition"]) v.style.setProperty(name, old[name][0], old[name][1]);
  }
  function turn(v) {
    const style = (name) => [v.style.getPropertyValue(name), v.style.getPropertyPriority(name)];
    turned.set(v, { scale: style("scale"), translate: style("translate"), transition: style("transition") });
    v.style.setProperty("transition", "none", "important"); // turn at once, no animation
    const before = v.getBoundingClientRect(), cs = getComputedStyle(v);
    const [x, y = x] = cs.scale && cs.scale !== "none" ? cs.scale.split(" ").map(Number) : [1, 1];
    v.style.setProperty("scale", `${-x} ${y}`, "important");
    const moved = before.left - v.getBoundingClientRect().left; // only if the site doesn't flip around the middle
    if (Math.abs(moved) > 1 && (!cs.translate || cs.translate === "none")) {
      v.style.setProperty("translate", `${moved}px 0`, "important");
      if (Math.abs(before.left - v.getBoundingClientRect().left) > 1) v.style.setProperty("translate", `${-moved}px 0`, "important"); // a flipped parent
    }
  }
  // Zoom is different: it paints your video already mirrored into its own picture, so nothing on the page can turn it
  // back. But Zoom has a "Mirror my video" setting (on by default), which it keeps in this tab's sessionStorage under
  // "easy-<meeting number>". When Zoom reads its settings for the first time in this tab, Scribe answers "off".
  // Zoom's own switch still works: a choice made there later is kept.
  let zoomSetting = "";
  function zoomMirrorOff() {
    const get = Storage.prototype.getItem, EASY = "ZWFzeS"; // "easy-" in base64
    const decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
    const encode = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    Storage.prototype.getItem = function (key) {
      const value = get.call(this, key);
      if (this !== window.sessionStorage || !String(key).startsWith(EASY) || (state.ready && !state.burnOn)) return value;
      try {
        const settings = value ? JSON.parse(decode(value)) : {}, mark = "scribe-mirror-" + key;
        if (get.call(this, mark) && settings.isMirrorMyVideo !== undefined) return value; // Zoom's switch decides from now on
        this.setItem(mark, "1");
        zoomSetting = "off";
        return encode(JSON.stringify({ ...settings, isMirrorMyVideo: false }));
      } catch (e) { zoomSetting = "problem: " + e.message; return value; }
    };
  }
  if (/(^|\.)zoom\.us$/.test(location.hostname)) zoomMirrorOff();

  // Your self-view = a mirrored <video> (or <canvas>, if Meet draws it itself). Meet never mirrors other people.
  let lastReport = 0;
  function fixSelfView() {
    const on = liveTracks.size && state.burnOn;
    for (const v of turned.keys()) if (!on || !v.isConnected) turnBack(v);
    if (!on) return;
    for (const v of document.querySelectorAll("video, canvas")) {
      const isVideo = v.tagName === "VIDEO";
      if (isVideo ? !v.videoWidth : v.width < 160 || !selfTracks.size) continue;
      const box = v.getBoundingClientRect();
      if (box.width < 80 || box.height < 45 || !mirrored(v)) continue;
      if (turned.has(v)) turnBack(v); // the site stopped mirroring it by itself, or changed its style
      if (mirrored(v)) turn(v);
    }
    if (performance.now() - lastReport > 5000) { lastReport = performance.now(); reportSelfView(); }
  }
  setInterval(fixSelfView, 100);
  // What Scribe did with your own view goes into the saved log, so a caption that still reads backwards can be explained.
  function reportSelfView() {
    const videos = [...document.querySelectorAll("video")].filter((v) => v.videoWidth).length;
    const info = { site: location.hostname, turned: turned.size, videos, canvases: document.querySelectorAll("canvas").length, ...(zoomSetting && { zoomMirror: zoomSetting }) };
    log("self-view", JSON.stringify(info));
    window.postMessage({ source: "scribe-page", type: "selfView", info }, "*");
  }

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
