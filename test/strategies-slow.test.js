import test from 'node:test';
import assert from 'node:assert/strict';
import { play, STRATEGIES } from './bot.js';

const hesitation = 3;
const winRate = (name) => {
  let wins = 0;
  for (let seed = 101; seed <= 115; seed++)
    if (play(seed, [{ ...STRATEGIES[name], hesitation }]).state.phase === 'won') wins++;
  return wins / 15;
};

for (const name of ['do nothing', 'roof and food, no wood'])
  test(`slow player always loses: ${name}`, () => assert.equal(winRate(name), 0));

for (const name of ['wood only', 'wood, then roof', 'wood, then food'])
  test(`slow player can win: ${name}`, () => assert.ok(winRate(name) >= 0.9));

for (const name of ['wood only', 'roof plan'])
  test(`slow player can enjoy the night without minding the gusts: ${name}`, () =>
    assert.ok(winRate(`${name}, ignores gusts`) >= 0.9));
