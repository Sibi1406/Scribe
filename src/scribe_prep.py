"""Scribe shared preprocessing (Python side).

The browser copy of this logic is extension/common/preprocess.js.
If you change anything here, change it there too and re-run the parity check.
"""
import json
import warnings
import numpy as np
import pandas as pd

ROWS_PER_FRAME = 543  # face 468 + left hand 21 + pose 33 + right hand 21
FACE0, LH0, POSE0, RH0 = 0, 468, 489, 522

# 40 lip points (MediaPipe face mesh indices)
LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 146, 91, 181, 84, 17,
        314, 405, 321, 375, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 95, 88,
        178, 87, 14, 317, 402, 318, 324, 308]
# upper-body pose points: nose, shoulders, elbows, wrists (hips are often off-screen on a webcam)
POSE = [0, 11, 12, 13, 14, 15, 16]

KEEP = (
    [FACE0 + i for i in LIPS]
    + [LH0 + i for i in range(21)]
    + [POSE0 + i for i in POSE]
    + [RH0 + i for i in range(21)]
)
N_POINTS = len(KEEP)  # 89
# positions of useful points inside KEEP
P_LIPS = slice(0, 40)
P_LH = slice(40, 61)
P_POSE = slice(61, 68)
P_RH = slice(68, 89)
P_NOSE, P_LSH, P_RSH = 61, 62, 63  # pose 0, 11, 12

SEQ_LEN = 64      # frames fed to the model (set after looking at the frame-count histogram)
USE_Z = False     # MediaPipe z is noisy; start with x, y only
N_COORDS = 3 if USE_Z else 2
N_FEATURES = N_POINTS * N_COORDS * 2   # positions + velocities = 356


def load_raw(path):
    """Read one Kaggle parquet file -> float32 array (frames, 543, 3), NaN where missing."""
    df = pd.read_parquet(path, columns=["x", "y", "z"])
    n_frames = len(df) // ROWS_PER_FRAME
    return df.values.reshape(n_frames, ROWS_PER_FRAME, 3).astype(np.float32)


def select(raw):
    """(frames, 543, 3) -> (frames, 89, 3): keep only the points Scribe uses."""
    return raw[:, KEEP, :]


def normalize(seq):
    """Center on the shoulder midpoint and scale each axis by body size.

    seq: (frames, 89, 3) of raw MediaPipe coordinates (0..1 image units, NaN = missing).
    x is divided by shoulder width and y by the nose-to-shoulder height, so the camera
    aspect ratio (phone portrait vs laptop landscape) and distance to camera cancel out.
    Returns (frames, 89, N_COORDS) with NaN kept as NaN.
    """
    xy = seq[..., :N_COORDS].astype(np.float32)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN slices are expected
        lsh, rsh, nose = xy[:, P_LSH], xy[:, P_RSH], xy[:, P_NOSE]
        mid = np.nanmean((lsh + rsh) / 2, axis=0)                       # (C,)
        sw = np.nanmean(np.abs(lsh[:, 0] - rsh[:, 0]))                  # shoulder width (x)
        sh = np.nanmean(np.abs(mid[1] - nose[:, 1]))                    # nose-to-shoulder height (y)
    if not np.all(np.isfinite(mid)) or not np.isfinite(sw) or sw < 1e-3:
        # fallback: no usable shoulders in this clip
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            mid = np.nanmean(xy.reshape(-1, N_COORDS), axis=0)
            sw = sh = float(np.nanstd(xy.reshape(-1, N_COORDS)[:, :2]))
    if not np.isfinite(sh) or sh < 1e-3:
        sh = sw
    mid = np.nan_to_num(mid)
    scale = np.array([sw, sh] + ([sw] if USE_Z else []), dtype=np.float32)
    scale = np.where(np.isfinite(scale) & (scale > 1e-3), scale, 1.0)
    return (xy - mid) / scale


