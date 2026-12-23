import { describeTarget, facingTarget, seatNear } from './rules/game.js';
import { SETTINGS as S } from './rules/settings.js';
import { LocalSession } from './session.js';
import { Connection } from './connection.js';
import { Controls } from './controls.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';
import { View } from './scene.js';

const $ = (id) => document.getElementById(id);
const view = new View($('view'));
const hud = new Hud();
const sound = new Sound();
let session;
let connection = null; // the line to a room, in co-op
let lobby = null;
let mode = 'title'; // title, lobby, playing, paused, over
let wantsUse = false; // E is down but nothing has started yet

const controls = new Controls($('view'), { onKey, onUnlock: pause });

// ------------------------------------------------------------------- panels

function showPanel(title, message, buttons = []) {
  $('title').textContent = title;
  $('message').textContent = message;
  $('score').hidden = true;
  $('invite').hidden = true;
  $('buttons').replaceChildren(
    ...buttons.map(([label, action]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = action;
      return b;
    }),
  );
  $('panel').hidden = false;
  $('buttons').firstChild?.focus({ preventScroll: true });
}

function showBackdrop() {
  hud.show(false);
  controls.stop();
  view.reset();
  session = new LocalSession({ seed: Math.floor(Math.random() * 1e9) });
}

function showTitle() {
  leaveRoom();
  mode = 'title';
  showBackdrop();
  showPanel(
    'One Night',
    'A quiet evening in a cove, with rain on the way after dark. Gather some wood, light a fire, and sit down whenever you feel like it.',
    [
      ['Play with a friend', () => enterRoom()],
      ['Play alone', () => playAlone('full')],
      ['Practise the storm', () => playAlone('storm')],
    ],
  );
}

function pause() {
  if (mode !== 'playing') return;
  mode = 'paused';
  wantsUse = false;
  session.send({ type: 'release' });
  controls.stop();
  if (session.online) {
    showPanel('Menu', 'The storm does not wait. Your friend is still out there.', [
      ['Back to the game', resume],
      ['Leave', showTitle],
    ]);
  } else {
    sound.pause();
    showPanel('Paused', 'The storm will wait.', [
      ['Resume', resume],
      ['Restart (R)', () => playAlone(session.state.scenario)],
      ['Quit to title', showTitle],
    ]);
  }
}

// --------------------------------------------------------- starting and ending

function begin(newSession) {
  view.reset();
  session = newSession;
  resume(session.player.yaw);
}

function resume(yaw) {
  mode = 'playing';
  wantsUse = false;
  $('panel').hidden = true;
  hud.show(true);
  sound.start();
  controls.start(typeof yaw === 'number' ? yaw : undefined);
}

function playAlone(scenario) {
  leaveRoom();
  begin(new LocalSession({ seed: Math.floor(Math.random() * 1e9), scenario }));
}

function playAgain() {
  if (session.online) connection.start(session.state.scenario);
  else playAlone(session.state.scenario);
}

function finish() {
  mode = 'over';
  controls.stop();
  hud.show(false);
  const { phase, score, time, fire, players, unreached } = session.state;
  const again = [['Play again (R)', playAgain], ['Title screen', showTitle]];
  if (phase === 'won') {
    const lying = players.some((p) => p.down) ? ' One of you is still lying in the cold, but help can come now.' : '';
    showPanel('Sunrise', (fire.lostInStorm ? 'The storm has passed. You lost the fire for a while, but you made it.' : 'The storm has passed, and your fire never went out.') + lying, again);
    const rows = [['Warmth left', score.warmth], ['Logs left', score.logs], ['Never lost the fire', score.fire], ['Score', score.total]];
    $('score').replaceChildren(
      ...rows.map(([label, value]) => {
        const tr = document.createElement('tr');
        for (const text of [label, value]) tr.insertCell().textContent = text;
        return tr;
      }),
    );
    $('score').hidden = false;
    return;
  }
  const left = `Sunrise was ${Math.ceil(S.dayLength + S.stormLength - time)} seconds away.`;
  if (unreached === session.me) showPanel('Too late', `Your friend could not reach you in time. ${left}`, again);
  else if (unreached) showPanel('Too late', `You did not reach your friend in time. ${left}`, again);
  else showPanel(players.length > 1 ? 'The cold got you both' : 'The cold got you', left, again);
}

