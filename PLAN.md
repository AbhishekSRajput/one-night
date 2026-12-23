# One Night: build plan

**Direction, set by Abhishek on 23 December 2026:** realistic graphics, so you can sit and admire the beauty of nature. A chill, relaxing game, not an arcade one. Built test-first, in stages.

## The game in one line

You and a friend spend one evening and one stormy night in a quiet cove, with a fire to look after and nowhere else to be.

## Where it stands

The grey-block game works, solo and online, and is live at https://one-night.codecube99.workers.dev. It looked generic and played like a race against the clock. This plan changes both.

**Stages 1 and 2 are done. Stage 3 is built** and waiting for Abhishek to play it. Pictures: [before](docs/pictures/before.jpg), [Stage 1](docs/pictures/stage-1.jpg), [Stage 2](docs/pictures/stage-2.jpg), [Stage 3](docs/pictures/stage-3.jpg). The live site still has the old look until he approves publishing.

## What makes it calm

| Before | Now |
|---|---|
| 3 minutes of daylight, 2 of storm, then the game stopped | 12 minutes of evening and 6 of night, then a slow dawn, a morning and another evening, for as long as you stay |
| Every night a storm | The first night brings rain. The second is clear, with stars, the Milky Way and moonlight on the water. After that they vary |
| Score, winning and losing | None of them |
| Warmth ran out and you collapsed | You get cold: slower steps, breath in the air, arms wrapped round, paler colours. You can always walk |
| 20 seconds to rescue a friend | A friend close by halves the cold, and sitting side by side warms you both |
| The fire needed feeding all night | A log lasts a minute or more in the worst rain and about three minutes when it is dry. A full fire looks after itself for four minutes or longer |
| Gust markers and yellow warnings | The wind rises and the flames lean. Standing in the way shelters them, and nothing says so |
| Bars and numbers always on screen | A clear screen. A few words appear beside what you are near, and each hint is given only once |
| Wood ran out | Each morning the sea leaves new driftwood |

## Stages

Each stage ends with something to play. Abhishek plays it and says yes before the next one starts.

### Stage 1. A place to sit (done)
The biggest change for the least risk, and nothing to download. It also got a few things early, because the old ones looked out of place: flickering flames, embers and sparks, weathered rocks, conifers, driftwood, and jointed figures. They are made in code, and later stages replace or improve them.

The frame times first noted here were measured wrongly and were too good. See Stage 3 for real ones.
- A real sky: sun, colour and haze worked out from the time of day, drifting clouds, then moon and stars
- A real sea: moving waves, reflections of the sky, sun glitter, foam running up the sand
- Natural ground in place of the flat plane: dunes, a sloping beach, uneven forest floor
- Camera exposure that adjusts like an eye, and soft long shadows
- Sitting down, and the longer evening

**Tests first:** the sun sets where and when it should; sky brightness and colour follow the time of day with no jumps; both players see the same waves, clouds and light; feet meet the ground everywhere and every item is reachable; sitting works, warms you by the fire, and ends when you move; the evening lasts as long as planned.
**You decide:** sit on the beach at golden hour for two minutes. Do you want to stay?

### Stage 2. A calm game (done)
- Everything in the table above: no score, no losing, no countdowns, a clear screen
- Weather that comes and goes gradually, and days that follow each other

**Tests first:** no path through the game ends in failure; morning always comes; cold slows you but never stops you; nothing on screen counts down.
**You decide:** play a whole night with a friend. Did anything make you hurry?

### Stage 3. The land (built, waiting for Abhishek)
- Scanned cliffs, sea rocks, trees, driftwood, grass, ferns and moss in place of the blocks
- Sand, forest floor and rock surfaces that blend into each other, darker where the sea wets them
- Wind moving through the trees and grass

**Tests first:** every asset is listed with its source and licence; nothing goes over the size limits; everything you can walk into matches what you see; distant trees use simpler versions.
Real frame rates in Chrome on the M1, in a large window (about 1700 by 930): 60 a second on the beach, at the camp and under the stars, 56 in the storm and 55 in the forest. Everything is ready about 1.5 seconds after opening on this Mac.

**You decide:** walk around for five minutes. Is there a view you would take a photo of?

### Stage 4. Fire, rain and storm
- A fire with real flames, glowing embers, sparks and smoke, lighting the faces and trees around it
- Rain that wets sand, rock and clothes, with drips from the roof
- A storm that rolls in from the sea, distant lightning, and mist at dawn

**Tests first:** the fire's size and light follow its fuel; surfaces get wet and dry gradually; lightning never flashes fast enough to be unsafe; the storm holds the frame rate.
**You decide:** watch the fire for two minutes with the sound off.

