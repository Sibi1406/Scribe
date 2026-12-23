# Scribe

**Sign Captioning and Recognition In Browser-based Environments.** Scribe recognises American Sign Language (ASL) signs from a webcam in real time and writes them as captions onto the signer's Google Meet video, so everyone in the call can read them. It runs as a Chrome extension.

Final-year B.Tech IT project by Sibiah R. Guide: Mrs. Ramya (HOD).

## How it works

Camera → MediaPipe finds the hand, lip and body points → preprocessing → sign model (TensorFlow.js) recognises one sign at a time → a language model joins the signs into an English sentence (only words are sent, never video) → the caption is drawn onto the outgoing Meet video and can also be spoken aloud (on-device text-to-speech).

- **Data:** Google ASL Signs (Kaggle "Isolated Sign Language Recognition"): 94,477 clips, 250 signs, 21 signers.
- **Models:** proposed hybrid 1D-CNN + Transformer, compared with LSTM, 1D-CNN and Transformer baselines on the same signer-wise split.
- **Base paper:** Maia, Lopes and David, Neurocomputing 642 (2025) 130421, doi 10.1016/j.neucom.2025.130421.
- **Training:** Kaggle Notebooks. **Browser:** Chrome extension (Manifest V3).

## Website

Landing page and download: https://sibi1406.github.io/Scribe/ (rebuilt automatically whenever `website/` or `extension/` changes on `main`).

## Folders

| Folder | What's inside |
| --- | --- |
| `notebooks/` | Kaggle notebooks, one per step (import them into Kaggle) |
| `src/` | Shared Python code: `scribe_prep.py` (preprocessing), `scribe_models.py` (models), `convert_to_tfjs.py` |
| `extension/` | Chrome extension. Load it at `chrome://extensions` → Developer mode → Load unpacked. Icons are in `extension/icons/` |
| `website/` | The Scribe landing page (what Scribe is, how it works, results, install steps). Published on GitHub Pages together with `scribe-extension.zip` by `.github/workflows/website.yml` |

`src/scribe_prep.py` and `extension/common/preprocess.js` must always do exactly the same thing. If you change one, change the other.

## Progress

| Week | Work | Status |
| --- | --- | --- |
| 1 | Data exploration and preprocessing; checks for burn-in captions, browser landmarks and TF.js | Done (7 Dec 2026) |
| 2 | LSTM and 1D-CNN baselines | Done: 1D-CNN 67.68%, LSTM 61.33% test accuracy |
| 3 | Transformer and the hybrid model | Done: best hybrid 69.38%, all hybrids beat all baselines (1 seed) |
| 4 | 3 seeds for all models, results table, export to TF.js; text-to-speech spike | Done: hybrid 68.71 ± 0.48% vs best baseline 1D-CNN 67.72 ± 0.13%; hybrid wins all 3 seeds |
| 5 | Extension: camera, MediaPipe and the model in the browser | Done: live page; hello 3/3, thank you 4/5 on the student's laptop (CPU, ~7 fps) |
| 6 | Burn-in captions for all participants, no-sign handling, latency; sentence captions (LLM) and spoken captions | Done (22 Dec, v0.6.16): floating panel in Meet (auto start/stop); words → sentence (Chrome on-device AI, rules as backup) → caption on your video (readable in self-view) → voice in the call; tuned on 750 real test clips + 15-check Meet stress test |
| 7 | Own-webcam test, live Meet test | First live test done (v0.6.17, 1 person): right word shown 26% of 50 tries, 2 wrong words in 2 min of talking, voice played 5/5. "My signs" (a short word list, v0.7.0) is compared with all 250 signs on the same tries; live retest pending |
| 8 | 66 meeting words on top of the 250 signs (fine-tuning with the ASL Citizen dataset) | Notebook ready (`week8_meeting_words.ipynb`; `week8a_videos_to_points.ipynb` does only the long video step, without a GPU), training on Kaggle next |
| 9 | Report, slides, demo video | |

## Week 1 results

- Signer-wise split: train 63,358 clips (14 people), validation 13,468 (3 people), test 17,651 (4 people).
- 84% of clips have 64 frames or fewer, so the model reads 64 frames.
- Browser landmarks match the Kaggle data after normalisation. Python and JavaScript preprocessing agree to 0.00003.
- The hybrid model converts to TensorFlow.js: 26.6 ms per prediction on the WASM backend.
- Risk: MediaPipe runs at about 9 fps on the development laptop. Training includes slowed clips to match.

## Third-party code in `extension/lib`

MediaPipe Tasks Vision 1.3.0 and TensorFlow.js 4.22.0, both Apache-2.0.
