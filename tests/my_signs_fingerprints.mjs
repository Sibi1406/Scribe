import { chromium } from "playwright-core";
import fs from "fs"; import os from "os"; import path from "path"; import { fileURLToPath } from "url";
// Saves the model answers and fingerprints of every clip, for my_signs_eval.py.
// node tests/my_signs_fingerprints.mjs <scribe_test_pack.json.gz> <out.json>
const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../extension"), [, , pack, outFile] = process.argv;
const ctx = await chromium.launchPersistentContext(`${os.tmpdir()}/scribe_em_${Date.now()}`, { executablePath: "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const p = await ctx.newPage(); p.on("pageerror", e => console.log("ERR", e.message));
await p.goto(`chrome-extension://${id}/pages/replay_test.html`);
await p.setInputFiles("#file", pack);
const res = await p.evaluate(async () => {
  const { dominantFlip, features89, SEQ_LEN, N_FEATURES } = await import("../common/preprocess.js");
  tf.env().set("WASM_HAS_MULTITHREAD_SUPPORT", false); tf.wasm.setWasmPaths(chrome.runtime.getURL("lib/tfjs/")); await tf.setBackend("wasm"); await tf.ready();
  const model = await tf.loadGraphModel(chrome.runtime.getURL("model/model.json"));
  const pk = await __replay.loadPack(document.getElementById("file").files[0]);
  const EMB = "StatefulPartitionedCall/hybrid_1/truediv", out = [];
  for (const c of pk.clips) {
    const views = {};
    for (const [name, fps, off] of [["a", 10, 0], ["b", 10, 1], ["c", 10, 2], ["d", 7, 0], ["e", 15, 0]]) {
      let fr = []; for (let i = 0; ; i++) { const k = off + Math.round(i * 30 / fps); if (k >= c.frames.length) break; fr.push(c.frames[k]); }
      if (fr.length < 2) fr = c.frames.slice(0, 2);
      const x = tf.tensor(features89(dominantFlip(fr)), [1, SEQ_LEN, N_FEATURES]);
      const [e, q] = model.execute({ landmarks: x }, [EMB, "Identity"]);
      views[name] = { e: [...await e.data()].map(v => +v.toFixed(4)), q: [...await q.data()].map(v => +v.toPrecision(4)) };
      tf.dispose([x, e, q]);
    }
    out.push({ sign: c.sign, person: c.person, views });
  }
  return JSON.stringify({ labels: await (await fetch(chrome.runtime.getURL("model/labels.json"))).json(), out });
});
fs.writeFileSync(outFile, res); await ctx.close();
