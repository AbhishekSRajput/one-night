import { currentGust, facingTarget, seatNear, isShielding, roofDone, roofNeeded, roofPatched } from './rules/game.js';
import { SETTINGS as S } from './rules/settings.js';

const $ = (id) => document.getElementById(id);
const VERBS = {
  'take-log': 'pick up log',
  'take-frond': 'pick up fir branches',
  'take-mussel': 'gather mussels',
  stack: 'stack logs',
  patch: 'patch this corner of the roof',
  light: 'light the fire',
  feed: 'put a log on the fire',
  cook: 'cook and eat the mussels',
  drag: 'drag your friend',
};
const REFUSALS = {
  'hands-busy': 'Your hands are full of something else. G to drop it.',
  'hands-full': 'You cannot carry any more.',
  'no-logs-in-hand': 'Woodpile. Bring logs here.',
  'needs-log': 'The fire needs a log.',
  'needs-frond': 'This corner needs fir branches.',
  'fire-full': 'The fire has enough wood for now.',
  'already-fed': 'You have already eaten.',
};
const PINGS = { here: 'Over here!', wood: 'Need wood!', help: 'Help!' };
const NAMES = { log: ['log', 'logs'], frond: ['bundle of fir branches', 'bundles of fir branches'], mussel: ['mussels', 'mussels'] };

export class Hud {
  show(visible) {
    $('hud').hidden = !visible;
  }

  update(state, me, controls) {
    const target = me.use || me.down ? null : facingTarget(state, me);
    const prompt = $('prompt');
    if (me.use) prompt.textContent = '';
    else if (!target || target.refused === 'patched') prompt.textContent = '';
    else if (target.refused) prompt.textContent = REFUSALS[target.refused];
    else prompt.textContent = `Hold E to ${VERBS[target.verb]}`;
    prompt.classList.toggle('refused', Boolean(target?.refused));
    if (!me.use && !me.down && !me.sitting && !prompt.textContent && seatNear(state, me)) prompt.textContent = 'C to sit down';
    const done = me.use?.duration ? me.use.elapsed / me.use.duration : 0;
    document.querySelector('#aim circle').style.strokeDashoffset = 126 * (1 - done);

    $('sky-now').style.left = `${(state.time / (S.dayLength + S.stormLength)) * 100}%`;
    $('warmth').style.width = `${me.warmth}%`;
    $('warmth').classList.toggle('low', me.warmth < 35);
    $('cold').style.opacity = Math.max(0, (45 - me.warmth) / 45) * 0.8;
    const { kind, count } = me.hands;
    const carrying = kind ? `Carrying ${kind === 'mussel' ? '' : `${count} `}${NAMES[kind][count > 1 ? 1 : 0]}` : 'Hands empty';
    $('hands').textContent = me.fed ? `${carrying}. Well fed.` : carrying;

    const fire = $('fire');
    fire.textContent = state.fire.lit ? '●'.repeat(Math.ceil(state.fire.fuel)).padEnd(S.fire.maxFuel, '○') : 'out';
    fire.classList.toggle('bad', state.phase === 'storm' && state.fire.fuel < 1);
    $('pile').textContent = state.pile;
    $('roof').textContent = `${roofDone(state)} of ${roofNeeded(state)}`;
    const friend = state.players.find((p) => p !== me);
    for (const el of document.querySelectorAll('.duo')) el.hidden = !friend;
    if (friend) {
      $('friend-warmth').textContent = friend.down ? 'collapsed' : `${Math.round(friend.warmth)} warmth`;
      $('friend-warmth').classList.toggle('bad', friend.down || friend.warmth < 35);
    }

    // Sitting down clears the screen after a moment.
    document.body.classList.toggle('resting', Boolean(me.sitting));
    const [text, urgent] = this.tip(state, me);
    // Joining a friend's start gives no click, and browsers only capture the mouse after one.
    $('tip').textContent = text || (controls.locked ? '' : 'Click the game to capture the mouse, or drag to look.');
    $('tip').classList.toggle('urgent', Boolean(urgent));
    return target;
  }

