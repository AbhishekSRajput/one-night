// A simple player for trying the game out. It only sends actions, exactly like a person would,
// and it hesitates between jobs so its times are closer to human ones.
import { rulesFor, roofNeeded, roofDone, step, createGame, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { CYCLE, SUNRISE, partOf } from '../src/rules/calendar.js';
import { FIRE, PILE, POSTS } from '../src/rules/world.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const JOB_SECONDS = { wood: 36, roof: 75, food: 36 };

export class Bot {
  /** `source` is anything with a `state`: a plain holder, or an online session. */
  constructor(source, id, { jobs = [], nightRuns = true, hesitation = 1.2, tends = true, runner = false } = {}) {
    Object.assign(this, { source, id, jobs, nightRuns, hesitation, tends, runner });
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
      yield* this.night();
    }
  }

  *night() {
    const { state } = this;
    const hasLog = state.pile > 0 || this.me.hands.kind === 'log';
    if (hasLog && state.fire.lit === false) {
      yield* this.goTo(FIRE);
      yield* this.use('fire');
    } else if (hasLog && state.fire.fuel < 1.5) {
      yield* this.goTo(FIRE);
      yield* this.use('fire');
    } else if ((!hasLog || (this.runner && state.pile < 6)) && this.nightRuns && this.me.warmth > 75 && state.items.some((i) => i.kind === 'log')) {
      yield* this.wood(2);
    } else {
      yield [];
    }
  }
}

/** Plays from the afternoon until sunrise. `kept` says whether the fire burned all night. */
export function play(seed, plans, { nights = 1 } = {}) {
  const playerIds = plans.map((_, i) => `p${i + 1}`);
  const state = createGame({ seed, playerIds });
  const bots = plans.map((plan, i) => new Bot({ state }, playerIds[i], plan));
  for (const bot of bots) bot.friends = bots.filter((b) => b !== bot);
  let kept = true;
  while (state.time < (nights - 1) * CYCLE + SUNRISE) {
    step(state, bots.flatMap((b) => b.next()));
    if (partOf(state.time).part === 'night' && !state.fire.lit) kept = false;
  }
  return { state, bots, kept };
}
