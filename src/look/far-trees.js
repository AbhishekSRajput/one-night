// Distant trees are flat pictures that always face you. The pictures are taken of the real
// models when the game starts, from eight sides, so there is nothing extra to download.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cameraViewMatrix, clamp, cos, float, floor, fract, max, mix, normalize, normalLocal, positionGeometry,
  sin, smoothstep, texture, uniform, uv, varying, vec2, vec3, atan, fwidth,
} from 'three/tsl';
import { heightAt } from '../nature/terrain.js';

const SIDES = 8;
const [WIDE, HIGH] = [160, 256];

/** Photographs one tree from all sides: its colours, and which way each bit faces. */
function photograph(renderer, parts, size) {
  const reach = Math.max(size.across, 0.1);
  const camera = new THREE.OrthographicCamera(-reach, reach, size.tall, 0, 0.1, reach * 6);
  // One picture holds both: colours in the lower half, directions in the upper.
  const target = new THREE.RenderTarget(WIDE * SIDES, HIGH * 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
  const scene = new THREE.Scene();
  const facing = uniform(0);
  const tall = uniform(size.tall);
  for (const { geometry, colour, leafy } of parts) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
    const s = texture(colour);
    const outward = normalize(vec3(positionGeometry.x, positionGeometry.y.sub(tall.mul(0.42)).mul(0.55).add(tall.mul(0.2)), positionGeometry.z));
    const leaf = uniform(leafy ? 1 : 0);
    m.colorNode = mix(s.rgb, normalize(mix(normalLocal, outward, leaf.mul(0.65))).mul(0.5).add(0.5), facing);
    m.opacityNode = max(s.a, float(1).sub(leaf));
    m.alphaTest = 0.4;
    const mesh = new THREE.Mesh(geometry, m);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  const before = [renderer.getRenderTarget(), renderer.toneMapping, renderer.autoClear, renderer.getClearColor(new THREE.Color()), renderer.getClearAlpha()];
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x1b2412, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.autoClear = false;
  for (const row of [0, 1]) {
    facing.value = row;
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      camera.position.set(Math.sin(a) * reach * 3, 0, Math.cos(a) * reach * 3);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      target.viewport.set(i * WIDE, row * HIGH, WIDE, HIGH);
      target.scissor.set(i * WIDE, row * HIGH, WIDE, HIGH);
      target.scissorTest = true;
      renderer.render(scene, camera);
    }
  }
  renderer.setRenderTarget(before[0]);
  [, renderer.toneMapping, renderer.autoClear] = before;
  renderer.setClearColor(before[3], before[4]);
  return target.texture;
}

export class FarTrees {
  /** `trees` are the members of a Crowd; `kinds` maps each shape to { parts, size }. */
  constructor(scene, renderer, trees, kinds, scans) {
    this.sets = [];
    for (const [shape, { parts, size, tint }] of kinds) {
      const mine = trees.filter((t) => t.shape === shape);
      if (!mine.length) continue;
      const picture = photograph(renderer, parts, size);
      const card = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
      const g = new THREE.InstancedBufferGeometry();
      g.index = card.index;
      g.setAttribute('position', card.attributes.position);
      g.setAttribute('normal', card.attributes.normal);
      g.setAttribute('uv', card.attributes.uv);
      const place = new Float32Array(mine.length * 4);
      const turn = new Float32Array(mine.length);
      mine.forEach((t, i) => {
        place.set([t.x, heightAt(t.x, t.z), t.z, t.scale], i * 4);
        turn[i] = t.turn;
      });
      g.setAttribute('place', new THREE.InstancedBufferAttribute(place, 4));
      g.setAttribute('turn', new THREE.InstancedBufferAttribute(turn, 1));
      const shown = new THREE.InstancedBufferAttribute(new Float32Array(mine.length), 1);
      g.setAttribute('shown', shown);
      g.instanceCount = mine.length;

      const at = attribute('place', 'vec4');
      const toEye = cameraPosition.xz.sub(at.xz);
      const aim = normalize(toEye);
      const round = varying(fract(atan(aim.x, aim.y).sub(attribute('turn', 'float')).div(Math.PI * 2).add(1)).mul(SIDES), 'v_side');
      const m = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
      const [across, tall, shade] = [uniform(size.across), uniform(size.tall), uniform(new THREE.Vector3(...(tint ?? [1, 1, 1])))];
      m.positionNode = Fn(() => {
        const big = at.w.mul(attribute('shown', 'float'));
        const sway = sin(scans.clock.mul(0.9).add(at.x.mul(0.35)).add(at.z.mul(0.27))).mul(scans.wind).mul(positionGeometry.y.mul(positionGeometry.y)).mul(0.5);
        const x = positionGeometry.x.mul(across).mul(big).add(sway);
        return vec3(at.x.add(aim.y.mul(x)), at.y.add(positionGeometry.y.mul(tall).mul(big)), at.z.sub(aim.x.mul(x)));
      })();
      // The two halves of the picture, kept a little apart so they never bleed together.
      const pick = (half, side) => texture(picture, vec2(uv().x.mul(0.96).add(0.02).add(side).div(SIDES), float(1).sub(uv().y).mul(0.98).add(0.01).add(half).mul(0.5)));
      const first = floor(round);
      const second = floor(fract(round.add(1).div(SIDES)).mul(SIDES).add(0.001));
      const blend = smoothstep(0.25, 0.75, fract(round));
      const c = mix(pick(0, first), pick(0, second), blend).toVar();
      const n = mix(pick(1, first), pick(1, second), blend);
      m.colorNode = c.rgb.div(max(c.a, 0.25)).mul(shade).mul(mix(1, 0.72, scans.wetness));
      m.opacityNode = clamp(c.a.sub(0.42).div(max(fwidth(c.a), 0.02)).add(0.5), 0, 1);
      m.alphaTest = 0.5;
      const t = attribute('turn', 'float');
      const local = n.xyz.div(max(n.a, 0.25)).mul(2).sub(1);
      const world = normalize(vec3(local.x.mul(cos(t)).add(local.z.mul(sin(t))), local.y, local.z.mul(cos(t)).sub(local.x.mul(sin(t)))));
      m.normalNode = cameraViewMatrix.transformDirection(world);
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.receiveShadow = false;
      scene.add(mesh);
      this.sets.push({ mine, shown });
    }
  }

  /** Shows the picture of every tree the crowd is not drawing in full. */
  update(level) {
    for (const { mine, shown } of this.sets) {
      mine.forEach((t, i) => (shown.array[i] = t.level === level ? 1 : 0));
      shown.needsUpdate = true;
    }
  }
}
