const out = document.getElementById("out");
const log = (s) => { out.textContent += s + "\n"; console.log("[Scribe tfjs]", s); };

async function checkBackend(backend, model, check) {
  if (!(await tf.setBackend(backend))) throw new Error("backend not available");
  await tf.ready();
  if (backend === "webgl") log(`webgl: full 32-bit precision on this graphics card: ${tf.env().getBool("WEBGL_RENDER_FLOAT32_CAPABLE")}`);
  const x = tf.tensor(check.input);                 // shape [2, 64, 356]
  const y = model.predict(x);
  const got = await y.array();
  let maxDiff = 0;
  got.forEach((row, i) => row.forEach((v, j) => { maxDiff = Math.max(maxDiff, Math.abs(v - check.expected[i][j])); }));
  const sameTop = got.every((row, i) => row.indexOf(Math.max(...row)) === check.expected[i].indexOf(Math.max(...check.expected[i])));
  tf.dispose([x, y]);

  // latency for ONE window (batch 1), like the live extension will do
  const one = tf.tensor([check.input[0]]);
  for (let i = 0; i < 5; i++) { const w = model.predict(one); await w.data(); w.dispose(); }  // warm-up
  const times = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now(); const p = model.predict(one); await p.data(); p.dispose();
    times.push(performance.now() - t0);
  }
  one.dispose();
  times.sort((a, b) => a - b);
  const ok = maxDiff < 1e-3 && sameTop;
  log(`${backend.padEnd(6)} max difference vs Python: ${maxDiff.toExponential(2)}   same top class: ${sameTop}   ` +
      `latency median ${times[15].toFixed(1)} ms (p90 ${times[27].toFixed(1)} ms)   ${ok ? "PASS" : "CHECK"}`);
  return ok;
}

document.getElementById("run").onclick = async () => {
  out.textContent = "";
  try {
    log(`TF.js ${tf.version_core}`);
    const model = await tf.loadGraphModel(chrome.runtime.getURL("model/model.json"));
    log(`model loaded: input shape ${JSON.stringify(model.inputs[0].shape)}`);
    tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false); // threads need extra setup; SIMD is enough
    tf.wasm.setWasmPaths(chrome.runtime.getURL("lib/tfjs/"));
    const check = await (await fetch(chrome.runtime.getURL("model/check.json"))).json();
    const results = [];
    for (const b of ["wasm", "webgl", "cpu"]) {
      try { results.push(await checkBackend(b, model, check)); }
      catch (e) { log(`${b}: failed - ${e.message}`); results.push(false); }
    }
    log(results.some(Boolean) ? "\nRESULT: PASS - the hybrid model runs in TF.js and matches Python."
                              : "\nRESULT: FAIL - see messages above.");
    try {
      const info = await (await fetch("../model/model_info.json")).json();
      log(`Model: ${info.model}, seed ${info.seed}, test accuracy ${info.test_acc}% (trained, week 4 winner).`);
    } catch { log("Note: no model_info.json, so this is the untrained test model."); }
  } catch (e) { log("Error: " + e.message); console.error(e); }
};
