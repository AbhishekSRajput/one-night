// Weathered rocks, along the shore, in the shallows and up the slopes. Stage 3 replaces them with scans.
import * as THREE from 'three/webgpu';
import { float, max, mix, normalWorld, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { LAND, ROCKS } from '../rules/world.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, inland, noise } from '../nature/terrain.js';
import { relief } from './relief.js';

function stoneShape(seed) {
  const sphere = new THREE.IcosahedronGeometry(1, 22);
  sphere.deleteAttribute('uv');
  sphere.deleteAttribute('normal');
  const g = mergeVertices(sphere, 1e-4);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  // Broken along flat faces, then worn by weather.
  const cuts = Array.from({ length: 11 }, (_, i) => {
    const a = i * 2.4 + seed * 1.7;
    const y = ((i * 0.37 + seed * 0.21) % 1) * 1.7 - 0.7;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    return { n: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(), d: 0.62 + ((i * 0.53 + seed * 0.13) % 1) * 0.3 };
  });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const c of cuts) {
      const facing = v.dot(c.n);
      if (facing > 0.05) r = Math.min(r, c.d / facing);
    }
    const [x, y, z] = [v.x * 1.6 + seed * 9, v.y * 1.6, v.z * 1.6];
    r += 0.1 * noise(x + y, z - y) + 0.045 * noise(x * 3.1 + 7, z * 3.1 + y * 3.7) + 0.02 * noise(x * 8 + y * 6, z * 8);
    v.multiplyScalar(r);
    p.setXYZ(i, v.x, v.y * 0.86, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export class Stones {
  constructor(scene, ground) {
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const p = positionWorld;
    const [a, b] = [texture(ground.noise, vec2(p.x.add(p.z.mul(0.6)), p.y).mul(0.23)), texture(ground.noise, p.xz.mul(0.31))];
    const lump = a.a.mul(0.55).add(b.a.mul(0.45));
    const stone = mix(vec3(0.085, 0.082, 0.078), vec3(0.3, 0.285, 0.26), lump).mul(a.b.mul(0.5).add(0.68));
    const lichen = mix(stone, vec3(0.3, 0.29, 0.19), smoothstep(0.6, 0.72, b.r.add(a.a.mul(0.25)).sub(0.08)).mul(0.5));
    const moss = mix(lichen, vec3(0.06, 0.078, 0.024), smoothstep(0.72, 0.95, normalWorld.y).mul(smoothstep(0.42, 0.6, b.r)).mul(smoothstep(0.9, 1.8, p.y)).mul(0.85));
    const wet = smoothstep(0.5, 0.12, p.y.add(lump.mul(0.25)));
    material.colorNode = moss.mul(mix(1, 0.36, wet));
    material.roughnessNode = mix(float(0.92), 0.3, wet);
    material.normalNode = relief(max(a.a, b.a).mul(0.16).add(a.g.mul(0.006)).add(b.b.mul(0.05)));

    const shapes = [1, 2, 3, 4].map(stoneShape);
    const places = shapes.map(() => []);
    ROCKS.forEach((r, i) => places[i % 4].push({ ...r, size: r.radius * 1.12, sink: 0.25 }));
    let s = 4242;
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // Out in the water and round the headlands, beyond where anyone can walk.
    for (let n = 0, tries = 0; n < 150 && tries < 9000; tries++) {
      const [x, z] = [(random() - 0.5) * 190, -20 + random() * 90];
      const s1 = inland(x, z);
      const out = Math.hypot(x - LAND.x, z - LAND.z) - LAND.radius;
      const shore = Math.abs(x) > 24 && s1 < -1.5 && s1 > -16 - random() * 10;
      const slope = out > 1.5 && s1 > -4 && s1 < 34;
      if (!(shore || slope) || (Math.abs(x) < 34 && random() < 0.72)) continue;
      const size = 0.35 + random() ** 2.4 * 3.4;
      places[n % 4].push({ x, z, size, sink: 0.3 });
      n++;
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    shapes.forEach((shape, k) => {
      const mesh = new THREE.InstancedMesh(shape, material, places[k].length);
      places[k].forEach((r, i) => {
        q.setFromEuler(new THREE.Euler(Math.sin(i * 3.3) * 0.25, i * 2.1 + k, Math.cos(i * 1.7) * 0.25));
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(r.x, heightAt(r.x, r.z) + r.size * (0.55 - r.sink), r.z), q, new THREE.Vector3(r.size, r.size * (0.8 + (i % 3) * 0.12), r.size)));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
    });
    this.material = material;
  }
}
