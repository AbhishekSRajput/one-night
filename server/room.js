// One room: up to two players and the real copy of their game.
// It knows nothing about sockets or timers, so it can run in Node now and on Cloudflare later.
import { addPlayer, createGame, isOver, removePlayer, step } from '../src/rules/game.js';

const MAX_PLAYERS = 2;
const SNAPSHOT_EVERY = 3; // ticks, so 20 times a second
const MAX_TICKS_PER_MESSAGE = 60;
const MAX_ACTIONS_PER_TICK = 8;
const MAX_WAITING = 400;

export class Room {
  constructor(code, { makeSeed = () => Math.floor(Math.random() * 1e9) } = {}) {
    this.code = code;
    this.makeSeed = makeSeed;
    this.members = new Map(); // player id -> { send, ack, itemsSent }
    this.phase = 'lobby'; // lobby, playing, over
    this.state = null;
    this.run = 0; // counts restarts, so late messages from an old run are ignored
    this.inbox = [];
    this.events = [];
  }

  get full() {
    return this.members.size >= MAX_PLAYERS;
  }

  /** Returns the new player's id, or null if the room is full. */
  join(send) {
    if (this.full) return null;
    const id = this.members.has('p1') ? 'p2' : 'p1';
    this.members.set(id, { send, ack: 0, itemsSent: null });
    send({ t: 'welcome', you: id, code: this.code });
    if (this.phase === 'playing') {
      this.events.push(...addPlayer(this.state, id));
      this.sendStart(id);
    }
    this.sendLobby();
    return id;
  }

  leave(id) {
    if (!this.members.delete(id)) return;
    this.inbox = this.inbox.filter((m) => m.player !== id);
    if (this.members.size === 0) {
      this.phase = 'lobby';
      this.state = null;
      return;
    }
    if (this.phase === 'playing') this.events.push(...removePlayer(this.state, id));
    this.sendLobby();
  }

  /** Handles one message. Anything malformed is ignored. */
  receive(id, message) {
    const member = this.members.get(id);
    if (!member || typeof message !== 'object' || message === null) return;
    if (message.t === 'start' && this.phase !== 'playing') {
      this.start(message.scenario === 'storm' ? 'storm' : 'full');
    } else if (message.t === 'in' && message.run === this.run && Array.isArray(message.ticks)) {
      for (const entry of message.ticks.slice(0, MAX_TICKS_PER_MESSAGE)) {
        if (!Array.isArray(entry)) continue;
        const [seq, actions] = entry;
        if (!Number.isInteger(seq) || seq <= member.ack || !Array.isArray(actions)) continue;
        member.ack = seq;
        for (const action of actions.slice(0, MAX_ACTIONS_PER_TICK)) {
          if (this.inbox.length < MAX_WAITING) this.inbox.push({ player: id, action });
        }
      }
    }
  }

  start(scenario) {
    this.run++;
    this.phase = 'playing';
    this.inbox = [];
    this.events = [];
    this.state = createGame({ seed: this.makeSeed(), playerIds: [...this.members.keys()].sort(), scenario });
    for (const id of this.members.keys()) this.sendStart(id);
  }

  tick() {
    if (this.phase !== 'playing') return;
    const actions = this.inbox;
    this.inbox = [];
    this.events.push(...step(this.state, actions));
    const over = isOver(this.state);
    if (over || this.state.tick % SNAPSHOT_EVERY === 0) this.sendSnapshots();
    if (over) {
      this.phase = 'over';
      this.sendLobby();
    }
  }

  sendLobby() {
    for (const { send } of this.members.values()) send({ t: 'lobby', players: this.members.size, phase: this.phase });
  }

  sendStart(id) {
    const member = this.members.get(id);
    member.ack = 0;
    member.itemsSent = JSON.stringify(this.state.items);
    member.send({ t: 'start', run: this.run, state: this.state });
  }

  sendSnapshots() {
    // The gust plan never changes and items rarely do, so they are left out when they can be.
    const { gusts, items, ...rest } = this.state;
    const itemsNow = JSON.stringify(items);
    for (const member of this.members.values()) {
      const message = { t: 'state', ack: member.ack, state: rest, events: this.events };
      if (member.itemsSent !== itemsNow) {
        message.items = items;
        member.itemsSent = itemsNow;
      }
      member.send(message);
    }
    this.events = [];
  }
}
