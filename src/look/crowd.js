// Many copies of a few shapes, each drawn as simply as its distance allows.
import * as THREE from 'three/webgpu';
import { heightAt } from '../nature/terrain.js';

/** Which level suits a distance. `before` stops things switching back and forth at a border. */
export function levelFor(distance, upTo, before = null) {
  const level = upTo.findIndex((d) => distance < d);
  if (before === null || level === before) return level;
  const border = upTo[Math.min(level, before)];
  return Math.abs(distance - border) > border * 0.12 ? level : before;
}

/** Sorts placements into levels by their distance from the eye. */
export function share(placements, eye, upTo) {
  const groups = upTo.map(() => []);
  for (const p of placements) {
    const level = levelFor(Math.hypot(p.x - eye.x, p.z - eye.z), upTo);
    if (level >= 0) groups[level].push(p);
  }
  return groups;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Crowd {
  /**
   * `upTo` lists how far each level reaches; beyond the last one nothing is drawn.
   * `looks(shape, level)` gives the parts to draw, as { geometry, material }.
   */
  constructor(scene, placements, upTo, looks, { shadows = 1, lift } = {}) {
    this.upTo = upTo;
    this.eye = null;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    this.members = placements.map((p) => {
      const y = lift ? lift(p) : heightAt(p.x, p.z);
      q.setFromAxisAngle(UP, p.turn);
      m.compose(new THREE.Vector3(p.x, y - p.sink * p.scale, p.z), q, new THREE.Vector3(p.scale, p.scale, p.scale));
      return { x: p.x, z: p.z, shape: p.shape, turn: p.turn, scale: p.scale, matrix: m.toArray(), level: null };
    });
    this.sets = new Map();
    for (const shape of new Set(placements.map((p) => p.shape))) {
      const room = placements.filter((p) => p.shape === shape).length;
      upTo.forEach((_, level) => {
        const meshes = looks(shape, level).map(({ geometry, material }) => {
          const mesh = new THREE.InstancedMesh(geometry, material, room);
          mesh.count = 0;
          mesh.castShadow = level < shadows;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          scene.add(mesh);
          return mesh;
        });
        this.sets.set(`${shape}:${level}`, { meshes, count: 0 });
      });
    }
  }

  /** Sorts everyone again when the eye has moved a little. */
  update(eye) {
    if (this.eye && Math.hypot(eye.x - this.eye.x, eye.z - this.eye.z) < 0.8) return;
    this.eye = { x: eye.x, z: eye.z };
    for (const set of this.sets.values()) set.count = 0;
    for (const p of this.members) {
      p.level = levelFor(Math.hypot(p.x - eye.x, p.z - eye.z), this.upTo, p.level === -1 ? null : p.level);
      const set = this.sets.get(`${p.shape}:${p.level}`);
      if (!set) continue;
      for (const mesh of set.meshes) mesh.instanceMatrix.array.set(p.matrix, set.count * 16);
      set.count++;
    }
    this.onSorted?.();
    for (const { meshes, count } of this.sets.values())
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
  }
}
