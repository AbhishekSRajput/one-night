// The rules of One Night. No graphics, no browser, no clock on the wall.
//
// Nothing here can be won or lost. There is a fire to look after, a friend to sit with,
// and an evening that takes its time. Built for co-op:
//   - the state is plain data, so it can be sent over a network
//   - there is always a list of players; alone is a list of one
//   - players only send actions, and the rules accept or refuse them
//   - time moves in fixed ticks, and all chance comes from the seed
import { SETTINGS as S } from './settings.js';
import { gustsFor, partOf, storminess, weatherAt } from './calendar.js';
import { FIRE, PILE, POSTS, SEATS, START, seatSpot, onLand, resolveCollisions, scatterItems } from './world.js';

export const TICK = 1 / S.tickRate;

/** `scenario` is 'afternoon', or 'sunset' to begin with a camp already made. */
export function createGame({ seed = 1, playerIds = ['p1'], scenario = 'afternoon' } = {}) {
  const state = {
    seed,
    scenario,
    tick: 0,
    time: 0,
    items: [],
    nextItemId: 1,
    pile: 0,
    roof: [0, 0, 0, 0], // bundles of branches on each corner
    crew: playerIds.length,
    fire: { lit: false, fuel: 0 },
    players: playerIds.map((id, i) => newPlayer(id, i)),
  };
  state.nextItemId = scatterItems({ rng: seed | 0 }, rulesFor(state).items, state.items);
  if (scenario === 'sunset') {
    const { startingPile, roofLayers } = rulesFor(state);
    state.time = S.dayLength - 150;
    state.tick = Math.round(state.time * S.tickRate);
    state.pile = startingPile;
    state.roof = [roofLayers, roofLayers, 0, 0];
    state.fire = { lit: true, fuel: 2.5 };
  }
  return state;
}

function newPlayer(id, i) {
  return {
    id,
    x: START.x + i * 1.4,
    z: START.z,
    yaw: START.yaw,
    moveBudget: S.moveBudget,
    warmth: S.warmth.start,
    fed: false,
    sitting: null, // { seat, spot }, where seat is -1 on the bare ground
    hands: { kind: null, count: 0 },
    use: null, // { target, verb, elapsed, duration }
    ping: null, // { kind, at }
  };
}

/** A friend arrives, or comes back. */
export function addPlayer(state, id) {
  state.players.push(newPlayer(id, state.players.length));
  state.crew = state.players.length;
  return [{ type: 'arrived', player: id }];
}

/** A friend goes home. What they carried stays behind. */
export function removePlayer(state, id) {
  const player = state.players.find((p) => p.id === id);
  if (!player) return [];
  dropHands(state, player, []);
  state.players = state.players.filter((p) => p !== player);
  state.crew = Math.max(1, state.players.length);
  return [{ type: 'gone', player: id }];
}

// ---------------------------------------------------------------- questions

export const isNight = (state) => partOf(state.time).part === 'night';
export const rulesFor = (state) => S.crew[state.crew];
export const roofNeeded = (state) => state.roof.length * rulesFor(state).roofLayers;
export const roofDone = (state) =>
  state.roof.reduce((sum, n) => sum + Math.min(n, rulesFor(state).roofLayers), 0);
export const roofPatched = (state) => roofDone(state) / roofNeeded(state);

/** The gust happening now, if any. `strength` swells from 0 to 1 and fades again. */
export function currentGust(state) {
  const { build, blow } = S.gust;
  for (const g of gustsFor(state.seed, partOf(state.time).night)) {
    const t = state.time - g.at;
    if (t < 0 || t >= build + blow) continue;
    const strength = Math.min(1, t / build, (build + blow - t) / 1.5);
    return { angle: g.angle, strength };
  }
  return null;
}

/** Standing or sitting on the windy side of the fire keeps the wind off it. */
export function isSheltering(player, gust) {
  if (!gust) return false;
  const dx = player.x - FIRE.x;
  const dz = player.z - FIRE.z;
  if (Math.hypot(dx, dz) > S.gust.shelterRadius) return false;
  const off = Math.atan2(dz, dx) - gust.angle;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= S.gust.shelterHalfAngle;
}