// -------------------------------------------------------------------- co-op

const REASONS = {
  full: 'That game already has two players.',
  'no-room': 'That game has ended. Ask your friend for a new link, or start your own.',
  busy: 'Too many games were opened in a short time. Wait a minute and try again.',
  lost: 'The connection was lost.',
  idle: 'The room closed because nobody was playing.',
};

function setAddress(code) {
  history.replaceState(null, '', code ? `?room=${code}` : location.pathname);
}

function enterRoom(code) {
  leaveRoom();
  sound.start(); // needs the click that brought us here
  mode = 'lobby';
  showPanel('Play with a friend', 'Connecting…', [['Cancel', showTitle]]);
  connection = new Connection(code, {
    onLobby(news) {
      lobby = news;
      setAddress(news.code);
      if (mode === 'lobby') showLobby();
    },
    onStart: begin,
    onClosed(reason) {
      const again = connection?.code;
      connection = null;
      mode = 'lobby';
      showBackdrop();
      showPanel('Not connected', REASONS[reason], [
        ...(reason === 'lost' || reason === 'full' ? [['Try again', () => enterRoom(again)]] : [['Start a new game', () => enterRoom()]]),
        ['Title screen', showTitle],
      ]);
    },
  });
}

function leaveRoom() {
  connection?.close();
  connection = null;
  lobby = null;
  setAddress(null);
}

function showLobby() {
  if (lobby.players === 2) {
    showPanel('Your friend is here', 'You share one fire. A voice call helps a lot. Either of you can start.', [
      ['Start', () => connection.start('full')],
      ['Practise the storm', () => connection.start('storm')],
      ['Leave', showTitle],
    ]);
    return;
  }
  showPanel('Play with a friend', 'Send this link to your friend and keep this page open.', [['Cancel', showTitle]]);
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const origin = here ? (lobby.origins[0] ?? location.origin) : location.origin;
  $('link').value = `${origin}/?room=${lobby.code}`;
  $('copy').textContent = 'Copy';
  $('reach').textContent = !here
    ? ''
    : lobby.origins.length
      ? 'It works on computers on the same Wi-Fi as this one.'
      : 'It works on this computer only, in a second window. To invite another computer on your Wi-Fi, start the game with: npm run wifi';
  $('invite').hidden = false;
}

$('copy').onclick = async () => {
  $('link').select();
  try {
    await navigator.clipboard.writeText($('link').value);
  } catch {
    document.execCommand('copy'); // plain http pages have no clipboard access
  }
  $('copy').textContent = 'Copied';
};

function sitDown() {
  const seat = !session.player.sitting && seatNear(session.state, session.player);
  session.send({ type: 'sit' });
  if (!seat) return;
  // Turn to the view the log looks out on.
  controls.facing = seat.yaw;
  controls.glideTo(seat.yaw, -0.03);
}

function pingKind() {
  const { state, player } = session;
  if (player.down || player.warmth < 35) return 'help';
  return state.phase === 'storm' && state.pile === 0 ? 'wood' : 'here';
}

// -------------------------------------------------------------------- input

