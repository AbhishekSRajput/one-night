import { createGame, isOver, step, TICK } from './rules/game.js';

/*
 * A session is one player's view of a game. Both kinds below have:
 *   state, me, player, over, online
 *   send(action)            something the player did
 *   advance(seconds, move)  let time pass; returns what happened
 *   viewOf(player)          where to draw someone, smoothly
 */

class Session {
  constructor() {
    this.queue = [];
    this.spare = 0;
    this.before = null; // own position one tick ago
  }

  get player() {
    return this.state.players.find((p) => p.id === this.me);
  }

  send(action) {
    this.queue.push(action);
  }

  takeActions(move) {
    const actions = move ? [move, ...this.queue] : this.queue;
    this.queue = [];
    return actions;
  }

  mine(actions) {
    return actions.map((action) => ({ player: this.me, action }));
  }

  remember() {
    const { x, z } = this.player;
    this.before = { x, z };
  }

  smoothSelf() {
    const p = this.player;
    const from = this.before ?? p;
    const t = this.spare / TICK;
    return { x: from.x + (p.x - from.x) * t, z: from.z + (p.z - from.z) * t, yaw: p.yaw };
  }
}

/** One player, on this computer only. */
export class LocalSession extends Session {
  online = false;

  constructor(options) {
    super();
    this.state = createGame(options);
    this.me = this.state.players[0].id;
  }

  get over() {
    return isOver(this.state);
  }

  advance(seconds, move) {
    const events = [];
    this.spare += seconds;
    while (this.spare >= TICK) {
      this.spare -= TICK;
      this.remember();
      events.push(...step(this.state, this.mine(this.takeActions(move))));
    }
    return events;
  }

  viewOf() {
    return this.smoothSelf();
  }
}

const FRIEND_DELAY = 0.1; // seconds; friends are drawn slightly in the past so they move smoothly
const FRIEND_EASE = 12; // higher follows more tightly, lower hides uneven delivery better
const MAX_UNCONFIRMED = 240;
const OWN_EVENTS = /^(take-|stack|patch|light|feed|cook|drop|refused|ping)/;

/**
 * A game run by the room server. Your own actions show at once: this computer plays them
 * straight away, then replays them on top of each update the server sends.
 */
export class RemoteSession extends Session {
  online = true;

  /** `post` sends one message to the server. */
  constructor({ me, run, state, post }) {
    super();
    Object.assign(this, { me, run, state, post });
    this.gusts = state.gusts;
    this.items = state.items;
    this.over = isOver(state);
    this.seq = 0;
    this.unconfirmed = []; // [seq, actions] the server has not answered yet
    this.outbox = [];
    this.arrived = []; // events from the server
    this.slip = { x: 0, z: 0 }; // leftover correction, faded out instead of jumping
    this.history = []; // recent server positions of everyone, for drawing friends
    this.clock = state.time;
    this.friends = new Map(); // where friends are drawn
    this.keepHistory(state);
  }

  advance(seconds, move) {
    const events = [];
    this.spare += seconds;
    while (this.spare >= TICK) {
      this.spare -= TICK;
      if (this.over) continue;
      this.remember();
      const actions = this.takeActions(move);
      const entry = [++this.seq, actions];
      this.unconfirmed.push(entry);
      if (this.unconfirmed.length > MAX_UNCONFIRMED) this.unconfirmed.shift();
      this.outbox.push(entry);
      for (const e of step(this.state, this.mine(actions))) if (this.isOwn(e)) events.push(e);
    }
    // Three ticks at a time keeps the message count, and the server bill, down.
    if (this.outbox.length >= 3) {
      this.post({ t: 'in', run: this.run, ticks: this.outbox });
      this.outbox = [];
    }
    const fade = Math.exp(-seconds * 12);
    this.slip.x *= fade;
    this.slip.z *= fade;

    // Follow the server's clock a little behind, easing rather than jumping.
    const newest = this.history.at(-1).time;
    this.clock += seconds;
    const drift = newest - FRIEND_DELAY - this.clock;
    this.clock += Math.abs(drift) > 0.5 ? drift : drift * Math.min(1, seconds * 4);

    for (const p of this.state.players) if (p.id !== this.me) this.easeFriend(p, seconds);

    events.push(...this.arrived);
    this.arrived = [];
    return events;
  }

  easeFriend(player, seconds) {
    const goal = this.friendAt(player);
    const at = this.friends.get(player.id);
    if (!at || Math.hypot(goal.x - at.x, goal.z - at.z) > 3) return void this.friends.set(player.id, goal);
    const ease = 1 - Math.exp(-seconds * FRIEND_EASE);
    const turn = Math.atan2(Math.sin(goal.yaw - at.yaw), Math.cos(goal.yaw - at.yaw));
    at.x += (goal.x - at.x) * ease;
    at.z += (goal.z - at.z) * ease;
    at.yaw += turn * ease;
  }

  /** Things you did yourself were already shown when you did them. */
  isOwn(event) {
    return event.player === this.me && OWN_EVENTS.test(event.type);
  }

  /** An update from the server. */
  receive({ ack, state, items, events }) {
    if (items) this.items = items;
    const shown = this.smoothSelf();
    this.unconfirmed = this.unconfirmed.filter(([seq]) => seq > ack);
    this.over = isOver(state);
    this.keepHistory(state);
    this.arrived.push(...events.filter((e) => !this.isOwn(e)));

    this.state = structuredClone({ ...state, items: this.items, gusts: this.gusts });
    this.before = null;
    for (const [, actions] of this.unconfirmed) {
      this.remember();
      step(this.state, this.mine(actions));
    }
    const now = this.smoothSelf();
    this.slip.x += shown.x - now.x;
    this.slip.z += shown.z - now.z;
    if (Math.hypot(this.slip.x, this.slip.z) > 3) this.slip = { x: 0, z: 0 };
  }

  keepHistory({ time, players }) {
    this.history.push({ time, players: new Map(players.map((p) => [p.id, { x: p.x, z: p.z, yaw: p.yaw }])) });
    if (this.history.length > 30) this.history.shift();
  }

  viewOf(player) {
    if (player.id === this.me) {
      const at = this.smoothSelf();
      return { x: at.x + this.slip.x, z: at.z + this.slip.z, yaw: at.yaw };
    }
    return this.friends.get(player.id) ?? player;
  }

  /** A friend's place at the drawing clock, between the two nearest server updates. */
  friendAt(player) {
    let later = this.history.findIndex((h) => h.time >= this.clock);
    if (later < 0) later = this.history.length - 1;
    const b = this.history[later].players.get(player.id) ?? player;
    const from = this.history[Math.max(0, later - 1)];
    const a = from.players.get(player.id) ?? b;
    const span = this.history[later].time - from.time;
    const t = span > 0 ? Math.min(1, Math.max(0, (this.clock - from.time) / span)) : 1;
    const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: a.yaw + turn * t };
  }
}
