// The fire is something to enjoy, not a meter to chase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { gustsFor } from '../src/rules/calendar.js';
import { play } from './bot.js';

for (const [who, playerIds] of [['alone', ['p1']], ['two players', ['p1', 'p2']]]) {
  /** How long a fire lasts on a rainy night with no roof and nobody helping. */
  const lasts = (fuel, time = S.dayLength + 70) => {
    const state = createGame({ seed: 4, playerIds });
    Object.assign(state, { time, tick: Math.round(time * S.tickRate), fire: { lit: true, fuel } });
    for (const p of state.players) Object.assign(p, { x: 0, z: -20 });
    const from = state.time;
    while (state.fire.lit && state.time < from + 300) step(state);
    return state.time - from;
  };

  test(`${who}: one log burns for over a minute, even in the rain with no roof`, () => {
    assert.ok(lasts(1) >= 60, `${lasts(1).toFixed(0)} s`);
  });

  test(`${who}: you can fill the fire and forget it for four minutes`, () => {
    assert.ok(lasts(S.fire.maxFuel) >= 240, `${lasts(S.fire.maxFuel).toFixed(0)} s`);
  });

  test(`${who}: no gust can put out a fire with one log on it`, () => {
    const [gust] = gustsFor(4, 0);
    assert.ok(lasts(1, Math.floor(gust.at)) > 20);
  });

  test(`${who}: a daytime fire of three logs burns for eight minutes or more`, () => {
    const state = createGame({ playerIds });
    state.fire = { lit: true, fuel: 3 };
    step(state);
    assert.ok((TICK / (3 - state.fire.fuel)) * 3 >= 480);
  });
}

const nightsKept = (plans) => Array.from({ length: 10 }, (_, i) => play(201 + i, plans)).filter((r) => r.kept).length;

test('an unhurried player who gathers wood twice has a fire all night', () => {
  assert.ok(nightsKept([{ jobs: ['wood', 'wood'], hesitation: 5, nightRuns: false }]) >= 9);
});

test('two unhurried friends do too, even if only one of them tends it', () => {
  assert.ok(nightsKept([{ jobs: ['wood', 'wood'], hesitation: 5, nightRuns: false }, { jobs: ['wood'], hesitation: 5, tends: false }]) >= 9);
});
