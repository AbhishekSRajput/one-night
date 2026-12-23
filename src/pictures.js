// Development only: takes the fixed pictures and times how long a frame really costs.
import { LocalSession } from './session.js';
import { VIEWPOINTS } from './viewpoints.js';

const SIZE = [1600, 900];

export async function takePicture(view, name, { frames = 0, ratio = 1, save = true, people = true } = {}) {
  while (!view.pipeline) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 200));
  const spot = VIEWPOINTS[name];
  const session = new LocalSession({ seed: 12 });
  const { state } = session;
  Object.assign(state, { time: spot.time, tick: spot.time * 60 });
  if (spot.fire) Object.assign(state.fire, { lit: true, fuel: spot.fire });
  if (spot.fire) state.pile = 5;
  if (spot.warmth !== undefined) session.player.warmth = spot.warmth;
  if (spot.time > 700) state.roof = [1, 1, 1, 0];
  const p = session.player;
  if (spot.standing) Object.assign(p, { x: 0, z: 10, yaw: 2.6 });
  else if (spot.fire) Object.assign(p, { x: -0.46, z: 2.15, yaw: 0, sitting: { seat: 1, spot: 0 } });
  else Object.assign(p, { x: -4.54, z: 10.6, yaw: Math.PI, sitting: { seat: 0, spot: 0 } });
  const look = { yaw: p.yaw, facing: p.yaw, pitch: 0 };

  const { renderer } = view;
  view.busy = true;
  renderer.setPixelRatio(ratio);
  renderer.setSize(...SIZE, false);
  view.camera.aspect = SIZE[0] / SIZE[1];
  view.reset();
  view.fixed = spot;
  let clock = 0;
  const draw = () => {
    state.time += frames ? 1 / 60 : 0;
    view.update(session, look, null, (clock += 1 / 60), 1 / 60);
    for (const f of view.figures.values()) f.root.visible = people;
    view.render();
  };
  for (let i = 0; i < 70; i++) draw();
  const queue = renderer.backend.device?.queue;
  let cost = null;
  if (frames && queue) {
    await queue.onSubmittedWorkDone();
    const from = performance.now();
    let cpu = 0;
    for (let i = 0; i < frames; i++) {
      const t = performance.now();
      draw();
      cpu += performance.now() - t;
      await queue.onSubmittedWorkDone();
    }
    cost = { frame: +((performance.now() - from) / frames).toFixed(1), cpu: +(cpu / frames).toFixed(1) };
  }
  if (save) {
    for (let i = 0; i < 2; i++) {
      draw();
      await new Promise(requestAnimationFrame); // let the page show it before copying
    }
    draw();
    // Copy at once: a hidden page may otherwise hand back an older frame.
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = SIZE;
    copy.getContext('2d').drawImage(renderer.domElement, 0, 0, ...SIZE);
    const blob = await new Promise((done) => copy.toBlob(done, 'image/jpeg', 0.9));
    await fetch(`/__picture/${name}`, { method: 'POST', body: blob });
  }
  return { name, cost, calls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles };
}
