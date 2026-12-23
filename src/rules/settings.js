// Every number worth tuning lives here. Times are seconds, distances are metres.
export const SETTINGS = {
  tickRate: 60,
  dayLength: 720, // a long, slow evening
  stormLength: 360,

  player: { radius: 0.35, walk: 3.6, run: 6 }, // running needs empty hands
  reach: 2.3,
  seatReach: 1.7,
  carry: { log: 3, frond: 2, mussel: 1 },

  // How long E must be held.
  hold: {
    log: 0.9,
    frond: 1.5,
    mussel: 3,
    stack: 0.8,
    patch: 4,
    feed: 0.5,
    light: 3,
    relight: 5, // used once the storm has started
    cook: 7,
  },

  fire: {
    maxFuel: 4, // logs
    secondsPerLogDay: 180,
    warmRadius: 4,
  },

  warmth: {
    start: 70,
    max: 100,
    gainByFire: 2.5, // per second, less when the fire is low
    lossInStorm: 1.2, // per second, away from a lit fire
    fedLossFactor: 0.5,
    sittingGain: 1.6, // sitting by the fire warms you faster
  },

  gust: {
    firstAfter: 9, // into the storm
    gapMin: 28,
    gapMax: 50,
    warning: 3.5,
    blow: 3.5,
    shieldRadius: 3.2,
    shieldHalfAngle: Math.PI / 4,
  },

  // What changes with the number of players. If a friend leaves, the game drops back to 1.
  crew: {
    1: {
      secondsPerLogStorm: 95, // no roof
      secondsPerLogRoofed: 160, // every corner fully patched
      gustFuelPerSecond: 0.03, // logs lost while nobody shields
      roofLayers: 1, // fronds needed on each corner
      items: { nearLogs: 2, beachLogs: 8, forestLogs: 16, fronds: 8, mussels: 4 },
      practicePile: 6,
    },
    2: {
      secondsPerLogStorm: 85,
      secondsPerLogRoofed: 150,
      gustFuelPerSecond: 0.035,
      roofLayers: 2,
      items: { nearLogs: 3, beachLogs: 13, forestLogs: 26, fronds: 12, mussels: 6 },
      practicePile: 12,
    },
  },

  rescue: {
    timeToReach: 20, // a collapsed player can lie in the cold this long
    thaw: 4, // beside a lit fire, before they stand up again
    warmthAfter: 30,
    dragSpeed: 2.6,
    dragDistance: 1.1,
  },

  pingEvery: 1,
  pingShows: 4,
  // Moves a player may catch up on after a network hiccup, in ticks. Also stops speed cheats.
  moveBudget: 30,

  score: { perLog: 5, neverLostFire: 50 },
};
