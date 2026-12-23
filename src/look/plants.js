// Conifers grown in code: trunks with drooping boughs, bent by the wind off the sea.
// Stage 3 replaces them with scanned trees.
import * as THREE from 'three/webgpu';
import { attribute, float, hash, instanceIndex, mix, normalLocal, positionLocal, sin, smoothstep, texture, transformNormalToView, uniform, uv, vec3 } from 'three/tsl';
import { PALMS, TREES, LAND } from '../rules/world.js';
import { heightAt, inland, noise, slopeAt } from '../nature/terrain.js';

/** One flat bough, drawn needle by needle. */
function boughPicture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  let s = 7;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const needles = (x0, y0, x1, y1, long) => {
    const n = Math.hypot(x1 - x0, y1 - y0) / 1.5;
    const a = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const [x, y] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
      const tone = 60 + random() * 90;
      g.strokeStyle = `rgb(${tone * 0.74},${tone},${tone * 0.64})`;
      g.lineWidth = 1.5;
      for (const side of [-1, 1]) {
        const b = a + side * (0.7 + random() * 0.5);
        const l = long * (1 - t * 0.45) * (0.7 + random() * 0.5);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l);
        g.stroke();
      }
    }
    g.strokeStyle = 'rgb(62,46,34)';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  for (let i = 0; i < 17; i++) {
    const t = i / 17;
    const y = 500 - t * 440;
    const reach = (1 - t) ** 0.75 * 108 + 9;
    for (const side of [-1, 1]) needles(128, y, 128 + side * reach * (0.8 + random() * 0.25), y - reach * (0.42 + random() * 0.2), 13);
  }
  needles(128, 511, 128, 22, 14);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A tree one metre wide per unit of `reach`, with its boughs as bent cards. */
function treeShape(seed, { tall = 11, reach = 2.5, bare = 0.14, whorls = 36, lean = 0 }) {
  let s = seed * 7919 + 1;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const [pos, nor, tex, sway, idx] = [[], [], [], [], []];
  const bend = (y) => lean * (y / tall) ** 1.7;
  for (let w = 0; w < whorls; w++) {
    const t = bare + (1 - bare) * (w / whorls) ** 0.92;
    const y = tall * (t + (random() - 0.5) * 0.012);
    const long = reach * (1 - t) ** 0.8 * (0.62 + random() * 0.55) + 0.24;
    const count = t > 0.86 ? 4 : random() < 0.4 ? 6 : 5;
    const turn = random() * 6.3;
    for (let b = 0; b < count; b++) {
      const a = turn + (b / count) * Math.PI * 2 + (random() - 0.5) * 0.5;
      const windward = 1 + 0.32 * lean * Math.cos(a) * 0.35;
      const l = long * windward * (0.8 + random() * 0.4);
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const rise = 0.75 * t * t - 0.2 - random() * 0.2;
      const wide = l * 0.36;
      const start = pos.length / 3;
      for (let k = 0; k <= 3; k++) {
        const u = k / 3;
        const out = l * u;
        const drop = rise * out - 0.16 * l * u * u + 0.05 * l * u ** 4;
        for (const side of [-1, 1]) {
          pos.push(cx * out - cz * wide * side + bend(y), y + drop - Math.abs(side) * 0.05 * l * u, cz * out + cx * wide * side);
          // Normals point outwards, so the whole tree is lit as one soft shape.
          const n = new THREE.Vector3(cx * (0.35 + u), 0.55, cz * (0.35 + u)).normalize();
          nor.push(n.x, n.y, n.z);
          tex.push(side * 0.5 + 0.5, u);
          sway.push(u * l * 0.5 + (y / tall) ** 2);
        }
        if (k < 3) idx.push(start + k * 2, start + k * 2 + 1, start + k * 2 + 2, start + k * 2 + 1, start + k * 2 + 3, start + k * 2 + 2);
      }
    }
  }
  const boughs = new THREE.BufferGeometry();
  boughs.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  boughs.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  boughs.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  boughs.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  boughs.setIndex(idx);

  const trunk = new THREE.CylinderGeometry(0.03, tall * 0.021 + 0.05, tall, 9, 10).translate(0, tall / 2 - 0.15, 0);
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + bend(Math.max(0, p.getY(i))));
  trunk.computeVertexNormals();
  return { boughs, trunk };
}

