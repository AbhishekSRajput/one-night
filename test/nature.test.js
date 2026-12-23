// Sky, light, ground and sea as plain calculations. Beauty is judged by eye; this checks the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS as S } from '../src/rules/settings.js';
import { CYCLE } from '../src/rules/calendar.js';
import { LAND, POSTS, ROCKS, SEATS, START, TREES, onLand, scatterItems, shoreAt } from '../src/rules/world.js';
import { lightAt, moonAt, sunAt, weatherAt } from '../src/nature/daylight.js';
import { skyRadiance, sunColour } from '../src/nature/atmosphere.js';
import { GROUND, heightAt, slopeAt } from '../src/nature/terrain.js';
import { seaLevelAt, waveHeight } from '../src/nature/waves.js';

const END = S.dayLength + S.nightLength;
const degrees = (v) => (Math.asin(v.y / Math.hypot(v.x, v.y, v.z)) * 180) / Math.PI;
const times = (step, from = 0, to = END) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const walkable = (step = 1.5) => {
  const spots = [];
  for (let x = -LAND.radius; x <= LAND.radius; x += step)
    for (let z = -50; z <= 30; z += step) if (onLand({ x, z }, 0.35)) spots.push({ x, z });
  return spots;
};

test('the evening is long: about twelve minutes of light and six of night', () => {
  assert.ok(S.dayLength >= 600 && S.dayLength <= 900);
  assert.ok(S.nightLength >= 300 && S.nightLength <= 480);
});

test('the sun starts in a clear afternoon and sets over the sea as the day ends', () => {
  assert.ok(degrees(sunAt(0)) > 20 && degrees(sunAt(0)) < 45);
  const setting = times(1).find((t) => degrees(sunAt(t)) < 0);
  assert.ok(Math.abs(setting - S.dayLength) < 45, `sets at ${setting}`);
  const sun = sunAt(setting);
  assert.ok(sun.z > 0.5, 'over the sea');
});

test('the sun is well below the horizon at night and up again by the end', () => {
  assert.ok(degrees(sunAt(S.dayLength + S.nightLength / 2)) < -10);
  assert.ok(degrees(sunAt(END)) > 0.5);
  assert.ok(sunAt(END).z > 0, 'rises over the sea too, where people are looking');
  assert.ok(sunAt(END).x * sunAt(S.dayLength).x < 0, 'on the other side from where it set');
});

test('golden hour lasts: the sun is low for at least four minutes', () => {
  const golden = times(1, 0, S.dayLength).filter((t) => degrees(sunAt(t)) > 0 && degrees(sunAt(t)) < 12);
  assert.ok(golden.length >= 240, `${golden.length} s`);
});

test('nothing in the light ever jumps', () => {
  // Colours as eyes see them, after adjusting to how light or dark it is.
  const seen = (l, colour) => colour.map((c) => c * l.exposure);
  const daylight = Math.max(...seen(lightAt(0), lightAt(0).key.colour));
  let last = null;
  for (const t of times(0.5, 0, CYCLE * 3)) {
    const l = lightAt(t);
    const colours = [...seen(l, l.key.colour), ...seen(l, l.sky), ...seen(l, l.bounce)];
    const amounts = [l.stars, l.cloud, l.rain, l.wind, l.mist, l.overcast, l.night];
    assert.ok([...colours, ...amounts].every((n) => Number.isFinite(n) && n >= 0), `sensible at ${t}`);
    if (last) {
      colours.forEach((n, i) => assert.ok(Math.abs(n - last.colours[i]) < daylight * 0.02, `colour ${i} jumps at ${t}: ${last.colours[i]} to ${n}`));
      amounts.forEach((n, i) => assert.ok(Math.abs(n - last.amounts[i]) < 0.02, `amount ${i} jumps at ${t}: ${last.amounts[i]} to ${n}`));
      assert.ok(Math.abs(l.exposure / last.l.exposure - 1) < 0.03, `eyes adjust too fast at ${t}`);
      // Shadows may only swing from sun to moon while neither casts any.
      const a = l.key.direction;
      const b = last.l.key.direction;
      const turned = 1 - (a.x * b.x + a.y * b.y + a.z * b.z);
      if (turned > 1e-4) assert.ok(Math.max(...seen(l, l.key.colour)) < daylight * 0.01, `light swings while bright at ${t}`);
    }
    last = { l, colours, amounts };
  }
});

test('late light is warmer than early light, and night is dark but never black', () => {
  const warmth = (t) => sunColour(sunAt(t))[0] / sunColour(sunAt(t))[2];
  assert.ok(warmth(S.dayLength - 90) > warmth(0) * 1.8);
  const night = lightAt(S.dayLength + S.nightLength / 2);
  const day = lightAt(60);
  const seen = (l) => (l.sky[1] + l.key.colour[1]) * l.exposure;
  assert.ok(seen(night) > seen(day) * 0.015 && seen(night) < seen(day) * 0.4, `${seen(night) / seen(day)}`);
  assert.ok(moonAt(S.dayLength + S.nightLength / 2).y > 0.2, 'the moon is up');
});

