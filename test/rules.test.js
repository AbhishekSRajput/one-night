import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, currentGust, isShielding, describeTarget, facingTarget, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { COLLIDERS, onLand } from '../src/rules/world.js';
import { play, STRATEGIES } from './bot.js';

const run = (state, seconds, actions = []) => {
  const events = [...step(state, actions)];
  for (let t = TICK; t < seconds; t += TICK) events.push(...step(state));
  return events;
};
const act = (player, action) => ({ player, action });
const putAt = (state, i, spot) => Object.assign(state.players[i], { x: spot.x + 0.9, z: spot.z + 0.9 });
const log = (state) => state.items.find((i) => i.kind === 'log');

test('two players cannot take the same log', () => {
  const state = createGame({ playerIds: ['a', 'b'] });
  const item = log(state);
  putAt(state, 0, item);
  Object.assign(state.players[1], { x: item.x - 0.9, z: item.z - 0.9 });
  const use = { type: 'use', target: `item:${item.id}` };
  run(state, 2, [act('a', use), act('b', use)]);
  assert.equal(state.players[0].hands.count + state.players[1].hands.count, 1);
});

test('the same seed and actions give the same game, even after a trip over the network', () => {
  const a = createGame({ seed: 9 });
  for (let i = 0; i < 180; i++) step(a, [act('p1', { type: 'move', x: 0.3, z: 1, yaw: 0.4, run: true })]);
  const b = JSON.parse(JSON.stringify(a));
  run(a, 5);
  run(b, 5);
  assert.deepEqual(a, b);
  assert.notDeepEqual(createGame({ seed: 1 }).items, createGame({ seed: 2 }).items);
});

test('the rules refuse impossible requests', () => {
  const state = createGame();
  const item = state.items.find((i) => Math.hypot(i.x, i.z - 10) > 10);
  run(state, 3, [act('p1', { type: 'use', target: `item:${item.id}` })]);
  assert.equal(state.players[0].hands.count, 0, 'out of reach');
  const { x, z } = state.players[0];
  step(state, [act('p1', { type: 'move', x: 1e9, z: NaN, yaw: Infinity, run: true })]);
  const moved = Math.hypot(state.players[0].x - x, state.players[0].z - z);
  assert.ok(moved <= S.player.run * TICK + 1e-9, 'no speeding');
  step(state, [act('stranger', { type: 'drop' }), act('p1', { type: 'use', target: 'nonsense' })]);
});

test('hands hold one kind of thing, up to a limit, and dropping keeps every item', () => {
  const state = createGame();
  const p = state.players[0];
  const total = state.items.length;
  for (let i = 0; i < 4; i++) {
    const item = log(state);
    putAt(state, 0, item);
    run(state, 1.2, [act('p1', { type: 'use', target: `item:${item.id}` })]);
  }
  assert.deepEqual(p.hands, { kind: 'log', count: 3 });
  const frond = state.items.find((i) => i.kind === 'frond');
  assert.equal(describeTarget(state, p, `item:${frond.id}`).refused, 'hands-busy');
  step(state, [act('p1', { type: 'drop' })]);
  assert.equal(p.hands.kind, null);
  assert.equal(state.items.length, total);
});

test('fire: light, feed, cook, and burn out', () => {
  const state = createGame();
  const p = state.players[0];
  Object.assign(p, { x: 0, z: 1.4, yaw: 0 });
  assert.equal(facingTarget(state, p).refused, 'needs-log');
  state.pile = 2;
  run(state, S.hold.light + 0.1, [act('p1', { type: 'use', target: 'fire' })]);
  assert.ok(state.fire.lit);
  run(state, 1, [act('p1', { type: 'use', target: 'fire' })]);
  assert.equal(state.pile, 0);
  assert.ok(state.fire.fuel > 1.9);
  p.hands = { kind: 'mussel', count: 1 };
  run(state, S.hold.cook + 0.1, [act('p1', { type: 'use', target: 'fire' })]);
  assert.ok(p.fed);
  const events = run(state, S.fire.secondsPerLogDay * 2);
  assert.ok(events.some((e) => e.type === 'fire-out'));
});

