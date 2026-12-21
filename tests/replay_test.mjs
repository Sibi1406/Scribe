import { chromium } from "playwright-core";
import fs from "fs";
const ext = "/home/user/scribe/extension";
const pack = process.argv[2], cfgJson = process.argv[3] || "{}", opts = JSON.parse(process.argv[4] || "{}");
const ctx = await chromium.launchPersistentContext("/tmp/pt/rp" + Date.now(), { executablePath: "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const p = await ctx.newPage(); p.on("pageerror", e => console.log("ERR", e.message));
p.on("console", m => { if (/\[replay\]/.test(m.text())) console.log(m.text()); });
await p.goto(`chrome-extension://${id}/pages/replay_test.html`);
await p.setInputFiles("#file", pack);
const t0 = Date.now();
const rep = await p.evaluate(async ([cfgJson, opts]) => {
  const pk = await __replay.loadPack(document.getElementById("file").files[0]);
  return await __replay.runAll(pk, { ...opts, cfg: { ...__replay.BASE, ...JSON.parse(cfgJson) } });
}, [cfgJson, opts]);
console.log("seconds", (Date.now() - t0) / 1000);
fs.writeFileSync(opts.out || "/tmp/pt/replay_report.json", JSON.stringify(rep, null, 1));
await ctx.close();
