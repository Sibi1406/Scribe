// Runs INSIDE the Meet page (world: MAIN), before Meet's own code.
// It wraps navigator.mediaDevices.getUserMedia: when burn-in is on, Meet receives a copy of
// the camera video with the caption drawn on it, so everyone in the call sees the caption.
(() => {
  if (window.__scribeHooked) return;
  window.__scribeHooked = true;

  const state = { burnOn: false, caption: "HELLO", ready: false };
  const log = (...a) => console.log("[Scribe]", ...a);

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.data?.source !== "scribe-ext") return;
    if (e.data.type === "settings") {
      Object.assign(state, e.data.settings, { ready: true });
      log("settings", JSON.stringify(e.data.settings));
    }
    if (e.data.type === "caption") state.caption = String(e.data.text ?? ""); // used by later weeks
  });
  window.postMessage({ source: "scribe-page", type: "hello" }, "*");

  // ---- drawing -------------------------------------------------------------
  function drawCaption(ctx, w, h) {
    const text = state.caption;
    if (!state.burnOn || !text) return;
    const size = Math.round(h * 0.08);
    ctx.font = `bold ${size}px Arial, sans-serif`;
    const pad = Math.round(size * 0.4);
    const tw = ctx.measureText(text).width;
    const bw = tw + pad * 2, bh = size + pad * 2;
    const x = (w - bw) / 2, y = h - bh - Math.round(h * 0.05);
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(x, y, bw, bh);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + pad, y + bh / 2);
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
      drawCaption(ctx, canvas.width, canvas.height);
    }, 1000 / fps);
    return canvas.captureStream(fps).getVideoTracks()[0];
  }

  function wrapTrack(original) {
    const useBreakout = "MediaStreamTrackProcessor" in window && "MediaStreamTrackGenerator" in window;
    const out = useBreakout ? burnInWithBreakout(original) : burnInWithCanvas(original);
    log("burn-in active using", useBreakout ? "MediaStreamTrackProcessor" : "canvas.captureStream");
    // When Meet turns the camera off it stops OUR track; also stop the real camera.
    const stop = out.stop.bind(out);
    out.stop = () => { original.stop(); stop(); };
    original.addEventListener("ended", () => stop());
    // Meet asks the track about itself; answer with the real camera's details.
    out.getSettings = () => original.getSettings();
    out.getCapabilities = () => (original.getCapabilities ? original.getCapabilities() : {});
    out.getConstraints = () => original.getConstraints();
    out.applyConstraints = (c) => original.applyConstraints(c);
    Object.defineProperty(out, "label", { get: () => original.label });
    return out;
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
    if (!constraints?.video || !state.burnOn) return stream; // switched off: leave the camera alone
    const tracks = stream.getTracks().map((t) => (t.kind === "video" ? wrapTrack(t) : t));
    return new MediaStream(tracks);
  };
  log("getUserMedia hook installed");
})();
