// How sunlight scatters in air. Blue skies, white haze near the sun and red sunsets all
// come out of this, instead of being painted. Distances are in kilometres.
import { clamp01, smoothstep } from './curve.js';

const EARTH = 6360;
const TOP = 6460;
export const SUN_POWER = 20;
const AIR = [0.005802, 0.013558, 0.0331]; // scatters blue most
const HAZE = 0.0055;
const HAZE_LOST = 0.0062;
const OZONE = [0.00065, 0.001881, 0.000085]; // keeps twilight blue
const FORWARD = 0.78; // how strongly haze glows around the sun

const airAt = (h) => Math.exp(-h / 8);
const hazeAt = (h) => Math.exp(-h / 1.2);
const ozoneAt = (h) => Math.max(0, 1 - Math.abs(h - 25) / 15);
const toTop = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + TOP * TOP));

/** The share of red, green and blue sunlight that survives from space down to height `h`. */
function survives(h, mu) {
  const r = EARTH + h;
  const length = toTop(r, mu);
  const steps = 40;
  let [air, haze, ozone] = [0, 0, 0];
  let before = 0;
  for (let i = 1; i <= steps; i++) {
    const s = length * (i / steps) ** 2;
    const at = (s + before) / 2;
    const height = Math.max(0, Math.sqrt(r * r + at * at + 2 * r * at * mu) - EARTH);
    const ds = s - before;
    air += airAt(height) * ds;
    haze += hazeAt(height) * ds;
    ozone += ozoneAt(height) * ds;
    before = s;
  }
  // The sun slips below the edge of the world gradually.
  const edge = -Math.sqrt(1 - (EARTH / r) ** 2);
  const shown = smoothstep(edge - 0.014, edge + 0.014, mu);
  return AIR.map((a, c) => shown * Math.exp(-(a * air + HAZE_LOST * haze + OZONE[c] * ozone)));
}

// Worked out once: [height][angle of the sun].
const HEIGHTS = 24;
const ANGLES = 160;
const MU_LOW = -0.25;
const table = new Float32Array(HEIGHTS * ANGLES * 3);
for (let i = 0; i < HEIGHTS; i++)
  for (let j = 0; j < ANGLES; j++) {
    const u = j / (ANGLES - 1);
    table.set(survives(100 * (i / (HEIGHTS - 1)) ** 2.5, MU_LOW + (1 - MU_LOW) * u * u), (i * ANGLES + j) * 3);
  }

function look(h, mu, out) {
  const y = clamp01(Math.max(0, h) / 100) ** 0.4 * (HEIGHTS - 1);
  const x = Math.sqrt(clamp01((mu - MU_LOW) / (1 - MU_LOW))) * (ANGLES - 1);
  const [i, j] = [Math.min(HEIGHTS - 2, y | 0), Math.min(ANGLES - 2, x | 0)];
  const [fy, fx] = [y - i, x - j];
  const at = (i * ANGLES + j) * 3;
  for (let c = 0; c < 3; c++) {
    const a = table[at + c] * (1 - fx) + table[at + 3 + c] * fx;
    const b = table[at + ANGLES * 3 + c] * (1 - fx) + table[at + ANGLES * 3 + 3 + c] * fx;
    out[c] = a * (1 - fy) + b * fy;
  }
  return out;
}

/** Direct sunlight at the shore, as [red, green, blue]. */
export const sunColour = (sun) => look(0.01, sun.y, [0, 0, 0]).map((c) => c * SUN_POWER);

const lit = [0, 0, 0];
/** The colour of the sky in one direction, as [red, green, blue]. */
export function skyRadiance(view, sun, steps = 22) {
  const mu = Math.max(0.002, view.y); // below the horizon, carry on with the horizon's colour
  const flat = Math.hypot(view.x, view.z) || 1;
  const across = Math.sqrt(1 - mu * mu) / flat;
  const cos = view.x * across * sun.x + mu * sun.y + view.z * across * sun.z;
  const airPhase = 0.0597 * (1 + cos * cos);
  const g = FORWARD;
  const hazePhase = (0.0796 * (1 - g * g)) / Math.pow(Math.max(1e-4, 1 + g * g - 2 * g * cos), 1.5);

  const r = EARTH + 0.01;
  const length = toTop(r, mu);
  const out = [0, 0, 0];
  const through = [1, 1, 1];
  let before = 0;
  for (let i = 1; i <= steps; i++) {
    const s = length * (i / steps) ** 2.4;
    const at = (s + before) / 2;
    const ds = s - before;
    before = s;
    const here = Math.sqrt(r * r + at * at + 2 * r * at * mu);
    const h = here - EARTH;
    const sunMu = ((r + mu * at) * sun.y + at * (cos - mu * sun.y)) / here;
    look(h, sunMu, lit);
    const [air, haze, ozone] = [airAt(h), hazeAt(h), ozoneAt(h)];
    // Light that has bounced more than once arrives from everywhere, and lingers after sunset.
    const again = 0.052 * smoothstep(-0.16, 0.35, sunMu);
    for (let c = 0; c < 3; c++) {
      const lost = AIR[c] * air + HAZE_LOST * haze + OZONE[c] * ozone;
      const scattered = lit[c] * (AIR[c] * air * airPhase + HAZE * haze * hazePhase) + again * (AIR[c] * air + HAZE * haze);
      const passes = Math.exp(-lost * ds);
      out[c] += (through[c] * scattered * (1 - passes)) / Math.max(1e-9, lost);
      through[c] *= passes;
    }
  }
  return out.map((c) => c * SUN_POWER);
}

// Light from the whole sky onto level ground depends only on how high the sun is.
const FROM = -20;
const TO = 60;
const domeTable = Array.from({ length: (TO - FROM) * 2 + 1 }, (_, i) => {
  const e = ((FROM + i / 2) * Math.PI) / 180;
  const sun = { x: 0, y: Math.sin(e), z: Math.cos(e) };
  const sum = [0, 0, 0];
  const [rings, spokes] = [6, 10];
  for (let a = 0; a < rings; a++)
    for (let b = 0; b < spokes; b++) {
      const y = Math.sqrt((a + 0.5) / rings);
      const turn = ((b + 0.5) / spokes) * Math.PI * 2;
      const across = Math.sqrt(1 - y * y);
      skyRadiance({ x: Math.sin(turn) * across, y, z: Math.cos(turn) * across }, sun, 14).forEach((c, k) => (sum[k] += c));
    }
  return sum.map((c) => (c * Math.PI) / (rings * spokes));
});

/** All the light the sky sheds on level ground, as [red, green, blue]. */
export function domeLight(sun) {
  const x = clamp01(((Math.asin(sun.y) * 180) / Math.PI - FROM) / (TO - FROM)) * (domeTable.length - 1);
  const i = Math.min(domeTable.length - 2, x | 0);
  return domeTable[i].map((c, k) => c + (domeTable[i + 1][k] - c) * (x - i));
}
