// The two campers. Simple, rounded shapes with proper joints for now; Stage 5 brings real figures.
import * as THREE from 'three/webgpu';
import { float, hash, instanceIndex, fract, positionLocal, uniform, vec3, vec4, uv, length, smoothstep } from 'three/tsl';
import { SETTINGS as S } from '../rules/settings.js';

const cloth = (color) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.95 });
const MATERIALS = {
  skin: cloth(0xb98a6a), hair: cloth(0x2c211a), trousers: cloth(0x3a3f45), boots: cloth(0x2a211b),
  p1: cloth(0x7d3128), p2: cloth(0x2f4d63),
};
const solid = (geometry, material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
};
const limb = (radius, length, material) => solid(new THREE.CapsuleGeometry(radius, length - radius, 5, 12), material, 0, -length / 2, 0);
const joint = (x, y, z, ...parts) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  return g.add(...parts);
};
const ease = (now, goal, dt, speed) => now + (goal - now) * (1 - Math.exp(-dt * speed));

/** Little clouds of breath in cold air. */
function breath() {
  const clock = uniform(0);
  const shown = uniform(0);
  const tone = uniform(new THREE.Color());
  const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const each = float(instanceIndex).div(5);
  const t = fract(clock.mul(0.3).add(each.mul(0.14)));
  const puff = smoothstep(0, 0.08, t).mul(smoothstep(0.62, 0.15, t));
  material.positionNode = vec3(hash(instanceIndex).sub(0.5).mul(0.07), t.mul(0.13), t.mul(-0.42).sub(0.13));
  material.scaleNode = t.mul(0.3).add(0.05);
  material.colorNode = vec4(tone, smoothstep(0.5, 0, length(uv().sub(0.5))).mul(puff).mul(shown).mul(0.42));
  const mesh = new THREE.Sprite(material);
  mesh.count = 5;
  mesh.frustumCulled = false;
  return { mesh, clock, shown, tone };
}

export class Person {
  constructor(id, loadMaterials) {
    const coat = MATERIALS[id] ?? MATERIALS.p2;
    this.loadMaterials = loadMaterials;
    const leg = (x) => {
      const foot = solid(new THREE.CapsuleGeometry(0.055, 0.15, 4, 10).rotateX(Math.PI / 2), MATERIALS.boots, 0, -0.44, -0.05);
      const knee = joint(0, -0.44, 0, limb(0.062, 0.44, MATERIALS.trousers), foot);
      return { hip: joint(x, 0.92, 0, limb(0.082, 0.46, MATERIALS.trousers), knee), knee };
    };
    const arm = (x) => {
      const hand = solid(new THREE.SphereGeometry(0.05, 12, 8), MATERIALS.skin, 0, -0.3, 0);
      const elbow = joint(0, -0.3, 0, limb(0.05, 0.28, coat), hand);
      elbow.rotation.order = 'YXZ'; // so a bent arm can fold across the chest
      return { shoulder: joint(x, 1.42, 0, limb(0.062, 0.32, coat), elbow), elbow };
    };
    this.legs = [leg(-0.1), leg(0.1)];
    this.arms = [arm(-0.235), arm(0.235)];
    const chest = solid(new THREE.CapsuleGeometry(0.19, 0.36, 8, 18).scale(1.05, 1, 0.74), coat, 0, 1.2, 0);
    const hem = solid(new THREE.CylinderGeometry(0.185, 0.215, 0.24, 18).scale(1, 1, 0.8), coat, 0, 0.93, 0);
    const hood = solid(new THREE.SphereGeometry(0.15, 18, 12).scale(1, 0.62, 0.85), coat, 0, 1.47, 0.06);
    const face = solid(new THREE.SphereGeometry(0.112, 20, 14).scale(0.92, 1.14, 1), MATERIALS.skin, 0, 1.655, -0.01);
    const hat = solid(new THREE.SphereGeometry(0.124, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.96, 1.06, 1.04), MATERIALS.hair, 0, 1.675, 0.008);
    this.top = joint(0, 0, 0, chest, hem, hood, face, hat, ...this.arms.map((a) => a.shoulder));
    this.body = joint(0, 0, 0, this.top, ...this.legs.map((l) => l.hip));
    this.held = Array.from({ length: S.carry.log }, () => solid(new THREE.CylinderGeometry(0.075, 0.085, 1.1, 9).rotateZ(Math.PI / 2), loadMaterials.log));
    this.load = new THREE.Group().add(...this.held);
    // A small lantern, so wood can be found at night.
    this.lantern = new THREE.PointLight(0xffc98a, 0, 13, 1.7);
    this.lantern.position.set(0.32, 1.25, -0.35);
    this.breath = breath();
    this.root = new THREE.Group().add(this.body, this.load, this.lantern, this.breath.mesh);
    this.stride = 0;
    this.pace = 0;
    this.sit = 0;
    this.low = 0;
    this.cold = 0;
    this.place = null;
  }