test('the sky is a real sky: blue above, bright near the sun, red low down at sunset', () => {
  const high = sunAt(0);
  const up = skyRadiance({ x: 0, y: 1, z: 0 }, high);
  assert.ok(up[2] > up[0] * 1.8, `blue overhead: ${up}`);
  const flat = Math.hypot(high.x, high.z);
  const towards = skyRadiance({ x: high.x / flat, y: 0.15, z: high.z / flat }, high);
  const away = skyRadiance({ x: -high.x / flat, y: 0.15, z: -high.z / flat }, high);
  assert.ok(towards[1] > away[1]);
  const low = sunAt(S.dayLength - 40);
  const glow = skyRadiance({ x: low.x, y: 0.03, z: low.z }, low);
  assert.ok(glow[0] > glow[2] * 1.5, `red at sunset: ${glow}`);
  for (let i = 0; i < 400; i++) {
    const a = i * 2.4;
    const y = -0.1 + (i / 400) * 1.1;
    const r = Math.sqrt(1 - Math.min(1, y * y));
    for (const t of [0, 400, S.dayLength, S.dayLength + 60, END])
      for (const c of skyRadiance({ x: Math.cos(a) * r, y, z: Math.sin(a) * r }, sunAt(t))) assert.ok(Number.isFinite(c) && c >= 0);
  }
});

test('the storm gathers slowly before dark and clears before sunrise', () => {
  assert.ok(weatherAt(60).cloud < 0.5 && weatherAt(60).rain === 0);
  assert.ok(weatherAt(S.dayLength - 60).rain === 0, 'the sunset is dry');
  assert.ok(weatherAt(S.dayLength + S.nightLength / 2).rain > 0.8);
  assert.equal(weatherAt(END - 5).rain, 0);
  assert.ok(weatherAt(END).cloud < 0.6);
});

test('ground: the camp is level, slopes are gentle, and dry land stays above the sea', () => {
  const camp = heightAt(0, 0);
  for (const p of [...POSTS, { x: 2.7, z: 0 }, { x: 0, z: 1.5 }]) assert.ok(Math.abs(heightAt(p.x, p.z) - camp) < 0.05);
  for (const p of walkable()) {
    assert.ok(slopeAt(p.x, p.z) < 0.6, `slope ${slopeAt(p.x, p.z).toFixed(2)} at ${p.x},${p.z}`);
    assert.ok(heightAt(p.x, p.z) > 0, `under water at ${p.x},${p.z}`);
  }
  assert.ok(camp > 0.8 && camp < 2.5);
});

test('ground: hills shelter the cove and the sea side is open', () => {
  for (const a of [Math.PI, Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75]) {
    const r = LAND.radius + 16;
    assert.ok(heightAt(LAND.x + Math.cos(a) * r, LAND.z + Math.sin(a) * r) > 6);
  }
  for (const x of [-30, 0, 30]) assert.ok(heightAt(x, shoreAt(x) + 40) < -1.5);
});

test('feet meet the ground: the drawn ground matches the calculated ground', () => {
  const step = GROUND.size / GROUND.segments;
  const drawn = (x, z) => {
    const u = (x + GROUND.size / 2) / step;
    const v = (z + GROUND.size / 2) / step;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (a, b) => heightAt(a * step - GROUND.size / 2, b * step - GROUND.size / 2);
    const [fu, fv] = [u - i, v - j];
    return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  };
  for (const p of walkable(1.37)) assert.ok(Math.abs(drawn(p.x, p.z) - heightAt(p.x, p.z)) < 0.05, `${p.x},${p.z}`);
});

test('things stand on the ground: items, trees, rocks and seats are all above water', () => {
  for (let seed = 1; seed <= 40; seed++)
  {
      const items = [];
      scatterItems({ rng: seed }, S.crew[2].items, items);
      for (const item of items) assert.ok(heightAt(item.x, item.z) > 0.1);
    }
  for (const p of [...TREES, ...ROCKS, ...SEATS, START]) assert.ok(heightAt(p.x, p.z) > 0.1);
});

test('sea: both players see the same gentle waves, moving smoothly', () => {
  for (const t of times(37)) {
    const calm = waveHeight(5, 40, t);
    assert.equal(calm, waveHeight(5, 40, t));
    for (let i = 0; i < 60; i++) {
      const [x, z] = [(i * 7.3) % 80 - 40, 20 + ((i * 3.7) % 60)];
      const h = waveHeight(x, z, t);
      assert.ok(Math.abs(h) < 1.1, `${h}`);
      assert.ok(Math.abs(waveHeight(x, z, t + 1 / 60) - h) < 0.06, 'no jumps');
    }
  }
});

test('sea: rougher in the storm than in the afternoon', () => {
  const roughness = (from) => {
    let sum = 0;
    for (let i = 0; i < 400; i++) sum += waveHeight(3, 45, from + i * 0.21) ** 2;
    return Math.sqrt(sum / 400);
  };
  assert.ok(roughness(S.dayLength + S.nightLength / 2) > roughness(60) * 1.5);
});

test('sea: water runs up the sand but never reaches the camp or the seats', () => {
  let highest = -9;
  let lowest = 9;
  for (const t of times(0.7)) {
    const level = seaLevelAt(t);
    highest = Math.max(highest, level);
    lowest = Math.min(lowest, level);
  }
  assert.ok(highest - lowest > 0.12, 'the edge visibly moves');
  for (const p of [{ x: 0, z: 0 }, START, ...SEATS]) assert.ok(heightAt(p.x, p.z) > highest + 0.15, `${p.x},${p.z}`);
});

test('after the storm, a night to remember: the second one is clear, with stars and a moon', () => {
  const night = lightAt(CYCLE + S.dayLength + S.nightLength / 2);
  assert.ok(night.stars > 0.9 && night.rain === 0);
  assert.ok(night.moon.y > 0.2);
  assert.equal(lightAt(S.dayLength + S.nightLength / 2).stars < 0.1, true);
});

test('morning climbs slowly into day, and every afternoon begins like the last', () => {
  assert.ok(degrees(sunAt(END + 30)) > degrees(sunAt(END)));
  assert.ok(degrees(sunAt(CYCLE - 1)) > 25);
  for (const t of [0, 100, 600]) {
    const [a, b] = [sunAt(t), sunAt(t + CYCLE)];
    assert.ok(Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 1e-9);
  }
});
