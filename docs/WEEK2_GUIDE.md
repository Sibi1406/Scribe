# Scribe — Week 2 guide: the first two models

**Goal this week:** train the two baseline models, an **LSTM** and a **1D-CNN**, and get their first honest scores on people they have never seen. These are the "existing methods" that your hybrid model must beat in week 3.

## What's new this week (simple explanation)

1. **Signing-hand flip.** Week 1 showed that about 40% of clips are signed mainly with the left hand. We mirror those clips so the signing hand is always in the same place. The model then learns one version of each sign instead of two. Chrome will do the same flip later (it's already added to `preprocess.js`).
2. **Augmentation.** Every time the model sees a training clip, the clip is changed a little: a bit faster or slower, a few frames dropped, slightly turned, resized or moved. This stops the model from memorising exact recordings.
3. **Speed matching.** Your laptop gives about 9 fps. So 40% of training clips are thinned to every 2nd or 3rd frame (about 10 to 15 fps). The notebook also reports a **10 fps test score**, which shows how the model will do on your laptop.
4. **Two models, same rules.** Both models use the same data, the same people split, the same number of epochs and the same seed, so the comparison is fair.
5. **Experiment log.** Every run adds one row to `experiment_log.csv`. Week 3 and week 4 add to the same file, and it becomes your results table.

## Step by step on Kaggle

1. Kaggle → **Create → New Notebook** → **File → Import Notebook** → choose `scribe_week2_train_baselines.ipynb`.
2. Right panel → **Settings → Accelerator → GPU T4 x2** (or GPU P100).
3. Right panel → **Input → + Add Input → Your Work → Notebooks** → pick your **week 1 notebook** → click **+**.
4. Leave `QUICK_TEST = True` and click **Run All**. It takes about 5 to 10 minutes. Scores will be low, because it only uses 5,000 clips for 2 epochs. This run just checks that everything works.
5. If there are no red errors, change `QUICK_TEST = True` to `QUICK_TEST = False`.
6. Click **Save Version → Save & Run All (Commit) → Save**. It runs in the background for about 1 to 2 hours, so you can close the browser.
7. When it finishes, open the saved version, go to the **Output** tab, and send me the **results table** (Step 5) and the **most confused signs**.

## What scores to expect (rough guide)

- The week 1 check model got 34.6%.
- Baselines on unseen people usually land somewhere around **55 to 75%** on this dataset. Lower is fine. Above 34.6% means the models are learning from time and movement, not just averages.
- The **10 fps** score will be a bit lower than the normal score. How much lower tells us whether the speed matching worked.

## Words in this notebook

| Word | Simple meaning |
| --- | --- |
| Epoch | One full pass over all training clips |
| Validation accuracy | Score on the 3 validation people, used to pick the best epoch |
| Test accuracy | Score on the 4 test people, checked once at the end. This is the honest number. |
| Top-5 | The right sign is among the model's 5 best guesses |
| Macro F1 | Like accuracy, but every sign counts equally, so hard signs can't hide |
| Overfitting | The model memorises training clips; train accuracy goes up while validation stays flat |
| Learning rate schedule | The model takes big learning steps at first and smaller ones later (cosine decay) |
| Label smoothing | Tells the model not to be 100% sure, which usually helps on new people |

## Files

| File | What it is |
| --- | --- |
| `scribe_week2_train_baselines.ipynb` | The training notebook |
| `scribe_prep.py` | Preprocessing (week 1 + signing-hand flip). The notebook writes this itself. |
| `scribe_models.py` | LSTM, 1D-CNN and the hybrid (for week 3). The notebook writes this itself. |
| `preprocess.js` | Browser copy with the same flip (also updated inside the extension) |
