// A simple player for balancing. It only sends actions, exactly like a person would,
// and it hesitates between jobs so its times are closer to human ones.
import { currentGust, isOver, isShielding, rulesFor, roofNeeded, roofDone, step, createGame, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { FIRE, PILE, POSTS } from '../src/rules/world.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const JOB_SECONDS = { wood: 36, roof: 75, food: 36 };

export class Bot {
  /** `source` is anything with a `state`: a plain holder, or an online session. */
  constructor(source, id, { jobs = [], shields = true, nightRuns = true, hesitation = 1.2, tends = true, runner = false } = {}) {
    Object.assign(this, { source, id, jobs, shields, nightRuns, hesitation, tends, runner });
    this.aim = null; // the item this bot is walking to, so a friend picks another
    this.friends = [];
    this.log = [];
    this.script = this.live();
  }

  get state() {
    return this.source.state;
  }

  get me() {
    return this.state.players.find((p) => p.id === this.id);
  }

  next() {
    return (this.script.next().value ?? []).map((action) => ({ player: this.id, action }));
  }

  *wait(seconds) {
    yield [{ type: 'move', x: 0, z: 0, yaw: this.me.yaw }];
    for (let t = 0; t < seconds; t += TICK) yield [];
  }

  *goTo(spot, stop = 1.4, giveUp = () => false) {
    let last = { x: this.me.x, z: this.me.z };
    let ticks = 0;
    let dodge = 0;
    let side = 1;
    let tries = 0;
    while (dist(this.me, spot) > stop) {
      if (giveUp()) return false;
      if (++ticks % 15 === 0) {
        if (dodge <= 0 && dist(this.me, last) < 0.4) {
          // Walk around whatever is in the way, further each time, trying the other side too.
          dodge = 25 + 15 * tries++;
          side = tries % 3 === 0 ? -side : side;
        }
        last = { x: this.me.x, z: this.me.z };
      }
      let yaw = Math.atan2(-(spot.x - this.me.x), -(spot.z - this.me.z));
      if (dodge > 0) {
        dodge--;
        yaw += 1.45 * side;
      }
      yield [{ type: 'move', x: 0, z: 1, run: true, yaw }];
      if (ticks > 60 * 40) return false;
    }
    yield [{ type: 'move', x: 0, z: 0, yaw: this.me.yaw }];
    return true;
  }

  *use(target) {
    yield* this.wait(this.hesitation * 0.5);
    yield [{ type: 'use', target }];
    while (this.me.use) yield [];
  }

  nearest(kind) {
    const taken = this.friends.map((f) => f.aim);
    const items = this.state.items.filter((i) => i.kind === kind && !taken.includes(i.id));
    return items.sort((a, b) => dist(a, this.me) - dist(b, this.me))[0];
  }

  *collect(kind, count) {
    for (let i = 0; i < count; i++) {
      const item = this.nearest(kind);
      if (!item) return;
      this.aim = item.id;
      yield* this.wait(this.hesitation); // look around for it
      yield* this.goTo(item);
      yield* this.use(`item:${item.id}`);
      this.aim = null;
    }
  }

  *wood(count = S.carry.log) {
    yield* this.collect('log', count);
    yield* this.goTo(PILE);
    yield* this.use('pile');
  }

  *roof() {
    while (roofDone(this.state) < roofNeeded(this.state)) {
      const before = roofDone(this.state);
      yield* this.collect('frond', Math.min(2, roofNeeded(this.state) - before));
      if (this.me.hands.kind !== 'frond') return;
      while (this.me.hands.kind === 'frond') {
        const i = this.state.roof.findIndex((n) => n < rulesFor(this.state).roofLayers);
        if (i < 0) return void (yield [{ type: 'drop' }]);
        yield* this.goTo(POSTS[i]);
        yield* this.use(`roof:${i}`);
      }
    }
  }

  *food() {
    yield* this.collect('mussel', 1);
    yield* this.goTo(FIRE);
    if (!this.state.fire.lit) yield* this.use('fire');
    yield* this.use('fire');
  }

  *live() {
    for (const job of this.jobs) {
      // Like a person watching the sun: do not start what cannot be finished by dusk.
      if (this.state.time + JOB_SECONDS[job] * (this.hesitation > 2 ? 1 : 0.7) > S.dayLength - 8) continue;
      const from = this.state.time;
      yield* this[job]();
      this.log.push([job, this.state.time - from]);
    }
    if (!this.tends) while (true) yield [];
    yield* this.goTo(FIRE);
    while (this.state.time < S.dayLength - 30) yield []; // light the fire as it gets dark
    while (true) {
      const fallen = this.state.players.find((p) => p.down && p.id !== this.id);
      if (fallen && !this.me.down) yield* this.rescue(fallen);
      else yield* this.night();
    }
  }

  *rescue({ id }) {
    const friend = () => this.state.players.find((p) => p.id === id) ?? { down: false, ...FIRE };
    yield [{ type: 'drop' }];
    yield* this.goTo(friend(), 1.2, () => !friend().down);
    yield [{ type: 'use', target: `player:${id}` }];
    if (this.me.use) yield* this.goTo(FIRE, 2, () => !friend().down);
    yield [{ type: 'release' }];
    if (!this.state.fire.lit) yield* this.use('fire');
    yield* this.wait(1);
  }

  *night() {
    const { state } = this;
    const gust = currentGust(state);
    const hasLog = state.pile > 0 || this.me.hands.kind === 'log';
    if (hasLog && state.fire.lit === false) {
      yield* this.goTo(FIRE);
      yield* this.use('fire');
    } else if (hasLog && state.fire.fuel < 1.5) {
      yield* this.goTo(FIRE);
      yield* this.use('fire');
    } else if (gust && this.shields && !(this.runner && this.friends.length) && !isShielding(this.me, gust)) {
      yield* this.wait(this.hesitation * 0.4);
      yield* this.goTo({ x: Math.cos(gust.angle) * 1.7, z: Math.sin(gust.angle) * 1.7 }, 0.5);
    } else if ((!hasLog || (this.runner && state.pile < 6)) && this.nightRuns && this.me.warmth > 75 && state.items.some((i) => i.kind === 'log')) {
      yield* this.wood(2);
    } else {
      yield [];
    }
  }
}

export function play(seed, plans, scenario) {
  const playerIds = plans.map((_, i) => `p${i + 1}`);
  const state = createGame({ seed, playerIds, scenario });
  const bots = plans.map((plan, i) => new Bot({ state }, playerIds[i], plan));
  for (const bot of bots) bot.friends = bots.filter((b) => b !== bot);
  let dusk = null;
  while (!isOver(state)) {
    step(state, bots.flatMap((b) => b.next()));
    if (!dusk && state.phase !== 'day')
      dusk = { pile: state.pile, roof: roofDone(state), fed: state.players[0].fed };
  }
  return { state, bots, dusk };
}

export const STRATEGIES = {
  'do nothing': { jobs: [], tends: false },
  'wood only': { jobs: Array(9).fill('wood') },
  'wood, then roof': { jobs: ['wood', 'wood', 'roof', 'wood', 'wood'] },
  'wood, then food': { jobs: ['wood', 'wood', 'food', 'wood', 'wood', 'wood'] },
  'roof and food, no wood': { jobs: ['roof', 'food'] },
  'all three': { jobs: ['wood', 'roof', 'food', 'wood', 'wood'] },
  'wood only, ignores gusts': { jobs: Array(9).fill('wood'), shields: false },
  'roof plan, ignores gusts': { jobs: ['wood', 'wood', 'roof', 'wood', 'wood'], shields: false },
};

// Two players. The second one runs for wood at night while the first shields the fire.
export const DUOS = {
  'both do nothing': [{ jobs: [], tends: false }, { jobs: [], tends: false }],
  'both only gather wood': [{ jobs: Array(9).fill('wood') }, { jobs: Array(9).fill('wood'), runner: true }],
  'one wood, one roof': [{ jobs: Array(9).fill('wood') }, { jobs: ['roof', 'wood', 'wood'], runner: true }],
  'wood, and both eat': [{ jobs: ['wood', 'wood', 'food', 'wood', 'wood'] }, { jobs: ['wood', 'food', 'wood', 'wood', 'wood'], runner: true }],
  'everything': [{ jobs: ['wood', 'food', 'wood', 'wood', 'wood'] }, { jobs: ['roof', 'food', 'wood'], runner: true }],
  'one friend does nothing': [{ jobs: Array(9).fill('wood') }, { jobs: [], tends: false }],
  'nobody shields': [{ jobs: Array(9).fill('wood'), shields: false }, { jobs: ['roof', 'wood', 'wood'], shields: false }],
};
