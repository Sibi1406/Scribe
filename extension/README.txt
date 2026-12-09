Scribe spike extension (week 1). Load this folder in chrome://extensions with "Load unpacked".
- burnin/      : writes the caption onto the camera video that Meet sends (page_hook.js) + settings bridge
- pages/       : landmark check (MediaPipe) and TF.js model check
- common/      : preprocess.js, the browser copy of scribe_prep.py (keep them identical)
- model/       : the converted test model (untrained) + check.json with Python's answers
- lib/         : MediaPipe tasks-vision 1.3.0 + holistic_landmarker.task, TensorFlow.js 4.22.0 + WASM backend (Apache-2.0)
