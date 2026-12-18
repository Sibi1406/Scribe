Scribe Chrome extension (version in manifest.json). Load this folder in chrome://extensions with "Load unpacked".
- burnin/      : writes the caption onto the camera video that Meet sends, and mixes Scribe's voice into the mic Meet sends (page_hook.js) + settings bridge
- pages/       : LIVE sign recognition (live.html), landmark check (MediaPipe), TF.js model check, voice check (MediaPipe Text-to-Speech)
- common/      : preprocess.js, the browser copy of scribe_prep.py (keep them identical); segmenter.js cuts the live stream into single signs
- model/       : the trained week-4 winner (hybrid, seed 43, 68.23% test) in TF.js + labels.json (index -> sign) + check.json with Python's answers
- icons/       : the Scribe icon (scribe.svg 128 px, scribe-medium.svg 32/48 px, scribe-small.svg 16 px). The hand is the Lucide "hand" icon (ISC licence, LICENSE-lucide.txt)
- lib/         : MediaPipe tasks-vision 1.3.0 + holistic_landmarker.task, TensorFlow.js 4.22.0 + WASM backend (Apache-2.0)
- lib/mediapipe-audio/ : MediaPipe tasks-audio 1.4.0 (Apache-2.0). The voice model (~87 MB) is NOT in the repo: the voice check page downloads it once and caches it.
