// Runs the game on Cloudflare: the built files are served as they are,
// and every room is one Durable Object that lives while people are in it.
import { DurableObject } from 'cloudflare:workers';
import { RoomHost, isCode, newCode, refuse } from './host.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/room') return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    // Only the game's own page may open rooms, not other websites.
    const origin = request.headers.get('Origin');
    if (!origin || new URL(origin).host !== url.host) return new Response('Wrong origin', { status: 403 });

    const wanted = url.searchParams.get('code')?.toUpperCase();
    // Open rooms cost money, so nobody may open them in bulk.
    const visitor = request.headers.get('CF-Connecting-IP') ?? 'local';
    const { success } = await (wanted ? env.JOIN_LIMIT : env.CREATE_LIMIT).limit({ key: visitor });
    if (!success) {
      const { socket, response } = answer();
      refuse(socket, 'busy');
      return response;
    }

    const code = wanted ? (isCode(wanted) ? wanted : 'NOROOM') : newCode();
    const inside = new URL('https://room/');
    inside.searchParams.set('code', code);
    if (!wanted) inside.searchParams.set('create', '1');
    return env.ROOMS.getByName(code).fetch(new Request(inside, request));
  },
};

/** Accepts a WebSocket. Gives our end of it, and the response that hands over the other end. */
function answer() {
  const { 0: theirs, 1: ours } = new WebSocketPair();
  ours.accept();
  const socket = {
    send: (text) => ours.readyState === WebSocket.OPEN && ours.send(text),
    close: () => ours.readyState === WebSocket.OPEN && ours.close(1000),
  };
  return { ours, socket, response: new Response(null, { status: 101, webSocket: theirs }) };
}

export class GameRoom extends DurableObject {
  host = null;

  async fetch(request) {
    const { searchParams } = new URL(request.url);
    const { ours, socket, response } = answer();
    const create = searchParams.has('create');
    if (create === Boolean(this.host)) refuse(socket, create ? 'busy' : 'no-room');
    else {
      this.host ??= new RoomHost(searchParams.get('code'), { onClosed: () => (this.host = null) });
      const line = this.host.connect(socket);
      if (line) {
        ours.addEventListener('message', ({ data }) => line.message(data));
        ours.addEventListener('close', () => line.closed());
        ours.addEventListener('error', () => line.closed());
      }
    }
    return response;
  }
}
