// The little that ever appears on screen: a prompt beside what you are near, now and then a
// quiet hint, and a friend's call. Everything else is told by the world itself.
import { facingTarget, seatNear } from './rules/game.js';
import { SETTINGS as S } from './rules/settings.js';
import { nextHint } from './hints.js';

const $ = (id) => document.getElementById(id);
const VERBS = {
  'take-log': 'pick up wood',
  'take-frond': 'gather branches',
  'take-mussel': 'gather mussels',
  stack: 'stack the wood',
  patch: 'lay the branches on',
  light: 'light the fire',
  feed: 'add a log',
  cook: 'cook the mussels',
};
// Only what helps. The rest you can see for yourself.
const REFUSALS = {
  'hands-busy': 'Your hands are full. G to put it down.',
  'needs-log': 'It needs some wood.',
  'needs-frond': 'Branches would keep the rain off here.',
};
const CALLS = { here: 'Over here', wood: 'Could you bring some wood?', cold: 'I’m cold' };
const HINT_LASTS = 7000;
const QUIET_BETWEEN = 9000;

export class Hud {
  constructor() {
    this.seen = new Set();
    this.quietUntil = 0;
  }

  show(visible) {
    $('hud').hidden = !visible;
  }

  /** Returns what E would do here, so the prompt can be placed beside it. */
  update(state, me, controls) {
    const target = me.use || me.sitting?.seat === 0 || me.sitting?.seat === 2 ? null : facingTarget(state, me);
    let words = '';
    const comfortable = me.sitting && target?.verb === 'feed' && state.fire.fuel > 1.5; // no need to mention it yet
    if (target && !target.refused && !comfortable) words = `E  ${VERBS[target.verb]}`;
    else if (target && REFUSALS[target.refused]) words = REFUSALS[target.refused];
    const seat = !words && !me.use && !me.sitting && seatNear(state, me);
    if (seat) words = 'C  sit down';
    if (words) $('prompt').textContent = words;
    $('prompt').classList.toggle('shown', Boolean(words));

    const done = me.use ? me.use.elapsed / me.use.duration : 0;
    $('doing').classList.toggle('shown', Boolean(me.use));
    document.querySelector('#doing circle').style.strokeDashoffset = 126 * (1 - done);

    this.hint(state, me, controls);
    if (seat) return { target: 'seat:0', x: seat.x, z: seat.z };
    return words ? target : null;
  }

  hint(state, me, controls) {
    const now = performance.now();
    if (now < this.quietUntil) return;
    if (!controls.locked && !this.seen.has('mouse')) {
      this.seen.add('mouse');
      this.say('Click to look around with the mouse, or drag.');
      return;
    }
    const next = nextHint(state, me, this.seen);
    if (!next) return;
    this.seen.add(next.id);
    this.say(next.text);
  }

  say(text) {
    this.quietUntil = performance.now() + HINT_LASTS + QUIET_BETWEEN;
    $('hint').textContent = text;
    $('hint').classList.add('shown');
    clearTimeout(this.fading);
    this.fading = setTimeout(() => $('hint').classList.remove('shown'), HINT_LASTS);
  }

  /** Puts the prompt and the progress ring beside the thing they are about. */
  place(point) {
    if (!point) return;
    const { x, y } = point;
    $('prompt').style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(26px, -50%)`;
    $('doing').style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  /** A friend's call floats over them, or waits at the edge of the screen on their side. */
  followFriend(state, me, place) {
    const label = $('friend');
    const friend = state.players.find((p) => p !== me);
    label.hidden = !(friend?.ping && state.time - friend.ping.at < S.pingShows);
    if (label.hidden) return;
    const { x, y, arrow } = place(friend);
    const text = CALLS[friend.ping.kind];
    label.textContent = arrow < 0 ? `‹ ${text}` : arrow > 0 ? `${text} ›` : text;
    label.style.transform = `translate(${x}px, ${y}px) translate(${arrow < 0 ? '0' : arrow > 0 ? '-100%' : '-50%'}, -100%)`;
  }

  event(event, me) {
    const mine = event.player === me;
    if (event.type === 'gone') this.say('Your friend has gone home for now.');
    else if (event.type === 'arrived' && !mine) this.say('Your friend is here.');
    else if (event.type === 'ping' && mine) this.say(`You called: “${CALLS[event.kind]}”`);
    else if (event.type === 'fire-out') this.say('The fire has gone out.');
  }
}
