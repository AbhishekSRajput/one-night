import test from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, createGame, removePlayer, roofNeeded, step, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { play } from './bot.js';

const act = (player, action) => ({ player, action });

test('when a friend goes home the evening carries on, and they can come back', () => {
  const state = createGame({ playerIds: ['a', 'b'] });
  state.players[1].hands = { kind: 'log', count: 2 };
  const items = state.items.length;
  assert.equal(roofNeeded(state), 8);
  removePlayer(state, 'b');
  assert.equal(state.items.length, items + 2, 'what they carried stays');
  assert.equal(roofNeeded(state), 4);
  step(state);
  addPlayer(state, 'b');
  assert.equal(roofNeeded(state), 8);
  step(state, [act('b', { type: 'move', x: 0, z: 1, yaw: 0 })]);
  assert.equal(state.players.length, 2);
});

test('calling to a friend: only friendly words, and not too often', () => {
  const state = createGame({ playerIds: ['a', 'b'] });
  const ping = (kind) => step(state, [act('b', { type: 'ping', kind })]).filter((e) => e.type === 'ping').length;
  assert.equal(ping('insult'), 0);
  assert.equal(ping('here'), 1);
  assert.equal(ping('here'), 0, 'too soon');
  for (let t = 0; t < S.pingEvery; t += TICK) step(state);
  assert.equal(ping('cold'), 1);
});

test('two friends can finish the shelter and still have wood for the night', () => {
  const { state, kept } = play(5, [{ jobs: ['wood', 'wood', 'wood'], hesitation: 3 }, { jobs: ['roof', 'wood'], hesitation: 3 }]);
  assert.ok(kept);
  assert.ok(state.roof.every((n) => n === 2));
});
