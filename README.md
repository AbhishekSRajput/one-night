# One Night

![An evening in the cove](docs/pictures/stage-3.jpg)

A small, calm co-op game for the browser. You and a friend spend an evening in a quiet cove, with a fire to look after and nowhere else to be. Nothing can be won or lost. Stay as long as you like.

Made with [Three.js](https://threejs.org) and its WebGPU renderer, with WebGL 2 as a fallback. It is a work in progress. The game works online, and it is being rebuilt with realistic scenery, one stage at a time. See [PLAN.md](PLAN.md).

**[Play it now](https://one-night.codecube99.workers.dev)** on a computer with a mouse and keyboard.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. To play with someone on the same Wi-Fi, use `npm run wifi` instead and send them the link the game gives you. `npm run online` runs the same thing on Cloudflare's local runtime, and `npm run deploy` publishes it to your own Cloudflare account.

## Controls

Mouse to look, WASD to walk, Shift to run with empty hands, hold E to use things, G to put things down, C to sit down, Q to call to your friend, V to switch between third and first person, M to mute, Esc for the menu.

## How it fits together

| Folder | What it does |
|---|---|
| `src/rules` | The game itself: plain JavaScript, no graphics. All tuning numbers are in `settings.js`. |
| `src/nature` | Sun, sky, weather, waves and ground as tested calculations, the same for both players. |
| `src/look` | Drawing all of that with Three.js. |
| `src` | Drawing, sound, controls, and hiding network lag. |
| `tools` | Downloads the original scans and makes the small versions in `public/scans`. |
| `server` | Rooms for two players. The server runs the real game. |
| `test` | Tests, and bots that spend whole nights in the cove. |

`npm test` runs the tests.

## Thanks

The rocks, trees, plants and ground are scans from [Poly Haven](https://polyhaven.com), given to everyone under CC0. They are listed in [ASSETS.md](ASSETS.md).
