// A few quiet words, each said once. They answer "what is there to do?", never "do it now".
import { isNight } from './rules/game.js';
import { partOf } from './rules/calendar.js';

export const HINTS = [
  { id: 'walk', text: 'W A S D to walk, and Shift to run. There is no rush.', when: (s) => s.tick > 60 && partOf(s.time).into < 600 },
  { id: 'cold', text: 'You are getting cold. The fire will warm you, or a friend close by.', when: (s, me) => me.warmth < 35 },
  { id: 'stack', text: 'There is a place for wood beside the fire.', when: (s, me) => me.hands.kind === 'log' },
  { id: 'branches', text: 'Branches laid on the corners of the shelter keep the rain off.', when: (s, me) => me.hands.kind === 'frond' },
  { id: 'mussels', text: 'Mussels are good cooked over the fire.', when: (s, me) => me.hands.kind === 'mussel' },
  { id: 'light', text: 'It is getting dark. A fire would be nice.', when: (s) => !s.fire.lit && partOf(s.time).into > 600 && partOf(s.time).part !== 'morning' },
  { id: 'wood', text: 'Driftwood burns well. The sea leaves some along the beach.', when: (s, me) => s.time > 25 && s.pile === 0 && !me.hands.kind && !isNight(s) },
  { id: 'sit', text: 'C to sit down, anywhere you like.', when: (s, me) => s.time > 90 && !me.sitting },
  { id: 'morning', text: 'Good morning. The sea has left some new driftwood.', when: (s) => partOf(s.time).part === 'morning' },
];

/** The next thing worth saying, or null. `seen` holds the ids of hints already shown. */
export const nextHint = (state, me, seen) => HINTS.find((h) => !seen.has(h.id) && h.when(state, me)) ?? null;
