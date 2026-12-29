// Several MediaPipe helpers that read the camera pictures in turn (v0.9.13).
// On Sibi's laptop one MediaPipe takes ~100-150 ms a picture, so one alone gives only 7-10 pictures a second.
// With 2 helpers on alternate pictures: ~2x the pictures a second (tested: 9.7 -> 18.3 fps on 4 cores, 26.7 with 3).
// Results always come back in the order the pictures were taken.

/** How many helpers: leave cores free for Meet, the sign model and the voice. */
export const helpersFor = (cores = navigator.hardwareConcurrency || 4) => (cores >= 12 ? 3 : cores >= 4 ? 2 : 1);

/** -> null when helpers can't start (then the engine runs MediaPipe itself, as before). */
export async function startPool(count, delegate, timeoutMs = 30000) {
  const url = new URL("./mp_worker.js", import.meta.url);
  const workers = [];
  try {
    for (let k = 0; k < count; k++) {
      const w = new Worker(url); workers.push(w);
      w.postMessage({ type: "load", delegate });
      await new Promise((ok, no) => {
        const timer = setTimeout(() => no(new Error("MediaPipe helper took too long to start")), timeoutMs);
        w.onmessage = (e) => { clearTimeout(timer); e.data.type === "ready" ? ok() : no(new Error(e.data.message)); };
        w.onerror = (e) => { clearTimeout(timer); no(new Error(e.message || "MediaPipe helper failed")); };
      });
    }
  } catch (e) { workers.forEach((w) => w.terminate()); throw e; }
  return workers;
}

/**
 * Feeds camera pictures to the helpers and calls onResult(res, t, picture, ms) in picture order.
 *  next():      the newest camera picture (a VideoFrame or ImageBitmap; it is closed here), or null when the camera has ended
 *  draw(pic):   copies the picture into the engine's canvas (for the preview), called just before onResult
 *  running():   false = stop
 * Pictures are spread evenly: a helper waits until (time per picture / helpers) has passed since the last one was sent,
 * so 2 helpers don't take 2 pictures 30 ms apart and then nothing for 120 ms.
 */
export function runPool(workers, { next, onResult, running, onError }) {
  const n = workers.length, waiting = new Map(), msList = [];
  let seq = 0, done = 0, lastSend = 0, reading = Promise.resolve();
  const typical = () => (msList.length ? [...msList].sort((a, b) => a - b)[msList.length >> 1] : 120);
  const take = () => (reading = reading.then(async () => { // one camera read at a time
    const gap = typical() / n * 0.9 - (performance.now() - lastSend);
    if (gap > 0) await new Promise((ok) => setTimeout(ok, gap));
    const pic = await next();
    lastSend = performance.now();
    return pic;
  }));
  const flush = () => {
    while (waiting.has(done)) {
      const r = waiting.get(done); waiting.delete(done); done++;
      try { if (r.res) onResult(r.res, r.t, r.keep, r.ms); else if (r.error) onError?.(r.error); }
      catch (e) { onError?.(e.message); }
      finally { r.keep?.close?.(); }
    }
  };
  const loop = async (w) => {
    while (running()) {
      const pic = await take();
      if (!pic) break;
      const my = seq++, t = performance.now();
      let image, keep;
      try { [image, keep] = await Promise.all([createImageBitmap(pic), createImageBitmap(pic)]); }
      catch (e) { pic.close?.(); waiting.set(my, { error: e.message, t }); flush(); continue; }
      pic.close?.();
      const r = await new Promise((ok) => { w.onmessage = (e) => e.data.type === "result" && ok(e.data); w.postMessage({ type: "frame", image, t, seq: my }, [image]); });
      msList.push(r.ms); if (msList.length > 30) msList.shift();
      waiting.set(my, { res: r.res, error: r.error, t, keep, ms: r.ms });
      flush();
    }
  };
  return Promise.all(workers.map(loop));
}