test('letting go of E cancels the job', () => {
  const state = createGame();
  state.pile = 1;
  Object.assign(state.players[0], { x: 0, z: 1.4 });
  run(state, 1, [act('p1', { type: 'use', target: 'fire' })]);
  run(state, 4, [act('p1', { type: 'release' })]);
  assert.equal(state.fire.lit, false);
});

test('each roof panel slows the fire, and shielding stops a gust stealing fuel', () => {
  const burn = (roof, shield) => {
    const state = createGame({ scenario: 'storm' });
    state.roof = roof;
    while (currentGust(state)?.stage !== 'blowing') step(state);
    const { angle } = currentGust(state);
    if (shield) Object.assign(state.players[0], { x: Math.cos(angle) * 1.5, z: Math.sin(angle) * 1.5 });
    assert.equal(isShielding(state.players[0], currentGust(state)), shield);
    state.fire.lit = true;
    state.fire.fuel = 4;
    run(state, S.gust.blow - 0.1);
    return 4 - state.fire.fuel;
  };
  const none = [0, 0, 0, 0];
  const half = [1, 1, 0, 0];
  const full = [1, 1, 1, 1];
  // Seed 1's first gust must not blow from where the player starts, or the test means nothing.
  assert.ok(burn(none, false) > burn(none, true) * 1.5, 'shielding is worth doing');
  assert.ok(burn(none, true) > burn(half, true));
  assert.ok(burn(half, true) > burn(full, true));
});

test('every item can be reached, and players never leave land or enter obstacles', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { items } = createGame({ seed });
    assert.equal(items.length, 38, `seed ${seed}`);
    for (const i of items) {
      assert.ok(onLand(i, 0.9));
      for (const c of COLLIDERS) assert.ok(Math.hypot(i.x - c.x, i.z - c.z) > c.radius + 0.35);
    }
  }
  const state = createGame();
  for (let n = 0; n < 300; n++) {
    for (let i = 0; i < 30; i++) step(state, [act('p1', { type: 'move', x: 0, z: 1, run: true, yaw: n * 2.4 })]);
    assert.ok(onLand(state.players[0], 0.3));
  }
});

test('the storm practice run can be spent sitting by the fire, or tending it', () => {
  assert.equal(play(3, [STRATEGIES['do nothing']], 'storm').state.phase, 'won');
  assert.equal(play(3, [{ jobs: [] }], 'storm').state.phase, 'won');
});

test('two players share one fire and can win together', () => {
  const { state } = play(5, [{ jobs: ['wood', 'wood', 'wood', 'wood'] }, { jobs: ['roof', 'wood'] }]);
  assert.equal(state.phase, 'won');
  assert.ok(state.players.every((p) => !p.down));
});

test('the camera steers, and the body points where it is told', () => {
  const state = createGame();
  const p = state.players[0];
  const { x, z } = p;
  for (let i = 0; i < 30; i++) step(state, [act('p1', { type: 'move', x: 1, z: 0, yaw: 0, face: -Math.PI / 2 })]);
  assert.ok(p.x - x > 1.5 && Math.abs(p.z - z) < 1e-9, 'walked to the right of the camera');
  assert.equal(p.yaw, -Math.PI / 2);
  step(state, [act('p1', { type: 'move', x: 0, z: 0, yaw: 0.5, face: NaN })]);
  assert.equal(p.yaw, 0.5, 'a broken direction falls back to the camera');
  // What E does follows the body, not the camera.
  Object.assign(p, { x: 0, z: 1.5, yaw: 0 });
  assert.equal(facingTarget(state, p).target, 'fire');
  p.yaw = Math.PI;
  assert.notEqual(facingTarget(state, p)?.target, 'fire');
});
