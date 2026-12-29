# Scribe tests (run on a computer with Chrome + Node)

- `meet_stress_test.mjs`: loads the extension in Chrome with a fake camera and a stand-in Meet page, then checks
  joining/leaving a call, camera off/on, device switch, two Meet tabs, switching Scribe off/on mid-call,
  small windows, page reload, long word runs and voice errors. Run: `node tests/meet_stress_test.mjs`.
- `sites_test.mjs [extension folder] [site]`: joins, captions, voice and leaving on pretend pages built like Teams (call in the page), Zoom
  (call in a frame, strict security headers) and a site that forbids the panel to use the camera. The real sites need a check by hand.
- `replay_test.mjs <scribe_test_pack.json.gz> [cfg-json] [options-json]`: plays real test-person sign clips
  (made by `notebooks/week6_test_pack.ipynb` on Kaggle) into the live recogniser (`extension/pages/replay_test.html`)
  at 30/15/10/7 fps, with hands dropped or held still between signs and 3 signs in a row.
- `my_signs_ui_test.mjs [screenshot folder]`: the "My signs" screen (add, remove, switch on, reload, sign test judged both ways).
- `my_signs_test.mjs <pack> <person id> [options]`: "My signs" on real clips of one test person, through the live sign cutter.
- `long_run_test.mjs`: 240 signs and 80 sentences in a row; memory, stored data and camera speed must stay steady.

They need `npm i playwright-core` and Google Chrome; edit the `executablePath`/extension path at the top if needed.

## Replay results (v0.6.12 tuning, 750 test-person clips, threshold 50%)

| setting | fps | caught, hands dropped | caught, hands held still | 3 signs in a row: words caught |
|---|---|---|---|---|
| before (v0.6.11) | 7 | 5.6% | 32.3% | 23.1% |
| after (v0.6.12) | 7 | 37.5% | 37.7% | 25.4% |
| before (v0.6.11) | 10 | 13.9% | 36.0% | 23.6% |
| after (v0.6.12) | 10 | 38.5% | 40.7% | 27.1% |

The same clips cut perfectly by hand: 58.7% (7 fps), 60.8% (10 fps). Kaggle clips are cut tightly
(median 0.5 s, 40% of frames without a hand), so this replay is harsher than slow, careful signing.

## "My signs" results (v0.7.0, same clips, 4 people, 10-sign lists, 10 fps, threshold 50%)

167 tries with listed signs and 640 tries with signs that are not on the list (random lists, so some clips repeat), hands dropped between signs:

| way | right word shown | wrong word shown | listed word shown for an unlisted sign |
|---|---|---|---|
| all 250 signs | 36.5% | 7.8% | 0.5% |
| word list only | 58.7% | 2.4% | 4.8% |
| word list + 1 taught clip per sign (removed in v0.7.1) | 56.9% | 3.0% | 3.6% |

The word list gives the gain. Teaching Scribe one example per sign added nothing measurable, so it was removed in v0.7.1
(its code and the two scoring scripts are in the git history, commit fb55c72). The cutter settings, the score mix
and the calibration were tuned on these same clips, so all numbers in this file are optimistic for new people.
- `flowing_test.mjs <extension folder with model_flow/> <streams.json> [sentences]`: words signed one after another, in a pretend Meet call. The hand points are made from ASL Citizen videos, which may not be shared, so they are not in this repository.
- `selfview_framing_test.mjs [extension folder] [screenshot folder] [camera.mjpeg]`: Meet's "Framing" zooms the picture after the caption is written on it. Checks that you see one readable caption and that the others' caption is not cut off, for five zooms and a "Reframe" during a caption.
