// Every number worth tuning lives here. Times are seconds, distances are metres.
export const SETTINGS = {
  tickRate: 60,
  dayLength: 720, // from mid-afternoon to dark
  nightLength: 360, // from dark to sunrise
  morningLength: 360, // from sunrise back to mid-afternoon

  player: { radius: 0.35, walk: 3.6, run: 6 }, // running needs empty hands
  reach: 2.3,
  seatReach: 1.7,
  carry: { log: 3, frond: 2, mussel: 1 },

  // How long E must be held.
  hold: { log: 0.9, frond: 1.5, mussel: 3, stack: 0.8, patch: 4, feed: 0.5, light: 3, cook: 7 },

  fire: {
    maxFuel: 4, // logs
    secondsPerLogDry: 180,
    warmRadius: 4,
  },

  warmth: {
    start: 75,
    comfortable: 70, // daylight brings you back to this
    max: 100,
    gainByFire: 2, // per second, less when the fire is low
    sittingGain: 1.6, // sitting by the fire warms you faster
    gainByDay: 0.35,
    lossAtNight: 0.22,
    lossInRain: 0.35, // on top of the night
    fedLossFactor: 0.5,
    friendReach: 2.5, // a friend this close halves the cold
    friendLossFactor: 0.5,
    together: 0.25, // sitting side by side warms you, even without a fire
    togetherUpTo: 60,
    slowBelow: 40, // cold steps are slower
    slowest: 0.6,
  },

  gust: { gapMin: 28, gapMax: 50, build: 3.5, blow: 4.5, shelterRadius: 3.2, shelterHalfAngle: Math.PI / 4 },

  // What changes with the number of players.
  crew: {
    1: {
      secondsPerLogRain: 95, // no roof
      secondsPerLogRoofed: 160, // every corner finished
      gustFuelPerSecond: 0.03, // logs lost while nobody stands in the way
      roofLayers: 1, // bundles of branches each corner takes
      items: { nearLogs: 2, beachLogs: 8, forestLogs: 16, fronds: 8, mussels: 4 },
      startingPile: 6, // when starting at sunset
    },
    2: {
      secondsPerLogRain: 95,
      secondsPerLogRoofed: 160,
      gustFuelPerSecond: 0.035,
      roofLayers: 2,
      items: { nearLogs: 3, beachLogs: 13, forestLogs: 26, fronds: 12, mussels: 6 },
      startingPile: 8,
    },
  },

  pingEvery: 1,
  pingShows: 5,
  // Moves a player may catch up on after a network hiccup, in ticks. Also stops speed cheats.
  moveBudget: 30,
};
