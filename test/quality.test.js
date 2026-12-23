import test from 'node:test';
import assert from 'node:assert/strict';
import { Quality, sharpest } from '../src/look/quality.js';

const run = (quality, seconds, frameTime) => {
  const seen = [];
  for (let t = 0; t < seconds; ) {
    const dt = frameTime(quality.ratio);
    t += dt;
    const changed = quality.frame(dt);
    if (changed) seen.push(changed);
  }
  return seen;
};

test('sharpness never asks for more than about two million pixels, or more than the screen has', () => {
  assert.equal(sharpest(1280, 720, 1), 1);
  for (const [w, h, d] of [[1680, 962, 2], [2560, 1440, 1], [800, 600, 3]]) {
    const r = sharpest(w, h, d);
    assert.ok(r <= d && w * h * r * r <= 2.2e6);
  }
});

test('a fast computer keeps full sharpness', () => {
  const q = new Quality(1.2);
  assert.deepEqual(run(q, 20, () => 1 / 60), []);
  assert.equal(q.ratio, 1.2);
});

test('a slow computer settles on a sharpness it can hold, and stays there', () => {
  const q = new Quality(1.2);
  run(q, 40, (r) => Math.max(1 / 60, 0.026 * (r / 1.2) ** 2));
  assert.ok(q.ratio < 1.2 && 0.026 * (q.ratio / 1.2) ** 2 < 1 / 48);
  assert.deepEqual(run(q, 20, (r) => Math.max(1 / 60, 0.026 * (r / 1.2) ** 2)), []);
});

test('when the browser itself limits the frame rate, the picture is not blurred for nothing', () => {
  const q = new Quality(1.2);
  run(q, 40, () => 1 / 30);
  assert.equal(q.ratio, 1.2);
  assert.deepEqual(run(q, 20, () => 1 / 30), [], 'and it stops trying');
});

test('one long hiccup, like switching tabs, changes nothing', () => {
  const q = new Quality(1.2);
  run(q, 3, () => 1 / 60);
  assert.equal(q.frame(4), null);
  assert.deepEqual(run(q, 10, () => 1 / 60), []);
});
