// Day follows night for as long as anyone stays. All of it comes from the clock, so nothing
// about the time or the weather ever needs sending.
import { curve } from '../nature/curve.js';
import { between } from './random.js';
import { SETTINGS as S } from './settings.js';

export const DAY = S.dayLength;
export const SUNRISE = S.dayLength + S.nightLength;
export const CYCLE = SUNRISE + S.morningLength;

/** Which night this is, how far into its day and night, and what part of the day. */
export function partOf(time) {
  const night = Math.floor(time / CYCLE);
  const into = time - night * CYCLE;
  return { night, into, part: into < DAY ? 'day' : into < SUNRISE ? 'night' : 'morning' };
}

// The first night is stormy and the second is clear. After that they vary.
const KINDS = [1, 0, 0.55, 0, 1, 0.2];
export const storminess = (night) => KINDS[night % KINDS.length];

const flat = (y) => [[0, y], [CYCLE, y]];
const LINES = {
  cloud: {
    calm: curve([[0, 0.34], [DAY * 0.5, 0.36], [DAY, 0.3], [DAY + 90, 0.14], [SUNRISE - 60, 0.16], [SUNRISE + 60, 0.4], [CYCLE, 0.34]]),
    storm: curve([[0, 0.34], [DAY * 0.6, 0.38], [DAY + 5, 0.45], [DAY + 90, 0.95], [SUNRISE - 150, 0.95], [SUNRISE - 35, 0.6], [SUNRISE, 0.5], [SUNRISE + 150, 0.36], [CYCLE, 0.34]]),
  },
  wind: {
    calm: curve([[0, 0.22], [DAY, 0.16], [DAY + 100, 0.12], [SUNRISE, 0.14], [CYCLE, 0.22]]),
    storm: curve([[0, 0.22], [DAY - 80, 0.26], [DAY + 80, 0.85], [SUNRISE - 130, 0.9], [SUNRISE - 20, 0.25], [CYCLE, 0.22]]),
  },
  mist: {
    calm: curve([[0, 0.05], [DAY * 0.8, 0.08], [DAY + 120, 0.14], [SUNRISE - 30, 0.42], [SUNRISE + 90, 0.24], [CYCLE, 0.05]]),
    storm: curve([[0, 0.05], [DAY * 0.7, 0.1], [DAY + 60, 0.55], [SUNRISE - 60, 0.6], [SUNRISE, 0.35], [SUNRISE + 200, 0.08], [CYCLE, 0.05]]),
  },
  rain: {
    calm: curve(flat(0)),
    storm: curve([[DAY + 10, 0], [DAY + 70, 0.85], [DAY + 180, 1], [SUNRISE - 110, 0.7], [SUNRISE - 45, 0]]),
  },
};

export function weatherAt(time) {
  const { night, into } = partOf(time);
  const k = storminess(night);
  const line = ({ calm, storm }, amount) => calm(into) + (storm(into) - calm(into)) * amount;
  return {
    cloud: line(LINES.cloud, k),
    wind: line(LINES.wind, k),
    mist: line(LINES.mist, k),
    rain: line(LINES.rain, Math.max(0, (k - 0.3) / 0.7)), // light cloud brings no rain
  };
}

const known = new Map();
/** Gusts of wind on one stormy night, as { at, angle }. `angle` is where the wind comes from. */
export function gustsFor(seed, night) {
  const key = `${seed}/${night}`;
  if (known.has(key)) return known.get(key);
  const gusts = [];
  if (storminess(night) > 0.4) {
    const holder = { rng: (Math.imul(seed | 0, 31) + Math.imul(night, 7919)) | 0 };
    const last = night * CYCLE + SUNRISE - 100;
    let angle = between(holder, 0, Math.PI * 2);
    for (let at = night * CYCLE + DAY + 45; at < last; at += between(holder, S.gust.gapMin, S.gust.gapMax)) {
      gusts.push({ at, angle });
      angle = (angle + between(holder, Math.PI / 3, (Math.PI * 5) / 3)) % (Math.PI * 2);
    }
  }
  if (known.size > 200) known.clear();
  known.set(key, gusts);
  return gusts;
}
