import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { attachRooms } from '../server/local.js';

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
    assert.equal(rooms.get(code).members.size, 1);
  } finally {
    stop();
    http.close();
    await once(http, 'close');
  }
});
