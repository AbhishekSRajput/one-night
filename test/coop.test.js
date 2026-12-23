import test from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, createGame, describeTarget, removePlayer, roofNeeded, secondsPerLog, step, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { DUOS, play } from './bot.js';

const act = (player, action) => ({ player, action });
const storm = () => {
  const state = createGame({ playerIds: ['a', 'b'], scenario: 'storm' });
  while (state.phase === 'day') step(state);
  state.pile = 0;
  return state;
};
/** Runs until `done` or the time is up. Returns the seconds it took. */
const until = (state, done, limit = 60, actions = () => []) => {
  const from = state.time;
  while (!done() && state.time - from < limit) step(state, actions());
  return state.time - from;
};
const collapse = (state, i, spot) => {
  Object.assign(state.players[i], spot, { warmth: 0.001 });
  step(state);
  assert.ok(state.players[i].down);
};

test('a collapsed player who is not reached in time ends the run', () => {
  const state = storm();
  Object.assign(state.players[0], { x: 0, z: 1.5 });
  collapse(state, 1, { x: 10, z: 5 });
  const took = until(state, () => state.phase === 'lost', 60, () => {
    state.fire = { ...state.fire, lit: true, fuel: 3 };
    return [];
  });
  assert.ok(Math.abs(took - S.rescue.timeToReach) < 0.1, `took ${took}`);
  assert.equal(state.unreached, 'b');
});

test('dragging a friend to the fire saves them, and stops their clock on the way', () => {
  const state = storm();
  const [a, b] = state.players;
  Object.assign(a, { x: 14, z: 5, warmth: 100 });
  collapse(state, 1, { x: 15, z: 5 });
  assert.equal(describeTarget(state, b, 'player:a'), null, 'only the fallen can be dragged');
  step(state, [act('a', { type: 'use', target: 'player:b' })]);
  const left = b.downLeft;
  const keepFire = () => (state.fire = { ...state.fire, lit: true, fuel: 3 });
  until(state, () => Math.hypot(a.x, a.z) < 2.5, 30, () => {
    keepFire();
    return [act('a', { type: 'move', x: 0, z: 1, yaw: Math.atan2(a.x, a.z) })];
  });
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 1.6, 'the friend came along');
  assert.ok(left - b.downLeft < 0.1, 'the clock waited');
  until(state, () => !b.down, 10, () => (keepFire(), []));
  assert.equal(b.down, false);
  assert.ok(b.warmth >= S.rescue.warmthAfter);
  assert.equal(state.phase, 'storm');
});

test('letting go in the cold starts the clock again', () => {
  const state = storm();
  Object.assign(state.players[0], { x: 14, z: 5, warmth: 100 });
  collapse(state, 1, { x: 15, z: 5 });
  step(state, [act('a', { type: 'use', target: 'player:b' })]);
  step(state, [act('a', { type: 'release' })]);
  const left = state.players[1].downLeft;
  for (let i = 0; i < 60; i++) step(state);
  assert.ok(left - state.players[1].downLeft > 0.9);
});

test('a collapsing player drops what they carry, and both down means lost', () => {
  const state = storm();
  state.players[1].hands = { kind: 'log', count: 3 };
  const logs = state.items.length;
  collapse(state, 1, { x: 15, z: 5 });
  assert.equal(state.items.length, logs + 3);
  Object.assign(state.players[0], { x: -15, z: 5, warmth: 0.001 });
  step(state);
  assert.equal(state.phase, 'lost');
  assert.equal(state.unreached, null);
});

test('when a friend leaves the run goes on at solo difficulty, and they can come back', () => {
  const state = storm();
  state.players[1].hands = { kind: 'log', count: 2 };
  state.roof = [2, 1, 0, 0];
  const items = state.items.length;
  const harder = secondsPerLog(state);
  removePlayer(state, 'b');
  assert.equal(state.items.length, items + 2);
  assert.equal(roofNeeded(state), 4);
  assert.ok(secondsPerLog(state) > harder);
  step(state);
  assert.equal(state.phase, 'storm');
  addPlayer(state, 'b');
  assert.equal(roofNeeded(state), 8);
  step(state, [act('b', { type: 'move', x: 0, z: 1, yaw: 0 })]);
});

test('pings: limited in number, known kinds only, and allowed while collapsed', () => {
  const state = storm();
  const ping = (kind) => step(state, [act('b', { type: 'ping', kind })]).filter((e) => e.type === 'ping').length;
  assert.equal(ping('insult'), 0);
  collapse(state, 1, { x: 15, z: 5 });
  assert.equal(ping('help'), 1);
  assert.equal(ping('help'), 0, 'too soon');
  for (let t = 0; t < S.pingEvery; t += TICK) step(state);
  assert.equal(ping('wood'), 1);
});

test('two players: splitting the work wins, and freeloading or ignoring gusts does not', () => {
  const winRate = (name) => {
    let wins = 0;
    for (let seed = 101; seed <= 112; seed++)
      if (play(seed, DUOS[name].map((p) => ({ ...p, hesitation: 3 }))).state.phase === 'won') wins++;
    return wins / 12;
  };
  for (const name of ['both only gather wood', 'one wood, one roof', 'wood, and both eat'])
    assert.ok(winRate(name) >= 0.5, name);
  for (const name of ['both do nothing', 'one friend does nothing', 'nobody shields'])
    assert.ok(winRate(name) <= 0.4, name);
});
