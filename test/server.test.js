import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { attachRooms } from '../server/local.js';
import { RoomHost, isCode, newCode } from '../server/host.js';

test('two real connections meet in a room, play, and leave', async () => {
  const http = createServer();
  const { rooms, stop } = attachRooms(http);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const open = (code = '') => {
    const ws = new WebSocket(`ws://127.0.0.1:${http.address().port}/room${code && `?code=${code}`}`);
    ws.got = [];
    ws.on('message', (d) => ws.got.push(JSON.parse(d)));
    ws.next = async (t) => {
      for (let i = 0; i < 300; i++) {
        const found = ws.got.find((m) => m.t === t);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`no ${t} message`);
    };
    return ws;
  };
  try {
    const a = open();
    const { code } = await a.next('welcome');
    assert.match(code, /^[A-Z2-9]{6}$/);
    assert.deepEqual((await a.next('origins')).origins, [], 'private unless shared');
    const b = open(code.toLowerCase());
    assert.equal((await b.next('welcome')).you, 'p2');
    assert.equal((await open(code).next('refused')).reason, 'full');
    assert.equal((await open('NOPE22').next('refused')).reason, 'no-room');
    b.send('not json');
    b.send(JSON.stringify({ t: 'start', scenario: 'full' }));
    assert.equal((await a.next('start')).state.players.length, 2);
    await a.next('state');
    b.close();
    await once(b, 'close');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(rooms.get(code).room.members.size, 1);
  } finally {
    stop();
    http.close();
    await once(http, 'close');
  }
});

const fakeSocket = () => {
  const socket = { got: [], open: true, send: (text) => socket.got.push(JSON.parse(text)), close: () => (socket.open = false) };
  return socket;
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('room codes are easy to read out and hard to guess', () => {
  const codes = Array.from({ length: 2000 }, newCode);
  assert.ok(codes.every(isCode));
  assert.ok(new Set(codes).size > 1990);
  for (const bad of ['', 'abc', 'ABCDE0', 'ABCDEFG', 'NOROOM']) assert.equal(isCode(bad), false, bad);
});

test('unused rooms close by themselves, and running ones do not', async () => {
  let closed = 0;
  const host = new RoomHost('TEST22', { emptyLasts: 60, idleLasts: 120, onClosed: () => closed++ });
  const a = fakeSocket();
  const line = host.connect(a);
  line.message(JSON.stringify({ t: 'start' }));
  await pause(250);
  assert.equal(closed, 0, 'still playing');
  const ticks = host.room.state.tick;
  assert.ok(ticks > 9 && ticks < 22, `kept time (${ticks} ticks in a quarter second)`);
  line.closed();
  assert.equal(host.clock, null, 'an empty room stops its clock');
  await pause(100);
  assert.equal(closed, 1);

  const idle = new RoomHost('TEST23', { idleLasts: 60, onClosed: () => closed++ });
  const b = fakeSocket();
  idle.connect(b);
  await pause(120);
  assert.equal(closed, 2);
  assert.equal(b.got.at(-1).reason, 'idle');
  assert.equal(b.open, false);
});

test('a flood of messages, or a huge one, gets hung up on', () => {
  for (const attack of [(line) => line.message('x'.repeat(70_000)), (line) => { for (let i = 0; i < 400; i++) line.message('{}'); }]) {
    const host = new RoomHost('TEST24');
    const socket = fakeSocket();
    attack(host.connect(socket));
    assert.equal(socket.open, false);
    host.stop();
  }
});

test('a game nobody is touching closes in the end, but watching quietly for a long time is fine', async () => {
  let closed = 0;
  const host = new RoomHost('TEST25', { untouchedLasts: 400, onClosed: () => closed++ });
  const a = fakeSocket();
  const line = host.connect(a);
  line.message(JSON.stringify({ t: 'start' }));
  let seq = 0;
  const send = (move) => line.message(JSON.stringify({ t: 'in', run: 1, ticks: [[++seq, [move]]] }));
  // Looking around now and then counts as being there.
  for (let i = 0; i < 6; i++) {
    await pause(100);
    send({ type: 'move', x: 0, z: 0, yaw: i });
  }
  assert.equal(closed, 0);
  // An open page keeps sending the same stillness. That is a forgotten tab.
  for (let i = 0; i < 6; i++) {
    await pause(100);
    send({ type: 'move', x: 0, z: 0, yaw: 5 });
  }
  assert.equal(closed, 1);
  assert.equal(a.got.at(-1).reason, 'idle');
  assert.ok(new RoomHost('TEST26').untouchedLasts >= 40 * 60_000, 'at least forty quiet minutes');
});
