// What grows and lies where, beyond the things the rules know about. The same every time,
// so both players see the same cove and nobody has to send any of it.
import { COLLIDERS, FIRE, LAND, PALMS, ROCKS, SEATS, START, TREES, WRECKS, onLand } from '../rules/world.js';
import { SHAPES } from './shapes.js';
import { heightAt, inland, noise, slopeAt } from './terrain.js';

const chance = (seed) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** How far a shape reaches across the ground, on average, at its real size. */
const reach = (shape) => (SHAPES[shape].size[0] + SHAPES[shape].size[2]) / 4;
const named = (start) => Object.keys(SHAPES).filter((n) => n.startsWith(start)).sort();
const outside = (p) => Math.hypot(p.x - LAND.x, p.z - LAND.z) - LAND.radius;

const BOULDERS = [...named('stone_'), 'boulder_01'];

// ------------------------------------------------------------------- stones

export const STONES = (() => {
  const random = chance(4242);
  // The rocks people can bump into, matched to their size.
  const list = ROCKS.map((r, i) => {
    const shape = ['stone_01', 'stone_05', 'stone_11', 'stone_03', 'stone_04', 'stone_06'][i % 6];
    return { shape, x: r.x, z: r.z, turn: i * 2.1, scale: (r.radius * 1.12) / reach(shape), sink: 0.16 };
  });
  const add = (count, pick) => {
    for (let n = 0, tries = 0; n < count && tries < 20000; tries++) {
      const p = pick();
      if (!p || Math.abs(p.x) > 122 || Math.abs(p.z) > 122) continue;
      list.push(p);
      n++;
    }
  };
  const stone = (x, z, size, sink = 0.2) => {
    const shape = BOULDERS[Math.floor(random() * BOULDERS.length)];
    return { shape, x, z, turn: random() * 6.3, scale: size / reach(shape), sink };
  };
  // Out in the shallows, thickest towards the headlands.
  add(46, () => {
    const [x, z] = [(random() - 0.5) * 150, 12 + random() * 60];
    const s = inland(x, z);
    if (s > -1.5 || s < -20 || Math.abs(x) < 26 + random() * 22) return null;
    return stone(x, z, 0.5 + random() ** 2 * 2.6, 0.3);
  });
  // Tumbled at the foot of the hills and up their sides.
  add(74, () => {
    const a = random() * Math.PI * 2;
    const r = LAND.radius + 1.8 + random() ** 1.5 * 30;
    const p = { x: LAND.x + Math.cos(a) * r, z: LAND.z + Math.sin(a) * r };
    if (inland(p.x, p.z) < -2) return null;
    const size = 0.5 + random() ** 2.4 * 2.4;
    return outside(p) > size * 0.6 + 0.6 ? stone(p.x, p.z, size) : null;
  });
  // Small ones to step over, in the forest and along the tideline.
  add(90, () => {
    const p = { x: (random() - 0.5) * 84, z: -46 + random() * 70 };
    const s = inland(p.x, p.z);
    if (!onLand(p, 0.5) || (s > 6 && s < 17) || far(p, FIRE) < 6 || SEATS.some((q) => far(p, q) < 1.5)) return null;
    return stone(p.x, p.z, 0.07 + random() * 0.17, 0.3);
  });
  return list;
})();

// ------------------------------------------------------------------ cliffs

/** Long scanned cliffs set into the headlands. `footprint` is where they meet the ground. */
export const CLIFFS = [
  { shape: 'cliff_02', x: 51, z: 4, turn: -1.22, scale: 0.9, sink: 0.9 },
  { shape: 'cliff_02', x: -51.5, z: 2, turn: 1.22, scale: 0.92, sink: 0.9 },
  { shape: 'cliff_04', x: 78, z: 36, turn: -0.5, scale: 0.8, sink: 1.6 },
  { shape: 'cliff_04', x: -80, z: 37, turn: 0.45, scale: 0.8, sink: 1.6 },
].map((c) => {
  const long = SHAPES[c.shape].size[0] * c.scale;
  const footprint = Array.from({ length: 9 }, (_, i) => {
    const along = (i / 8 - 0.5) * long;
    return { x: c.x + Math.cos(c.turn) * along, z: c.z - Math.sin(c.turn) * along, radius: 2 };
  });
  return { ...c, footprint };
});

// ------------------------------------------------------------------- timber

export const TIMBER = (() => {
  const random = chance(97);
  const list = WRECKS.map((w) => ({ shape: 'trunk_02', x: w.x, z: w.z, turn: w.turn, scale: w.long / SHAPES.trunk_02.size[0], sink: 0.12 }));
  const bits = [...named('bark_debris'), ...named('branch_')];
  for (let n = 0, tries = 0; n < 150 && tries < 9000; tries++) {
    const p = { x: (random() - 0.5) * 86, z: -46 + random() * 72 };
    const s = inland(p.x, p.z);
    const tideline = s > 1.6 && s < 3.4;
    if (!onLand(p, 0.4) || !(tideline || s > 21) || SEATS.some((q) => far(p, q) < 1.4)) continue;
    if (COLLIDERS.some((c) => far(p, c) < c.radius + 0.25)) continue;
    const shape = bits[Math.floor(random() * bits.length)];
    list.push({ shape, x: p.x, z: p.z, turn: random() * 6.3, scale: Math.min(0.28 / reach(shape), 0.5 + random() * 0.6), sink: 0.15 });
    n++;
  }
  return list;
})();

