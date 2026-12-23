// The shape of the cove: a sloping beach, a level camp, an uneven forest floor, and
// headlands that shelter it on three sides. The rules stay flat; this is what you see.
import { LAND, shoreAt } from '../rules/world.js';
import { mix, smoothstep } from './curve.js';

export const GROUND = { size: 260, segments: 260 };
export const CAMP_HEIGHT = 1.05;

const scatter = (i, j) => {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + 1274126177;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth random hills between -1 and 1. */
export function noise(x, z) {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [x - i, z - j];
  const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const [a, b] = [ease(u), ease(v)];
  return mix(mix(scatter(i, j), scatter(i + 1, j), a), mix(scatter(i, j + 1), scatter(i + 1, j + 1), a), b) * 2 - 1;
}

/** How far inland a spot is, in metres. Negative is out at sea. */
export const inland = (x, z) => shoreAt(Math.max(-56, Math.min(56, x))) - z;

/** Height above the calm sea, in metres. */
export function heightAt(x, z) {
  const s = inland(x, z);
  let h = s < 0 ? -2.9 * (1 - Math.exp(s / 22)) + 0.02 * s : 1.45 * (1 - Math.exp(-s / 11));
  h += smoothstep(12, 42, s) * (1.5 + 1.0 * noise(x / 19, z / 19) + 0.35 * noise(x / 8 + 40, z / 8));

  const beyond = Math.hypot(x - LAND.x, z - LAND.z) - LAND.radius;
  if (beyond > -2) {
    const hills = 12 + 6 * noise(x / 34 + 9, z / 34) + 2.6 * noise(x / 13, z / 13 + 5);
    const crags = 1.6 * Math.abs(noise(x / 6.5, z / 6.5 + 70));
    h += smoothstep(-1, 18, beyond) * smoothstep(-12, 9, s) * (hills - crags);
  }
  const fromCamp = Math.hypot(x, z);
  return fromCamp < 10 ? mix(CAMP_HEIGHT, h, smoothstep(4.3, 10, fromCamp)) : h;
}

export function slopeAt(x, z, d = 0.5) {
  return Math.hypot(heightAt(x + d, z) - heightAt(x - d, z), heightAt(x, z + d) - heightAt(x, z - d)) / (2 * d);
}
