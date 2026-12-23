// The cove itself. It is the same every run, so players can learn it.
// Camp is at the origin, the sea is towards +z, the forest is towards -z.
import { between } from './random.js';

export const FIRE = { x: 0, z: 0, radius: 0.55 };
export const PILE = { x: 2.7, z: 0, radius: 0.5 };
export const START = { x: 0, z: 10, yaw: 0 };
export const ROOF_HALF = 2.7;
export const POSTS = [
  { x: -ROOF_HALF, z: -ROOF_HALF },
  { x: ROOF_HALF, z: -ROOF_HALF },
  { x: -ROOF_HALF, z: ROOF_HALF },
  { x: ROOF_HALF, z: ROOF_HALF },
];

// Driftwood logs to sit on. `yaw` is the view, and two people fit on each.
export const SEATS = [
  { x: -5, z: 10.6, yaw: Math.PI }, // out to sea
  { x: 0, z: 2.15, yaw: 0 }, // by the fire
  { x: 14, z: 11.4, yaw: Math.PI - 0.45 }, // towards the sunset
];
export const seatSpot = (seat, i) => {
  const side = i ? 0.46 : -0.46;
  return { x: seat.x + Math.cos(seat.yaw) * side, z: seat.z - Math.sin(seat.yaw) * side, yaw: seat.yaw };
};

// Old trunks the sea has left high on the beach.
export const WRECKS = [
  { x: -15.5, z: 9.6, turn: 0.35, long: 4.6 },
  { x: 22.5, z: 11.2, turn: -0.5, long: 4 },
];

export const LAND = { x: 0, z: -4, radius: 44 };
export const shoreAt = (x) => 14 + (x / LAND.radius) ** 2 * 14;

export const PALMS = [
  { x: -25, z: -3 },
  { x: -31, z: 5 },
  { x: -21, z: 8 },
  { x: -34, z: -8 },
];
export const ROCKS = [
  { x: 30, z: 12, radius: 1.6 },
  { x: 34, z: 15, radius: 2 },
  { x: 27, z: 15.5, radius: 1.2 },
  { x: 36, z: 9, radius: 1.4 },
  { x: -12, z: -16, radius: 1.8 },
  { x: 17, z: -10, radius: 1.5 },
];

const far = (a, b, min) => Math.hypot(a.x - b.x, a.z - b.z) >= min;

export function onLand(p, margin = 0) {
  return (
    Math.hypot(p.x - LAND.x, p.z - LAND.z) <= LAND.radius - margin && p.z <= shoreAt(p.x) - margin
  );
}

export const TREES = (() => {
  const holder = { rng: 20261223 };
  const trees = [];
  while (trees.length < 82) {
    const p = { x: between(holder, -42, 42), z: between(holder, -46, -11) };
    if (!onLand(p, 1.5) || !far(p, FIRE, 13)) continue;
    if (!trees.every((t) => far(p, t, 2.9)) || !ROCKS.every((r) => far(p, r, r.radius + 1.5))) continue;
    if (!PALMS.every((t) => far(p, t, 3))) continue;
    trees.push(p);
  }
  return trees;
})();

export const COLLIDERS = [
  { x: FIRE.x, z: FIRE.z, radius: FIRE.radius },
  { x: PILE.x, z: PILE.z, radius: PILE.radius },
  ...POSTS.map((p) => ({ ...p, radius: 0.14 })),
  ...TREES.map((t) => ({ ...t, radius: 0.4 })),
  ...PALMS.map((t) => ({ ...t, radius: 0.65 })), // broad, twisted trunks
  ...ROCKS,
  ...WRECKS.flatMap((w) => [-0.38, -0.19, 0, 0.19, 0.38].map((a) => ({ x: w.x + Math.cos(w.turn) * a * w.long, z: w.z - Math.sin(w.turn) * a * w.long, radius: 0.42 }))),
  ...SEATS.flatMap((s) => [-0.75, 0, 0.75].map((a) => ({ x: s.x + Math.cos(s.yaw) * a, z: s.z - Math.sin(s.yaw) * a, radius: 0.24 }))),
];

/** Keeps a circle on land and outside every obstacle. Changes `p` in place. */
export function resolveCollisions(p, radius) {
  for (const c of COLLIDERS) {
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const min = c.radius + radius;
    const d = Math.hypot(dx, dz);
    if (d >= min) continue;
    if (d < 1e-6) p.x = c.x + min;
    else {
      p.x = c.x + (dx / d) * min;
      p.z = c.z + (dz / d) * min;
    }
  }
  const lx = p.x - LAND.x;
  const lz = p.z - LAND.z;
  const d = Math.hypot(lx, lz);
  const max = LAND.radius - radius;
  if (d > max) {
    p.x = LAND.x + (lx / d) * max;
    p.z = LAND.z + (lz / d) * max;
  }
  p.z = Math.min(p.z, shoreAt(p.x) - radius);
}

/**
 * Scatters wood, branches and mussels until there are as many as `counts` asks for.
 * Things already lying about stay where they are. Positions change with the seed.
 */
export function scatterItems(holder, counts, items = [], firstId = 1) {
  let nextId = firstId;
  const clear = (p, gap) =>
    onLand(p, 1) &&
    COLLIDERS.every((c) => far(p, c, c.radius + 0.6)) &&
    items.every((i) => far(p, i, gap));
  const place = (kind, count, gap, pick) => {
    let placed = 0;
    for (let tries = 0; placed < count && tries < 5000; tries++) {
      const p = pick();
      if (!clear(p, gap)) continue;
      items.push({ id: nextId++, kind, x: p.x, z: p.z });
      placed++;
    }
  };
  const around = (spots, min, max) => () => {
    const s = spots[Math.floor(between(holder, 0, spots.length))];
    const a = between(holder, 0, Math.PI * 2);
    const r = between(holder, min, max);
    return { x: s.x + Math.cos(a) * r, z: s.z + Math.sin(a) * r };
  };
  const have = (kind) => items.filter((i) => i.kind === kind).length;

  const { nearLogs, beachLogs, forestLogs, fronds, mussels } = counts;
  const wanted = nearLogs + beachLogs + forestLogs;
  const share = Math.max(0, wanted - have('log')) / wanted;
  place('log', Math.round(nearLogs * share), 3, around([FIRE], 7, 10)); // close by, to teach picking up
  place('log', Math.round(beachLogs * share), 3.5, () => {
    const x = between(holder, -40, 40);
    return { x, z: shoreAt(x) - between(holder, 1.5, 4) };
  });
  place('log', Math.round(forestLogs * share), 3.5, () => ({ x: between(holder, -40, 40), z: between(holder, -46, -18) }));
  place('frond', fronds - have('frond'), 1.1, around(PALMS, 1.2, 3));
  place('mussel', mussels - have('mussel'), 0.9, around(ROCKS.slice(0, 4), 1.8, 3));
  return nextId;
}
