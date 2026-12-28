Scribe Chrome extension (version in manifest.json). Load this folder in chrome://extensions with "Load unpacked".
- burnin/      : writes the caption onto the camera video that the meeting site sends (Meet, Teams, Zoom... : the list is in manifest.json), and mixes Scribe's voice into the mic it sends (page_hook.js) + settings bridge (bridge.js). Both run in every frame of the page, because Zoom's meeting is in an inner frame
- pages/       : LIVE sign recognition (live.html), landmark check (MediaPipe), TF.js model check, voice check (MediaPipe Text-to-Speech)
- common/      : preprocess.js, the browser copy of scribe_prep.py (keep them identical); segmenter.js cuts the live stream into single signs
- model/       : the trained week-4 winner (hybrid, seed 43, 68.23% test) in TF.js + labels.json (index -> sign) + check.json with Python's answers
- icons/       : the Scribe icon, an orange S with an offset dark outline (scribe.svg; scribe-small.svg for 16 px)
- lib/         : MediaPipe tasks-vision 1.3.0 + holistic_landmarker.task, TensorFlow.js 4.22.0 + WASM backend (Apache-2.0)
- lib/mediapipe-audio/ : MediaPipe tasks-audio 1.4.0 (Apache-2.0). The voice model (~87 MB) is NOT in the repo: the voice check page downloads it once and caches it.