export class Plants {
  hide() {
    for (const m of this.meshes) m.visible = false;
  }

  constructor(scene, ground) {
    this.meshes = [];
    this.wind = uniform(0.2);
    this.clock = uniform(0);
    const picture = boughPicture();
    const needles = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.9 });
    const pixel = texture(picture, uv());
    const tint = hash(instanceIndex.add(31));
    needles.colorNode = pixel.rgb.mul(mix(vec3(0.46, 0.5, 0.42), vec3(0.6, 0.58, 0.44), tint)).mul(mix(0.45, 1.05, smoothstep(0.1, 0.9, uv().y)));
    needles.opacityNode = pixel.a;
    // Light both sides alike, and let a little sun glow through.
    needles.normalNode = transformNormalToView(normalLocal);
    const gust = sin(this.clock.mul(1.1).add(tint.mul(40)).add(positionLocal.y.mul(0.35))).mul(0.6).add(sin(this.clock.mul(2.7).add(positionLocal.x.mul(1.9)).add(tint.mul(17))).mul(0.25));
    const move = attribute('sway', 'float').mul(this.wind).mul(gust.mul(0.09).add(this.wind.mul(0.05)));
    needles.positionNode = positionLocal.add(vec3(move.mul(0.4), move.mul(-0.12), move.negate()));

    const bark = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    const rough = texture(ground.noise, vec3(uv().x.mul(1.2), uv().y.mul(3.2), 0).xy);
    bark.colorNode = mix(vec3(0.045, 0.032, 0.024), vec3(0.17, 0.135, 0.105), rough.a.mul(0.6).add(rough.b.mul(0.5)));

    const kinds = [
      treeShape(1, { tall: 11.5, reach: 2.6 }),
      treeShape(2, { tall: 9, reach: 2.2, whorls: 32, bare: 0.1 }),
      treeShape(3, { tall: 13.5, reach: 2.7, bare: 0.24, whorls: 38, lean: 0.4 }),
      treeShape(4, { tall: 8, reach: 3, bare: 0.32, whorls: 22, lean: 2.4 }), // shaped by the wind
    ];
    const places = kinds.map(() => []);
    TREES.forEach((t, i) => places[i % 3].push({ ...t, s: 0.8 + ((i * 37) % 10) / 22 }));
    PALMS.forEach((t) => places[3].push({ ...t, s: 1 }));
    // More trees on the hills around, where nobody walks.
    let s = 77;
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let n = 0, tries = 0; n < 230 && tries < 6000; tries++) {
      const a = random() * Math.PI * 2;
      const r = LAND.radius + 5 + random() * 62;
      const [x, z] = [LAND.x + Math.cos(a) * r, LAND.z + Math.sin(a) * r];
      if (Math.abs(x) > 124 || Math.abs(z) > 124 || inland(x, z) < 9 || slopeAt(x, z) > 0.75) continue;
      if (noise(x / 21, z / 21) < -0.35 + 0.5 * random()) continue;
      places[random() < 0.12 ? 3 : n % 3].push({ x, z, s: 0.65 + random() * 0.6 });
      n++;
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    kinds.forEach(({ boughs, trunk }, k) => {
      for (const [geometry, material] of [[boughs, needles], [trunk, bark]]) {
        const mesh = new THREE.InstancedMesh(geometry, material, places[k].length);
        places[k].forEach((t, i) => {
          // Wind-shaped trees all lean inland, away from the sea.
          q.setFromAxisAngle(up, k === 3 ? Math.PI / 2 + Math.sin(i * 5.1) * 0.4 : i * 2.399);
          mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, heightAt(t.x, t.z), t.z), q, new THREE.Vector3(t.s, t.s, t.s)));
        });
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.meshes.push(mesh);
        scene.add(mesh);
      }
    });
    // Boughs lying on the ground, which do not sway.
    this.fallen = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.95 });
    this.fallen.colorNode = pixel.rgb.mul(vec3(0.6, 0.6, 0.38));
    this.fallen.opacityNode = pixel.a;
  }

  update(time, wind) {
    this.clock.value = time;
    this.wind.value = wind;
  }
}
