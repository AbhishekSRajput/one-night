import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';
import { Connection } from '../src/connection.js';
import { isOver, TICK } from '../src/rules/game.js';
import { SETTINGS as S } from '../src/rules/settings.js';
import { Bot } from './bot.js';

/** A room and its players in pretend time, with every message delayed. */
class Net {
  constructor({ lag = 0, jitter = 0, seed = 7 } = {}) {
    Object.assign(this, { lag, jitter, now: 0, mail: [], clients: [] });
    this.room = new Room('TEST22', { makeSeed: () => seed });
    this.noise = 1;
  }

  /** Delivers in order, like a real socket, after half the round trip. */
  post(lane, deliver) {
    this.noise = (this.noise * 16807) % 2147483647;
    const at = Math.max(lane.last ?? 0, this.now + this.lag / 2 + (this.noise / 2147483647) * this.jitter);
    lane.last = at;
    this.mail.push({ at, deliver });
  }

  join() {
    const up = {};
    const down = {};
    const client = { lobby: null, session: null, closed: null };
    const socket = { readyState: 1, close: () => client.leave() };
    client.connection = new Connection(null, {
      onLobby: (l) => (client.lobby = l),
      onStart: (s) => (client.session = s),
      onClosed: (r) => (client.closed = r),
    }, () => socket);
    client.id = this.room.join((m) => {
      const data = JSON.stringify(m);
      this.post(down, () => socket.onmessage({ data }));
    });
    socket.send = (text) => this.post(up, () => this.room.receive(client.id, JSON.parse(text)));
    client.leave = () => {
      socket.readyState = 3;
      this.room.leave(client.id);
      this.clients = this.clients.filter((c) => c !== client);
    };
    if (client.id) this.clients.push(client);
    return client;
  }

  tick(moves = []) {
    this.now += TICK;
    const due = this.mail.filter((m) => m.at <= this.now);
    this.mail = this.mail.filter((m) => m.at > this.now);
    for (const m of due) m.deliver();
    this.room.tick();
    this.clients.forEach((c, i) => c.session?.advance(TICK, moves[i]));
  }

  run(seconds, moves) {
    for (let t = 0; t < seconds; t += TICK) this.tick(moves);
  }
}

const pair = (options, scenario = 'full') => {
  const net = new Net(options);
  const a = net.join();
  const b = net.join();
  net.run(1);
  a.connection.start(scenario);
  net.run(1);
  return { net, a, b };
};
const still = { type: 'move', x: 0, z: 0, yaw: 0 };
const gap = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

test('your own steps show at once on a slow line, and end up where the server says', () => {
  const { net, a, b } = pair({ lag: 0.2, jitter: 0.04 });
  const from = { ...a.session.player };
  net.run(0.1, [{ type: 'move', x: 0, z: 1, yaw: 0 }, still]);
  assert.ok(gap(a.session.player, from) > 0.25, 'moved before the server could answer');
  let worst = 0;
  let last = a.session.viewOf(a.session.player);
  for (let i = 0; i < 240; i++) {
    net.tick([{ type: 'move', x: Math.sin(i / 20), z: 1, yaw: i / 60 }, still]);
    const now = a.session.viewOf(a.session.player);
    worst = Math.max(worst, gap(now, last));
    last = now;
  }
  assert.ok(worst < S.player.walk * TICK * 1.5, `no visible jumps (${worst.toFixed(3)} m in a frame)`);
  net.run(1, [still, still]);
  const truth = net.room.state.players[0];
  assert.ok(gap(a.session.player, truth) < 1e-6);
  assert.ok(gap(b.session.viewOf(b.session.state.players[0]), truth) < 0.01, 'the friend sees the same place');
});

test('a friend walking looks smooth despite uneven delivery', () => {
  const { net, b } = pair({ lag: 0.1, jitter: 0.05 });
  const walk = { type: 'move', x: 0, z: 1, yaw: 0.5 };
  net.run(1, [walk, still]);
  let last = { ...b.session.viewOf(b.session.state.players[0]) };
  const steps = [];
  for (let i = 0; i < 90; i++) {
    net.tick([walk, still]);
    const now = { ...b.session.viewOf(b.session.state.players[0]) };
    steps.push(gap(now, last) / TICK);
    last = now;
  }
  steps.sort((x, y) => x - y);
  assert.ok(steps[0] > S.player.walk * 0.5 && steps.at(-1) < S.player.walk * 1.5, `fastest ${Math.max(...steps).toFixed(2)} m/s`);
});