  /** `at` has x, y, z and yaw. Poses blend, so nothing snaps. */
  pose({ player, at, visible, firstPerson, dt, night, chill, air }) {
    this.place ??= new THREE.Vector3(at.x, at.y, at.z);
    // Sitting down moves you onto the log; glide there instead of jumping.
    const gap = Math.hypot(at.x - this.place.x, at.z - this.place.z);
    const glide = player.sitting || (this.sit > 0.02 && gap > 0.02) ? 1 - Math.exp(-dt * 6) : 1;
    const walked = glide === 1 ? gap : 0;
    this.place.x += (at.x - this.place.x) * glide;
    this.place.z += (at.z - this.place.z) * glide;
    this.place.y = at.y;
    this.root.position.copy(this.place);
    this.root.rotation.y = at.yaw;
    this.body.visible = visible;

    this.pace = ease(this.pace, dt > 0 ? Math.min(1, walked / dt / 3) : 0, dt, 12);
    this.stride += walked * 2.25;
    this.sit = ease(this.sit, player.sitting ? 1 : 0, dt, 5);
    if (player.sitting) this.low = ease(this.low, player.sitting.seat < 0 ? 1 : 0, dt, this.sit < 0.2 ? 60 : 5);
    // The cold shows on the person: shoulders up, arms wrapped round, head down.
    this.cold = ease(this.cold, Math.min(1, Math.max(0, (45 - player.warmth) / 30)), dt, 1.5);
    const busy = player.use || player.hands.kind ? 1 : 0;
    this.busy = ease(this.busy ?? 0, busy, dt, 10);

    const { sit, low, pace, stride, cold } = this;
    const mix = (a, b, t) => a + (b - a) * t;
    const swing = Math.sin(stride) * 0.62 * pace;
    const bob = Math.abs(Math.cos(stride)) * 0.035 * pace;
    // On a log the hips are at seat height; on the sand they are nearly on the ground.
    this.body.position.y = mix(bob - 0.02 * pace, mix(-0.4, -0.78, low), sit);
    this.legs.forEach(({ hip, knee }, i) => {
      const s = i ? -swing : swing;
      const lift = Math.max(0, Math.cos(stride + (i ? Math.PI : 0))) * pace;
      hip.rotation.x = mix(s + lift * 0.25, mix(1.5, 1.95, low), sit);
      hip.rotation.z = (i ? 1 : -1) * mix(0.02, 0.12, sit);
      knee.rotation.x = mix(-0.08 - lift * 0.95, mix(-1.45, -1.75, low), sit);
    });
    this.top.position.set(0, 0, 0);
    this.top.rotation.x = -mix(0.05 * pace + (player.use ? 0.4 : 0), mix(0.1, 0.02, low), sit) - 0.16 * cold;
    this.arms.forEach(({ shoulder, elbow }, i) => {
      const s = i ? swing : -swing;
      const side = i ? 1 : -1;
      const reach = Math.max(this.busy, 0);
      const hug = cold * (1 - reach);
      shoulder.rotation.x = mix(mix(mix(s * 0.8, 0.95, reach), mix(0.42, 0.85, low), sit * (1 - reach)), 0.72, hug);
      shoulder.rotation.z = side * mix(0.07, -0.16, hug);
      elbow.rotation.x = mix(mix(mix(0.25 + 0.2 * pace, 0.75, reach), mix(0.72, 0.6, low), sit * (1 - reach)), 1.35, hug);
      elbow.rotation.y = side * 1.15 * hug;
    });

    const { kind, count } = player.hands;
    this.held.forEach((h, i) => {
      h.visible = i < count;
      if (!kind) return;
      h.material = this.loadMaterials[kind];
      h.scale.set(...{ log: [1, 1, 1], frond: [1.1, 0.55, 2.4], mussel: [0.28, 1, 1.1] }[kind]);
      h.position.set(0, i * 0.15 - (i === 2 ? 0.15 : 0), i === 2 ? -0.17 : 0);
    });
    this.load.position.set(0, firstPerson ? 1.05 : mix(1.08, 0.72, sit), firstPerson ? -0.72 : -0.36);
    this.lantern.intensity = 1.15 * night;
    this.breath.clock.value += dt;
    this.breath.shown.value = firstPerson ? 0 : chill * (0.35 + 0.65 * cold);
    this.breath.tone.value.setRGB(...air);
    this.breath.mesh.position.set(0, 1.6 + this.body.position.y - 0.06 * cold, -0.05 - 0.2 * cold);
  }
}
