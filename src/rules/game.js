// The rules of One Night. No graphics, no browser, no clock.
//
// Built for co-op from the start:
//   - the state is plain data, so it can be sent over a network
//   - there is always a list of players; solo is a list of one
//   - players only send actions, and the rules accept or refuse them
//   - time moves in fixed ticks, and all randomness comes from the seed
import { SETTINGS as S } from './settings.js';
import { between } from './random.js';
import { FIRE, PILE, POSTS, SEATS, START, seatSpot, onLand, resolveCollisions, scatterItems } from './world.js';

export const TICK = 1 / S.tickRate;
const RUN_LENGTH = S.dayLength + S.stormLength;

export function createGame({ seed = 1, playerIds = ['p1'], scenario = 'full' } = {}) {
  const state = {
    seed,
    scenario,
    rng: seed | 0,
    tick: 0,
    time: 0,
    phase: 'day', // day, storm, won, lost
    items: [],
    nextItemId: 1,
    pile: 0,
    roof: [0, 0, 0, 0], // layers of fronds on each corner
    crew: playerIds.length, // sets the difficulty
    fire: { lit: false, fuel: 0, lostInStorm: false },
    gusts: [],
    players: playerIds.map((id, i) => newPlayer(id, i)),
    score: null,
    unreached: null, // the player whose friend came too late, if that is how it ended
  };
  state.items = scatterItems(state, rulesFor(state).items);
  state.nextItemId = state.items.length + 1;
  state.gusts = scheduleGusts(state);
  if (scenario === 'storm') startAtDusk(state);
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
    down: false,
    downLeft: 0, // seconds a friend still has to reach them
    thaw: 0,
    sitting: null, // { seat, spot }, where seat is -1 on the bare ground
    hands: { kind: null, count: 0 },
    use: null, // { target, verb, elapsed, duration }
    ping: null, // { kind, at }
  };
}

/** A friend joins, or comes back, while the run is going. */
export function addPlayer(state, id) {
  state.players.push(newPlayer(id, state.players.length));
  state.crew = state.players.length;
  return [{ type: 'joined', player: id }];
}

/** A friend leaves. What they carried stays behind, and the storm eases to match. */
export function removePlayer(state, id) {
  const player = state.players.find((p) => p.id === id);
  if (!player) return [];
  dropHands(state, player, []);
  state.players = state.players.filter((p) => p !== player);
  state.crew = Math.max(1, state.players.length);
  return [{ type: 'left', player: id }];
}

/** Practice mode: a fair, half-prepared camp just before the storm. */
function startAtDusk(state) {
  state.time = S.dayLength - 8;
  state.tick = Math.round(state.time * S.tickRate);
  const { practicePile, roofLayers } = rulesFor(state);
  state.pile = practicePile;
  state.roof = [roofLayers, roofLayers, 0, 0];
  state.fire.lit = true;
  state.fire.fuel = 3;
  for (const p of state.players) {
    p.z = 2;
    p.warmth = 85;
  }
}

function scheduleGusts(state) {
  const g = S.gust;
  const gusts = [];
  let at = S.dayLength + g.firstAfter;
  let angle = between(state, 0, Math.PI * 2);
  while (at + g.warning + g.blow < RUN_LENGTH - 2) {
    gusts.push({ at, angle });
    at += between(state, g.gapMin, g.gapMax);
    angle = (angle + between(state, Math.PI / 3, (Math.PI * 5) / 3)) % (Math.PI * 2);
  }
  return gusts;
}

// ---------------------------------------------------------------- questions

export const isOver = (state) => state.phase === 'won' || state.phase === 'lost';
export const rulesFor = (state) => S.crew[state.crew];
export const roofNeeded = (state) => state.roof.length * rulesFor(state).roofLayers;
export const roofDone = (state) =>
  state.roof.reduce((sum, n) => sum + Math.min(n, rulesFor(state).roofLayers), 0);