  /** A label that follows the friend, or sits at the screen edge pointing their way. */
  followFriend(state, me, place) {
    const label = $('friend');
    const friend = state.players.find((p) => p !== me);
    const pinged = friend?.ping && state.time - friend.ping.at < S.pingShows;
    label.hidden = !friend || !(friend.down || pinged);
    if (label.hidden) return;
    const { x, y, arrow } = place(friend);
    const text = pinged ? PINGS[friend.ping.kind] : `Collapsed: ${Math.ceil(friend.downLeft)} s`;
    label.textContent = arrow < 0 ? `◀ ${text}` : arrow > 0 ? `${text} ▶` : text;
    label.classList.toggle('urgent', friend.down);
    label.style.transform = `translate(${x}px, ${y}px) translate(${arrow < 0 ? '0' : arrow > 0 ? '-100%' : '-50%'}, -100%)`;
  }

  /** In third person the prompt sits on the thing itself. In first person it stays by the crosshair. */
  placePrompt(point) {
    document.body.classList.toggle('third-person', Boolean(point));
    const at = point ? `translate(${Math.round(point.x)}px, ${Math.round(point.y)}px)` : '';
    $('aim').style.transform = $('prompt').style.transform = at;
  }

  toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.style.opacity = 1;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (el.style.opacity = 0), 3500);
  }

  event(event, me) {
    const mine = event.player === me;
    if (event.type === 'left') this.toast('Your friend left. The storm eases to match.');
    else if (event.type === 'joined') this.toast('Your friend is here. The storm grows to match.');
    else if (event.type === 'revived') this.toast(mine ? 'You are back on your feet.' : 'Your friend is back on their feet.');
    else if (event.type === 'ping' && mine) this.toast(`You called: ${PINGS[event.kind]}`);
    else if (event.type === 'cook' && !mine) this.toast('Your friend has eaten.');
  }

  /** Someone lying in the cold comes before everything else. */
  rescueTip(state, me) {
    const friend = state.players.find((p) => p !== me);
    const saver = (p) => state.players.some((o) => o.use?.target === `player:${p.id}`);
    if (me.down) {
      if (me.thaw > 0) return ['The fire is thawing you.', true];
      if (saver(me)) return ['Your friend has you.', true];
      return [`You collapsed. Your friend has ${Math.ceil(me.downLeft)} s to reach you.`, true];
    }
    if (!friend?.down) return null;
    if (friend.thaw > 0) return ['Your friend is thawing by the fire.', true];
    if (saver(friend)) return [state.fire.lit ? 'Keep holding E and bring them to the fire.' : 'The fire is out! Let go and light it.', true];
    if (me.hands.kind) return ['Your friend collapsed! Drop what you carry (G) and drag them to the fire.', true];
    return ['Your friend collapsed! Drag them to the fire.', true];
  }

  tip(state, me) {
    const rescue = this.rescueTip(state, me);
    if (rescue) return rescue;
    const gust = currentGust(state);
    if (gust) {
      if (isShielding(me, gust)) return ['Shielding the fire. Hold your ground.', true];
      if (state.players.some((p) => isShielding(p, gust))) return ['Your friend is shielding the fire.'];
      return [gust.stage === 'warning' ? 'Gust coming! Stand on the marked side of the fire.' : 'The gust is eating the fire!', true];
    }
    if (state.phase === 'storm') {
      if (!state.fire.lit) return [state.pile || me.hands.kind === 'log' ? 'The fire is out. Relight it!' : 'The fire is out. Find a log!', true];
      if (state.time < S.dayLength + 8) return ['The storm is here. Keep the fire alive until sunrise.'];
      return [''];
    }
    if (state.time > S.dayLength - 90 && !state.fire.lit) return ['It is getting dark. The fire would be nice.'];
    if (me.hands.kind === 'log' && me.hands.count === S.carry.log) return ['Take the logs to the woodpile beside the fire.'];
    if (me.hands.kind === 'frond') return ['Take the branches to a corner post of the shelter.'];
    if (me.hands.kind === 'mussel') return ['Cook the mussels on a lit fire.'];
    if (state.time < 14) return ['A quiet evening in the cove. Rain is coming after dark.'];
    if (state.pile === 0 && !state.fire.lit) return ['Gather logs from the beach and the forest.'];
    if (state.pile < 8 && !me.fed && roofPatched(state) === 0)
      return ['Fallen branches under the leaning trees patch the roof. Mussels by the big rocks keep you warmer.'];
    return [''];
  }
}
