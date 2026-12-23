// Draws the game state. It never changes it.
// Step 1 is deliberately plain blocks; colours only tell you what a thing is.
import * as THREE from 'three/webgpu';
import { hash, instanceIndex, mod, positionLocal, select, uniform, vec3 } from 'three/tsl';
import { currentGust, isShielding, roofPatched, rulesFor } from './rules/game.js';
import { SETTINGS as S } from './rules/settings.js';
import { COLLIDERS, FIRE, LAND, PALMS, PILE, POSTS, ROCKS, ROOF_HALF, TREES, shoreAt } from './rules/world.js';

const ROOF_Y = 3.1;
const EYE = 1.62;
const mat = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const box = (w, h, d, material) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

// time, sky, sunlight, sun strength, ambient strength, how far you can see
const SKY = [
  [0, 0x9cc4d8, 0xfff2d8, 3.2, 1.5, 150],
  [110, 0xa9bfc4, 0xffe2b0, 2.8, 1.3, 140],
  [155, 0xc98a62, 0xff9a55, 2.0, 0.9, 110],
  [180, 0x34404f, 0xff7a45, 0.3, 0.5, 60],
  [188, 0x121a24, 0x86a5cc, 0.35, 0.32, 34],
  [286, 0x121a24, 0x86a5cc, 0.35, 0.32, 34],
  [300, 0xd9a184, 0xffc79a, 1.8, 0.9, 110],
].map(([time, sky, sun, strength, ambient, sight]) => ({
  time, sky: new THREE.Color(sky), sun: new THREE.Color(sun), strength, ambient, sight,
}));

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: true,
      forceWebGL: new URLSearchParams(location.search).has('webgl'), // to test the fallback
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 260);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color();
    this.scene.fog = new THREE.Fog(0xffffff, 1, 100);
    this.thirdPerson = true;
    this.reach = 4.2; // how far the camera is behind the player right now
    this.items = new Map();
    this.figures = new Map();
    this.materials = {
      log: mat(0x9a5a2c), frond: mat(0x4fae3d), mussel: mat(0x6a5acd), wood: mat(0x8a7a66),
      skin: mat(0xd9b38c), coat: mat(0xc9493b), friendCoat: mat(0x3f7fc4), legs: mat(0x3b4a5c),
    };
    this.buildCove();
    this.buildCamp();
    this.buildWeather();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  async init() {
    await this.renderer.init();
    return this.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ static world

  buildCove() {
    const { scene } = this;
    this.ambient = new THREE.HemisphereLight(0xffffff, 0x6b6450, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.06;
    Object.assign(this.sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 140 });
    this.sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(7, 24, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false }),
    );
    scene.add(this.ambient, this.sun, this.sun.target, this.sunDisc);

    const ground = new THREE.PlaneGeometry(110, 110, 110, 110).rotateX(-Math.PI / 2);
    const spots = ground.attributes.position;
    const colors = new Float32Array(spots.count * 3);
    const sand = new THREE.Color(0xcdb88f);
    const grass = new THREE.Color(0x77805a);
    const c = new THREE.Color();
    for (let i = 0; i < spots.count; i++) {
      const inland = (shoreAt(spots.getX(i)) - spots.getZ(i) - 16) / 10;
      c.lerpColors(sand, grass, Math.min(1, Math.max(0, inland)));
      c.multiplyScalar(0.94 + Math.random() * 0.08).toArray(colors, i * 3);
    }
    ground.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const land = new THREE.Mesh(ground, mat(0xffffff, { vertexColors: true }));
    land.receiveShadow = true;
    scene.add(land);

    const sea = new THREE.Shape();
    sea.moveTo(-200, -shoreAt(60));
    for (let x = -60; x <= 60; x += 2) sea.lineTo(x, -shoreAt(x));
    sea.lineTo(200, -shoreAt(60));
    sea.lineTo(200, -260);
    sea.lineTo(-200, -260);
    this.sea = new THREE.Mesh(new THREE.ShapeGeometry(sea).rotateX(-Math.PI / 2), mat(0x3f7286));
    this.sea.position.y = 0.04;
    scene.add(this.sea);

    const cliff = mat(0x7d7a74);
    for (let a = 0; a < Math.PI * 2; a += 0.105) {
      const x = LAND.x + Math.cos(a) * (LAND.radius + 2.6);
      const z = LAND.z + Math.sin(a) * (LAND.radius + 2.6);
      if (z > shoreAt(x) + 3) continue;
      const h = 6 + 4 * Math.abs(Math.sin(a * 7.3));
      const block = box(5.6, h, 5.4, cliff);
      block.position.set(x, h / 2 - 0.2, z);
      block.rotation.y = -a;
      scene.add(block);
    }
    for (const r of ROCKS) {
      const rock = box(r.radius * 1.6, r.radius * 1.5, r.radius * 1.6, cliff);
      rock.position.set(r.x, r.radius * 0.6, r.z);
      rock.rotation.y = r.x;
      scene.add(rock);
    }

    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.26, 0.36, 4, 7), mat(0x5b4a3a), TREES.length);
    const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.9, 6, 7), mat(0x4d6b4b), TREES.length);
    const m = new THREE.Matrix4();
    TREES.forEach((t, i) => {
      const s = 0.85 + ((i * 37) % 10) / 25;
      m.makeScale(s, s, s).setPosition(t.x, 2 * s, t.z);
      trunks.setMatrixAt(i, m);
      m.makeScale(s, s, s).setPosition(t.x, 6 * s, t.z);
      crowns.setMatrixAt(i, m);
    });
    trunks.castShadow = crowns.castShadow = true;
    scene.add(trunks, crowns);

    for (const p of PALMS) {
      const palm = new THREE.Group();
      const trunk = box(0.4, 7, 0.4, this.materials.wood);
      trunk.position.y = 3.5;
      palm.add(trunk);
      for (let i = 0; i < 7; i++) {
        const leaf = box(0.6, 0.08, 3.2, this.materials.frond);
        leaf.geometry.translate(0, 0, 1.6);
        leaf.position.y = 7;
        leaf.rotation.set(0.35, (i / 7) * Math.PI * 2, 0, 'YXZ');
        palm.add(leaf);
      }
      palm.position.set(p.x, 0, p.z);
      scene.add(palm);
    }
  }

  buildCamp() {
    const { scene, materials } = this;
    this.posts = POSTS.map((p) => {
      const post = box(0.2, ROOF_Y, 0.2, materials.wood);
      post.position.set(p.x, ROOF_Y / 2, p.z);
      scene.add(post);
      return post;
    });
    for (const s of [-1, 0, 1]) {
      const a = box(ROOF_HALF * 2 + 0.4, 0.12, 0.12, materials.wood);
      a.position.set(0, ROOF_Y, s * ROOF_HALF);
      const b = box(0.12, 0.12, ROOF_HALF * 2 + 0.4, materials.wood);
      b.position.set(s * ROOF_HALF, ROOF_Y, 0);
      scene.add(a, b);
    }
    this.panels = POSTS.map((p) => {
      const panel = box(ROOF_HALF, 0.14, ROOF_HALF, materials.frond);
      panel.position.set(p.x / 2, ROOF_Y + 0.13, p.z / 2);
      // In co-op each corner takes a second layer.
      const second = box(ROOF_HALF, 0.14, ROOF_HALF, materials.frond);
      second.position.set(p.x / 2, ROOF_Y + 0.3, p.z / 2);
      second.scale.set(0.93, 1, 0.93);
      scene.add(panel, second);
      return [panel, second];
    });
    // Glowing caps show which corners still need a frond while you carry one.
    this.caps = POSTS.map((p) => {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
      cap.position.set(p.x, 1.5, p.z);
      scene.add(cap);
      return cap;
    });

    for (let i = 0; i < 9; i++) {
      const stone = box(0.24, 0.2, 0.24, mat(0x6f6d69));
      const a = (i / 9) * Math.PI * 2;
      stone.position.set(Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62);
      stone.rotation.y = a;
      scene.add(stone);
    }
    this.fireLogs = Array.from({ length: S.fire.maxFuel }, (_, i) => {
      const log = box(0.16, 0.16, 0.95, materials.log);
      log.position.y = 0.12 + (i >> 1) * 0.15;
      log.position.x = i < 2 ? (i ? 0.18 : -0.18) : 0;
      log.rotation.y = i < 2 ? 0 : Math.PI / 2 + (i - 2.5) * 0.7;
      scene.add(log);
      return log;
    });
    this.flames = new THREE.Group();
    for (const [size, color] of [[0.42, 0xff5a1c], [0.27, 0xffa928], [0.13, 0xfff0a8]]) {
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(size, size * 3.4, 7).translate(0, size * 1.7, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, fog: false }),
      );
      this.flames.add(flame);
    }
    this.flames.position.y = 0.22;
    this.fireLight = new THREE.PointLight(0xff8a3c, 0, 26, 1.7);
    // Seen through the fog, so a lit fire always leads you home.
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff8a3c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.glow.position.y = 1.2;
    scene.add(this.flames, this.fireLight, this.glow);

    this.pileLogs = Array.from({ length: 24 }, (_, i) => {
      const log = box(0.2, 0.2, 1.2, materials.log);
      log.position.set(PILE.x - 0.33 + (i % 4) * 0.22, 0.1 + Math.floor(i / 4) * 0.21, PILE.z);
      scene.add(log);
      return log;
    });
    const mat_ = box(1, 0.04, 1.4, materials.wood);
    mat_.position.set(PILE.x, 0.02, PILE.z);
    scene.add(mat_);
  }

  // ---------------------------------------------------------------- weather

  buildWeather() {
    // Rain: each drop's place is worked out on the GPU, in a box that follows the camera.
    this.rain = {
      amount: uniform(0), clock: uniform(0), centre: uniform(new THREE.Vector3()),
      wind: uniform(new THREE.Vector2()), roof: uniform(0),
    };
    const { amount, clock, centre, wind, roof } = this.rain;
    const size = vec3(34, 16, 34);
    const random = (n) => hash(instanceIndex.add(n * 7919));
    const speed = random(4).mul(5).add(17);
    const y = mod(random(1).mul(size.y).sub(clock.mul(speed)), size.y);
    const drift = y.sub(size.y).negate().div(speed);
    const x = mod(random(2).mul(size.x).add(wind.x.mul(drift)).sub(centre.x), size.x).add(centre.x).sub(size.x.mul(0.5));
    const z = mod(random(3).mul(size.z).add(wind.y.mul(drift)).sub(centre.z), size.z).add(centre.z).sub(size.z.mul(0.5));
    const underRoof = x.abs().lessThan(ROOF_HALF).and(z.abs().lessThan(ROOF_HALF)).and(y.lessThan(ROOF_Y));
    const stopped = underRoof.and(random(5).lessThan(roof));
    const tooClose = x.sub(centre.x).abs().lessThan(1.6).and(z.sub(centre.z).abs().lessThan(1.6));
    const falling = random(6).lessThan(amount).and(stopped.not()).and(tooClose.not());
    const lean = vec3(wind.x, 0, wind.y).mul(positionLocal.y.negate()).div(speed);
    const material = new THREE.MeshBasicNodeMaterial({ color: 0xa9c4dc, transparent: true, opacity: 0.32, depthWrite: false });
    material.positionNode = positionLocal.add(lean).mul(select(falling, 1, 0)).add(vec3(x, y, z));
    this.rainMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.6, 0.014), material, 7000);
    this.rainMesh.frustumCulled = false;
    this.scene.add(this.rainMesh);

    this.streaks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.8, 0.025, 0.025),
      new THREE.MeshBasicMaterial({ color: 0xdfeaf2, transparent: true, opacity: 0.55, depthWrite: false }),
      70,
    );
    this.streaks.frustumCulled = false;
    const { shieldRadius, shieldHalfAngle } = S.gust;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(1, shieldRadius, 24, 1, -shieldHalfAngle, shieldHalfAngle * 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.marker.position.y = 0.06;
    this.scene.add(this.streaks, this.marker);
  }

  // -------------------------------------------------------------- every frame

  update(session, look, target, seconds, dt) {
    const { state } = session;
    const me = session.player;
    const gust = currentGust(state);
    this.updateSky(state.time);
    this.updateItems(state, target);
    this.updateFire(state, gust, seconds);
    this.updateFigures(session, look, seconds, dt, gust);
    this.placeCamera(session.viewOf(me), look, me.down, dt);
    this.updateWeather(state, gust, dt, seconds);
    const carrying = me.hands.kind === 'frond';
    this.panels.forEach((layers, i) => layers.forEach((panel, n) => (panel.visible = state.roof[i] > n)));
    this.caps.forEach((cap, i) => (cap.visible = carrying && state.roof[i] < rulesFor(state).roofLayers));
    this.pileLogs.forEach((log, i) => (log.visible = i < state.pile));
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  updateSky(time) {
    const i = Math.max(1, SKY.findIndex((k) => k.time > time));
    const b = SKY[time >= 300 ? SKY.length - 1 : i];
    const a = SKY[time >= 300 ? SKY.length - 2 : i - 1];
    const t = Math.min(1, (time - a.time) / (b.time - a.time));
    const mix = (key) => a[key] + (b[key] - a[key]) * t;
    this.scene.background.lerpColors(a.sky, b.sky, t);
    this.scene.fog.color.copy(this.scene.background);
    this.scene.fog.near = mix('sight') * 0.12;
    this.scene.fog.far = mix('sight');
    this.sun.color.lerpColors(a.sun, b.sun, t);
    this.sun.intensity = mix('strength');
    this.ambient.intensity = mix('ambient');

    // Sets over the sea on the left, rises again on the right.
    const day = time < S.dayLength + 8;
    const height = day ? 0.95 - (time / S.dayLength) * 1.0 : time > 284 ? (time - 290) / 60 : 0.9;
    const side = day ? -0.5 : 0.8;
    const direction = new THREE.Vector3(side, Math.max(0.06, height), 0.75).normalize();
    this.sun.position.copy(this.sun.target.position).addScaledVector(direction, 70);
    this.sunDisc.position.set(side, height * 1.1, 0.75).normalize().multiplyScalar(220);
    this.sunDisc.visible = day ? time < S.dayLength + 4 : time > 284;
  }

  updateItems(state, target) {
    const seen = new Set();
    for (const item of state.items) {
      seen.add(item.id);
      let mesh = this.items.get(item.id);
      if (!mesh) {
        const size = { log: [0.26, 0.26, 1.3], frond: [0.6, 0.08, 1.5], mussel: [0.5, 0.3, 0.45] }[item.kind];
        mesh = box(...size, this.materials[item.kind].clone());
        mesh.position.set(item.x, size[1] / 2 + 0.02, item.z);
        mesh.rotation.y = item.id * 2.4;
        this.items.set(item.id, mesh);
        this.scene.add(mesh);
      }
      const aimed = target && !target.refused && target.target === `item:${item.id}`;
      mesh.material.emissive.setHex(aimed ? 0x55441a : 0x000000);
    }
    for (const [id, mesh] of this.items) {
      if (seen.has(id)) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.items.delete(id);
    }
  }

  updateFire(state, gust, seconds) {
    const { lit, fuel } = state.fire;
    this.fireLogs.forEach((log, i) => (log.visible = i < Math.ceil(fuel)));
    this.flames.visible = this.glow.visible = lit;
    const flicker = 1 + Math.sin(seconds * 11) * 0.07 + Math.sin(seconds * 23.7) * 0.05;
    const size = lit ? 0.45 + Math.min(fuel, 4) * 0.2 : 0;
    this.flames.scale.set(size, size * flicker, size);
    this.flames.children.forEach((f, i) => (f.rotation.y = seconds * (1.5 + i)));
    const blown = gust?.stage === 'blowing' && !state.players.some((p) => isShielding(p, gust)) ? 0.9 : 0;
    // Tilt away from the wind: rotate about the horizontal axis across it.
    this.flames.rotation.set(gust ? -Math.sin(gust.angle) * blown : 0, 0, gust ? Math.cos(gust.angle) * blown : 0);
    this.fireLight.intensity = size * flicker * 60 * (blown ? 0.6 : 1);
    this.fireLight.position.set(0, 0.9 + size * 0.5, 0);
    this.glow.scale.setScalar(size * 5 * flicker);
    this.glow.material.opacity = state.phase === 'day' ? 0.25 : 0.7;
  }

  figureFor(player) {
    let f = this.figures.get(player.id);
    if (f) return f;
    const { skin, legs } = this.materials;
    const coat = player.id === 'p1' ? this.materials.coat : this.materials.friendCoat;
    const body = new THREE.Group();
    const part = (w, h, d, material, x, y) => {
      const p = box(w, h, d, material);
      p.position.set(x, y, 0);
      body.add(p);
      return p;
    };
    part(0.5, 0.65, 0.28, coat, 0, 1.12);
    part(0.3, 0.3, 0.3, skin, 0, 1.62);
    const limb = (material, x, y, h) => {
      const p = part(0.17, h, 0.19, material, x, y);
      p.geometry.translate(0, -h / 2, 0);
      return p;
    };
    const limbs = [limb(legs, -0.14, 0.8, 0.8), limb(legs, 0.14, 0.8, 0.8), limb(coat, -0.34, 1.42, 0.62), limb(coat, 0.34, 1.42, 0.62)];
    const held = Array.from({ length: S.carry.log }, () => box(1, 1, 1, this.materials.log));
    const load = new THREE.Group().add(...held);
    // A small lantern, so wood can be found at night.
    const lantern = new THREE.PointLight(0xffd9a0, 0, 11, 1.6);
    const root = new THREE.Group().add(body, load, lantern);
    this.scene.add(root);
    f = { root, body, limbs, held, load, lantern, stride: 0, spread: 0, x: player.x, z: player.z };
    this.figures.set(player.id, f);
    return f;
  }

  updateFigures(session, look, seconds, dt, gust) {
    for (const [id, f] of this.figures) {
      if (session.state.players.some((p) => p.id === id)) continue;
      this.scene.remove(f.root);
      this.figures.delete(id);
    }
    for (const player of session.state.players) {
      const f = this.figureFor(player);
      const mine = player.id === session.me;
      const at = session.viewOf(player);
      const yaw = mine ? (this.thirdPerson ? look.facing : look.yaw) : at.yaw;
      const speed = dt > 0 ? Math.hypot(at.x - f.x, at.z - f.z) / dt : 0;
      f.x = at.x;
      f.z = at.z;
      f.stride += speed * dt * 2.1;
      f.root.position.set(at.x, 0, at.z);
      f.root.rotation.y = yaw;
      f.body.visible = !mine || this.thirdPerson;
      f.body.rotation.x = player.down ? -Math.PI / 2 : player.use ? -0.35 : 0;
      f.body.position.y = player.down ? 0.2 : 0;
      const swing = Math.min(1, speed / 3) * Math.sin(f.stride) * 0.7;
      const { kind, count } = player.hands;
      const arms = kind || player.use ? 1.25 : 0;
      [swing, -swing, arms || -swing, arms || swing].forEach((r, i) => (f.limbs[i].rotation.x = r));
      // Shielding: arms spread wide against the wind.
      const spread = isShielding(player, gust) && !arms ? 1.25 : 0;
      f.spread += (spread - f.spread) * (1 - Math.exp(-dt * 10));
      f.limbs[2].rotation.z = -f.spread;
      f.limbs[3].rotation.z = f.spread;

      f.held.forEach((h, i) => {
        h.visible = i < count;
        if (!kind) return;
        h.material = this.materials[kind];
        h.scale.set(...{ log: [1.1, 0.18, 0.18], frond: [1.3, 0.06, 0.45], mussel: [0.35, 0.22, 0.3] }[kind]);
        h.position.set(0, i * 0.19 - (i === 2 ? 0.19 : 0), i === 2 ? -0.2 : 0);
      });
      const firstPerson = mine && !this.thirdPerson;
      f.load.position.set(0, firstPerson ? 1.02 : 1.1, firstPerson ? -0.75 : -0.5);
      f.lantern.position.set(0.3, 1.5, -0.4);
      f.lantern.intensity = session.state.time > S.dayLength - 12 && !player.down ? 7 : 0;
    }
  }

  placeCamera(at, { yaw, pitch }, down, dt) {
    const { camera } = this;
    this.sun.target.position.set(at.x, 0, at.z); // keep shadows centred on the player
    camera.rotation.set(pitch, yaw, down && !this.thirdPerson ? 0.5 : 0, 'YXZ');
    for (const post of this.posts) post.visible = true;
    if (!this.thirdPerson) {
      camera.position.set(at.x, down ? 0.4 : EYE, at.z);
      return;
    }
    const back = { x: Math.sin(yaw), z: Math.cos(yaw) };
    // Pull in if a tree or rock is between the camera and the player.
    let reach = 4.2 * Math.cos(pitch);
    for (const c of COLLIDERS) {
      if (c.radius < 0.3 || c === COLLIDERS[0] || c === COLLIDERS[1]) continue;
      const dx = c.x - at.x;
      const dz = c.z - at.z;
      const along = dx * back.x + dz * back.z;
      const aside = Math.abs(dx * back.z - dz * back.x);
      if (along > 0 && along < reach + c.radius && aside < c.radius + 0.2) reach = Math.min(reach, Math.max(0.8, along - c.radius - 0.2));
    }
    // Come in at once so nothing blocks the view, and ease back out so it does not jump.
    this.reach = reach < this.reach ? reach : this.reach + (reach - this.reach) * (1 - Math.exp(-dt * 4));
    reach = this.reach;
    const underRoof = Math.max(Math.abs(at.x), Math.abs(at.z)) < ROOF_HALF + 4;
    const height = Math.max(0.35, 2 - Math.sin(pitch) * 4.2);
    const side = 1; // over the shoulder, so the fire stays in view
    camera.position.set(
      at.x + back.x * reach + Math.cos(yaw) * side,
      underRoof ? Math.min(height, ROOF_Y - 0.35) : height,
      at.z + back.z * reach - Math.sin(yaw) * side,
    );
    // Hide any post standing between the camera and the player, or right in front of the camera.
    const toX = at.x - camera.position.x;
    const toZ = at.z - camera.position.z;
    const length = Math.hypot(toX, toZ);
    for (const post of this.posts) {
      const dx = post.position.x - camera.position.x;
      const dz = post.position.z - camera.position.z;
      const along = (dx * toX + dz * toZ) / length;
      const aside = Math.abs(dx * toZ - dz * toX) / length;
      const blocks = along > -0.3 && along < length - 0.2 && aside < 0.9;
      post.visible = !blocks && Math.hypot(dx, dz) > 1.6;
    }
  }

  updateWeather(state, gust, dt) {
    const storm = Math.min(1, Math.max(0, (state.time - S.dayLength + 6) / 12)) * Math.min(1, Math.max(0, (298 - state.time) / 10));
    const { amount, clock, centre, wind, roof } = this.rain;
    amount.value = storm * (gust?.stage === 'blowing' ? 1 : 0.7);
    this.rainMesh.visible = storm > 0;
    clock.value = (clock.value + dt) % 3600;
    centre.value.copy(this.camera.position);
    roof.value = roofPatched(state);
    const push = gust ? (gust.stage === 'blowing' ? 11 : 3 + gust.progress * 4) : 2.5;
    const angle = gust ? gust.angle : 0.6;
    const ease = 1 - Math.exp(-dt * 3);
    wind.value.x += (-Math.cos(angle) * push - wind.value.x) * ease;
    wind.value.y += (-Math.sin(angle) * push - wind.value.y) * ease;
    this.sun.target.updateMatrixWorld();

    this.marker.visible = this.streaks.visible = Boolean(gust);
    if (!gust) return;
    this.marker.rotation.y = -gust.angle;
    this.marker.material.color.setHex(state.players.some((p) => isShielding(p, gust)) ? 0x5fe08a : 0xffc53d);
    this.marker.material.opacity = 0.35 + 0.2 * Math.sin(state.time * 9);
    const count = gust.stage === 'blowing' ? 70 : Math.ceil(gust.progress * 35);
    this.streaks.count = Math.max(1, count);
    const speed = gust.stage === 'blowing' ? 26 : 13;
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const r = (n) => ((Math.sin(i * 127.1 + n * 311.7) * 43758.5) % 1 + 1) % 1;
      const along = 13 - ((state.time * speed + r(1) * 26) % 26);
      const across = (r(2) - 0.5) * 14;
      const cos = Math.cos(gust.angle);
      const sin = Math.sin(gust.angle);
      m.makeRotationY(-gust.angle).setPosition(FIRE.x + cos * along - sin * across, 0.3 + r(3) * 2.6, FIRE.z + sin * along + cos * across);
      this.streaks.setMatrixAt(i, m);
    }
    this.streaks.instanceMatrix.needsUpdate = true;
  }

  /** Where a spot in the cove is on screen, kept inside the edges. */
  screenPoint(x, y, z) {
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(x, y, z);
    const behind = v.clone().applyMatrix4(this.camera.matrixWorldInverse).z > 0;
    v.project(this.camera);
    if (behind) return { x: innerWidth / 2, y: innerHeight * 0.7 };
    const keep = (n, max, margin) => Math.max(margin, Math.min(max - margin, n));
    return { x: keep(((v.x + 1) / 2) * innerWidth, innerWidth - 150, 140), y: keep(((1 - v.y) / 2) * innerHeight, innerHeight, 150) };
  }

  /** Where a player's label goes on screen. `arrow` says which way to turn if they are out of view. */
  labelPlace(session, player) {
    const at = session.viewOf(player);
    const v = new THREE.Vector3(at.x, player.down ? 0.9 : 2.1, at.z);
    this.camera.updateMatrixWorld();
    const seen = v.clone().applyMatrix4(this.camera.matrixWorldInverse);
    v.project(this.camera);
    if (seen.z < 0 && Math.abs(v.x) < 0.95) {
      return { x: ((v.x + 1) / 2) * innerWidth, y: Math.max(130, Math.min(innerHeight - 130, ((1 - v.y) / 2) * innerHeight)), arrow: 0 };
    }
    const arrow = seen.x < 0 ? -1 : 1;
    return { x: arrow < 0 ? 20 : innerWidth - 20, y: innerHeight * 0.45, arrow };
  }

  /** Forget the last run's items and people. */
  reset() {
    for (const mesh of this.items.values()) this.scene.remove(mesh);
    for (const f of this.figures.values()) this.scene.remove(f.root);
    this.items.clear();
    this.figures.clear();
  }
}

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, 'rgba(255,255,255,.8)');
  fade.addColorStop(0.3, 'rgba(255,255,255,.22)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
