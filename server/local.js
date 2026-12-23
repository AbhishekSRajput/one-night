// Runs rooms on this computer, on the same address as the game itself.
import { networkInterfaces } from 'node:os';
import { WebSocketServer } from 'ws';
import { RoomHost, isCode, newCode, refuse } from './host.js';

const MAX_ROOMS = 50;

export function attachRooms(httpServer, { shared = false } = {}) {
  const rooms = new Map();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname !== '/room') return; // leave Vite's own connection alone
    sockets.handleUpgrade(request, socket, head, (ws) => connect(ws, url.searchParams.get('code')?.toUpperCase()));
  });

  function connect(ws, wanted) {
    ws.on('error', () => ws.close());
    if (wanted && !(isCode(wanted) && rooms.has(wanted))) return refuse(ws, 'no-room');
    if (!wanted && rooms.size >= MAX_ROOMS) return refuse(ws, 'busy');
    let host = rooms.get(wanted);
    if (!host) {
      let code = newCode();
      while (rooms.has(code)) code = newCode();
      host = new RoomHost(code, { origins: origins(), onClosed: () => rooms.delete(code) });
      rooms.set(code, host);
    }
    const line = host.connect(ws);
    if (!line) return;
    ws.on('message', (data) => line.message(data.toString()));
    ws.on('close', line.closed);
  }

  /** Where a friend's computer can reach this one. Empty when only this computer can connect. */
  function origins() {
    if (!shared) return [];
    return Object.values(networkInterfaces()).flat()
      .filter((a) => a.family === 'IPv4' && !a.internal)
      .map((a) => `http://${a.address}:${httpServer.address().port}`);
  }

  /** Must be called before closing the web server, which waits for open connections. */
  const stop = () => {
    for (const host of [...rooms.values()]) host.stop();
    for (const ws of sockets.clients) ws.terminate();
  };
  httpServer.on('close', stop);
  return { rooms, stop };
}
