"""Scribe models. All take input (SEQ_LEN, N_FEATURES) with padded frames = all zeros,
and output 250 class probabilities. Keep layers TF.js-friendly (checked in week 1)."""
import keras
from keras import layers, ops


@keras.saving.register_keras_serializable(package="scribe")
class PositionEmbedding(layers.Layer):
    """Adds a learned vector for each frame position (0..seq_len-1).

    Attention by itself does not know which frame came first; this tells it.
    """
    def __init__(self, seq_len, dim, **kw):
        super().__init__(**kw)
        self.seq_len, self.dim = seq_len, dim

    def build(self, input_shape):
        self.pos = self.add_weight(name="pos", shape=(1, self.seq_len, self.dim),
                                   initializer=keras.initializers.RandomNormal(stddev=0.02))

    def call(self, x):
        return x + self.pos

    def get_config(self):
        return {**super().get_config(), "seq_len": self.seq_len, "dim": self.dim}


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


# ---- Baseline 3: Transformer --------------------------------------------------------------
def build_transformer(seq_len, n_feat, n_classes, dim=192, n_blocks=4):
    inp = keras.Input((seq_len, n_feat), name="landmarks")
    ok = frame_mask(inp)
    mask = ops.cast(ok[:, None, :] * ok[:, :, None], "bool")   # real frames only look at real frames
    x = stem(inp, dim)
    x = PositionEmbedding(seq_len, dim)(x)
    for _ in range(n_blocks):
        x = transformer_block(x, dim, mask=mask)
    x = layers.LayerNormalization(epsilon=1e-6)(x)
    return keras.Model(inp, head(masked_mean(x, ok), n_classes), name="transformer")


# ---- Proposed: hybrid 1D-CNN + Transformer ------------------------------------------------
# Each stage = two 1D-CNN blocks (short movements: a hand twist, a tap) followed by one
# Transformer block (how those movements relate across the whole sign).
def build_hybrid(seq_len, n_feat, n_classes, dim=192, n_blocks=2, kernel=17):
    inp = keras.Input((seq_len, n_feat), name="landmarks")
    ok = frame_mask(inp)
    mask = ops.cast(ok[:, None, :] * ok[:, :, None], "bool")
    x = stem(inp, dim)
    for _ in range(n_blocks):
        x = conv_block(x, dim, kernel); x = conv_block(x, dim, kernel)
        x = transformer_block(x, dim, mask=mask)
    return keras.Model(inp, head(masked_mean(x, ok), n_classes), name="hybrid")


def build_hybrid_deep(seq_len, n_feat, n_classes):
    """Tuning variant: 3 stages instead of 2 (more layers)."""
    return build_hybrid(seq_len, n_feat, n_classes, dim=192, n_blocks=3)


def build_hybrid_wide(seq_len, n_feat, n_classes):
    """Tuning variant: 256 numbers per frame inside the model instead of 192."""
    return build_hybrid(seq_len, n_feat, n_classes, dim=256, n_blocks=2)


BUILDERS = {"lstm": build_lstm, "cnn": build_cnn, "transformer": build_transformer,
            "hybrid": build_hybrid, "hybrid_deep": build_hybrid_deep, "hybrid_wide": build_hybrid_wide}
