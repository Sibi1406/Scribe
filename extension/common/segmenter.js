// Cuts the live camera stream into single signs ("segments"), so each one can go to the model.
//
// Rule (simple and explainable):
//  - A sign STARTS when a hand is seen in START_FRAMES frames in a row.
//  - It ENDS when no hand has been seen for GAP_MS (the hands went down or out of view),
//    or when it has lasted MAX_MS (so a person who never lowers the hands still gets captions).
//  - A segment with fewer than MIN_HAND_FRAMES hand frames is ignored (a hand passing by).
//  - Week 6.2 (optional "still" input): a sign also ENDS when the hands stop moving for STILL_MS
//    (after at least MIN_SIGN_MS), and hands that are up but not moving do not start a sign.
//    So you don't have to drop your hands to your lap after every sign.
// The Kaggle clips also have frames with no hand, so short drop-outs inside a sign are kept.

export const SEG_DEFAULTS = {
  START_FRAMES: 2,     // hand frames in a row needed to start
  GAP_MS: 500,         // this long without hands = sign finished
  MAX_MS: 3000,        // longest single sign
  MIN_HAND_FRAMES: 3,  // shorter = ignored
  PRE_ROLL: 2,         // frames kept from just before the start
  STILL_MS: 450,       // hands not moving this long = sign finished (only if "still" is given)
  MIN_SIGN_MS: 600,    // ... but only after the sign has lasted this long
  MIN_MOVE_FRAMES: 2,  // right after a sign ended with still hands: a new piece needs this many moving frames
  AFTER_HOLD_MS: 1000, // ... if it starts within this time (1 moving frame = the hand relaxing, ignored)
};

export class Segmenter {
  constructor(opts = {}) {
    this.o = { ...SEG_DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.state = "idle";
    this.pre = [];          // recent frames while idle
    this.frames = [];       // frames of the current sign
    this.handRun = 0;       // hand frames in a row (while idle)
    this.handFrames = 0;    // hand frames inside the current sign
    this.startT = 0;
    this.lastHandT = 0;
    this.lastHandIdx = -1;  // index in this.frames of the last frame with a hand
    this.lastMoveIdx = -1;  // index in this.frames of the last frame where a hand was moving
    this.moveFrames = 0;    // frames inside the current sign where a hand was moving
    this.stillSince = null; // time the hands stopped moving (inside a sign)
  }

  get signing() { return this.state === "signing"; }

  /** Add one frame. frame = any object (kept as is); hand = true if a hand is seen; t = time in ms.
   *  Returns a finished segment {frames, startT, endT, handFrames, reason} or null. */
  push(frame, hand, t, still = undefined) {
    const o = this.o;
    if (this.state === "idle") {
      this.pre.push(frame);
      if (this.pre.length > o.PRE_ROLL + o.START_FRAMES) this.pre.shift();
      const starts = hand && still !== true; // resting (not moving) hands don't start a sign
      this.handRun = starts ? this.handRun + 1 : 0;
      if (this.handRun >= o.START_FRAMES) {
        this.state = "signing";
        this.frames = this.pre.slice();
        this.pre = [];
        this.handFrames = this.handRun;
        this.startT = t;
        this.lastHandT = t;
        this.lastMoveT = t;
        this.lastHandIdx = this.frames.length - 1;
        this.lastMoveIdx = this.lastHandIdx;
        this.moveFrames = 1;
        this.afterHold = t - (this.lastStillEndT ?? -1e9) < o.AFTER_HOLD_MS;
      }
      return null;
    }
    // signing
    this.frames.push(frame);
    if (hand) { this.handFrames++; this.lastHandT = t; this.lastHandIdx = this.frames.length - 1; }
    if (hand && still !== true) { this.lastMoveIdx = this.frames.length - 1; this.moveFrames++; this.lastMoveT = t; }
    if (t - this.lastHandT >= o.GAP_MS) return this._finish(t, "hands down");
    if (still === true && hand) {
      this.stillSince ??= t;
      if (t - this.stillSince >= o.STILL_MS && t - this.startT >= o.MIN_SIGN_MS) return this._finish(t, "hands still");
    } else this.stillSince = null;
    if (t - this.startT >= o.MAX_MS) return this._finish(t, "max length");
    return null;
  }

  /** The frames so far (for a live preview guess while signing). */
  current() { return this.signing ? this.frames.slice(0, this.lastHandIdx + 2) : null; }

  _finish(t, reason) {
    // drop the trailing no-hand frames (keep 1); after "hands still" also drop the held-still frames,
    // so the model sees the movement and not half a second of frozen hands
    const end = reason === "hands still" ? Math.min(this.lastHandIdx, this.lastMoveIdx) : this.lastHandIdx;
    const frames = this.frames.slice(0, end + 2);
    // lastMoveT = when the hands last moved (≈ when you finished the sign), for delay measurements
    const seg = { frames, startT: this.startT, endT: t, lastMoveT: this.lastMoveT ?? t, handFrames: this.handFrames, reason };
    const twitch = this.afterHold && this.moveFrames < this.o.MIN_MOVE_FRAMES;
    const tooShort = this.handFrames < this.o.MIN_HAND_FRAMES || twitch;
    const stillSigning = reason === "max length";
    this.reset();
    if (reason === "hands still") this.lastStillEndT = t;
    if (stillSigning) { this.handRun = this.o.START_FRAMES - 1; } // hands are still up: restart quickly
    if (tooShort && this.onDrop) this.onDrop(seg);
    return tooShort ? null : seg;
  }
}

/** True if a hand's wrist is above the "signing line" (shoulder height + line x shoulder width).
 *  Hands resting low (desk, lap) do not count. Returns {raised, lineY} (lineY in 0..1 image units or null). */
export function handRaised(res, line = 0.9) {
  const hands = [res.leftHandLandmarks?.[0], res.rightHandLandmarks?.[0]].filter(Boolean);
  const pose = res.poseLandmarks?.[0];
  const ls = pose?.[11], rs = pose?.[12];
  if (!ls || !rs) return { raised: hands.length > 0, lineY: null };
  const lineY = (ls.y + rs.y) / 2 + line * Math.abs(ls.x - rs.x);
  return { raised: hands.some((h) => h[0].y < lineY), lineY };
}