// -------------------------------------------------------------------- trees

const FIRS = ['fir_a', 'fir_b', 'fir_c'];
const SHORE_TREES = ['shore_tree_1', 'shore_tree_2', 'shore_tree_3'];

/** Metres at which trees become simpler, and then flat pictures. */
export const TREE_LEVELS = [8, 30, 400];

export const WOODS = (() => {
  const random = chance(77);
  const list = TREES.map((t, i) => ({ shape: FIRS[i % 3], x: t.x, z: t.z, turn: i * 2.399, scale: 1.1 + ((i * 37) % 10) / 13, sink: 0 }));
  PALMS.forEach((t, i) => list.push({ shape: SHORE_TREES[i % 2], x: t.x, z: t.z, turn: i * 1.9 + 0.6, scale: 1.25 + (i % 3) * 0.12, sink: 0 }));
  for (let n = 0, tries = 0; n < 430 && tries < 30000; tries++) {
    const a = random() * Math.PI * 2;
    const r = LAND.radius + 4 + random() * 66;
    const p = { x: LAND.x + Math.cos(a) * r, z: LAND.z + Math.sin(a) * r };
    const s = inland(p.x, p.z);
    if (Math.abs(p.x) > 124 || Math.abs(p.z) > 124 || s < 8 || slopeAt(p.x, p.z) > 0.75) continue;
    if (noise(p.x / 21, p.z / 21) < -0.4 + 0.5 * random()) continue;
    if (CLIFFS.some((c) => c.footprint.some((f) => far(p, f) < 5))) continue;
    if (list.some((w) => far(w, p) < 2.4)) continue;
    // Broad, twisted trees near the sea, firs behind them.
    const shape = s < 24 && random() < 0.55 ? SHORE_TREES[n % 3] : FIRS[n % 3];
    list.push({ shape, ...p, turn: random() * 6.3, scale: shape.startsWith('fir') ? 1 + random() * 0.85 : 1.2 + random() * 0.7, sink: 0 });
    n++;
  }
  return list;
})();

// ------------------------------------------------------------- small plants

const spare = (p) =>
  far(p, FIRE) > 5.6 && far(p, START) > 2.1 && heightAt(p.x, p.z) > 0.56 && SEATS.every((s) => far(p, s) > 1.7) && WRECKS.every((w) => far(p, w) > 1.2);

export const GRASS = (() => {
  const random = chance(31);
  const [green, dry] = [named('grass_01'), named('grass_02')];
  const list = [];
  const step = 0.5;
  for (let x = -52; x < 52; x += step)
    for (let z = -52; z < 22; z += step) {
      const p = { x: x + (random() - 0.5) * step, z: z + (random() - 0.5) * step };
      const [pick, size, turn] = [random(), random(), random()];
      const s = inland(p.x, p.z);
      if (s < 8 || outside(p) > 9) continue;
      const patch = noise(p.x / 7.5, p.z / 7.5) * 0.65 + noise(p.x / 2.1 + 9, p.z / 2.1) * 0.35;
      // Wiry tufts where sand turns to soil, soft green further in.
      const dune = s < 20;
      if (dune ? patch < 0.2 || pick < 0.35 : patch < -0.3 + (s < 26 ? 0.22 : 0)) continue;
      if (!spare(p) || TREES.some((t) => far(p, t) < 0.5)) continue;
      const kind = dune || random() < 0.22 ? dry : green;
      list.push({ shape: kind[Math.floor(turn * 97) % kind.length], x: p.x, z: p.z, turn: turn * 6.3, scale: (dune ? 1.5 : 1.7) + size * 1.2, sink: 0.02 });
    }
  return list;
})();

const undergrowth = (seed, count, shapes, scale, allowed) => {
  const random = chance(seed);
  const list = [];
  for (let tries = 0; list.length < count && tries < 20000; tries++) {
    const p = { x: (random() - 0.5) * 104, z: -52 + random() * 70 };
    if (!spare(p) || outside(p) > 12 || slopeAt(p.x, p.z) > 0.8 || !allowed(p, inland(p.x, p.z), random)) continue;
    if (COLLIDERS.some((c) => far(p, c) < c.radius + 0.3) || list.some((q) => far(p, q) < 0.5)) continue;
    list.push({ shape: shapes[Math.floor(random() * shapes.length)], ...p, turn: random() * 6.3, scale: scale + random() * 0.45, sink: 0.03 });
  }
  return list;
};

/** Ferns like the shade under the firs. */
export const FERNS = undergrowth(63, 520, named('fern_02'), 0.95, (p, s, random) => s > 23 && TREES.some((t) => far(p, t) < 3.2) && random() < 0.85);
export const SHRUBS = undergrowth(19, 90, named('shrub_02'), 0.55, (p, s) => s > 17 && noise(p.x / 11 + 3, p.z / 11) > 0.05 && TREES.every((t) => far(p, t) > 1.5));
