# One Night: plan

Status: steps 1 and 2 are built. **Decision: co-op is the heart of the game**, so playing online comes before the art. **Decision: the game is played in third person.** Step 3 is live at https://one-night.codecube99.workers.dev and waits for Abhishek to play it with a friend on another connection.

| Command | What it does |
|---|---|
| `npm run dev` | Play on this computer |
| `npm run wifi` | Play with a computer on the same Wi-Fi |
| `npm run online` | Run the online version on this computer, without an account |
| `npm run deploy` | Publish the online version (needs a Cloudflare account) |
| `npm test` | Run the tests |
| `npm run balance` | Compare solo strategies with bots |

## The game in one line

You wash up in a tiny cove with three minutes of daylight. Get ready, then keep your fire alive through the storm until sunrise. Play alone or with one friend.

## The question this answers

Is surviving the storm fun enough that people press restart? If yes, the bigger Unreal game is worth resuming. If no, change the design before spending more.

## One run (about 5 minutes)

1. **Day, 3:00.** Explore, gather, prepare. The sun visibly sinks, so there is little need for a clock.
2. **Storm, 2:00.** Dark, rain, wind. Feed the fire and stay warm. Going out for more wood is possible but costly.
3. **End.** Sunrise and a score, or you freeze. Restart with one key.

## The choice

There is time to do two of these three jobs well, not all three.

| Job | Reward | Rough time |
|---|---|---|
| Gather firewood | Fuel for the night, 3 logs per trip | 35 s per trip |
| Patch the shelter | Fire burns slower in the storm | 70 s |
| Find and cook food | You lose warmth more slowly all night | 45 s |

## Rules (all numbers are in `src/rules/settings.js`)

- **Warmth** is the only meter: 0 to 100. At 0 you lose.
- Near a lit fire you warm up. Away from it at night you cool down, faster in the rain.
- You start unlit and slightly cold, at 70 warmth.
- Fire burns one log every 45 s by day. In the storm that becomes 8 s, or 15 s with the roof fully patched. Each of the four roof corners helps a little.
- So the storm needs about 15 logs unpatched, or 8 patched, plus whatever the gusts take. The first draft (12 s and 20 s) was too easy: in bot tests, every plan with some wood won.
- The fire holds 4 logs at most, so it needs regular feeding.
- Hands hold 3 logs, 2 palm fronds or 1 helping of mussels. You can only run with empty hands.
- If the fire goes out, it can be relit with a log, but this takes several seconds in the cold.
- Gusts arrive during the storm with a sound and visual warning. A gust eats fuel unless you stand on the windy side to shield the fire.
- **Score:** warmth left, plus logs left, plus a bonus for never losing the fire.

Shielding the fire gives the player something to do at night besides wait. It is the riskiest idea here, so test it first.

## Co-op (2 players)

This is the heart of the game: when a choice helps co-op and hurts solo, co-op wins. Same cove, same storm, one shared fire. Solo stays playable.

- **Split the day.** One gathers while the other patches. The work roughly doubles, so two players still cannot do everything: the fire burns about twice as fast, gusts are twice as strong, each roof corner needs two layers of fronds, and each player needs their own food. There is more wood to find.
- **Split the night.** One shields the fire from gusts while the other goes out for wood. This is the moment co-op is built around.
- **Rescue.** At 0 warmth a player collapses instead of losing. Their friend has 20 s to reach them, then holds E to drag them. Four seconds beside a lit fire puts them back on their feet. The run is lost only when both are down, or a collapsed player is not reached in time.
- **Shared score.** Both win or lose together.
- **Joining.** One player creates a room and sends the link. No accounts, no matchmaking with strangers.
- **If a friend disconnects,** the run continues and the difficulty drops back to solo. They can rejoin with the same link.
- **Pausing** is solo only. In co-op the storm keeps going.
- **Talking.** Use a normal voice call for now. Q sends a ping that fits the moment: "Help!" when freezing, "Need wood!" when the pile is empty in the storm, otherwise "Over here!".

## Controls

Desktop only: mouse to look, WASD to walk, Shift to run, E (hold) to use or pick up, G to drop, V to switch between first and third person, M to mute, Q to ping in co-op, R to restart from the pause or end screen, Esc to pause.