### Stage 5. The people
The hardest part, because eyes notice every flaw in a person. To keep it believable: warm outdoor clothes and hoods, mostly seen from behind, by firelight.
- Two realistic figures in place of the blocks
- Natural walking, carrying, crouching, sitting and warming hands

**Tests first:** every action has an animation; feet do not slide; your friend's figure does what your friend is doing.
**You decide:** does your friend feel like a person sitting next to you?

### Stage 6. Sound
Surf, wind in the trees, rain on leaves and on the roof, birds at dusk and dawn, a crackling fire. No music unless Abhishek wants it.

**Tests first:** sounds follow what is happening and where it is; nothing starts or stops abruptly; the volume stays even.
**You decide:** play with your eyes closed for a minute.

### Stage 7. Finish and share
Loading screen, settings for quality, volume and mouse, checks on weaker computers, then publish. Later, itch.io.

## How we build it test-first

For every change: write a test that fails, make it pass, then tidy up. A test is changed only when the design changes, and the commit says why.

Tests can prove that something is correct, fast and the right size. They cannot prove that it is beautiful. So each stage has both:

| Checked by tests | Checked by eye |
|---|---|
| Rules, timing, co-op, slow connections | Does it look real? |
| Light, waves and ground as plain calculations | Is it calm? |
| Frame time and download size limits | Would you sit here? |
| Asset licences | Abhishek decides |

Before and after pictures from the same fixed viewpoints go with each stage, so changes are easy to compare.

## Limits

- **Speed:** a steady 60 frames a second at 1080p on Abhishek's M1 Mac, plugged in. If a stage misses that, the fix comes before the next stage: fewer pixels scaled up cleverly, simpler distant scenery, or a lighter effect.
- **Download:** the whole game stays under 60 MB. It is 33 MB now. You can start before the scans arrive, and the simpler scenery stays if they never do.
- **Measuring:** only a visible Chrome window or the graphics chip's own clock can be trusted. Timing from outside missed most of the work.
- **Honest expectation:** this will look like a good nature game in a browser. It will not match Unreal Engine on a gaming PC, and the M1 is a real limit. Stage 1 will show how far it can go before any large downloads.

## Assets

Only CC0 (public domain) files, because the repository is public. Licences checked on 23 December 2026.

| Source | For | Licence |
|---|---|---|
| [Poly Haven](https://polyhaven.com/license) | Scanned rocks, cliffs, trees, plants, wood, ground surfaces | CC0 |
| [ambientCG](https://docs.ambientcg.com/license/) | Extra surfaces | CC0 |
| [MakeHuman](https://static.makehumancommunity.org/about/license.html) core assets | People | CC0. Extra clothes and hair need checking one by one |
| [Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html), free version | Movement | CC0 |

- The originals are 560 MB. They stay on the Mac in `../scans`, outside the repository. `node tools/fetch-assets.js ../scans` downloads and checks them, and `node tools/prepare-assets.js ../scans` makes the small versions.
- Poly Haven has no palm trees, so the cove becomes a rocky northern shore with wind-shaped trees. The roof uses branches in place of palm fronds.
- Every file is listed in [ASSETS.md](ASSETS.md) with its source and licence, and a test checks it.

## How it works underneath

- The rules are plain JavaScript in `src/rules`, with no graphics, so they can be tested quickly. All tuning numbers are in `settings.js`.
- The room server runs the real game. Each browser plays its own player's actions at once, then corrects itself, which hides lag. The same server code runs in Node and on Cloudflare.
- Sky, waves and ground are calculated from the shared game clock, so both players see the same thing without sending any of it.
- Three.js with WebGPU, falling back to WebGL 2 with simpler effects.

| Command | What it does |
|---|---|
| `npm run dev` | Play on this computer |
| `npm run wifi` | Play with a computer on the same Wi-Fi |
| `npm run online` | Run the online version on this computer |
| `npm run deploy` | Publish it. Ask Abhishek first |
| `npm test` | Run the tests |
| `node test/check-online.js https://the-address` | Check a published copy with two bots |

## Running costs

It runs on a US$5 a month Cloudflare plan shared with other projects ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Time in a room is the main cost: an hour for two uses about 460 GB-seconds and 7,200 requests, roughly US$0.007 once the plan's monthly allowance is used up. Serving the larger files is free.

Because the game no longer ends, a forgotten tab could stay open. So a room closes after an hour in which nobody moves, looks around or does anything, and after 20 minutes if nobody started. One visitor can open 5 rooms a minute.

## Not in this version

Enemies, animals to hunt, crafting menus, scores, more than two players, voice chat, matchmaking, phones, a larger island.
