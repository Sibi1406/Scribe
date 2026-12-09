# Scribe — Week 1 guide (7 to 13 Dec)

This week has two jobs:
1. **Understand and prepare the data** (Kaggle notebook).
2. **Three quick "will this even work?" checks** (Chrome extension):
   - Can we write a caption like "HELLO" onto your Meet video so *everyone* sees it?
   - Does MediaPipe in the browser give the same kind of points as the Kaggle data?
   - Can our proposed model (hybrid 1D-CNN + Transformer) run inside Chrome?

I already tested all of this on my side (see "What I already checked" at the end). Your job is to run it on your own laptop and Kaggle account and note the results.

## What's in the package

| File | What it is |
|---|---|
| `scribe_week1_data.ipynb` | Kaggle notebook: looks at the data, prepares it, splits people into train/val/test |
| `scribe_week1_tfjs_export_check.ipynb` | Kaggle notebook: converts the model to the browser format |
| `scribe-spike-extension.zip` | The Chrome extension (unzip it first) |
| `scribe_prep.py` | The preprocessing code (the notebook also creates this) |

---

## Part A — Data notebook on Kaggle (about 30 minutes)

1. Go to **kaggle.com** and sign in.
2. Click **Create** (top left) → **New Notebook**.
3. In the notebook, click **File → Import Notebook**, choose `scribe_week1_data.ipynb` and click **Import**.
4. On the right side, find **Input** and click **+ Add Input**. Search for **asl-signs** and choose the competition **"Google - Isolated Sign Language Recognition"**. Click the **+** next to it.
5. Click **Run All** (the ▶▶ button at the top). Wait until every cell has finished (about 5 minutes).
6. Read the outputs from top to bottom. Each step has a short explanation above it.
7. If it all worked, go to the second cell, change `QUICK_RUN = True` to `QUICK_RUN = False` and click **Run All** again (20 to 30 minutes, it reads all 94,477 clips).
8. Click **Save Version** (top right) → **Save & Run All (Commit)**. This keeps the prepared files so next week's training notebook can use them.

**Write down for your report:** number of clips, the "frames per clip" chart, how often hands are missing, which people are in test/validation, and the sanity-check accuracy.

---

## Part B — Install the Chrome extension (5 minutes)

1. Download `scribe-spike-extension.zip` and **unzip** it (right-click → *Extract All*). You get a folder called `scribe-spike-extension`.
2. Open Chrome and type `chrome://extensions` in the address bar, then press Enter.
3. Turn on **Developer mode** (switch at the top right).
4. Click **Load unpacked** and choose the `scribe-spike-extension` folder (the one that contains `manifest.json`).
5. "Scribe spike (week 1)" now appears in the list. Click the **puzzle-piece icon** next to the address bar and **pin** it so it's easy to click.

Use your **personal** Google account, because college accounts may block extensions.

---

## Part C — Check 1: "HELLO" on your Meet video

1. Click the Scribe icon. Tick **Burn caption into my Meet video**. The text box says HELLO (you can change it).
2. Go to **meet.google.com** and start a new meeting.
3. You should see **HELLO** in a dark box at the bottom of your video.
   - In your own preview the word may look **backwards**. That's normal: Meet shows *you* a mirror image. Other people see it the right way.
4. **Best test:** join the same meeting from your phone (or ask a friend). On the phone, your video should show HELLO the right way round. ✅
5. Untick the box in the popup → the caption disappears from the video.

If you tick the box *after* joining, turn your Meet camera off and on once.

**Write down:** does the other device see HELLO? (yes/no, and a screenshot for your report)

---

## Part D — Check 2: Browser landmarks vs Kaggle data

1. Click the Scribe icon → **Open landmark check**. A new tab opens.
2. Click **Start camera** and allow the camera. Wait a few seconds for it to load.
3. You should see dots on your face, shoulders (yellow) and hands (blue = what MediaPipe calls "left hand", pink = "right hand"). The grey box shows the speed (fps).
4. Sit like you would in a meeting, with your upper body and hands in view.
5. Type the sign name (e.g. `hello`), click **Record a clip**, wait for **SIGN NOW**, and sign. Record **3 to 5 clips**.
6. Click **Download all clips**. A file named `scribe_recording_....json` goes to your Downloads folder.
7. In your Kaggle data notebook: **+ Add Input → Upload → New Dataset**, upload that file, give it any name, click **Create**. Then run the last code cell (Step 8) again.

It prints three results:
- **(a)** Python and the browser prepare the data identically → should say **PASS**.
- **(b)** Your hands are labelled the same way as in the Kaggle data → **MATCH**, or it tells you a mirror flip is needed (that's an easy fix, already written: `sp.mirror()`).
- **(c)** Your body size after normalisation looks like Kaggle's (both numbers close).

**Write down:** fps, and the three results.

---

## Part E — Check 3: Does the model run in Chrome?

1. Click the Scribe icon → **Open TF.js model check** → click **Run check**.
2. After 10 to 30 seconds it should say **RESULT: PASS** and show the time per prediction (in ms) for `webgl` (your graphics card) and `cpu`.
3. *(Optional, to prove it on Kaggle too)* Import `scribe_week1_tfjs_export_check.ipynb` into Kaggle the same way as Part A. Turn **Settings → Internet → On**, click **Run All**. Download `scribe_tfjs_model.zip` from the Output panel, unzip it **into the extension's `model` folder** (replace the files), go to `chrome://extensions`, click the **reload** ↻ icon on Scribe, and run the check again.

**Write down:** the `webgl` time in ms. Under about 50 ms is great for live captions.

---

## If something goes wrong
- **Extension error on `chrome://extensions`:** make sure you selected the folder that directly contains `manifest.json`.
- **Landmark page stays on "Loading":** wait 10 seconds. If still stuck, right-click the page → **Inspect** → **Console** and send me a screenshot.
- **HELLO doesn't show in Meet:** reload the Meet tab after ticking the box. Check the console (right-click → Inspect → Console) for lines starting with `[Scribe]`.
- **Kaggle can't find the data:** you skipped step A4 (Add Input).

Send me any error message or screenshot and I'll fix it.

---

## Simple explanation of a few words
- **Landmarks:** dots that MediaPipe puts on your fingers, lips and shoulders, given as x, y numbers for each video frame.
- **Normalisation:** moving and resizing the dots so it doesn't matter where you sit or how big you are on camera.
- **Signer-wise split:** the people in the test group are never shown to the model during training, so the score is honest.
- **TF.js (TensorFlow.js):** lets a trained model run inside Chrome, with no server.
- **Burn-in:** drawing the caption directly onto your video, like subtitles on a film.

## What I already checked (on my side, 7 Dec)
- Python and browser preprocessing give the same numbers (difference less than 0.00001).
- The hybrid model (1.34 million parameters, about 5 MB) converts to TF.js and gives the same answers in Chrome as in Python. Two fixes were needed and are already in the files: the converter needs its own Python with TensorFlow 2.19, and the extension must use TF.js's "es2017" file because Chrome extensions block the default one.
- The "HELLO" burn-in works on a test page with a fake camera. It still needs a real Meet call (Part C).
- The data notebook runs from start to end on a small fake copy of the dataset. The real data has not been run yet (Part A).
