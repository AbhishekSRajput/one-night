// The sky, its clouds, and the light it gives everything else.
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, If, acos, asin, atan, cameraPosition, clamp, dot, exp, float, floor, fract, length, max, mix, normalize,
  output, positionWorld, pow, screenCoordinate, sin, smoothstep, sqrt, texture, texture3D, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { skyRadiance, sunColour } from '../nature/atmosphere.js';
import { lightAt } from '../nature/daylight.js';
import { cloudNoise } from './textures.js';

const WIDE = 96; // directions round from the sun
const HIGH = 64; // directions up from the horizon
const ROWS_PER_FRAME = 2;
const CLOUD_MAP = 896;
const PI = Math.PI;
const HAZE = 64; // directions round the horizon

export class Sky {
  constructor(scene) {
    this.u = {
      sun: uniform(new THREE.Vector3(0, 1, 0)), sunFlat: uniform(new THREE.Vector2(0, 1)), sunColour: uniform(new THREE.Color()),
      moon: uniform(new THREE.Vector3(0, 1, 0)), key: uniform(new THREE.Vector3(0, 1, 0)), keyColour: uniform(new THREE.Color()),
      dome: uniform(new THREE.Color()), overcast: uniform(0), night: uniform(0), stars: uniform(0),
      cloud: uniform(0.4), mist: uniform(0), drift: uniform(new THREE.Vector2()), clock: uniform(0), exposure: uniform(1), turn: uniform(0), keep: uniform(0),
    };
    this.light = null;
    this.row = 0;
    this.pixels = new Uint16Array(WIDE * HIGH * 4).fill(THREE.DataUtils.toHalfFloat(1));
    this.table = new THREE.DataTexture(this.pixels, WIDE, HIGH, THREE.RGBAFormat, THREE.HalfFloatType);
    this.table.minFilter = this.table.magFilter = THREE.LinearFilter;
    this.hazePixels = new Uint16Array(HAZE * 4).fill(THREE.DataUtils.toHalfFloat(1));
    this.haze = new THREE.DataTexture(this.hazePixels, HAZE, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    this.haze.minFilter = this.haze.magFilter = THREE.LinearFilter;
    this.haze.wrapS = THREE.RepeatWrapping;
    this.defineColours();
    this.buildClouds();
    this.buildDome(scene);
    this.buildLights(scene);
    // Distance fades into the colour of the sky behind it, like real air.
    scene.fogNode = Fn(() => {
      const away = positionWorld.sub(cameraPosition);
      const far = length(away);
      const thick = float(0.0009).add(this.u.mist.mul(0.0115));
      const fade = float(1).sub(exp(far.negate().mul(thick)));
      // The haze all round the horizon is worked out once a frame and read from there.
      const round = atan(away.x, away.z).div(PI * 2).add(0.5);
      return vec4(mix(output.rgb, texture(this.haze, vec2(round, 0.5)).level(0).rgb, fade), output.a);
    })();
  }

  defineColours() {
    const { u, table } = this;
    /** Clear or grey sky in a direction, without clouds, sun or stars. */
    this.colourAt = Fn(([direction]) => {
      const flat = max(length(direction.xz), 1e-4);
      const round = acos(clamp(dot(direction.xz.div(flat), u.sunFlat), -1, 1)).div(PI);
      const up = asin(clamp(direction.y, 0, 1)).div(PI / 2);
      const spot = vec2(sqrt(round).mul((WIDE - 1) / WIDE).add(0.5 / WIDE), sqrt(up).mul((HIGH - 1) / HIGH).add(0.5 / HIGH));
      const clear = texture(table, spot).level(0).rgb;
      const grey = u.dome.rgb.mul(0.32).mul(mix(1.15, 0.8, direction.y.clamp(0, 1)));
      const nearMoon = max(dot(direction, u.moon), 0);
      const dark = vec3(0.0032, 0.0056, 0.0125).mul(mix(2.3, 0.7, sqrt(direction.y.clamp(0, 1))))
        .add(vec3(0.05, 0.062, 0.082).mul(pow(nearMoon, 220).mul(0.5).add(pow(nearMoon, 24).mul(0.09)).add(pow(nearMoon, 4).mul(0.018))));
      return mix(clear, grey, u.overcast.mul(0.88)).add(dark.mul(u.night).mul(float(1).sub(u.overcast.mul(0.6))));
    });
    /** Where a direction falls on the round cloud map. */
    this.cloudSpot = Fn(([direction]) => direction.xz.div(max(direction.y, 0).add(1)).mul(0.5).add(0.5));
  }

  buildClouds() {
    const { u } = this;
    this.noise = cloudNoise();
    const noise = texture3D(this.noise);
    const [BASE, THICK] = [1.15, 1.05]; // kilometres
    const density = Fn(([at, height, far]) => {
      const h = height.sub(BASE).div(THICK);
      const body = smoothstep(0, 0.12, h).mul(smoothstep(1, 0.3, h));
      const p = vec3(at.x.add(u.drift.x), height, at.y.add(u.drift.y));
      const wide = noise.sample(p.mul(vec3(0.045, 0.1, 0.045))).level(0).r;
      const shape = noise.sample(p.mul(0.19)).level(0);
      const some = shape.r.mul(0.62).add(wide.mul(0.5)).mul(body);
      const cover = float(1).sub(u.cloud.mul(0.72));
      const d = clamp(some.sub(cover).div(float(1).sub(cover)), 0, 1);
      const wisps = noise.sample(p.mul(0.83)).level(0).g;
      return clamp(d.sub(wisps.mul(0.24).mul(exp(far.div(-11))).mul(float(1).sub(d))), 0, 1);
    });
    const target = () => {
      const t = new THREE.RenderTarget(CLOUD_MAP, CLOUD_MAP, { type: THREE.HalfFloatType, depthBuffer: false });
      t.texture.generateMipmaps = false;
      return t;
    };
    this.cloudTargets = [target(), target()];
    this.cloudsBefore = texture(this.cloudTargets[0].texture);
    this.cloudsNow = texture(this.cloudTargets[1].texture);
    const march = Fn(() => {
      const p = uv().mul(2).sub(1);
      const r2 = dot(p, p);
      const direction = vec3(p.x.mul(2), float(1).sub(r2), p.y.mul(2)).div(r2.add(1)).toVar();
      const light = vec3(0).toVar();
      const through = float(1).toVar();
      If(r2.lessThan(1.0), () => {
        const EARTH = 6360;
        const down = direction.y.mul(EARTH);
        const reach = (alt) => sqrt(down.mul(down).add(2 * EARTH * alt)).sub(down);
        const from = reach(BASE).toVar();
        const to = reach(BASE + THICK);
        const steps = 11;
        const stride = to.sub(from).div(steps).toVar();
        // Every frame starts at a slightly different depth, and frames blend into a smooth cloud.
        const jitter = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453).add(u.turn));
        const at = from.add(stride.mul(jitter)).toVar();
        const facing = dot(direction, u.key);
        const lobe = (g) => float((1 - g * g) * 0.0796).div(pow(max(float(1 + g * g).sub(facing.mul(2 * g)), 1e-3), 1.5));
        const phase = lobe(0.72).mul(0.55).add(lobe(-0.18).mul(0.45)).toVar();
        const sunSide = u.keyColour.rgb;
        Loop(steps, () => {
          const climb = at.sub(from).div(to.sub(from)).mul(THICK).add(BASE);
          const place = direction.xz.mul(at);
          const d = density(place, climb, at).toVar();
          If(d.greaterThan(0.004), () => {
            const shade = density(place.add(u.key.xz.mul(0.14)), climb.add(u.key.y.max(0.12).mul(0.14)), at)
              .add(density(place.add(u.key.xz.mul(0.38)), climb.add(u.key.y.max(0.12).mul(0.38)), at).mul(1.8));
            const reaches = exp(shade.mul(-2.3)).mul(0.82).add(exp(shade.mul(-0.5)).mul(0.18));
            const powder = float(1).sub(exp(d.mul(-7))).mul(0.6).add(0.4);
            const skyward = u.dome.rgb.mul(0.32).mul(mix(0.45, 1.05, climb.sub(BASE).div(THICK)));
            const glow = sunSide.mul(phase).mul(reaches).mul(powder).mul(2.1).add(skyward).add(vec3(0.006, 0.009, 0.015).mul(u.night));
            const keep = exp(d.mul(stride).mul(-9));
            light.addAssign(through.mul(float(1).sub(keep)).mul(glow));
            through.mulAssign(keep);
          });
          at.addAssign(stride);
        });
        // Far clouds sink into the haze.
        const fade = exp(from.negate().div(38)).mul(smoothstep(0.0, 0.035, direction.y));
        light.mulAssign(fade);
        through.assign(mix(float(1), through, fade));
      });
      return mix(vec4(light, float(1).sub(through)), this.cloudsBefore.sample(uv()).level(0), u.keep);
    });
    const material = new THREE.MeshBasicNodeMaterial();
    material.fragmentNode = march();
    material.depthTest = material.depthWrite = false;
    this.cloudQuad = new THREE.QuadMesh(material);
    /** Colour of the clouds in a direction, with how much they cover in alpha. */
    this.cloudsAt = Fn(([direction]) => this.cloudsNow.sample(this.cloudSpot(direction)).level(0));
    /** Sky and clouds together, for reflections. */
    this.reflected = Fn(([direction]) => {
      const c = this.cloudsAt(direction).toVar();
      return this.colourAt(direction).mul(float(1).sub(c.a)).add(c.rgb);
    });
  }

  buildDome(scene) {
    const { u } = this;
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    material.colorNode = Fn(() => {
      const direction = normalize(positionWorld.sub(cameraPosition)).toVar();
      const colour = this.colourAt(direction).toVar();
      If(u.stars.greaterThan(0.01), () => {
      // Stars: at most one in each small cell of the sky, many faint and a few bright.
      const starsAt = (cells, rarity, power) => {
        const grid = direction.mul(cells);
        const cell = floor(grid);
        const luck = fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))).mul(43758.5453)).toVar();
        const bright = fract(luck.mul(917.3));
        const place = vec3(fract(luck.mul(311.1)), fract(luck.mul(173.7)), fract(luck.mul(753.9))).mul(0.4).add(0.3);
        const near = length(fract(grid).sub(place));
        const twinkle = sin(u.clock.mul(bright.mul(2.5).add(1.2)).add(luck.mul(900))).mul(0.2).add(0.8);
        const tint = mix(vec3(0.75, 0.86, 1), vec3(1, 0.86, 0.7), fract(luck.mul(57.7)));
        return tint.mul(luck.greaterThan(rarity).select(1, 0)).mul(smoothstep(0.3, 0.04, near)).mul(twinkle).mul(pow(bright, 5).mul(power).add(power * 0.1));
      };
      // The Milky Way, a soft band of far stars broken by dark clouds of dust.
      const tilt = normalize(vec3(0.62, 0.38, -0.55));
      const across = dot(direction, tilt);
      const dust = texture3D(this.noise, direction.mul(0.42).add(0.3)).level(0).r.mul(0.6).add(texture3D(this.noise, direction.mul(1.1)).level(0).r.mul(0.4)).toVar();
      const band = exp(across.mul(across).mul(-26)).mul(smoothstep(0.28, 0.72, dust)).toVar();
      const heart = exp(across.mul(across).mul(-160)).mul(smoothstep(0.62, 0.36, dust)).mul(0.5);
      const washed = float(1).sub(pow(max(dot(direction, u.moon), 0), 3).mul(0.75)); // the moon outshines what is near it
      const heaven = starsAt(118, 0.93, 0.62).add(starsAt(235, 0.95, 0.2)).add(starsAt(330, float(0.99).sub(band.mul(0.12)), 0.11))
        .add(vec3(0.0105, 0.0115, 0.0155).mul(max(band.sub(heart), 0)));
      colour.addAssign(heaven.mul(u.stars).mul(washed).mul(smoothstep(0.0, 0.3, direction.y)));
      });
      // The moon, with its darker seas.
      const toMoon = dot(direction, u.moon);
      const disc = smoothstep(0.99993, 0.99996, toMoon);
      const face = fract(sin(dot(floor(direction.mul(420)), vec3(12.9, 78.2, 37.7))).mul(4375.5)).mul(0.12).add(0.88);
      colour.addAssign(vec3(1.5, 1.52, 1.5).mul(disc).mul(face).mul(u.night));
      // The sun's disc, flattened and softened at the edge.
      const toSun = dot(direction, u.sun);
      colour.addAssign(u.sunColour.rgb.mul(smoothstep(0.99996, 0.99999, toSun)).mul(26).mul(smoothstep(-0.006, 0.004, direction.y)));
      const c = this.cloudsAt(direction).toVar();
      return colour.mul(float(1).sub(c.a)).add(c.rgb);
    })();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(2400, 48, 32), material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);
  }

  buildLights(scene) {
    this.sunLight = new THREE.DirectionalLight(0xffffff, 1);
    this.sunLight.castShadow = true;
    const { shadow } = this.sunLight;
    shadow.mapSize.set(3072, 3072);
    shadow.normalBias = 0.025;
    shadow.bias = -0.00006;
    shadow.radius = 1.6;
    Object.assign(shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 220 });
    this.skyLight = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    scene.add(this.sunLight, this.sunLight.target, this.skyLight);
  }

  /** Moves the evening on. `focus` is where shadows should be sharpest. */
  update(renderer, time, focus, camera) {
    const before = this.light?.time;
    const l = (this.light = lightAt(time));
    const { u } = this;
    u.sun.value.copy(l.sun);
    u.moon.value.copy(l.moon);
    u.key.value.copy(l.key.direction);
    u.sunFlat.value.set(l.sun.x, l.sun.z).normalize();
    u.sunColour.value.setRGB(...sunColour(l.sun));
    u.keyColour.value.setRGB(...l.key.colour);
    u.dome.value.setRGB(...l.sky);
    u.overcast.value = l.overcast;
    u.night.value = l.night;
    u.stars.value = l.stars;
    u.cloud.value = l.cloud;
    u.mist.value = l.mist;
    u.clock.value = time;
    u.exposure.value = l.exposure;
    u.drift.value.set(time * 0.0065, time * -0.0032);

    this.sunLight.color.setRGB(...l.key.colour);
    this.sunLight.target.position.copy(focus);
    this.sunLight.position.copy(focus).addScaledVector(u.key.value, 110);
    this.sunLight.target.updateMatrixWorld();
    this.skyLight.color.setRGB(...l.sky);
    this.skyLight.groundColor.setRGB(...l.bounce);
    this.dome.position.copy(camera.position);
    renderer.toneMappingExposure = l.exposure;

    // The sky table is refreshed a little each frame, or all at once after a jump in time.
    const jumped = before === undefined || Math.abs(time - before) > 2;
    this.refresh(jumped ? HIGH : ROWS_PER_FRAME);
    const target = renderer.getRenderTarget();
    this.refreshHaze(l);
    // Clouds drift slowly, so every second frame is enough.
    this.turnCount = (this.turnCount ?? 0) + 1;
    if (!jumped && this.turnCount % 2) return l;
    const [old, fresh] = this.cloudTargets;
    this.cloudsBefore.value = old.texture;
    this.cloudsNow.value = fresh.texture;
    u.turn.value = (u.turn.value + 0.618034) % 1;
    u.keep.value = jumped ? 0 : 0.9;
    renderer.setRenderTarget(fresh);
    this.cloudQuad.render(renderer);
    this.cloudTargets.reverse();
    renderer.setRenderTarget(target);
    return l;
  }

  /** The colour of the air near the horizon, all the way round. */
  refreshHaze(l) {
    const half = THREE.DataUtils;
    const { sun, sky, overcast, night } = l;
    const from = this.pixels;
    const row = Math.round(Math.sqrt(0.02) * (HIGH - 1)); // a touch above the horizon
    const sunRound = Math.atan2(sun.x, sun.z);
    for (let i = 0; i < HAZE; i++) {
      const round = ((i + 0.5) / HAZE - 0.5) * PI * 2;
      const apart = Math.abs(Math.atan2(Math.sin(round - sunRound), Math.cos(round - sunRound)));
      const at = (row * WIDE + Math.min(WIDE - 1, Math.round(Math.sqrt(apart / PI) * (WIDE - 1)))) * 4;
      for (let k = 0; k < 3; k++) {
        const clear = half.fromHalfFloat(from[at + k]);
        const grey = sky[k] * 0.32 * 1.12;
        const dark = [0.0032, 0.0056, 0.0125][k] * 2.1 * night * (1 - 0.6 * overcast);
        this.hazePixels[i * 4 + k] = half.toHalfFloat(clear + (grey - clear) * overcast * 0.88 + dark);
      }
    }
    this.haze.needsUpdate = true;
  }

  refresh(rows) {
    const { sun } = this.light;
    const flat = Math.hypot(sun.x, sun.z);
    const [ax, az] = [sun.x / flat, sun.z / flat];
    for (let n = 0; n < rows; n++) {
      const j = this.row;
      this.row = (this.row + 1) % HIGH;
      const up = (j / (HIGH - 1)) ** 2 * (PI / 2);
      for (let i = 0; i < WIDE; i++) {
        const round = (i / (WIDE - 1)) ** 2 * PI;
        const [c, s] = [Math.cos(round) * Math.cos(up), Math.sin(round) * Math.cos(up)];
        const colour = skyRadiance({ x: ax * c - az * s, y: Math.sin(up), z: az * c + ax * s }, sun);
        const at = (j * WIDE + i) * 4;
        for (let k = 0; k < 3; k++) this.pixels[at + k] = THREE.DataUtils.toHalfFloat(Math.min(6e4, colour[k]));
      }
    }
    this.table.needsUpdate = true;
  }
}
