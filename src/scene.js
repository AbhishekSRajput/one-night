// Draws the game state. It never changes it.
import * as THREE from 'three/webgpu';
import {
  float, hash, instanceIndex, mod, pass, positionLocal, positionWorld, screenUV, select, smoothstep, texture, uniform, uv, vec2, vec3, vec4, mix, dot, pow, max,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { currentGust, isSheltering, roofPatched, rulesFor } from './rules/game.js';
import { SETTINGS as S } from './rules/settings.js';
import { COLLIDERS, FIRE, PILE, POSTS, ROOF_HALF, SEATS } from './rules/world.js';
import { heightAt, noise } from './nature/terrain.js';
import { Flames } from './look/flames.js';
import { Ground, heightPicture } from './look/ground.js';
import { Person } from './look/people.js';
import { Plants } from './look/plants.js';
import { Sea } from './look/sea.js';
import { Quality, sharpest } from './look/quality.js';
import { relief } from './look/relief.js';
import { Sky } from './look/sky.js';
import { Stones } from './look/stones.js';
import { Crowd } from './look/crowd.js';
import { FarTrees } from './look/far-trees.js';
import { Scans } from './look/scans.js';
import { CLIFFS, FERNS, GRASS, SHRUBS, STONES, TIMBER, TREE_LEVELS, WOODS } from './nature/scenery.js';
import { SHAPES } from './nature/shapes.js';

const CAMP = heightAt(FIRE.x, FIRE.z);
const ROOF_Y = 3.1; // above the camp's ground
const EYE = 1.62;
const mat = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const box = (w, h, d, material) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

const smoothstepNumber = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A length of driftwood lying along x: worn, bent, tapered and split at the ends. */
function driftwood(long, thick, seed) {
  const g = new THREE.CylinderGeometry(thick * 0.8, thick, long, 40, 40).rotateZ(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const round = Math.atan2(z, y);
    const end = Math.abs(x) / (long / 2);
    const grain = noise(Math.cos(round) * 3.2 + seed * 7, Math.sin(round) * 3.2 + x * 0.35);
    const knots = noise(x * 2.1 + seed * 3, round * 1.4) ** 3;
    const worn = 1 + 0.11 * grain + 0.16 * knots - 0.3 * Math.max(0, end - 0.9) * 10 * (0.6 + 0.4 * grain);
    p.setXYZ(i, x + (end > 0.98 ? 0.06 * noise(y * 9 + seed, z * 9) : 0), y * worn + 0.05 * thick * 4 * Math.sin(x * 1.3 + seed), z * worn + 0.2 * thick * Math.sin(x * 0.9 + seed * 2));
  }
  g.computeVertexNormals();
  return g;
}

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: true,
      forceWebGL: new URLSearchParams(location.search).has('webgl'), // to test the fallback
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 5000);
    this.scene = new THREE.Scene();
    this.rest = 0; // 0 up and about, 1 settled down to look at the view
    this.thirdPerson = true;
    this.reach = 4.2; // how far the camera is behind the player right now
    this.items = new Map();
    this.figures = new Map();
    this.buildCove();
    this.buildCamp();
    this.buildWeather();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  async init() {
    await this.renderer.init();
    // Cold drains the colour from things, very gently.
    this.chill = uniform(0);
    this.scenePass = pass(this.scene, this.camera);
    const seen = this.scenePass.getTextureNode('output');
    this.bloom = bloom(seen, 0.16, 0.55, 1);
    const corner = screenUV.sub(0.5).length();
    const lit = seen.rgb.add(this.bloom.rgb).mul(mix(1, 0.82, smoothstep(0.42, 0.85, corner)));
    // A touch more colour and contrast, like a good print.
    const grey = dot(lit, vec3(0.2126, 0.7152, 0.0722));
    const mid = this.sky.u.exposure.reciprocal().mul(0.18);
    const picture = vec4(mid.mul(pow(max(mix(vec3(grey), lit, float(1.22).sub(this.chill.mul(0.62))), 0).div(mid), vec3(1.12))), 1);
    this.pipeline = new THREE.RenderPipeline(this.renderer, picture);
    return this.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  }

  resize() {
    this.quality ??= new Quality(1);
    this.quality.reset(sharpest(innerWidth, innerHeight, devicePixelRatio));
    this.renderer.setPixelRatio(this.quality.ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ static world

  buildCove() {
    const { scene } = this;
    this.sky = new Sky(scene);
    const heights = (this.heights = heightPicture());
    this.scans = new Scans();
    this.crowds = [];
    this.ground = new Ground(scene, this.sky, heights);
    this.sea = new Sea(scene, this.sky, heights, this.ground);
    this.stones = new Stones(scene, this.ground, this.sky.noise);
    this.plants = new Plants(scene, this.ground);

    // Weathered wood, with grain running along it.
    const grain = texture(this.ground.noise, vec2(uv().y.mul(0.4), uv().x.mul(2.6)));
    const wood = (dark, light) => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 });
      m.colorNode = mix(vec3(...dark), vec3(...light), smoothstep(0.25, 0.75, grain.a.mul(0.7).add(grain.g.mul(0.3))));
      m.normalNode = relief(grain.a.mul(0.012));
      return m;
    };
    this.materials = {
      log: wood([0.09, 0.06, 0.04], [0.36, 0.27, 0.18]),
      wood: wood([0.1, 0.075, 0.055], [0.34, 0.27, 0.2]),
      silver: wood([0.17, 0.15, 0.13], [0.5, 0.46, 0.4]), // driftwood bleached by the sun
      thatch: new THREE.MeshStandardNodeMaterial({ roughness: 1 }),
      mussel: new THREE.MeshStandardNodeMaterial({ color: 0x1c2233, roughness: 0.35 }),
      stone: this.stones.material,
    };
    this.fallen = this.plants.fallen;
    const lay = texture(this.ground.noise, positionWorld.xz.mul(vec2(0.9, 0.35)));
    this.materials.thatch.colorNode = mix(vec3(0.018, 0.024, 0.01), vec3(0.13, 0.13, 0.055), smoothstep(0.3, 0.7, lay.a.mul(0.55).add(lay.g.mul(0.45))));
    this.materials.thatch.normalNode = relief(lay.a.mul(0.05).add(lay.g.mul(0.004)));

    this.seats = SEATS.map((seat, n) => {
      const log = new THREE.Mesh(driftwood(2.6, 0.25, n + 1), this.materials.silver);
      log.position.set(seat.x, heightAt(seat.x, seat.z) + 0.17, seat.z);
      log.rotation.y = seat.yaw;
      log.castShadow = log.receiveShadow = true;
      scene.add(log);
      return log;
    });
  }

  /**
   * Replaces what was drawn by code with scanned stone, wood, leaves and ground.
   * The game can be played before this finishes, and still works if it never does.
   */
  async dress() {
    const { scans, scene, sky } = this;
    const marks = [['start', performance.now()]];
    const mark = (name) => marks.push([name, performance.now()]);
    const light = { key: sky.u.key, keyColour: sky.u.keyColour };
    const stoneNames = ['moss-stone-1', 'moss-stone-2', 'boulder', 'shore-rock', 'land-rock'];
    const names = [...stoneNames, 'cliff-1', 'cliff-2', 'trunk-1', 'trunk-2', 'branches', 'debris', 'fir-wood', 'fir-twigs', 'shore-tree-1', 'shore-tree-2', 'shore-tree-3', 'shore-tree-leaves', 'shore-tree-twigs', 'grass-green', 'grass-dry', 'fern', 'shrub', 'ground-sand', 'ground-forest', 'ground-leaves', 'ground-rock', 'ground-bark'];
    const [surfaces] = await Promise.all([
      Promise.all(names.map((n) => scans.surface(n))).then((all) => Object.fromEntries(all.map((s, i) => [names[i], s]))),
      ...['stones', 'cliffs', 'timber', 'trees', 'plants'].map((g) => scans.group(g)),
    ]);
    mark('loaded');
    const s = surfaces;
    const solid = {
      rock_moss_set_01: scans.solid(s['moss-stone-1'], { grey: 0.55, tint: [1.5, 1.5, 1.48] }),
      rock_moss_set_02: scans.solid(s['moss-stone-2'], { grey: 0.3, tint: [1.45, 1.45, 1.42] }),
      boulder_01: scans.solid(s.boulder, { grey: 0.85, tint: [1.5, 1.5, 1.48] }),
      coastal_cliff_02: scans.solid(s['cliff-1'], { grey: 0.25, tint: [1.45, 1.45, 1.42], relief: 0.6 }),
      coastal_cliff_04: scans.solid(s['cliff-2'], { grey: 0.55, tint: [1.45, 1.45, 1.42], relief: 0.6 }),
      dead_tree_trunk: scans.solid(s['trunk-1'], { grey: 0.45, tint: [2.1, 2.02, 1.9], damp: false }),
      dead_tree_trunk_02: scans.solid(s['trunk-2'], { grey: 0.25, tint: [1.2, 1.18, 1.12], damp: false }),
      dry_branches_medium_01: scans.solid(s.branches, { damp: false }),
      bark_debris_01: scans.solid(s.debris, { damp: false }),
      fir_sapling_medium_branches: scans.solid(s['fir-wood'], { damp: false }),
      island_tree_01: scans.solid(s['shore-tree-1'], { damp: false }),
      island_tree_02: scans.solid(s['shore-tree-2'], { damp: false }),
      island_tree_03: scans.solid(s['shore-tree-3'], { damp: false }),
    };
    for (const n of [1, 2, 3]) solid[`island_tree_0${n}_branches`] = scans.solid(s['shore-tree-twigs'], { damp: false });
    const FIR = [0.92, 0.98, 0.86];
    const OAK = [0.72, 0.78, 0.6];
    const leaf = (surface, options) => scans.leaf(surface, { ...light, ...options });
    const leaves = new Map();
    const leafFor = (shape, name) => {
      const tall = SHAPES[shape].size[1];
      const key = `${name}:${tall.toFixed(1)}`;
      if (!leaves.has(key)) {
        const [surface, options] = /^fir/.test(name) ? [s['fir-twigs'], { tint: FIR, sway: 1 }]
          : /leaves/.test(name) ? [s['shore-tree-leaves'], { tint: OAK, sway: 0.8 }]
          : name === 'fern_02' ? [s.fern, { tint: [0.62, 0.72, 0.5], sway: 0.16, round: 0.35 }]
          : name === 'shrub_02' ? [s.shrub, { tint: [0.8, 0.82, 0.68], sway: 0.3, round: 0.4 }]
          : name === 'grass_medium_02' ? [s['grass-dry'], { tint: [1.3, 1.2, 0.9], sway: 0.22, round: 0.85 }]
          : [s['grass-green'], { tint: [1.05, 1.08, 0.72], sway: 0.2, round: 0.85 }];
        leaves.set(key, leaf(surface, { tall, ...options }));
      }
      return leaves.get(key);
    };
    // Parts of trees that are wood move with the leaves they carry.
    const swayingWood = new Map();
    const looks = (shape, level) => scans.parts(shape, level).map(({ geometry, name }) => {
      if (/twigs|leaves|^fern|^shrub|^grass/.test(name)) return { geometry, material: leafFor(shape, name) };
      if (!/^(fir|shore_tree)/.test(shape)) return { geometry, material: solid[name] };
      const key = `${name}:${shape}`;
      if (!swayingWood.has(key)) {
        const m = solid[name].clone();
        Object.assign(m, { colorNode: solid[name].colorNode, normalNode: solid[name].normalNode, roughnessNode: solid[name].roughnessNode });
        m.positionNode = scans.swaying(uniform(SHAPES[shape].size[1]), uniform(/^fir/.test(shape) ? 1 : 0.8));
        swayingWood.set(key, m);
      }
      return { geometry, material: swayingWood.get(key) };
    });

    const fresh = new THREE.Group();
    const none = () => [];
    const stones = new Crowd(fresh, STONES, [26, 400], looks, { shadows: 2 });
    const timber = new Crowd(fresh, TIMBER, [16, 70], looks, { shadows: 2 });
    const woods = new Crowd(fresh, WOODS, TREE_LEVELS, (shape, level) => (level < 2 ? looks(shape, level) : none()), { shadows: 2 });
    const grass = new Crowd(fresh, GRASS, [6, 27], looks, { shadows: 0 });
    const ferns = new Crowd(fresh, FERNS, [12, 40], looks, { shadows: 1 });
    const shrubs = new Crowd(fresh, SHRUBS, [14, 60], looks, { shadows: 1 });
    for (const c of CLIFFS) {
      for (const { geometry, name } of scans.parts(c.shape, 0)) {
        const mesh = new THREE.Mesh(geometry, solid[name]);
        mesh.scale.setScalar(c.scale);
        mesh.rotation.y = c.turn;
        mesh.position.set(c.x, Math.min(...c.footprint.map((f) => heightAt(f.x, f.z))) - c.sink, c.z);
        mesh.castShadow = mesh.receiveShadow = true;
        fresh.add(mesh);
      }
    }
    mark('placed');
    const kinds = new Map([...new Set(WOODS.map((w) => w.shape))].map((shape) => {
      const size = { across: Math.hypot(SHAPES[shape].size[0], SHAPES[shape].size[2]) / 2 * 1.02, tall: SHAPES[shape].size[1] * 1.01 };
      const picture = { fir_sapling_medium_twigs: 'fir-twigs', fir_sapling_medium_branches: 'fir-wood' };
      const parts = scans.parts(shape, 1).map(({ geometry, name }) => ({
        geometry,
        leafy: /twigs|leaves/.test(name),
        colour: s[picture[name] ?? (/leaves/.test(name) ? 'shore-tree-leaves' : /branches/.test(name) ? 'shore-tree-twigs' : `shore-tree-${shape.at(-1)}`)].colour,
      }));
      return [shape, { parts, size, tint: shape.startsWith('fir') ? FIR : OAK }];
    }));
    const far = new FarTrees(fresh, this.renderer, woods.members, kinds, scans);
    woods.onSorted = () => far.update(2);
    mark('distant trees');

    // The camp: driftwood seats, firewood and branches.
    const log = scans.parts('trunk', 0)[0].geometry;
    this.seats.forEach((seat, n) => {
      seat.geometry = log;
      seat.material = solid.dead_tree_trunk;
      seat.scale.set(0.92, 1.62, 1.62);
      seat.position.y = heightAt(seat.position.x, seat.position.z) - 0.02;
      seat.rotation.y += n % 2 ? Math.PI : 0;
    });
    const stick = scans.parts('trunk', 1)[0].geometry;
    this.scanned = {
      log: { geometry: stick, material: solid.dead_tree_trunk, scale: [0.44, 0.75, 0.75] },
      frond: ['branch_a', 'branch_b', 'branch_c'].map((n) => ({ geometry: scans.parts(n, 0)[0].geometry, material: solid.dry_branches_medium_01 })),
    };
    this.ground.dress({ sand: s['ground-sand'], forest: s['ground-forest'], leaves: s['ground-leaves'], rock: s['ground-rock'] }, scans, sky, this.heights);
    const bark = scans.solid(s['ground-bark'], { damp: false, grey: 0.35, tint: [1.9, 1.8, 1.65] });
    this.dressCamp(bark);

    this.crowds = [stones, timber, woods, grass, ferns, shrubs];
    for (const c of this.crowds) c.update(this.camera.position);
    scene.add(fresh);
    // Get everything ready before it is first drawn, so the game never freezes to prepare it.
    this.busy = true;
    await this.scenePass.compileAsync(this.renderer).catch(() => {});
    this.busy = false;
    mark('prepared');
    this.took = marks.slice(1).map(([name, t], i) => `${name} ${Math.round(t - marks[i][1])}`);
    this.stones.hide();
    this.plants.hide();
    for (const mesh of this.items.values()) scene.remove(mesh); // made again from scans next frame
    this.items.clear();
    this.dressed = true;
  }

  /** Bark on everything the shelter and woodpile are built from. */
  dressCamp(bark) {
    for (const mesh of [...this.posts, ...this.beams, ...this.pileLogs, ...this.fireLogs]) mesh.material = bark;
  }

  buildCamp() {
    const { materials } = this;
    const scene = new THREE.Group();
    scene.position.y = CAMP;
    this.scene.add(scene);
    const round = (r, h, material) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, h, 10), material);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    this.beams = [];
    this.posts = POSTS.map((p) => {
      const post = round(0.1, ROOF_Y, materials.wood);
      post.position.set(p.x, ROOF_Y / 2, p.z);
      scene.add(post);
      return post;
    });
    for (const s of [-1, 0, 1]) {
      const a = round(0.07, ROOF_HALF * 2 + 0.5, materials.wood);
      a.rotation.z = Math.PI / 2;
      a.position.set(0, ROOF_Y, s * ROOF_HALF);
      const b = round(0.07, ROOF_HALF * 2 + 0.5, materials.wood);
      b.rotation.x = Math.PI / 2;
      b.position.set(s * ROOF_HALF, ROOF_Y + 0.1, 0);
      this.beams.push(a, b);
      scene.add(a, b);
    }
    this.panels = POSTS.map((p) => {
      const panel = box(ROOF_HALF, 0.14, ROOF_HALF, materials.thatch);
      panel.position.set(p.x / 2, ROOF_Y + 0.13, p.z / 2);
      // In co-op each corner takes a second layer.
      const second = box(ROOF_HALF, 0.14, ROOF_HALF, materials.thatch);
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
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 1), materials.stone);
      stone.castShadow = stone.receiveShadow = true;
      stone.scale.y = 0.75;
      const a = (i / 9) * Math.PI * 2;
      stone.position.set(Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62);
      stone.rotation.y = a;
      scene.add(stone);
    }
    this.fireLogs = Array.from({ length: S.fire.maxFuel }, (_, i) => {
      const log = round(0.085, 0.95, materials.log);
      log.geometry.rotateX(Math.PI / 2);
      log.position.y = 0.12 + (i >> 1) * 0.15;
      log.position.x = i < 2 ? (i ? 0.18 : -0.18) : 0;
      log.rotation.y = i < 2 ? 0 : Math.PI / 2 + (i - 2.5) * 0.7;
      scene.add(log);
      return log;
    });
    this.flames = new Flames(this.ground);
    this.fireLight = new THREE.PointLight(0xffffff, 0, 34, 1.8);
    this.fireLight.color.setRGB(1, 0.43, 0.13);
    // Seen through the fog, so a lit fire always leads you home.
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff8a3c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.glow.position.y = 1.2;
    scene.add(this.flames.group, this.fireLight, this.glow);

    this.pileLogs = Array.from({ length: 24 }, (_, i) => {
      const log = round(0.105, 1.2, materials.log);
      log.geometry.rotateX(Math.PI / 2);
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
    const underRoof = x.abs().lessThan(ROOF_HALF).and(z.abs().lessThan(ROOF_HALF)).and(y.lessThan(CAMP + ROOF_Y));
    const stopped = underRoof.and(random(5).lessThan(roof));
    const tooClose = x.sub(centre.x).abs().lessThan(1.6).and(z.sub(centre.z).abs().lessThan(1.6));
    const falling = random(6).lessThan(amount).and(stopped.not()).and(tooClose.not());
    const lean = vec3(wind.x, 0, wind.y).mul(positionLocal.y.negate()).div(speed);
    const material = new THREE.MeshBasicNodeMaterial({ color: 0xa9c4dc, transparent: true, opacity: 0.38, depthWrite: false });
    material.positionNode = positionLocal.add(lean).mul(select(falling, 1, 0)).add(vec3(x, y, z));
    this.rainMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.5, 0.006), material, 7000);
    this.rainMesh.frustumCulled = false;
    this.scene.add(this.rainMesh);

  }

  // -------------------------------------------------------------- every frame

  update(session, look, target, seconds, dt) {
    const { state } = session;
    const me = session.player;
    const gust = currentGust(state);
    const light = this.sky.update(this.renderer, state.time, this.standing ?? this.scene.position, this.camera);
    this.sea.update(state.time);
    this.plants.update(state.time, light.wind);
    this.scans.clock.value = state.time;
    this.scans.wind.value = light.wind;
    this.scans.wetness.value += (Math.min(1, light.rain * 1.4) - this.scans.wetness.value) * (1 - Math.exp(-dt * (light.rain > 0.05 ? 0.05 : 0.012)));
    this.scans.seaLevel.value = this.sea.level.value;
    this.ground.seaLevel.value = this.sea.level.value;
    this.updateItems(state, target);
    this.updateFire(state, gust, seconds);
    this.updateFigures(session, look, seconds, dt, gust);
    this.placeCamera(this.standing, look, me, dt, seconds);
    if (this.fixed) this.useViewpoint(this.fixed);
    this.sky.dome.position.copy(this.camera.position);
    for (const c of this.crowds) c.update(this.camera.position);
    this.updateWeather(state, gust, dt, light);
    if (this.chill) this.chill.value += (Math.min(1, Math.max(0, (38 - me.warmth) / 38)) - this.chill.value) * (1 - Math.exp(-dt * 0.8));
    const carrying = me.hands.kind === 'frond';
    this.panels.forEach((layers, i) => layers.forEach((panel, n) => (panel.visible = state.roof[i] > n)));
    this.caps.forEach((cap, i) => {
      cap.visible = carrying && state.roof[i] < rulesFor(state).roofLayers;
      cap.material.color.setRGB(1, 0.6, 0.25).multiplyScalar(0.3 / light.exposure);
    });
    this.pileLogs.forEach((log, i) => (log.visible = i < state.pile));
  }

  /** A fixed camera, for comparing pictures between stages. */
  useViewpoint({ x, y, z, yaw, pitch, fov = 50 }) {
    this.camera.position.set(x, heightAt(x, z) + y, z);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Draws fewer pixels if this computer cannot keep up. */
  keepSmooth(dt) {
    const ratio = this.quality.frame(dt);
    if (ratio) this.renderer.setPixelRatio(ratio);
  }

  render() {
    // Shadows move slowly, so they are drawn every second frame.
    this.count = (this.count ?? 0) + 1;
    this.sky.sunLight.shadow.autoUpdate = false;
    this.sky.sunLight.shadow.needsUpdate = this.sky.turnCount % 2 === 1 || this.count < 4; // on the frames without clouds
    this.bloom.threshold.value = 1.15 / this.renderer.toneMappingExposure;
    this.pipeline.render();
  }

  updateItems(state, target) {
    const seen = new Set();
    for (const item of state.items) {
      seen.add(item.id);
      let mesh = this.items.get(item.id);
      if (!mesh) {
        mesh = this.itemShape(item.kind);
        mesh.position.set(item.x, heightAt(item.x, item.z) + 0.02, item.z);
        mesh.rotation.y = item.id * 2.4;
        this.items.set(item.id, mesh);
        this.scene.add(mesh);
      }
      const aimed = target && !target.refused && target.target === `item:${item.id}`;
      mesh.scale.setScalar(aimed ? 1.06 : 1);
    }
    for (const [id, mesh] of this.items) {
      if (seen.has(id)) continue;
      this.scene.remove(mesh);
      this.items.delete(id);
    }
  }

  itemShape(kind) {
    if (this.scanned && kind !== 'mussel') {
      const group = new THREE.Group();
      const add = ({ geometry, material, scale = [1, 1, 1] }, x, z, turn) => {
        const m = new THREE.Mesh(geometry, material);
        m.scale.set(...scale);
        m.position.set(x, 0.01, z);
        m.rotation.y = turn;
        m.castShadow = m.receiveShadow = true;
        group.add(m);
      };
      if (kind === 'log') add(this.scanned.log, 0, 0, 0);
      else for (let i = 0; i < 6; i++) add(this.scanned.frond[i % 3], Math.cos(i * 2.2) * 0.1, Math.sin(i * 2.2) * 0.1, i * 0.35 - 0.8);
      return group;
    }
    this.shapes ??= {
      log: driftwood(1.35, 0.11, 3).translate(0, 0.07, 0),
      mussel: new THREE.SphereGeometry(0.075, 10, 8).scale(1, 0.55, 0.6),
      frond: new THREE.PlaneGeometry(0.75, 1.5, 1, 3).rotateX(-Math.PI / 2).translate(0, 0.09, 0),
    };
    const group = new THREE.Group();
    const add = (x, y, z, turn = 0) => {
      const m = new THREE.Mesh(this.shapes[kind], kind === 'log' ? this.materials.silver : kind === 'frond' ? this.fallen : this.materials.mussel);
      m.position.set(x, y, z);
      m.rotation.y = turn;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    };
    if (kind === 'mussel') for (let i = 0; i < 14; i++) add(Math.cos(i * 2.4) * 0.05 * Math.sqrt(i) * 1.3, 0.04 + (i % 3) * 0.035, Math.sin(i * 2.4) * 0.05 * Math.sqrt(i) * 1.3, i * 1.9);
    else if (kind === 'frond') for (let i = 0; i < 3; i++) add(i * 0.12 - 0.12, i * 0.035, i * 0.1 - 0.1, i * 0.5 - 0.5);
    else add(0, 0, 0);
    return group;
  }

  updateFire(state, gust, seconds) {
    const { lit, fuel } = state.fire;
    this.fireLogs.forEach((log, i) => (log.visible = i < Math.ceil(fuel)));
    this.glow.visible = lit;
    const flicker = 1 + Math.sin(seconds * 9.1) * 0.05 + Math.sin(seconds * 14.7 + 1) * 0.04 + Math.sin(seconds * 3.3) * 0.05;
    // The fire swells and sinks gently towards what the wood allows.
    this.fireSize = (this.fireSize ?? 0) + ((lit ? 0.5 + Math.min(fuel, 4) * 0.17 : 0) - (this.fireSize ?? 0)) * 0.03;
    const size = this.fireSize;
    const { exposure, night, wind } = this.sky.light;
    const calm = 0.08 + wind * 0.2;
    const blown = gust && !state.players.some((p) => isSheltering(p, gust)) ? calm + gust.strength * 0.4 : calm;
    const angle = gust ? gust.angle : 1.2 + Math.sin(seconds * 0.2) * 0.4;
    // Flames look much the same by day and night, while eyes adjust around them.
    this.flames.update(seconds, size, 0.5 + 1.1 / exposure, -Math.cos(angle) * blown, -Math.sin(angle) * blown);
    this.fireLight.intensity = size * flicker * 11;
    this.fireLight.position.set(Math.sin(seconds * 5) * 0.04, 0.75 + size * 0.4, Math.cos(seconds * 6.1) * 0.04);
    this.glow.scale.setScalar(size * 5.5 * flicker);
    this.glow.material.color.setRGB(1, 0.36, 0.1).multiplyScalar(0.3 / exposure);
    this.glow.material.opacity = 0.05 + 0.32 * night;
  }

  updateFigures(session, look, seconds, dt, gust) {
    for (const [id, f] of this.figures) {
      if (session.state.players.some((p) => p.id === id)) continue;
      this.scene.remove(f.root);
      this.figures.delete(id);
    }
    const night = smoothstepNumber(1.2, 3, this.sky.light.exposure);
    for (const player of session.state.players) {
      let f = this.figures.get(player.id);
      if (!f) {
        f = new Person(player.id, { log: this.materials.log, frond: this.materials.thatch, mussel: this.materials.mussel });
        this.figures.set(player.id, f);
        this.scene.add(f.root);
      }
      const mine = player.id === session.me;
      const at = session.viewOf(player);
      const yaw = mine ? (this.thirdPerson ? look.facing : look.yaw) : at.yaw;
      f.pose({
        player, dt, night,
        at: { x: at.x, y: heightAt(at.x, at.z), z: at.z, yaw },
        chill: Math.max(this.sky.light.night, 0.6 * this.sky.light.mist),
        air: this.sky.light.sky.map((c, i) => c * 0.8 + this.sky.light.key.colour[i] * 0.25 + 0.09 / this.sky.light.exposure),
        visible: !mine || this.thirdPerson,
        firstPerson: mine && !this.thirdPerson,
      });
      if (mine) this.standing = f.place;
    }
  }

  placeCamera(at, { yaw, pitch }, me, dt, seconds) {
    const { camera } = this;
    // Sitting down settles the camera: further back, a longer lens, and a slow breath of movement.
    this.rest += ((me.sitting ? 1 : 0) - this.rest) * (1 - Math.exp(-dt * 0.9));
    const { rest } = this;
    const breath = rest * 0.012;
    camera.rotation.set(pitch + Math.sin(seconds * 0.31) * breath * 0.6, yaw + Math.sin(seconds * 0.23) * breath, 0, 'YXZ');
    const fov = 62 - 14 * rest;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    for (const post of this.posts) post.visible = true;
    if (!this.thirdPerson) {
      camera.position.set(at.x, at.y + EYE - 0.55 * rest, at.z);
      return;
    }
    const back = { x: Math.sin(yaw), z: Math.cos(yaw) };
    // Pull in if a tree or rock is between the camera and the player.
    const long = 4.2 + 1.5 * rest;
    let reach = long * Math.cos(pitch);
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
    const height = at.y + 2 - 0.35 * rest - Math.sin(pitch) * long;
    const side = 1 + 0.25 * rest; // over the shoulder, so the view stays open
    camera.position.set(
      at.x + back.x * reach + Math.cos(yaw) * side,
      underRoof ? Math.min(height, CAMP + ROOF_Y - 0.35) : height,
      at.z + back.z * reach - Math.sin(yaw) * side,
    );
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 0.35);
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

  updateWeather(state, gust, dt, light) {
    const { amount, clock, centre, wind, roof } = this.rain;
    amount.value = light.rain * (0.8 + 0.2 * (gust?.strength ?? 0));
    this.rainMesh.visible = light.rain > 0.01;
    this.rainMesh.material.color.setRGB(...light.sky).multiplyScalar(0.55);
    clock.value = (clock.value + dt) % 3600;
    centre.value.copy(this.camera.position);
    roof.value = roofPatched(state);
    const push = 1.5 + light.wind * 3 + (gust?.strength ?? 0) * 4;
    const angle = gust ? gust.angle : 1.2;
    const ease = 1 - Math.exp(-dt * 1.5);
    wind.value.x += (-Math.cos(angle) * push - wind.value.x) * ease;
    wind.value.y += (-Math.sin(angle) * push - wind.value.y) * ease;

  }

  /** Where a spot is on screen, `y` metres above the ground, kept inside the edges. */
  screenPoint(x, y, z) {
    this.camera.updateMatrixWorld();
    const v = new THREE.Vector3(x, heightAt(x, z) + y, z);
    const behind = v.clone().applyMatrix4(this.camera.matrixWorldInverse).z > 0;
    v.project(this.camera);
    if (behind) return { x: innerWidth / 2, y: innerHeight * 0.7 };
    const keep = (n, max, margin) => Math.max(margin, Math.min(max - margin, n));
    return { x: keep(((v.x + 1) / 2) * innerWidth, innerWidth - 150, 140), y: keep(((1 - v.y) / 2) * innerHeight, innerHeight, 150) };
  }

  /** Where a player's label goes on screen. `arrow` says which way to turn if they are out of view. */
  labelPlace(session, player) {
    const at = session.viewOf(player);
    const v = new THREE.Vector3(at.x, heightAt(at.x, at.z) + (player.sitting ? 1.5 : 2.1), at.z);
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
    this.standing = null;
    this.rest = 0;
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
