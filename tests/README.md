# Scribe tests (run on a computer with Chrome + Node)

- `meet_stress_test.mjs`: loads the extension in Chrome with a fake camera and a stand-in Meet page, then checks
  joining/leaving a call, camera off/on, device switch, two Meet tabs, switching Scribe off/on mid-call,
  small windows, page reload, long word runs and voice errors. Run: `node tests/meet_stress_test.mjs`.
- `replay_test.mjs <scribe_test_pack.json.gz> [cfg-json] [options-json]`: plays real test-person sign clips
  (made by `notebooks/week6_test_pack.ipynb` on Kaggle) into the live recogniser (`extension/pages/replay_test.html`)
  at 30/15/10/7 fps, with hands dropped or held still between signs and 3 signs in a row.

Both need `npm i playwright-core` and Google Chrome; edit the `executablePath`/extension path at the top if needed.
