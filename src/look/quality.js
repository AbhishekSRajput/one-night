// Keeps the game smooth by drawing fewer pixels when a computer cannot keep up.
const MOST_PIXELS = 1.85e6; // a little under full HD
const LOWEST = 0.6;
const WINDOW = 90; // frames to average over

export const sharpest = (width, height, screen) => Math.min(screen, Math.sqrt(MOST_PIXELS / (width * height)));

export class Quality {
  constructor(ratio) {
    this.reset(ratio);
  }

  reset(ratio) {
    this.ratio = ratio;
    this.settled = false;
    this.before = null; // the average before the last change
    this.clear();
  }

  clear() {
    this.sum = 0;
    this.count = 0;
  }

  /** Call once a frame. Returns the new sharpness when it should change, otherwise null. */
  frame(seconds) {
    if (this.settled || seconds > 0.25) return null;
    this.sum += seconds;
    if (++this.count < WINDOW) return null;
    const average = this.sum / this.count;
    this.clear();
    if (this.before && average > this.before.average * 0.93) {
      // Fewer pixels did not help, so something else sets the pace. Put the sharpness back.
      this.settled = true;
      this.ratio = this.before.ratio;
      return this.ratio;
    }
    if (average < 1 / 52 || this.ratio <= LOWEST) return null;
    this.before = { average, ratio: this.ratio };
    this.ratio = Math.max(LOWEST, this.ratio * 0.86);
    return this.ratio;
  }
}
