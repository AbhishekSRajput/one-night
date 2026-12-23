import { RemoteSession } from './session.js';

/**
 * The line to a room. Creates the room when there is no code, otherwise joins it.
 * Handlers: onLobby({ code, players, phase, origins }), onStart(session), onClosed(reason)
 */
export class Connection {
  constructor(code, handlers, openSocket = (url) => new WebSocket(url)) {
    this.handlers = handlers;
    this.code = code;
    this.origins = [];
    this.session = null;
    this.reason = 'lost';
    const base = globalThis.location?.origin.replace(/^http/, 'ws') ?? '';
    this.socket = openSocket(`${base}/room${code ? `?code=${encodeURIComponent(code)}` : ''}`);
    this.socket.onmessage = ({ data }) => this.receive(JSON.parse(data));
    this.socket.onclose = () => this.reason && handlers.onClosed(this.reason);
  }

  post = (message) => {
    if (this.socket.readyState === 1) this.socket.send(JSON.stringify(message));
  };

  receive(message) {
    if (message.t === 'origins') this.origins = message.origins;
    else if (message.t === 'welcome') {
      this.me = message.you;
      this.code = message.code;
    } else if (message.t === 'refused') this.reason = message.reason;
    else if (message.t === 'lobby') {
      this.handlers.onLobby({ code: this.code, players: message.players, phase: message.phase, origins: this.origins });
    } else if (message.t === 'start') {
      this.session = new RemoteSession({ me: this.me, run: message.run, state: message.state, post: this.post });
      this.handlers.onStart(this.session);
    } else if (message.t === 'state') this.session?.receive(message);
  }

  start(scenario) {
    this.post({ t: 'start', scenario });
  }

  close() {
    this.reason = null;
    this.socket.close();
  }
}
