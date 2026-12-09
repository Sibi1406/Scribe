"""Scribe models. All take input (SEQ_LEN, N_FEATURES) with padded frames = all zeros,
and output 250 class probabilities. Keep layers TF.js-friendly (checked in week 1)."""
import keras
from keras import layers, ops


def frame_mask(inp):
    """1.0 for real frames, 0.0 for padding (padding frames are all zeros)."""
    return ops.cast(ops.sum(ops.abs(inp), axis=-1) > 0, "float32")


def masked_mean(x, ok):
    w = ok[:, :, None]
    return ops.sum(x * w, axis=1) / (ops.sum(w, axis=1) + 1e-6)


def stem(inp, dim):
    x = layers.Dense(dim, use_bias=False)(inp)
    return layers.BatchNormalization(momentum=0.95)(x)


def head(x, n_classes, drop=0.3):
    x = layers.Dropout(drop)(x)
    return layers.Dense(n_classes, activation="softmax", name="probs")(x)


def conv_block(x, dim, kernel=17, drop=0.1):
    """1D-CNN block: looks at `kernel` neighbouring frames (short movements)."""
    skip = x
    x = layers.Dense(dim * 2)(x)
    x = layers.Activation("swish")(x)
    x = layers.DepthwiseConv1D(kernel, padding="same", use_bias=False)(x)
    x = layers.BatchNormalization(momentum=0.95)(x)
    x = layers.Dense(dim)(x)
    x = layers.Dropout(drop)(x)
    return layers.Add()([skip, x])


def transformer_block(x, dim, heads=4, drop=0.1, mask=None):
    """Attention block: every frame can look at every other frame (long-range context)."""
    h = layers.LayerNormalization(epsilon=1e-6)(x)
    h = layers.MultiHeadAttention(heads, dim // heads, dropout=drop)(h, h, attention_mask=mask)
    x = layers.Add()([x, layers.Dropout(drop)(h)])
    h = layers.LayerNormalization(epsilon=1e-6)(x)
    h = layers.Dense(dim * 2, activation="swish")(h)
    h = layers.Dense(dim)(h)
    return layers.Add()([x, layers.Dropout(drop)(h)])


# ---- Baseline 1: LSTM --------------------------------------------------------------------
def build_lstm(seq_len, n_feat, n_classes, dim=192, units=192):
    inp = keras.Input((seq_len, n_feat), name="landmarks")
    ok = frame_mask(inp)
    x = stem(inp, dim)
    x = layers.LSTM(units, return_sequences=True, dropout=0.1)(x)
    x = layers.LSTM(units, return_sequences=True, dropout=0.1)(x)
    # Padding comes AFTER the real frames, so it cannot change the LSTM's outputs on real
    # frames; we average only those.
    return keras.Model(inp, head(masked_mean(x, ok), n_classes), name="lstm")


# ---- Baseline 2: 1D-CNN ------------------------------------------------------------------
def build_cnn(seq_len, n_feat, n_classes, dim=192, n_blocks=6):
    inp = keras.Input((seq_len, n_feat), name="landmarks")
    ok = frame_mask(inp)
    x = stem(inp, dim)
    for _ in range(n_blocks):
        x = conv_block(x, dim)
    return keras.Model(inp, head(masked_mean(x, ok), n_classes), name="cnn1d")


# ---- Proposed: hybrid 1D-CNN + Transformer (trained in week 3) -----------------------------
def build_hybrid(seq_len, n_feat, n_classes, dim=192, n_blocks=2):
    inp = keras.Input((seq_len, n_feat), name="landmarks")
    ok = frame_mask(inp)
    mask = ops.cast(ok[:, None, :] * ok[:, :, None], "bool")
    x = stem(inp, dim)
    for _ in range(n_blocks):
        x = conv_block(x, dim); x = conv_block(x, dim)
        x = transformer_block(x, dim, mask=mask)
    return keras.Model(inp, head(masked_mean(x, ok), n_classes), name="hybrid")


BUILDERS = {"lstm": build_lstm, "cnn": build_cnn, "hybrid": build_hybrid}