def resize_time(x, length=SEQ_LEN):
    """Pad with zeros (at the end) or evenly sample down to `length` frames."""
    n = x.shape[0]
    if n > length:
        idx = np.floor(np.arange(length) * (n - 1) / (length - 1) + 0.5).astype(int)  # = JS Math.round
        return x[idx], length
    out = np.zeros((length,) + x.shape[1:], dtype=np.float32)
    out[:n] = x
    return out, n


def features(seq, length=SEQ_LEN):
    """Full pipeline for one clip: (frames, 89, 3) raw subset -> (length, N_FEATURES) model input.

    Positions and frame-to-frame velocity; missing points become 0; padded frames are all 0.
    """
    return features_from_norm(normalize(seq), length)


def features_from_norm(pos, length=SEQ_LEN):
    """Second half of features(): already-normalised (frames, 89, N_COORDS) -> (length, N_FEATURES)."""
    pos, n = resize_time(pos, length)
    vel = np.zeros_like(pos)
    vel[1:n] = pos[1:n] - pos[: n - 1]
    feat = np.concatenate([pos.reshape(length, -1), vel.reshape(length, -1)], axis=1)
    feat = np.nan_to_num(feat, nan=0.0, posinf=0.0, neginf=0.0)
    feat[n:] = 0.0
    return feat.astype(np.float32)


def config_dict():
    return {
        "rows_per_frame": ROWS_PER_FRAME, "keep": KEEP, "lips": LIPS, "pose": POSE,
        "seq_len": SEQ_LEN, "use_z": USE_Z, "n_points": N_POINTS, "n_features": N_FEATURES,
        "nose": P_NOSE, "left_shoulder": P_LSH, "right_shoulder": P_RSH,
    }


def save_config(path):
    with open(path, "w") as f:
        json.dump(config_dict(), f, indent=1)


# ---- mirroring (left <-> right) -------------------------------------------------------
# Used for (1) mirror augmentation in training and (2) fixing the browser data if the
# week-1 check shows the browser and Kaggle disagree about which side is left.
LIP_PAIRS = [(61, 291), (185, 409), (40, 270), (39, 269), (37, 267), (146, 375), (91, 321),
             (181, 405), (84, 314), (78, 308), (191, 415), (80, 310), (81, 311), (82, 312),
             (95, 324), (88, 318), (178, 402), (87, 317)]
POSE_PAIRS = [(11, 12), (13, 14), (15, 16)]


def _mirror_perm():
    perm = list(range(N_POINTS))
    def swap(a, b):
        perm[a], perm[b] = b, a
    for a, b in LIP_PAIRS:
        swap(LIPS.index(a), LIPS.index(b))
    for a, b in POSE_PAIRS:
        swap(61 + POSE.index(a), 61 + POSE.index(b))
    for i in range(21):
        swap(40 + i, 68 + i)          # left hand <-> right hand
    return np.array(perm)


MIRROR_PERM = _mirror_perm()


def mirror(seq):
    """Flip a (frames, 89, 3) raw subset left<->right: x -> 1 - x and swap left/right points."""
    out = seq[:, MIRROR_PERM].copy()
    out[..., 0] = 1.0 - out[..., 0]
    return out


# ---- signing-hand flip (added in week 2) -------------------------------------------------
# About 40% of Kaggle clips are signed mainly with the LEFT hand. We mirror those clips so the
# signing hand is always the "right_hand" slot. The browser must do the same (preprocess.js).
def hand_counts(seq):
    """Number of frames in which each hand is seen: (left, right)."""
    lh = int((~np.isnan(seq[:, P_LH, 0])).any(axis=1).sum())
    rh = int((~np.isnan(seq[:, P_RH, 0])).any(axis=1).sum())
    return lh, rh


def dominant_flip(seq):
    """Mirror the clip if the left hand is seen in more frames than the right hand."""
    lh, rh = hand_counts(seq)
    return mirror(seq) if lh > rh else seq