/** How long one log lasts. Only rain makes a fire hungry, and a roof keeps the rain off. */
export function secondsPerLog(state) {
  const f = rulesFor(state);
  const { rain } = weatherAt(state.time);
  const wet = f.secondsPerLogRain + (f.secondsPerLogRoofed - f.secondsPerLogRain) * roofPatched(state);
  return S.fire.secondsPerLogDry + (wet - S.fire.secondsPerLogDry) * rain;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nearFire = (state, p) => state.fire.lit && distance(p, FIRE) <= S.fire.warmRadius;
const handLogs = (p) => (p.hands.kind === 'log' ? p.hands.count : 0);
export const friendBeside = (state, p) =>
  state.players.find((o) => o !== p && distance(o, p) <= S.warmth.friendReach);

/** Cold steps are slower ones, little by little. 1 is full pace. */
export function paceOf(player) {
  const { slowBelow, slowest } = S.warmth;
  return player.warmth >= slowBelow ? 1 : slowest + ((1 - slowest) * player.warmth) / slowBelow;
}

/**
 * What E would do to a target. Returns null if the target does not exist,
 * or { verb, duration } or { verb, refused } if it cannot be done now.
 */
export function describeTarget(state, player, target) {
  const [kind, index] = target.split(':');
  const { hands } = player;

  if (kind === 'item') {
    const item = state.items.find((i) => i.id === Number(index));
    if (!item) return null;
    const at = { target, x: item.x, z: item.z, verb: `take-${item.kind}` };
    if (item.kind === 'mussel' && player.fed) return { ...at, refused: 'already-fed' };
    if (hands.kind && hands.kind !== item.kind) return { ...at, refused: 'hands-busy' };
    if (hands.count >= S.carry[item.kind]) return { ...at, refused: 'hands-full' };
    return { ...at, duration: S.hold[item.kind] };
  }

  if (kind === 'pile') {
    const at = { target, x: PILE.x, z: PILE.z, verb: 'stack' };
    return handLogs(player) ? { ...at, duration: S.hold.stack } : { ...at, refused: 'no-logs-in-hand' };
  }

  if (kind === 'roof') {
    const post = POSTS[index];
    if (!post) return null;
    const at = { target, x: post.x, z: post.z, verb: 'patch' };
    if (state.roof[index] >= rulesFor(state).roofLayers) return { ...at, refused: 'patched' };
    if (hands.kind !== 'frond') return { ...at, refused: 'needs-frond' };
    return { ...at, duration: S.hold.patch };
  }

  if (kind === 'fire') {
    const at = { target, x: FIRE.x, z: FIRE.z };
    const hasLog = handLogs(player) > 0 || state.pile > 0;
    if (!state.fire.lit) {
      return hasLog ? { ...at, verb: 'light', duration: S.hold.light } : { ...at, verb: 'light', refused: 'needs-log' };
    }
    if (hands.kind === 'mussel') return { ...at, verb: 'cook', duration: S.hold.cook };
    if (!hasLog) return { ...at, verb: 'feed', refused: 'needs-log' };
    if (state.fire.fuel > S.fire.maxFuel - 1) return { ...at, verb: 'feed', refused: 'fire-full' };
    return { ...at, verb: 'feed', duration: S.hold.feed };
  }
  return null;
}

/** The thing the player is facing, preferring what they can actually use. */
export function facingTarget(state, player) {
  const ids = ['fire', 'pile', ...POSTS.map((_, i) => `roof:${i}`)];
  for (const i of state.items) ids.push(`item:${i.id}`);
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  let best = null;
  let bestScore = Infinity;
  for (const id of ids) {
    const spot = spotOf(state, id);
    const dx = spot.x - player.x;
    const dz = spot.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > S.reach) continue;
    const facing = d < 0.01 ? 1 : (dx * fx + dz * fz) / d;
    if (facing < 0.2 && d > 0.8) continue;
    const info = describeTarget(state, player, id);
    const rank = d * 0.5 + (1 - facing) * 4 + (info.refused ? 2 : 0);
    if (rank < bestScore) {
      bestScore = rank;
      best = info;
    }
  }
  return best;
}

