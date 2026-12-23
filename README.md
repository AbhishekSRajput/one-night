# One Night

A small, calm co-op game for the browser. You and a friend spend one evening and one stormy night in a quiet cove, looking after a shared fire until sunrise.

Made with [Three.js](https://threejs.org) and its WebGPU renderer, with WebGL 2 as a fallback. It is a work in progress. The game works online, and the plain blocks are about to be replaced with realistic scenery. See [PLAN.md](PLAN.md).

**[Play it now](https://one-night.codecube99.workers.dev)** on a computer with a mouse and keyboard.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. To play with someone on the same Wi-Fi, use `npm run wifi` instead and send them the link the game gives you. `npm run online` runs the same thing on Cloudflare's local runtime, and `npm run deploy` publishes it to your own Cloudflare account.

## Controls

Mouse to look, WASD to walk, Shift to run with empty hands, hold E to use things, G to drop, Q to ping your friend, V to switch between third and first person, M to mute, Esc for the menu.

## How it fits together

| Folder | What it does |
|---|---|
| `src/rules` | The game itself: plain JavaScript, no graphics. All tuning numbers are in `settings.js`. |
| `src` | Drawing, sound, controls, and hiding network lag. |
| `server` | Rooms for two players. The server runs the real game. |
| `test` | Tests, and bots that play whole games to check the balance. |

`npm test` runs the tests. `npm run balance` shows how often each solo strategy wins.
