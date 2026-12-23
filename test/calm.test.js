// The fire is something to enjoy, not a meter to chase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { play } from './bot.js';

const CREWS = [['alone', ['p1']], ['two players', ['p1', 'p2']]];
const inStorm = (playerIds) => {
  const state = createGame({ seed: 4, playerIds, scenario: 'storm' });
  while (state.phase === 'day') step(state);
  state.roof = [0, 0, 0, 0];
  for (const p of state.players) Object.assign(p, { x: 0, z: -9, warmth: 100 }); // nobody is helping
  return state;
};
const secondsUntilOut = (state) => {
  const from = state.time;
  while (state.fire.lit && state.phase === 'storm') {
    for (const p of state.players) p.warmth = 100;
    step(state);
  }
  return state.time - from;
};

for (const [who, ids] of CREWS) {
  test(`${who}: a single log burns for at least half a minute, even in the storm with no roof`, () => {
    const state = inStorm(ids);
    state.gusts = [];
    state.fire = { lit: true, fuel: 1, lostInStorm: false };
    const lasted = secondsUntilOut(state);
    assert.ok(lasted >= 30, `lasted ${lasted.toFixed(1)} s`);
  });

  test(`${who}: you can fill the fire and leave it alone for a minute and a half in the storm`, () => {
    const state = inStorm(ids);
    state.fire = { lit: true, fuel: S.fire.maxFuel, lostInStorm: false };
    const lasted = secondsUntilOut(state);
    assert.ok(lasted >= 90, `lasted ${lasted.toFixed(1)} s, gusts included`);
  });

  test(`${who}: no single gust can put out a fire with one log on it`, () => {
    const state = inStorm(ids);
    state.gusts = [{ at: state.time + 0.5, angle: 1 }];
    state.fire = { lit: true, fuel: 1, lostInStorm: false };
    for (let t = 0; t < 1 + S.gust.warning + S.gust.blow; t += 1 / S.tickRate) step(state);
    assert.ok(state.fire.lit, 'still burning after the gust');
  });

  test(`${who}: a daytime fire of three logs burns for five minutes`, () => {
    const state = createGame({ playerIds: ids });
    state.fire = { lit: true, fuel: 3, lostInStorm: false };
    const perLog = (() => {
      step(state);
      return (1 / S.tickRate) / (3 - state.fire.fuel);
    })();
    assert.ok(perLog * 3 >= 300, `${(perLog * 3).toFixed(0)} s`);
  });
}

test('an unhurried player who gathers wood twice keeps the fire all night', () => {
  let kept = 0;
  for (let seed = 201; seed <= 212; seed++) {
    const { state } = play(seed, [{ jobs: ['wood', 'wood'], hesitation: 5, nightRuns: false }]);
    if (state.phase === 'won' && !state.fire.lostInStorm) kept++;
  }
  assert.ok(kept >= 11, `${kept} of 12 nights`);
});

test('two unhurried friends do too, even if only one tends the fire', () => {
  let kept = 0;
  for (let seed = 201; seed <= 212; seed++) {
    const { state } = play(seed, [{ jobs: ['wood', 'wood'], hesitation: 5, nightRuns: false }, { jobs: ['wood'], hesitation: 5, tends: false }]);
    if (state.phase === 'won' && !state.fire.lostInStorm) kept++;
  }
  assert.ok(kept >= 11, `${kept} of 12 nights`);
});
