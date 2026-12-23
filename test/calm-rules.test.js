// Stage 2: nothing here can be lost, nothing hurries you, and morning always comes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { CYCLE, partOf, storminess } from '../src/rules/calendar.js';
import { SEATS } from '../src/rules/world.js';
import { HINTS, nextHint } from '../src/hints.js';

const act = (player, action) => ({ player, action });
const run = (state, seconds, actions = () => []) => {
  const events = [];
  for (let t = 0; t < seconds; t += TICK) events.push(...step(state, actions()));
  return events;
};
const jumpTo = (state, time) => Object.assign(state, { time, tick: Math.round(time * S.tickRate) });
const NIGHT = S.dayLength + S.nightLength / 2;

test('however carelessly you play, the game never ends and you can always walk', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const state = createGame({ seed, playerIds: ['a', 'b'] });
    let n = seed;
    const luck = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const targets = () => ['fire', 'pile', 'roof:0', 'roof:3', `item:${1 + Math.floor(luck() * 60)}`][Math.floor(luck() * 5)];
    let moves = {};
    for (let t = 0; t < CYCLE * 1.3; t += TICK) {
      const actions = [];
      for (const id of ['a', 'b']) {
        if (luck() < 0.01) moves[id] = { type: 'move', x: luck() * 2 - 1, z: luck(), run: luck() < 0.5, yaw: luck() * 6 };
        if (moves[id]) actions.push(act(id, moves[id]));
        if (luck() < 0.01) actions.push(act(id, [{ type: 'use', target: targets() }, { type: 'drop' }, { type: 'sit' }, { type: 'release' }][Math.floor(luck() * 4)]));
      }
      step(state, actions);
    }
    assert.ok(state.time > CYCLE * 1.29, 'time keeps passing');
    for (const p of state.players) {
      assert.ok(p.warmth >= 0 && p.warmth <= 100);
      const from = { x: p.x, z: p.z };
      run(state, 1, () => [act(p.id, { type: 'move', x: 0, z: 1, yaw: Math.atan2(p.x, p.z) })]);
      assert.ok(Math.hypot(p.x - from.x, p.z - from.z) > 1 || Math.hypot(p.x, p.z) < 3, 'can still walk towards the camp');
    }
  }
});

test('there is no score, no losing and no timer anywhere in the game', () => {
  const state = createGame({ playerIds: ['a', 'b'] });
  jumpTo(state, NIGHT);
  const events = run(state, 60);
  const words = JSON.stringify([state, events]);
  for (const word of ['score', 'lost', 'won', 'down', 'left', 'collapse', 'unreached']) assert.ok(!words.includes(word), word);
});

test('morning always comes, even if you do nothing at all, and another evening follows', () => {
  const state = createGame();
  const parts = [];
  for (let t = 0; t < CYCLE * 2 + 5; t += TICK) {
    step(state);
    const { part } = partOf(state.time);
    if (parts.at(-1) !== part) parts.push(part);
  }
  assert.deepEqual(parts, ['day', 'night', 'morning', 'day', 'night', 'morning', 'day']);
});

test('cold makes your steps slower, little by little, but never by half', () => {
  const pace = (warmth) => {
    const state = createGame();
    const p = Object.assign(state.players[0], { warmth });
    const z = p.z;
    run(state, 1, () => [act('p1', { type: 'move', x: 0, z: 1, yaw: 0 })]);
    return z - p.z;
  };
  const [warm, cool, cold, frozen] = [90, 30, 10, 0].map(pace);
  assert.equal(pace(50), warm, 'no difference while comfortable');
  assert.ok(warm > cool && cool > cold && cold > frozen);
  assert.ok(frozen > warm * 0.55);
});

test('getting cold takes a while, and rain is colder than a clear night', () => {
  const after = (night) => {
    const state = createGame();
    jumpTo(state, CYCLE * night + NIGHT);
    Object.assign(state.players[0], { x: 0, z: -20, warmth: 80 });
    run(state, 60);
    return state.players[0].warmth;
  };
  assert.equal(storminess(0), 1, 'the first night is stormy');
  assert.equal(storminess(1), 0, 'the second is clear');
  assert.ok(after(0) > 25, `after a minute out in the rain: ${after(0)}`);
  assert.ok(after(1) > after(0) + 5);
});

test('a friend close by keeps you warmer, and sitting together brings you round without a fire', () => {
  const night = (setUp) => {
    const state = createGame({ playerIds: ['a', 'b'] });
    jumpTo(state, NIGHT);
    for (const p of state.players) p.warmth = 30;
    setUp(state);
    run(state, 30);
    return state.players[0].warmth;
  };
  const apart = night(({ players: [a, b] }) => (Object.assign(a, { x: 0, z: -20 }), Object.assign(b, { x: 20, z: 5 })));
  const close = night(({ players: [a, b] }) => (Object.assign(a, { x: 0, z: -20 }), Object.assign(b, { x: 1, z: -20 })));
  const together = night((state) => {
    for (const p of state.players) Object.assign(p, { x: SEATS[0].x, z: SEATS[0].z + 1 });
    step(state, [act('a', { type: 'sit' }), act('b', { type: 'sit' })]);
  });
  assert.ok(close > apart + 3);
  assert.ok(together > 32, `${together}`);
});

test('daylight brings you back to comfortable by itself', () => {
  const state = createGame();
  state.players[0].warmth = 5;
  run(state, 120);
  assert.ok(state.players[0].warmth > 45);
});

test('each morning the sea brings more driftwood, but it never piles up', () => {
  const state = createGame({ seed: 3 });
  const logs = () => state.items.filter((i) => i.kind === 'log').length;
  const first = logs();
  state.items = state.items.filter((i) => i.kind !== 'log');
  jumpTo(state, S.dayLength + S.nightLength - 1);
  run(state, 2);
  assert.ok(logs() >= first * 0.8, `${logs()} new logs`);
  const ids = new Set(state.items.map((i) => i.id));
  assert.equal(ids.size, state.items.length, 'every log is its own');
  jumpTo(state, CYCLE + S.dayLength + S.nightLength - 1);
  run(state, 2);
  assert.ok(logs() <= first);
});

test('hints are quiet: no numbers, no shouting, no orders, and each comes only once', () => {
  assert.ok(HINTS.length >= 5);
  for (const { text } of HINTS) {
    assert.doesNotMatch(text, /[0-9!]|second|hurry|quick|must|warning|danger|before it/i, text);
    assert.ok(text.length < 90, text);
  }
  const state = createGame();
  const seen = new Set();
  const shown = [];
  const look = () => {
    const hint = nextHint(state, state.players[0], seen);
    if (hint) {
      seen.add(hint.id);
      shown.push(hint.id);
    }
  };
  for (const time of [1, 40, 300, 700, 900, 1100, CYCLE + 40, CYCLE + 700]) {
    jumpTo(state, time);
    state.pile = time > 600 ? 3 : 0;
    state.players[0].warmth = time === 900 ? 10 : 80;
    look();
    look();
  }
  assert.equal(new Set(shown).size, shown.length);
  assert.ok(shown.length >= 4);
});

test('a long evening is the same for both players however it is reached', () => {
  const a = createGame({ seed: 5 });
  jumpTo(a, CYCLE - 2);
  const b = JSON.parse(JSON.stringify(a));
  run(a, 5);
  run(b, 5);
  assert.deepEqual(a, b);
});