test('both reach for one log on a slow line: one gets it and both agree', () => {
  const { net, a, b } = pair({ lag: 0.2 });
  const log = net.room.state.items.find((i) => i.kind === 'log');
  for (const [i, p] of net.room.state.players.entries()) Object.assign(p, { x: log.x + (i ? 1 : -1), z: log.z });
  net.run(0.5, [still, still]);
  for (const c of [a, b]) c.session.send({ type: 'use', target: `item:${log.id}` });
  net.run(2, [still, still]);
  const held = net.room.state.players.map((p) => p.hands.count);
  assert.equal(held[0] + held[1], 1);
  for (const c of [a, b]) {
    assert.deepEqual(c.session.state.players.map((p) => p.hands.count), held);
    assert.ok(!c.session.state.items.some((i) => i.id === log.id));
  }
});

for (const [label, options] of [['same Wi-Fi', { lag: 0.01, jitter: 0.01 }], ['a poor connection', { lag: 0.25, jitter: 0.08 }]]) {
  test(`two players finish a whole run over ${label} and see the same ending`, () => {
    const { net, a, b } = pair(options);
    const bots = [
      new Bot(a.session, 'p1', { jobs: Array(9).fill('wood'), hesitation: 2 }),
      new Bot(b.session, 'p2', { jobs: ['roof', 'wood', 'wood'], runner: true, hesitation: 2 }),
    ];
    bots[0].friends = [bots[1]];
    bots[1].friends = [bots[0]];
    let fireGap = 0;
    while (!isOver(net.room.state) && net.now < 1200) {
      for (const bot of bots) for (const { action } of bot.next()) bot.source.send(action);
      net.tick();
      fireGap = Math.max(fireGap, Math.abs(a.session.state.pile - b.session.state.pile));
    }
    net.run(1);
    assert.equal(net.room.state.phase, 'won');
    assert.ok(a.session.over && b.session.over);
    for (const c of [a, b]) {
      assert.deepEqual(c.session.state.score, net.room.state.score);
      assert.deepEqual(c.session.state.roof, net.room.state.roof);
      assert.equal(c.session.state.pile, net.room.state.pile);
    }
    assert.ok(net.room.state.roof.every((n) => n === 2), 'the roof got built');
  });
}

test('leaving, coming back, and playing again', () => {
  const { net, a, b } = pair();
  assert.equal(net.join().id, null, 'a third player is turned away');
  b.connection.close();
  net.run(0.5);
  assert.equal(a.session.state.players.length, 1);
  assert.equal(a.lobby.players, 1);
  const back = net.join();
  net.run(0.5);
  assert.equal(back.id, 'p2');
  assert.equal(back.session.state.players.length, 2, 'straight back into the run');
  net.room.state.time = 0;
  a.connection.start('storm');
  net.run(0.2);
  assert.equal(net.room.run, 1, 'nobody can restart a run in progress');
  for (const p of net.room.state.players) p.warmth = 0;
  net.room.state.phase = 'storm';
  net.room.state.tick = 200 * S.tickRate;
  net.run(0.5);
  assert.ok(a.session.over);
  back.connection.start('storm');
  net.run(0.5);
  assert.equal(a.session.state.phase, 'day');
  assert.equal(a.session.over, false);
  a.connection.close();
  back.connection.close();
  assert.equal(net.room.state, null);
});

test('nonsense and cheating messages do no harm', () => {
  const { net, a } = pair();
  const { room } = net;
  const from = { ...room.state.players[0] };
  const junk = [null, 5, 'x', [], {}, { t: 'in' }, { t: 'in', run: 1, ticks: [null, 7, ['a', []], [1e9, null], [2.5, []]] }, { t: 'start', scenario: {} }];
  for (const m of junk) room.receive('p1', m);
  room.receive('p1', { t: 'in', run: 1, ticks: [[9e8, [null, 3, { type: 'use' }, { type: 'use', target: 'item:' }, { type: 'use', target: 'roof:9' }, { type: 'use', target: 'player:p1' }, { type: 'ping', kind: {} }]]] });
  room.receive('nobody', { t: 'in', run: 1, ticks: [] });
  net.tick();
  // Ask to run for ten seconds inside one second.
  let seq = 1e9;
  for (let t = 0; t < 60; t++) {
    room.receive('p1', { t: 'in', run: 1, ticks: Array.from({ length: 10 }, () => [++seq, [{ type: 'move', x: 1, z: 0, yaw: 0, run: true }]]) });
    net.tick();
  }
  assert.ok(gap(room.state.players[0], from) <= S.player.run * 1.6, 'no faster than running');
  assert.ok(a.session);
});
