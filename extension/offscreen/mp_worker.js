// MediaPipe Holistic in its own thread (v0.9.13). The engine starts 2 or 3 of these and gives them the camera pictures
// in turn, so while one is busy with a picture the next one already reads the following picture: about twice the pictures
// a second on a laptop with 4 or more cores. vision_bundle_classic.js = vision_bundle.mjs with its last "export" line
// replaced by self.MPV = {...}, because MediaPipe can only load its wasm in a classic worker.
importScripts("../lib/mediapipe/vision_bundle_classic.js");
let lm;
onmessage = async (e) => {
  const m = e.data;
  if (m.type === "load") {
    try {
      const fileset = await MPV.FilesetResolver.forVisionTasks(new URL("../lib/mediapipe/wasm", location.href).href);
      const make = (delegate) => MPV.HolisticLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL("../lib/mediapipe/holistic_landmarker.task", location.href).href, delegate }, runningMode: "VIDEO" });
      try { lm = await make(m.delegate || "CPU"); } catch (x) { lm = await make("CPU"); }
      postMessage({ type: "ready" });
    } catch (x) { postMessage({ type: "failed", message: x?.message ?? String(x) }); }
    return;
  }
  if (m.type === "frame") {
    const t0 = performance.now(); let res = null, error = null;
    try {
      const r = lm.detectForVideo(m.image, m.t);
      res = { poseLandmarks: r.poseLandmarks, faceLandmarks: r.faceLandmarks, leftHandLandmarks: r.leftHandLandmarks, rightHandLandmarks: r.rightHandLandmarks };
    } catch (x) { error = x?.message ?? String(x); }
    m.image.close?.();
    postMessage({ type: "result", seq: m.seq, ms: performance.now() - t0, res, error });
  }
};
