// Runs rooms on this computer, on the same address as the game itself.
import { networkInterfaces } from 'node:os';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { TICK } from '../src/rules/game.js';
import { Room } from './room.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1
const EMPTY_ROOM_LASTS = 60_000;
const MAX_ROOMS = 50;

export function attachRooms(httpServer, { shared = false } = {}) {
  const rooms = new Map();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  const newCode = () => {
    let code;
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    while (rooms.has(code));
    return code;
  };

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname !== '/room') return; // leave Vite's own connection alone
    sockets.handleUpgrade(request, socket, head, (ws) => connect(ws, url.searchParams.get('code')));
  });

  function connect(ws, wanted) {
    const send = (message) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(message));
    const refuse = (reason) => {
      send({ t: 'refused', reason });
      ws.close();
    };
    let room;
    if (wanted) {
      room = rooms.get(wanted.toUpperCase());
      if (!room) return refuse('no-room');
    } else {
      if (rooms.size >= MAX_ROOMS) return refuse('busy');
      room = new Room(newCode());
      rooms.set(room.code, room);
    }
    // Where a friend's computer can reach this one. Empty when only this computer can connect.
    const { port } = httpServer.address();
    const origins = !shared ? [] : Object.values(networkInterfaces()).flat()
      .filter((a) => a.family === 'IPv4' && !a.internal)
      .map((a) => `http://${a.address}:${port}`);
    send({ t: 'origins', origins });

    const id = room.join(send);
    if (!id) return refuse('full');
    clearTimeout(room.closing);
    ws.on('message', (data) => {
      try {
        room.receive(id, JSON.parse(data));
      } catch {
        // Not our game talking. Ignore it.
      }
    });
    ws.on('error', () => ws.close());
    ws.on('close', () => {
      room.leave(id);
      if (room.members.size === 0) room.closing = setTimeout(() => rooms.delete(room.code), EMPTY_ROOM_LASTS).unref();
    });
  }

  let last = performance.now();
  let spare = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    spare = Math.min(0.5, spare + (now - last) / 1000);
    last = now;
    for (; spare >= TICK; spare -= TICK) for (const room of rooms.values()) room.tick();
  }, 8);

  /** Must be called before closing the web server, which waits for open connections. */
  const stop = () => {
    clearInterval(timer);
    for (const ws of sockets.clients) ws.terminate();
  };
  httpServer.on('close', stop);
  return { rooms, stop };
}
