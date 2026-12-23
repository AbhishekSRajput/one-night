import { play, STRATEGIES } from './bot.js';

const RUNS = 20;
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const jobTimes = {};
const rows = {};
for (const hesitation of [1.2, 3]) {
  for (const [name, plan] of Object.entries(STRATEGIES)) {
    const runs = Array.from({ length: RUNS }, (_, i) => play(i + 1, [{ ...plan, hesitation }]));
    const wins = runs.filter((r) => r.state.phase === 'won');
    if (hesitation === 3)
      for (const r of runs) for (const [job, t] of r.bots[0].log) (jobTimes[job] ??= []).push(t);
    rows[`${hesitation === 3 ? 'slow' : 'quick'}: ${name}`] = {
      'win %': Math.round((wins.length / RUNS) * 100),
      score: Math.round(mean(wins.map((r) => r.state.score.total))),
      'logs at dusk': +mean(runs.map((r) => r.dusk?.pile ?? 0)).toFixed(1),
      roof: +mean(runs.map((r) => r.dusk?.roof ?? 0)).toFixed(1),
      'fire kept %': Math.round((runs.filter((r) => !r.state.fire.lostInStorm).length / RUNS) * 100),
    };
  }
}
console.table(rows);
console.log('Seconds per job (slow bot):', Object.fromEntries(Object.entries(jobTimes).map(([k, v]) => [k, Math.round(mean(v))])));
