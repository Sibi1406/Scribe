# Scribe tests (run on a computer with Chrome + Node)

- `meet_stress_test.mjs`: loads the extension in Chrome with a fake camera and a stand-in Meet page, then checks
  joining/leaving a call, camera off/on, device switch, two Meet tabs, switching Scribe off/on mid-call,
  small windows, page reload, long word runs and voice errors. Run: `node tests/meet_stress_test.mjs`.
- `replay_test.mjs <scribe_test_pack.json.gz> [cfg-json] [options-json]`: plays real test-person sign clips
  (made by `notebooks/week6_test_pack.ipynb` on Kaggle) into the live recogniser (`extension/pages/replay_test.html`)
  at 30/15/10/7 fps, with hands dropped or held still between signs and 3 signs in a row.

Both need `npm i playwright-core` and Google Chrome; edit the `executablePath`/extension path at the top if needed.

## Replay results (v0.6.12 tuning, 750 test-person clips, threshold 50%)

| setting | fps | caught, hands dropped | caught, hands held still | 3 signs in a row: words caught |
|---|---|---|---|---|
| before (v0.6.11) | 7 | 5.6% | 32.3% | 23.1% |
| after (v0.6.12) | 7 | 37.5% | 37.7% | 25.4% |
| before (v0.6.11) | 10 | 13.9% | 36.0% | 23.6% |
| after (v0.6.12) | 10 | 38.5% | 40.7% | 27.1% |

The same clips cut perfectly by hand: 58.7% (7 fps), 60.8% (10 fps). Kaggle clips are cut tightly
(median 0.5 s, 40% of frames without a hand), so this replay is harsher than slow, careful signing.
