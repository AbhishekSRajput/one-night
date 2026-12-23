// Checks a running copy of the game, local or on the internet, with two bot players.
//   node test/check-online.js http://localhost:8787
import { WebSocket } from 'ws';
import { Connection } from '../src/connection.js';
import { Bot } from './bot.js';

const site = new URL(process.argv[2] ?? 'http://localhost:8787');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (what, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail && ` (${detail})`}`);
  failed ||= !ok;
};
const until = async (test, limit = 5000) => {
  for (const end = Date.now() + limit; Date.now() < end; await pause(5)) if (test()) return true;
  return false;
};
const open = (origin = site.origin) => (path) => new WebSocket(site.origin.replace(/^http/, 'ws') + path, { origin });
const join = (code) => {
  const client = { closed: null, session: null, lobby: null };
  client.connection = new Connection(code, {
    onLobby: (l) => (client.lobby = l),
    onStart: (s) => (client.session = s),
    onClosed: (r) => (client.closed = r),
  }, open());
  return client;
};

const page = await fetch(site);
check('the page loads', page.ok && (await page.text()).includes('One Night'));
check('server code is not public', !(await (await fetch(new URL('/server/room.js', site))).text()).includes('class Room'));

const stranger = open('https://example.com')('/room');
const turnedAway = await new Promise((r) => {
  stranger.on('error', () => r(true));
  stranger.on('open', () => r(false));
});
check('other websites cannot open rooms', turnedAway);

const lostGuest = join('ZZZZZZ');
await until(() => lostGuest.closed);
check('an unknown code is refused', lostGuest.closed === 'no-room', lostGuest.closed);

const a = join();
await until(() => a.lobby);
const { code } = a.lobby ?? {};
const b = join(code?.toLowerCase());
check('a friend can join by code', await until(() => a.lobby?.players === 2 && b.lobby), code);
const third = join(code);
await until(() => third.closed);
check('a third player is refused', third.closed === 'full', third.closed);

b.connection.start('storm');
check('both start together', await until(() => a.session && b.session));

const bots = [new Bot(a.session, 'p1', { jobs: [] }), new Bot(b.session, 'p2', { jobs: [], runner: true })];
const [from, began] = [a.session.history.at(-1).time, performance.now()];
let last = began;
let wait = 0;
const waits = [];
let lastUpdate = a.session.history.at(-1).time;
while (performance.now() - began < 20_000 && !a.session.over) {
  await pause(8);
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  for (const bot of bots) {
    const ticks = Math.floor((bot.owed = (bot.owed ?? 0) + dt) * 60);
    bot.owed -= ticks / 60;
    for (let i = 0; i < ticks; i++) {
      for (const { action } of bot.next()) bot.source.send(action);
      bot.source.advance(1 / 60);
    }
  }
  wait += dt;
  const update = a.session.history.at(-1).time;
  if (update !== lastUpdate) {
    waits.push(wait);
    wait = 0;
    lastUpdate = update;
  }
}
const speed = (a.session.history.at(-1).time - from) / ((performance.now() - began) / 1000);
check('the server keeps time', Math.abs(speed - 1) < 0.03, `${speed.toFixed(3)}x real time`);
waits.sort((x, y) => x - y);
check('updates arrive steadily', waits.at(Math.floor(waits.length * 0.95)) < 0.12,
  `usually every ${(waits[waits.length >> 1] * 1000).toFixed(0)} ms, slowest ${(waits.at(-1) * 1000).toFixed(0)} ms`);
check('your moves are confirmed quickly', a.session.unconfirmed.length < 30, `${((a.session.unconfirmed.length / 60) * 1000).toFixed(0)} ms behind`);
await pause(400);
check('both players agree', a.session.state.pile === b.session.state.pile && a.session.state.players.length === 2, `woodpile ${a.session.state.pile}`);

b.connection.close();
check('a friend leaving is noticed', await until(() => a.session.state.players.length === 1));
const back = join(code);
check('they can come back', await until(() => back.session?.state.players.length === 2));
a.connection.close();
back.connection.close();
await pause(200);
process.exit(failed ? 1 : 0);