## Look and sound

- Low-poly 3D in **third person**, with the camera over the right shoulder. The body turns the way it walks and towards what it is working on, and spreads its arms when shielding the fire, so a friend can read what you are doing. V still switches to first person, but new art only has to work in third person. In co-op your friend appears as a simple low-poly figure with a lantern, so you can find each other in the dark.
- Everything is made in code, so there are no asset downloads or licences to track.
- Warm firelight against cold blue storm is the main visual idea.
- Custom GPU effects: rain, waves, fire and sparks, trees bending in wind.
- Sound is generated in the browser: surf, wind, rain, fire crackle, thunder.

## Technical approach

- Three.js with its WebGPU renderer, and Vite to run and build it.
- Falls back to WebGL 2 on older browsers, with simpler effects if needed.
- Game rules are kept separate from graphics, so they can be tested without a browser.
- **Ready for co-op from the first line of code:**
  - The rules always handle a list of players. Solo is a list of one.
  - Players never change the game directly. They send actions ("pick up log 4") and the rules accept or refuse them, so two people cannot grab the same log.
  - The rules run in fixed time steps, and storms come from a seed, so every player gets the same gusts.
  - The whole game state can be saved as plain data and sent over a network.
- **Hiding lag:** each browser plays its own player's actions at once, then corrects itself from the server's updates.
- **Online play:** the same rules run in a small room server (`server/room.js`) that both browsers connect to, so neither player is the host and nobody's exit ends the run. It runs in Node for local play and on Cloudflare for online play.
- Target: 60 fps at 1080p on this M1 Mac.

## Build order

1. **Grey blocks, solo, full rules.** Walk, gather, fire, shelter, food, storm, win and lose. Built on the co-op-ready rules above.
   **Stop here: Abhishek plays it.** If it is not fun, change the rules before going further.
2. **Grey blocks, two players.** First two browser windows on this Mac with a local room server, then a friend on another computer on the same Wi-Fi. Add rescue and pings. No online service is needed yet.
   **Stop here: Abhishek plays it with a friend.** Decide whether co-op is the heart of the game or an extra.
3. **Online.** Play with a friend anywhere, through a link. Moved forward because co-op is the heart of the game.
   **Stop here: Abhishek plays it with a friend on another internet connection.**
4. **Atmosphere.** Cove, sky, waves, rain, fire, wind and sound. The two players and how they work together get the most care: readable figures, carrying, dragging and shielding.
5. **Finish.** Title screen, pause, volume, mouse sensitivity, balance, performance.
6. **Share.** Build it for itch.io. Abhishek handles the account and the upload.

## Running it online

One Cloudflare Worker serves the game, and each room is one Durable Object. Checked on 23 December 2026 against [Cloudflare's pricing page](https://developers.cloudflare.com/durable-objects/platform/pricing/); check again before a public release.

- It runs on a US$5 a month plan that is shared with other projects.
- That plan includes 1 million Durable Object requests and 400,000 GB-seconds a month. Beyond that it charges US$0.15 per million requests and US$12.50 per million GB-seconds.
- Every 20 messages from a player count as one request. A five-minute run for two uses about 600 requests and 38 GB-seconds. So the plan covers roughly 1,600 runs a month, and each one after that costs about US$0.0006. This is an estimate until real use confirms it.
- One visitor can open 5 rooms and join 30 times a minute, which limits what a prankster could cost.
- Rooms close after 20 minutes without play, so a forgotten tab does not use up the allowance.
- Anyone with the link can join while there is a free place. Codes are random and rooms hold two.
- After publishing, run `node test/check-online.js https://the-address` to check the real thing.

## Done when

- A full run works from start to finish with no errors.
- It holds 60 fps on this Mac during the storm.
- Automated tests show that doing nothing loses, and that more than one strategy can win, for one player and for two.
- Two players on different home connections finish a run, and both see the same fire, logs and gusts.
- About five people play it unaided, and at least three choose to play again.

## Not in this version

More than two players, built-in voice chat, matchmaking, enemies, animals, crafting menus, saving, phones and controllers, accounts, leaderboards, more than one night.
