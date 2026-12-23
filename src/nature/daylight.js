// One evening: where the sun and moon are, the weather, and the light they add up to.
// Everything follows from the game clock, so both players see the same sky.
import { SETTINGS as S } from '../rules/settings.js';
import { SUN_POWER, domeLight, sunColour } from './atmosphere.js';
import { clamp01, curve, mix, smoothstep } from './curve.js';

const DAY = S.dayLength;
const END = S.dayLength + S.stormLength;
const RAD = Math.PI / 180;

// Degrees above the horizon, and degrees round from straight out to sea (left is negative).
const sunHeight = curve([[0, 33], [DAY * 0.55, 13], [DAY - 160, 3.2], [DAY - 5, 0], [DAY + 55, -1.1], [DAY + 115, -5.6], [DAY + 172, -12.4], [END - 112, -2.3], [END, 0.9]]);
const sunTurn = curve([[0, 14], [DAY, -32], [DAY + 80, -36], [DAY + 180, 0], [END - 90, 34], [END, 38]]);
const moonHeight = curve([[DAY, 20], [END, 42]]);
const moonTurn = curve([[DAY, 24], [END, -12]]);

const cloud = curve([[0, 0.34], [DAY * 0.6, 0.38], [DAY + 5, 0.45], [DAY + 90, 0.95], [END - 150, 0.95], [END - 35, 0.6], [END, 0.5]]);
const rain = curve([[DAY + 10, 0], [DAY + 70, 0.85], [DAY + 180, 1], [END - 110, 0.7], [END - 45, 0]]);
const wind = curve([[0, 0.22], [DAY - 80, 0.26], [DAY + 80, 0.85], [END - 130, 0.9], [END - 20, 0.25]]);
const mist = curve([[0, 0.05], [DAY * 0.7, 0.1], [DAY + 60, 0.55], [END - 60, 0.6], [END, 0.35]]);

const aim = (height, turn) => ({
  x: Math.sin(turn * RAD) * Math.cos(height * RAD),
  y: Math.sin(height * RAD),
  z: Math.cos(turn * RAD) * Math.cos(height * RAD),
});

export const sunAt = (t) => aim(sunHeight(t), sunTurn(t));
export const moonAt = (t) => aim(moonHeight(t), moonTurn(t));
export const weatherAt = (t) => ({ cloud: cloud(t), rain: rain(t), wind: wind(t), mist: mist(t) });

const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const MOONLIGHT = [0.1, 0.135, 0.2];
const STARLIGHT = [0.03, 0.045, 0.085];

/** Everything needed to light the cove at one moment. Colours are [red, green, blue]. */
export function lightAt(t) {
  const sun = sunAt(t);
  const moon = moonAt(t);
  const weather = weatherAt(t);
  const height = sunHeight(t);
  const overcast = smoothstep(0.5, 0.95, weather.cloud);
  const night = 1 - smoothstep(-12, -3.6, height); // the moon only counts once the sun is fully gone

  // Straight from the numbers, the last light is pure red. Eyes see it as deep orange.
  const direct = sunColour(sun);
  const most = Math.max(...direct, 1e-9);
  const sunny = direct.map((c) => most * (c / most) ** 0.68).map((c) => c * smoothstep(-1.8, 1.5, height) * (1 - 0.93 * overcast));
  const moonlit = MOONLIGHT.map((c) => c * night * (1 - 0.6 * overcast));
  const bySun = height > -3;

  const dome = domeLight(sun);
  const grey = brightness(dome);
  const sky = dome.map((c, i) => mix(c, grey * 0.8, overcast * 0.8) * (1 - 0.35 * overcast) + STARLIGHT[i] * night);
  const falling = Math.max(0, (bySun ? sun : moon).y);
  const key = bySun ? sunny : moonlit;
  const sand = [0.42, 0.37, 0.29];
  const bounce = sky.map((c, i) => sand[i] * (c + key[i] * falling) * 0.5);

  // Eyes adjust, but not completely: noon stays bright and night stays dark.
  const seen = brightness(sky) + brightness(sunny) * (0.12 + 0.5 * clamp01(sun.y)) + brightness(moonlit) * 0.3;
  const exposure = 0.95 * Math.pow(seen + 0.02, -0.74);

  return {
    time: t, sun, moon, sunHeight: height, overcast, night, exposure, sky, bounce,
    key: { direction: bySun ? sun : moon, colour: key },
    stars: night * (1 - overcast),
    ...weather,
  };
}

export { SUN_POWER };
