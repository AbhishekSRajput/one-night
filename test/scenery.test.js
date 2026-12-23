// What stands where. What you see and what you bump into must agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLLIDERS, FIRE, LAND, PALMS, ROCKS, SEATS, START, TREES, onLand } from '../src/rules/world.js';
import { heightAt, inland } from '../src/nature/terrain.js';
import { CLIFFS, FERNS, GRASS, SHRUBS, STONES, TIMBER, TREE_LEVELS, WOODS } from '../src/nature/scenery.js';
import { levelFor, share } from '../src/look/crowd.js';

const { shapes } = JSON.parse(readFileSync('public/scans/list.json', 'utf8'));
/** How far a placed thing reaches across the ground, on average. */
const reach = (p) => {
  const s = shapes[p.shape];
  assert.ok(s, `no shape called ${p.shape}`);
  return ((s.size[0] + s.size[2]) / 4) * p.scale;
};
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('the same scenery grows every time', async () => {
  const again = await import('../src/nature/scenery.js?again');
  for (const [a, b] of [[STONES, again.STONES], [WOODS, again.WOODS], [GRASS, again.GRASS], [FERNS, again.FERNS]]) assert.deepEqual(a, b);
});

test('every rock you can bump into is a rock you can see, of the same size', () => {
  for (const rock of ROCKS) {
    const here = STONES.filter((s) => far(s, rock) < 0.6);
    assert.equal(here.length, 1, `one stone at ${rock.x},${rock.z}`);
    const r = reach(here[0]) / rock.radius;
    assert.ok(r > 0.8 && r < 1.35, `${here[0].shape} is ${r.toFixed(2)} times its collider`);
  }
});

test('nothing solid stands where people walk without stopping them', () => {
  for (const s of [...STONES, ...TIMBER, ...CLIFFS.flatMap((c) => c.footprint)]) {
    const r = s.radius ?? reach(s);
    if (r < 0.3 || !onLand(s, 0)) continue; // small enough to step over, or out of reach
    const edge = Math.hypot(s.x - LAND.x, s.z - LAND.z) + r * 0.5 > LAND.radius + r * 0.5 - 0.6;
    if (edge) continue;
    assert.ok(COLLIDERS.some((c) => far(c, s) < c.radius + 0.6), `${s.shape ?? 'cliff'} at ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
  }
});

test('every tree you can bump into is there, with its trunk inside its collider', () => {
  for (const t of [...TREES, ...PALMS]) {
    const here = WOODS.filter((w) => far(w, t) < 0.05);
    assert.equal(here.length, 1);
    const { radius } = COLLIDERS.find((c) => c.x === t.x && c.z === t.z);
    assert.ok(shapes[here[0].shape].trunk * here[0].scale <= radius + 0.13, here[0].shape);
  }
});

test('plants grow where plants would: not in the sea, the camp, the fire or the seats', () => {
  for (const [name, plants] of Object.entries({ GRASS, FERNS, SHRUBS })) {
    assert.ok(plants.length > 20, `${plants.length} ${name}`);
    for (const p of plants) {
      assert.ok(heightAt(p.x, p.z) > 0.55, `${name} too near the water`);
      assert.ok(far(p, FIRE) > 5.5 && far(p, START) > 2);
      assert.ok(SEATS.every((s) => far(p, s) > 1.6), 'seats stay clear');
    }
  }
  const deep = GRASS.filter((g) => inland(g.x, g.z) > 20).length;
  assert.ok(deep > GRASS.length * 0.6, 'mostly inland');
});

test('trees on the hills never stand in the sea or on a cliff face', () => {
  for (const w of WOODS) assert.ok(heightAt(w.x, w.z) > 0.7, `${w.shape} at ${w.x},${w.z}`);
});

test('things get simpler with distance, without flickering at the border', () => {
  const upTo = [20, 60, Infinity];
  assert.equal(levelFor(5, upTo), 0);
  assert.equal(levelFor(30, upTo), 1);
  assert.equal(levelFor(500, upTo), 2);
  // Walking back and forth across a border does not switch every step.
  assert.equal(levelFor(20.5, upTo, 0), 0);
  assert.equal(levelFor(19.5, upTo, 1), 1);
  assert.equal(levelFor(25, upTo, 0), 1);
  assert.equal(levelFor(16, upTo, 1), 0);
});

test('from anywhere in the cove, the forest stays light enough to draw', () => {
  for (const eye of [START, { x: 0, z: -20 }, { x: -25, z: -5 }, { x: 20, z: -25 }, { x: 5, z: -38 }]) {
    const groups = share(WOODS, eye, TREE_LEVELS);
    let triangles = 0;
    for (const [level, trees] of groups.entries()) for (const t of trees) triangles += level === 2 ? 2 : shapes[t.shape].triangles[level];
    assert.ok(triangles < 1.6e6, `${(triangles / 1e6).toFixed(2)} million from ${eye.x},${eye.z}`);
  }
});
