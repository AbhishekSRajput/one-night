// Noise that repeats without a seam, made once when the game loads. Clouds, sand, rock and
// ripples are all built from it, so there is nothing to download.
import * as THREE from 'three/webgpu';

function maker(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Repeating smooth 3D noise, 0 to 1. */
function gradient3(cells, random) {
  const n = cells * cells * cells;
  const g = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    g.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
  }
  return (x, y, z) => {
    const [px, py, pz] = [x * cells, y * cells, z * cells];
    const [i, j, k] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
    const [u, v, w] = [px - i, py - j, pz - k];
    const [a, b, c] = [ease(u), ease(v), ease(w)];
    let sum = 0;
    for (let d = 0; d < 8; d++) {
      const [dx, dy, dz] = [d & 1, (d >> 1) & 1, d >> 2];
      const at = ((((k + dz) % cells) * cells + ((j + dy) % cells)) * cells + ((i + dx) % cells)) * 3;
      const dot = g[at] * (u - dx) + g[at + 1] * (v - dy) + g[at + 2] * (w - dz);
      sum += dot * (dx ? a : 1 - a) * (dy ? b : 1 - b) * (dz ? c : 1 - c);
    }
    return sum * 0.75 + 0.5;
  };
}

/** Repeating round blobs, 0 to 1, like the billows of a cloud or the gaps between pebbles. */
function cells3(cells, random) {
  const spots = new Float32Array(cells ** 3 * 3).map(() => random());
  return (x, y, z) => {
    const [px, py, pz] = [x * cells, y * cells, z * cells];
    const [i, j, k] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
    let near = 9;
    for (let c = -1; c <= 1; c++)
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const at = ((((k + c + cells) % cells) * cells + ((j + b + cells) % cells)) * cells + ((i + a + cells) % cells)) * 3;
          const dx = i + a + spots[at] - px;
          const dy = j + b + spots[at + 1] - py;
          const dz = k + c + spots[at + 2] - pz;
          near = Math.min(near, dx * dx + dy * dy + dz * dz);
        }
    return 1 - Math.min(1, Math.sqrt(near));
  };
}

/** Red: cloud shapes. Green: wispy detail. */
export function cloudNoise(size = 64) {
  const random = maker(11);
  const [p1, p2, p3] = [4, 8, 16].map((c) => gradient3(c, random));
  const [w1, w2, w3] = [4, 8, 16].map((c) => cells3(c, random));
  const data = new Uint8Array(size ** 3 * 2);
  for (let k = 0, at = 0; k < size; k++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++, at += 2) {
        const [x, y, z] = [i / size, j / size, k / size];
        const soft = p1(x, y, z) * 0.6 + p2(x, y, z) * 0.28 + p3(x, y, z) * 0.12;
        const billow = w1(x, y, z) * 0.62 + w2(x, y, z) * 0.26 + w3(x, y, z) * 0.12;
        data[at] = Math.max(0, Math.min(1, (soft - 0.5) * 1.5 + billow * 0.95)) * 255;
        data[at + 1] = Math.max(0, Math.min(1, w2(x, y, z) * 0.55 + w3(x, y, z) * 0.45)) * 255;
      }
  const t = new THREE.Data3DTexture(data, size, size, size);
  Object.assign(t, { format: THREE.RGFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1 });
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Red: broad patches. Green: fine grain. Blue: pebbly cells. Alpha: medium lumps. */
export function groundNoise(size = 512) {
  const random = maker(5);
  const soft = [4, 8, 16, 32, 64].map((c) => gradient3(c, random));
  const cell = [cells3(24, random), cells3(48, random)];
  const data = new Uint8Array(size * size * 4);
  for (let j = 0, at = 0; j < size; j++)
    for (let i = 0; i < size; i++, at += 4) {
      const [x, y] = [i / size, j / size];
      data[at] = 255 * Math.max(0, Math.min(1, soft[0](x, y, 0.3) * 0.5 + soft[1](x, y, 0.6) * 0.3 + soft[2](x, y, 0.1) * 0.2));
      data[at + 1] = 255 * (random() * 0.6 + 0.4 * soft[4](x, y, 0.5));
      data[at + 2] = 255 * (cell[0](x, y, 0.02) * 0.6 + cell[1](x, y, 0.01) * 0.4);
      data[at + 3] = 255 * Math.max(0, Math.min(1, soft[2](x, y, 0.8) * 0.45 + soft[3](x, y, 0.4) * 0.35 + soft[4](x, y, 0.7) * 0.2));
    }
  return repeating(data, size);
}

/** The slope of small ripples: red is left to right, green is near to far. */
export function rippleSlopes(size = 256) {
  const random = maker(23);
  const waves = Array.from({ length: 46 }, () => {
    const a = random() * Math.PI * 2;
    const f = 3 + random() ** 1.6 * 34;
    const [kx, ky] = [Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f)];
    return { kx, ky, start: random() * Math.PI * 2, height: 1 / Math.max(3, Math.hypot(kx, ky)) ** 1.1 };
  });
  const slopes = new Float32Array(size * size * 2);
  let most = 0;
  for (let j = 0, at = 0; j < size; j++)
    for (let i = 0; i < size; i++, at += 2)
      for (const w of waves) {
        const c = Math.cos(((w.kx * i + w.ky * j) / size) * Math.PI * 2 + w.start) * w.height;
        slopes[at] += c * w.kx;
        slopes[at + 1] += c * w.ky;
        most = Math.max(most, Math.abs(slopes[at]), Math.abs(slopes[at + 1]));
      }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = (slopes[i * 2] / most) * 127 + 128;
    data[i * 4 + 1] = (slopes[i * 2 + 1] / most) * 127 + 128;
    data[i * 4 + 3] = 255;
  }
  return repeating(data, size);
}

function repeating(data, size) {
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
