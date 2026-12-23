import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, seatNear, step } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { SEATS } from '../src/rules/world.js';

const act = (player, action) => ({ player, action });
const sit = { type: 'sit' };
const still = { type: 'move', x: 0, z: 0, yaw: 0 };
const walk = { type: 'move', x: 0, z: 1, yaw: 0 };

test('you can sit down anywhere, stay as long as you like, and get up by walking', () => {
  const state = createGame();
  const p = state.players[0];
  step(state, [act('p1', sit)]);
  assert.ok(p.sitting);
  for (let i = 0; i < 600; i++) step(state, [act('p1', still)]);
  assert.ok(p.sitting, 'standing still does not end it');
  const { x, z } = p;
  step(state, [act('p1', walk)]);
  assert.equal(p.sitting, null);
  assert.ok(Math.hypot(p.x - x, p.z - z) < 1.2);
});

test('sitting again stands you up, and you cannot sit while collapsed', () => {
  const state = createGame();
  const p = state.players[0];
  step(state, [act('p1', sit)]);
  step(state, [act('p1', sit)]);
  assert.equal(p.sitting, null);
  p.down = true;
  p.downLeft = 20;
  step(state, [act('p1', sit)]);
  assert.equal(p.sitting, null);
});

test('near a driftwood log you sit on it, facing its view, and two fit side by side', () => {
  const state = createGame({ playerIds: ['a', 'b'] });
  const seat = SEATS[0];
  for (const p of state.players) Object.assign(p, { x: seat.x + 0.4, z: seat.z + 1 });
  step(state, [act('a', sit), act('b', sit)]);
  const [a, b] = state.players;
  assert.ok(a.sitting && b.sitting);
  for (const p of [a, b]) {
    assert.equal(p.sitting.seat, 0);
    assert.equal(p.yaw, seat.yaw);
    assert.ok(Math.hypot(p.x - seat.x, p.z - seat.z) < 1);
  }
  const apart = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(apart > 0.6 && apart < 1.4, `shoulder to shoulder, ${apart.toFixed(2)} m`);
  assert.equal(seatNear(state, { ...a, id: 'c' }), null, 'a full log takes nobody else');
});

test('a log looks out to sea, and another faces the fire within its warmth', () => {
  const view = (s) => ({ x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) });
  assert.ok(SEATS.some((s) => view(s).z > 0.8 && s.z > 9), 'sea view');
  assert.ok(SEATS.some((s) => {
    const d = Math.hypot(s.x, s.z);
    return d < S.fire.warmRadius && (view(s).x * -s.x + view(s).z * -s.z) / d > 0.9;
  }), 'fireside');
});

test('sitting by the fire warms you faster than standing', () => {
  const warmed = (sitting) => {
    const state = createGame();
    const p = state.players[0];
    Object.assign(p, { x: 0, z: 2, warmth: 40 });
    state.fire = { lit: true, fuel: 3, lostInStorm: false };
    if (sitting) step(state, [act('p1', sit)]);
    for (let i = 0; i < 300; i++) step(state);
    return p.warmth;
  };
  assert.ok(warmed(true) > warmed(false) * 1.1);
});

test('you can feed the fire without getting up', () => {
  const state = createGame();
  const p = state.players[0];
  const seat = SEATS.findIndex((s) => Math.hypot(s.x, s.z) < S.fire.warmRadius);
  Object.assign(p, { x: SEATS[seat].x, z: SEATS[seat].z + 0.8 });
  state.fire = { lit: true, fuel: 1, lostInStorm: false };
  state.pile = 1;
  step(state, [act('p1', sit)]);
  assert.equal(p.sitting?.seat, seat);
  step(state, [act('p1', { type: 'use', target: 'fire' })]);
  for (let i = 0; i < 60; i++) step(state);
  assert.ok(state.fire.fuel > 1.9);
  assert.ok(p.sitting);
});

test('sitting survives the trip over the network', () => {
  const state = createGame();
  step(state, [act('p1', sit)]);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});
