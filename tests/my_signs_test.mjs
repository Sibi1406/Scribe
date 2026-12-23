// "My signs" on real clips of one test person, through the live sign cutter: all 250 signs / word list / list + 1 taught clip.
// node tests/my_signs_test.mjs <scribe_test_pack.json.gz> <person id> [options JSON, e.g. {"K":10,"draws":4}]
import { chromium } from "playwright-core";
import os from "os"; import path from "path"; import { fileURLToPath } from "url";
const ext = process.env.SCRIBE_EXT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../extension");
const [, , pack, person, opt = "{}"] = process.argv;
const ctx = await chromium.launchPersistentContext(`${os.tmpdir()}/scribe_mine_${person}_${Date.now()}`, { executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const p = await ctx.newPage(); p.on("pageerror", (e) => console.log("ERR", e.message));
await p.goto(`chrome-extension://${sw.url().split("/")[2]}/pages/replay_test.html`);
await p.setInputFiles("#file", pack);
console.log(JSON.stringify(await p.evaluate(async ([person, opt]) => __replay.runMine(await __replay.loadPack(document.getElementById("file").files[0]), { person, ...opt }), [+person, JSON.parse(opt)])));
await ctx.close();