function onKey(code, event) {
  if (code === 'KeyR' && (mode === 'over' || (mode === 'paused' && !session.online))) playAgain();
  else if (code === 'KeyM' && event?.target !== $('link')) sound.toggleMute();
  else if (code === 'Escape' && mode === 'playing' && !controls.locked) pause();
  if (mode !== 'playing') return;
  if (code === 'KeyE') {
    const target = facingTarget(session.state, session.player);
    if (target?.refused) session.send({ type: 'use', target: target.target });
    wantsUse = true;
  } else if (code === 'KeyE-up') {
    wantsUse = false;
    // Only cancel what is still going. The server may be a moment behind on finished jobs.
    if (session.player.use) session.send({ type: 'release' });
  } else if (code === 'KeyG') session.send({ type: 'drop' });
  else if (code === 'KeyC') sitDown();
  else if (code === 'KeyQ' && session.online) session.send({ type: 'ping', kind: pingKind() });
  else if (code === 'KeyV') view.thirdPerson = controls.thirdPerson = !view.thirdPerson;
  if (/^(Arrow|Space|Tab)/.test(code)) event?.preventDefault();
}

// --------------------------------------------------------------- every frame

const HEIGHTS = { seat: 0.8, fire: 1.1, pile: 0.7, roof: 1.7, player: 0.7 }; // where prompts float
let last = performance.now();
function frame(now) {
  if (view.busy) return; // a picture is being taken
  const realTime = Math.max(0, now - last) / 1000;
  const dt = Math.min(0.1, realTime);
  last = now;
  let target = null;
  // In co-op the game goes on behind the menu.
  const running = mode === 'playing' || (mode === 'paused' && session.online);
  if (running) {
    if (wantsUse && !session.player.down) {
      const aim = facingTarget(session.state, session.player);
      if (aim && !aim.refused) {
        session.send({ type: 'use', target: aim.target });
        wantsUse = false;
      }
    }
    const { state, player } = session;
    controls.follow(dt);
    if (mode === 'playing' && !player.sitting) controls.turnBody(dt, player, player.use && describeTarget(state, player, player.use.target));
    const move = mode === 'playing' ? controls.move : { type: 'move', x: 0, z: 0, yaw: controls.yaw, face: controls.facing };
    for (const event of session.advance(dt, move)) {
      sound.event(event);
      hud.event(event, session.me);
    }
    target = hud.update(session.state, session.player, controls);
    sound.update(session.state, session.player, controls.yaw);
  }
  view.update(session, controls, target, now / 1000, running ? dt : 0);
  if (running) {
    const spot = session.player.use ? describeTarget(session.state, session.player, session.player.use.target) : target;
    const height = spot && (HEIGHTS[spot.target.split(':')[0]] ?? 0.5);
    hud.placePrompt(view.thirdPerson && spot ? view.screenPoint(spot.x, height, spot.z) : view.thirdPerson ? { x: -999, y: 0 } : null);
  }
  if (running) hud.followFriend(session.state, session.player, (friend) => view.labelPlace(session, friend));
  view.render();
  if (!document.hidden) view.keepSmooth(realTime);
  if (running && session.over) finish();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !session.online) pause();
});

// -------------------------------------------------------------------- start

const invited = new URLSearchParams(location.search).get('room');
if (invited) {
  showBackdrop();
  showPanel('Join your friend', 'Your friend is waiting on the island. A storm is coming, and you share one fire.', [
    ['Join', () => enterRoom(invited)],
    ['Title screen', showTitle],
  ]);
} else showTitle();

try {
  const backend = await view.init();
  console.info(`One Night is drawing with ${backend}.`);
  view.renderer.setAnimationLoop(frame);
} catch (error) {
  console.error(error);
  showPanel('This browser cannot run the game', 'It needs WebGPU or WebGL 2. Try a current version of Chrome, Edge, Safari or Firefox.', [['Try again', () => location.reload()]]);
}

// For testing from the browser console. Not included in the built game.
if (import.meta.env.DEV) window.oneNight = {
  /** Sets the evening to a time, for looking at the light. */
  at(time) {
    const { state } = session;
    state.tick = Math.round(time * S.tickRate);
    state.time = time;
    state.phase = time < S.dayLength ? 'day' : 'storm';
  }, get session() { return session; }, get mode() { return mode; }, view, controls, sound, frame,
  picture: async (name, options) => (await import('./pictures.js')).takePicture(view, name, options),
};