export const roofPatched = (state) => roofDone(state) / roofNeeded(state);
export const secondsLeft = (state) =>
  state.phase === 'day' ? S.dayLength - state.time : Math.max(0, RUN_LENGTH - state.time);

/** The gust happening now, if any. `angle` is where the wind comes FROM. */
export function currentGust(state) {
  const { warning, blow } = S.gust;
  for (const g of state.gusts) {
    const t = state.time - g.at;
    if (t < 0 || t >= warning + blow) continue;
    return t < warning
      ? { stage: 'warning', angle: g.angle, progress: t / warning }
      : { stage: 'blowing', angle: g.angle, progress: (t - warning) / blow };
  }
  return null;
}

export function isShielding(player, gust) {
  if (!gust || player.down) return false;
  const dx = player.x - FIRE.x;
  const dz = player.z - FIRE.z;
  if (Math.hypot(dx, dz) > S.gust.shieldRadius) return false;
  const off = Math.atan2(dz, dx) - gust.angle;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= S.gust.shieldHalfAngle;
}

export function secondsPerLog(state) {
  if (state.phase === 'day') return S.fire.secondsPerLogDay;
  const f = rulesFor(state);
  return f.secondsPerLogStorm + (f.secondsPerLogRoofed - f.secondsPerLogStorm) * roofPatched(state);
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nearFire = (state, p) => state.fire.lit && distance(p, FIRE) <= S.fire.warmRadius;
const handLogs = (p) => (p.hands.kind === 'log' ? p.hands.count : 0);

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

  if (kind === 'player') {
    const other = state.players.find((p) => p.id === index);
    if (!other?.down || other === player) return null;
    const at = { target, x: other.x, z: other.z, verb: 'drag' };
    return hands.kind ? { ...at, refused: 'hands-busy' } : { ...at, duration: null }; // until E is released
  }

  if (kind === 'fire') {
    const at = { target, x: FIRE.x, z: FIRE.z };
    const hasLog = handLogs(player) > 0 || state.pile > 0;
    if (!state.fire.lit) {
      if (!hasLog) return { ...at, verb: 'light', refused: 'needs-log' };
      const duration = state.phase === 'day' ? S.hold.light : S.hold.relight;
      return { ...at, verb: 'light', duration };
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
  for (const p of state.players) if (p.down && p.id !== player.id) ids.push(`player:${p.id}`);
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
    const score = d * 0.5 + (1 - facing) * 4 + (info.refused ? 2 : 0);
    if (score < bestScore) {
      bestScore = score;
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
  if (kind === 'player') return state.players.find((p) => p.id === index);
  return state.items.find((i) => i.id === Number(index));
}

// ------------------------------------------------------------------ actions

export const PINGS = ['here', 'wood', 'help'];
const clean = (n) => (Number.isFinite(n) ? n : 0);

function applyAction(state, playerId, action, events) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !action) return;
  if (action.type === 'ping') {
    if (!PINGS.includes(action.kind) || state.time - (player.ping?.at ?? -9) < S.pingEvery) return;
    player.ping = { kind: action.kind, at: state.time };
    events.push({ type: 'ping', player: player.id, kind: action.kind });
    return;
  }
  if (player.down) return;

  if (action.type === 'sit') {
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
 * Moves the game forward one tick.
 * `actions` is a list of { player, action }. Returns what happened, for sound and messages.
 */
export function step(state, actions = []) {
  const events = [];
  if (isOver(state)) return events;
  for (const p of state.players) p.moveBudget = Math.min(S.moveBudget, p.moveBudget + 1);
  for (const { player, action } of actions) applyAction(state, player, action, events);

  const gustBefore = currentGust(state)?.stage;
  state.tick++;
  state.time = state.tick / S.tickRate;
  if (state.phase === 'day' && state.time >= S.dayLength) {
    state.phase = 'storm';
    if (!state.fire.lit) state.fire.lostInStorm = true;
    events.push({ type: 'storm' });
  }
  const gust = currentGust(state);
  if (gust && gust.stage !== gustBefore) events.push({ type: `gust-${gust.stage}`, angle: gust.angle });
  if (!gust && gustBefore) events.push({ type: 'gust-over' });

  for (const p of state.players) if (!p.down) updateUse(state, p, events);
  burnFire(state, gust, events);
  for (const p of state.players) {
    if (p.down) updateDown(state, p, events);
    else updateWarmth(state, p, events);
  }

  const unreached = state.players.find((p) => p.down && p.downLeft <= 0);
  if (state.players.every((p) => p.down)) finish(state, 'lost', events);
  else if (unreached) {
    state.unreached = unreached.id;
    finish(state, 'lost', events);
  }
  else if (state.time >= RUN_LENGTH) finish(state, 'won', events);
  return events;
}

function movePlayer(p, x, z, heading, run) {
  if (x || z) {
    let speed = run && p.hands.kind === null ? S.player.run : S.player.walk;
    if (p.use?.verb === 'drag') speed = S.rescue.dragSpeed;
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
  if (p.use.verb === 'drag') {
    pullBehind(p, state.players.find((other) => `player:${other.id}` === p.use.target));
    return;
  }
  if (p.use.elapsed >= p.use.duration) finishUse(state, p, events);
}

function pullBehind(p, body) {
  const d = distance(p, body);
  if (d <= S.rescue.dragDistance) return;
  body.x = p.x + ((body.x - p.x) / d) * S.rescue.dragDistance;
  body.z = p.z + ((body.z - p.z) / d) * S.rescue.dragDistance;
  resolveCollisions(body, S.player.radius);
}

/** Lying in the cold: the clock runs unless a friend is dragging them or the fire is near. */
function updateDown(state, p, events) {
  if (nearFire(state, p)) {
    p.thaw += TICK;
    if (p.thaw < S.rescue.thaw) return;
    Object.assign(p, { down: false, thaw: 0, warmth: S.rescue.warmthAfter });
    events.push({ type: 'revived', player: p.id });
    return;
  }
  p.thaw = 0;
  if (!state.players.some((other) => other.use?.target === `player:${p.id}`)) p.downLeft -= TICK;
}

function burnFire(state, gust, events) {
  const { fire } = state;
  if (!fire.lit) return;
  let burned = TICK / secondsPerLog(state);
  if (gust?.stage === 'blowing' && !state.players.some((p) => isShielding(p, gust))) {
    burned += rulesFor(state).gustFuelPerSecond * TICK;
  }
  fire.fuel -= burned;
  if (fire.fuel > 0) return;
  fire.fuel = 0;
  fire.lit = false;
  if (state.phase === 'storm') fire.lostInStorm = true;
  events.push({ type: 'fire-out' });
}

function updateWarmth(state, p, events) {
  const w = S.warmth;
  if (nearFire(state, p)) {
    p.warmth += (p.sitting ? w.sittingGain : 1) * w.gainByFire * Math.min(1, 0.3 + state.fire.fuel * 0.7) * TICK;
  } else if (state.phase === 'storm') {
    p.warmth -= w.lossInStorm * (p.fed ? w.fedLossFactor : 1) * TICK;
  }
  p.warmth = Math.min(w.max, Math.max(0, p.warmth));
  if (p.warmth > 0) return;
  dropHands(state, p, []);
  p.down = true;
  p.sitting = null;
  p.downLeft = S.rescue.timeToReach;
  p.use = null;
  events.push({ type: 'down', player: p.id });
}

function finish(state, phase, events) {
  state.phase = phase;
  const standing = state.players.filter((p) => !p.down);
  const warmth = Math.round(standing.reduce((sum, p) => sum + p.warmth, 0) / state.players.length);
  const logs = state.pile + Math.floor(state.fire.fuel);
  const won = phase === 'won';
  state.score = {
    warmth: won ? warmth : 0,
    logs: won ? logs * S.score.perLog : 0,
    fire: won && !state.fire.lostInStorm ? S.score.neverLostFire : 0,
  };
  state.score.total = state.score.warmth + state.score.logs + state.score.fire;
  events.push({ type: phase });
}
