// The sea. The same list of waves moves the drawn water, so what is tested is what is seen.
import { weatherAt } from '../rules/calendar.js';
import { smoothstep } from './curve.js';
import { heightAt } from './terrain.js';

const GRAVITY = 9.8;
// [length in metres, height, degrees away from straight towards the beach, starting point]
export const WAVES = [
  [29, 0.17, 6, 0.3], [19, 0.115, -14, 2.1], [12.5, 0.075, 19, 4.4], [8.3, 0.05, -31, 1.2],
  [5.4, 0.032, 38, 5.6], [3.5, 0.021, -47, 3.3], [2.3, 0.013, 61, 0.9],
].map(([length, height, turn, start]) => {
  const k = (Math.PI * 2) / length;
  const a = (turn * Math.PI) / 180;
  return { height, start, kx: Math.sin(a) * k, kz: -Math.cos(a) * k, k, speed: Math.sqrt(GRAVITY * k) };
});

/** Taller waves as the wind gets up. */
export const seaStateAt = (t) => 0.5 + 1.25 * weatherAt(t).wind;

/** The rise and fall of the water's edge as each wave runs up the sand and slides back. */
export function seaLevelAt(t) {
  const reach = 0.7 + 0.45 * weatherAt(t).wind;
  return reach * (0.075 * Math.sin(t * 0.67) + 0.03 * Math.sin(t * 1.03 + 1.3)) + 0.03;
}

export function waveHeight(x, z, t) {
  const shallows = smoothstep(0, 2.4, -heightAt(x, z));
  let h = 0;
  for (const w of WAVES) h += w.height * Math.sin(w.kx * x + w.kz * z - w.speed * t + w.start);
  return h * seaStateAt(t) * shallows + seaLevelAt(t);
}