/** The free place on the nearest driftwood log, if one is close enough to sit on. */
export function seatNear(state, player) {
  let best = null;
  SEATS.forEach((seat, index) => {
    const d = distance(player, seat);
    if (d > S.seatReach || (best && d >= best.d)) return;
    const taken = state.players.filter((p) => p.id !== player.id && p.sitting?.seat === index).map((p) => p.sitting.spot);
    if (taken.length > 1) return;
    const spot = taken.length ? 1 - taken[0] : 0;
    best = { d, seat: index, spot, ...seatSpot(seat, spot) };
  });
  return best;
}

function spotOf(state, id) {
  const [kind, index] = id.split(':');
  if (kind === 'fire') return FIRE;
  if (kind === 'pile') return PILE;
  if (kind === 'roof') return POSTS[index];
  return state.items.find((i) => i.id === Number(index));
}

// ------------------------------------------------------------------ actions

export const PINGS = ['here', 'wood', 'cold'];
const clean = (n) => (Number.isFinite(n) ? n : 0);

function applyAction(state, playerId, action, events) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !action) return;
  if (action.type === 'ping') {
    if (!PINGS.includes(action.kind) || state.time - (player.ping?.at ?? -9) < S.pingEvery) return;
    player.ping = { kind: action.kind, at: state.time };
    events.push({ type: 'ping', player: player.id, kind: action.kind });
  } else if (action.type === 'sit') {
    if (player.sitting) return void (player.sitting = null);
    const seat = seatNear(state, player);
    player.sitting = seat ? { seat: seat.seat, spot: seat.spot } : { seat: -1, spot: 0 };
    if (seat) Object.assign(player, { x: seat.x, z: seat.z, yaw: seat.yaw });
    events.push({ type: 'sit', player: player.id });
  } else if (action.type === 'move') {
    // One move is one tick of walking. The budget lets late messages catch up, but not cheat.
    if (player.moveBudget < 1) return;
    player.moveBudget--;
    let x = clean(action.x);
    let z = clean(action.z);
    const length = Math.hypot(x, z);
    if (length > 1) {
      x /= length;
      z /= length;
    }
    if (player.sitting && !x && !z) return; // looking around does not end a rest
    player.sitting = null;
    // `yaw` is where the camera looks, which steers. `face` is where the body points, if different.
    const heading = clean(action.yaw);
    player.yaw = Number.isFinite(action.face) ? action.face : heading;
    movePlayer(player, x, z, heading, Boolean(action.run));
  } else if (action.type === 'use') {
    const info = describeTarget(state, player, String(action.target));
    if (!info || distance(player, info) > S.reach) return;
    if (info.refused) {
      events.push({ type: 'refused', player: player.id, reason: info.refused });
      return;
    }
    player.use = { target: info.target, verb: info.verb, elapsed: 0, duration: info.duration };
  } else if (action.type === 'release') {
    player.use = null;
  } else if (action.type === 'drop') {
    dropHands(state, player, events);
  }
}

function dropHands(state, player, events) {
  const { kind, count } = player.hands;
  if (!kind) return;
  for (let i = 0; i < count; i++) {
    const angle = player.yaw + (i - (count - 1) / 2) * 0.7;
    const spot = { x: player.x - Math.sin(angle) * 1.1, z: player.z - Math.cos(angle) * 1.1 };
    if (!onLand(spot, 0.3)) Object.assign(spot, { x: player.x, z: player.z });
    state.items.push({ id: state.nextItemId++, kind, x: spot.x, z: spot.z });
  }
  player.hands = { kind: null, count: 0 };
  player.use = null;
  events.push({ type: 'drop', player: player.id });
}

function takeOne(player) {
  player.hands.count--;
  if (player.hands.count === 0) player.hands.kind = null;
}

function spendLog(state, player) {
  if (handLogs(player)) takeOne(player);
  else state.pile--;
}

