// Keeps one room running: its clock, its connections and its limits.
// Shared by the local server and Cloudflare, which differ only in how sockets arrive.
import { TICK } from '../src/rules/game.js';
import { Room } from './room.js';

const EMPTY_ROOM_LASTS = 60_000; // time to come back after both players drop out
const IDLE_ROOM_LASTS = 20 * 60_000; // nobody is playing, so stop using the server
const UNTOUCHED_LASTS = 60 * 60_000; // a game left open with nobody there. An hour of quiet watching is fine
const MAX_MESSAGE = 64 * 1024;
const MAX_MESSAGES_PER_SECOND = 150;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1

export function newCode() {
  let code = '';
  while (code.length < 6) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < LETTERS.length * 8) code += LETTERS[byte % LETTERS.length];
  }
  return code;
}

export const isCode = (code) => /^[A-HJKMNP-Z2-9]{6}$/.test(code);

/** Tells a player why they cannot come in, then hangs up. */
export function refuse(socket, reason) {
  socket.send(JSON.stringify({ t: 'refused', reason }));
  socket.close();
}

export class RoomHost {
  /** `onClosed` runs once the room is gone for good. */
  constructor(code, { origins = [], onClosed = () => {}, emptyLasts = EMPTY_ROOM_LASTS, idleLasts = IDLE_ROOM_LASTS, untouchedLasts = UNTOUCHED_LASTS } = {}) {
    Object.assign(this, { origins, onClosed, emptyLasts, idleLasts, untouchedLasts });
    this.touched = Date.now();
    this.room = new Room(code);
    this.sockets = new Set();
    this.clock = null;
    this.closing = null;
  }

  /**
   * `socket` needs send(text) and close(). Returns the two things to call when it
   * receives a message or closes, or null if the player was turned away.
   */
  connect(socket) {
    const send = (message) => socket.send(JSON.stringify(message));
    if (this.room.full) return void refuse(socket, 'full');
    send({ t: 'origins', origins: this.origins });
    const id = this.room.join(send);
    this.sockets.add(socket);
    this.review();

    let heading = null;
    let second = 0;
    let count = 0;
    return {
      message: (text) => {
        const now = Math.floor(Date.now() / 1000);
        count = now === second ? count + 1 : 1;
        second = now;
        if (typeof text !== 'string' || text.length > MAX_MESSAGE || count > MAX_MESSAGES_PER_SECOND) return socket.close();
        let message;
        try {
          message = JSON.parse(text);
        } catch {
          return; // not our game talking
        }
        // Moving, looking round or doing anything counts as being there. A forgotten tab sends only stillness.
        const actions = Array.isArray(message?.ticks) ? message.ticks.flatMap((t) => (Array.isArray(t?.[1]) ? t[1] : [])) : [{}];
        for (const a of actions) {
          if (a?.type !== 'move' || a.x || a.z || a.yaw !== heading) this.touched = Date.now();
          if (a?.type === 'move') heading = a.yaw;
        }
        this.room.receive(id, message);
        this.review();
      },
      closed: () => {
        if (!this.sockets.delete(socket)) return;
        this.room.leave(id);
        this.review();
      },
    };
  }

  /** Starts or stops the clock and the closing timer to match what the room is doing. */
  review() {
    if (this.stopped) return;
    const playing = this.room.phase === 'playing';
    if (playing && !this.clock) {
      this.touched = Date.now();
      let last = Date.now();
      let spare = 0;
      this.clock = setInterval(() => {
        const now = Date.now();
        spare = Math.min(0.5, spare + (now - last) / 1000);
        last = now;
        for (; spare >= TICK; spare -= TICK) this.room.tick();
        if (now - this.touched > this.untouchedLasts) this.stop('idle');
      }, 8);
    } else if (!playing && this.clock) {
      clearInterval(this.clock);
      this.clock = null;
    }

    clearTimeout(this.closing);
    this.closing = null;
    if (playing) return;
    const lasts = this.sockets.size ? this.idleLasts : this.emptyLasts;
    this.closing = setTimeout(() => this.stop('idle'), lasts);
  }

  stop(reason) {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.clock);
    clearTimeout(this.closing);
    this.clock = null;
    for (const socket of this.sockets) reason ? refuse(socket, reason) : socket.close();
    this.sockets.clear();
    this.onClosed();
  }
}