function finishUse(state, player, events) {
  const { target, verb } = player.use;
  player.use = null;
  if (verb.startsWith('take-')) {
    const index = state.items.findIndex((i) => `item:${i.id}` === target);
    const [item] = state.items.splice(index, 1);
    player.hands = { kind: item.kind, count: player.hands.count + 1 };
  } else if (verb === 'stack') {
    state.pile += player.hands.count;
    player.hands = { kind: null, count: 0 };
  } else if (verb === 'patch') {
    state.roof[Number(target.split(':')[1])]++;
    takeOne(player);
  } else if (verb === 'light') {
    spendLog(state, player);
    state.fire.lit = true;
    state.fire.fuel = 1;
  } else if (verb === 'feed') {
    spendLog(state, player);
    state.fire.fuel += 1;
  } else if (verb === 'cook') {
    takeOne(player);
    player.fed = true;
  }
  events.push({ type: verb, player: player.id });
}

// --------------------------------------------------------------------- time

/**
 * Moves the evening on by one tick.
 * `actions` is a list of { player, action }. Returns what happened, for sound and messages.
 */
export function step(state, actions = []) {
  const events = [];
  for (const p of state.players) p.moveBudget = Math.min(S.moveBudget, p.moveBudget + 1);
  for (const { player, action } of actions) applyAction(state, player, action, events);

  const before = partOf(state.time);
  state.tick++;
  state.time = state.tick / S.tickRate;
  const now = partOf(state.time);
  if (now.part !== before.part) {
    events.push({ type: now.part });
    if (now.part === 'morning') newMorning(state, now.night);
  }

  for (const p of state.players) updateUse(state, p, events);
  burnFire(state, events);
  for (const p of state.players) updateWarmth(state, p, now.part);
  return events;
}

/** The tide leaves driftwood, the wind brings down branches, and everyone is hungry again. */
function newMorning(state, night) {
  const holder = { rng: (Math.imul(state.seed | 0, 17) + Math.imul(night + 1, 104729)) | 0 };
  state.nextItemId = scatterItems(holder, rulesFor(state).items, state.items, state.nextItemId);
  for (const p of state.players) p.fed = false;
}

function movePlayer(p, x, z, heading, run) {
  if (x || z) {
    const speed = (run && p.hands.kind === null ? S.player.run : S.player.walk) * paceOf(p);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    p.x += (x * cos - z * sin) * speed * TICK;
    p.z += (-x * sin - z * cos) * speed * TICK;
  }
  resolveCollisions(p, S.player.radius);
}

function updateUse(state, p, events) {
  if (!p.use) return;
  // Someone else may have taken the log, or the player may have walked away.
  const info = describeTarget(state, p, p.use.target);
  if (!info || info.refused || info.verb !== p.use.verb || distance(p, info) > S.reach + 0.3) {
    p.use = null;
    return;
  }
  p.use.elapsed += TICK;
  if (p.use.elapsed >= p.use.duration) finishUse(state, p, events);
}

function burnFire(state, events) {
  const { fire } = state;
  if (!fire.lit) return;
  let burned = TICK / secondsPerLog(state);
  const gust = currentGust(state);
  if (gust && !state.players.some((p) => isSheltering(p, gust))) {
    burned += rulesFor(state).gustFuelPerSecond * gust.strength * TICK;
  }
  fire.fuel -= burned;
  if (fire.fuel > 0) return;
  fire.fuel = 0;
  fire.lit = false;
  events.push({ type: 'fire-out' });
}

function updateWarmth(state, p, part) {
  const w = S.warmth;
  let change = 0;
  if (nearFire(state, p)) {
    change = (p.sitting ? w.sittingGain : 1) * w.gainByFire * Math.min(1, 0.3 + state.fire.fuel * 0.7);
  } else if (part !== 'night') {
    if (p.warmth < w.comfortable) change = w.gainByDay;
  } else {
    const friend = friendBeside(state, p);
    if (friend && p.sitting && friend.sitting) change = p.warmth < w.togetherUpTo ? w.together : 0;
    else {
      change = -(w.lossAtNight + w.lossInRain * weatherAt(state.time).rain);
      if (p.fed) change *= w.fedLossFactor;
      if (friend) change *= w.friendLossFactor;
    }
  }
  p.warmth = Math.min(w.max, Math.max(0, p.warmth + change * TICK));
}

export { storminess };
