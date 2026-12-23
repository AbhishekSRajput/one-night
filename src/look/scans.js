// Loads the scanned shapes and pictures, and gives them surfaces that react to light,
// rain, wind and the edge of the sea.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  Fn, cameraPosition, clamp, cameraViewMatrix, dot, float, fwidth, length, max, mix, normalLocal, normalMap, normalWorld, normalize, positionGeometry,
  positionLocal, positionWorld, sin, smoothstep, sqrt, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';

const WHERE = `${import.meta.env?.BASE_URL ?? '/'}scans/`;

/** Splits the second picture into the tilt of the surface and its roughness. */
export const unpack = (sample) => {
  const tilt = sample.xy.mul(2).sub(1);
  return { tilt, up: sqrt(max(float(1).sub(dot(tilt, tilt)), 0.05)), rough: sample.z };
};

export class Scans {
  constructor() {
    this.images = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    this.models = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    this.pictures = new Map();
    this.shapes = new Map();
    this.wind = uniform(0.2);
    this.clock = uniform(0);
    this.wetness = uniform(0);
    this.seaLevel = uniform(0);
  }

  async picture(name, { data = false } = {}) {
    if (this.pictures.has(name)) return this.pictures.get(name);
    const t = new THREE.Texture(await this.images.loadAsync(`${WHERE}${name}.webp`));
    t.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.flipY = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = name.startsWith('ground') ? 6 : 3;
    t.needsUpdate = true;
    this.pictures.set(name, t);
    return t;
  }

  /** Both pictures of one surface. */
  async surface(name) {
    const [colour, detail] = await Promise.all([this.picture(name), this.picture(`${name}-detail`, { data: true })]);
    return { colour, detail };
  }

  /** Every shape in a model file, by name and level: a list of { geometry, name }. */
  async group(file) {
    const { scene } = await this.models.loadAsync(`${WHERE}${file}.glb`);
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh) return;
      // Shapes made of several parts arrive as a group, and only the group keeps the name.
      let owner = o;
      while (owner && !owner.userData.name?.includes(':')) owner = owner.parent;
      if (!owner) return;
      const key = owner.userData.name;
      const list = this.shapes.get(key) ?? [];
      list.push({ geometry: plain(o), name: o.material.name });
      this.shapes.set(key, list);
    });
  }

  parts(shape, level) {
    const found = this.shapes.get(`${shape}:${level}`);
    if (!found) throw new Error(`No scanned shape ${shape}:${level}`);
    return found;
  }

  /** Stone and wood. `damp` darkens what the sea reaches. */
  solid({ colour, detail }, { tint: shade = [1, 1, 1], relief: bumps = 1, damp: reached = true, grey: faded = 0 } = {}) {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    // Numbers are passed in rather than built in, so every stone and trunk shares one recipe.
    const [tint, relief, damp, grey] = [uniform(new THREE.Vector3(...shade)), uniform(bumps), uniform(reached ? 1 : 0), uniform(faded)];
    const c = texture(colour).rgb;
    const { tilt, up, rough } = unpack(texture(detail));
    const plainTone = dot(c, vec3(0.3, 0.55, 0.15));
    const toned = mix(c, vec3(plainTone), grey).mul(tint);
    // Rain darkens everything; the sea keeps its edge wet.
    const washed = smoothstep(0.62, 0.12, positionWorld.y.sub(this.seaLevel)).mul(damp);
    const wet = max(washed, this.wetness.mul(smoothstep(0.1, 0.8, normalWorld.y).mul(0.7).add(0.3))).toVar();
    m.colorNode = toned.mul(mix(1, 0.46, wet));
    m.normalNode = normalMap(vec3(tilt.mul(0.5).add(0.5), up.mul(0.5).add(0.5)), vec2(relief, relief.negate()));
    m.roughnessNode = mix(clamp(rough, 0.35, 1), 0.28, wet.mul(0.85));
    return m;
  }

  /** Leaves, needles and grass: thin things that move in the wind and glow against the light. */
  leaf({ colour }, { tint: shade = [1, 1, 1], tall: height = 1, sway: loose = 1, round: soften = 0.6, keyColour, key }) {
    const m = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide }); // leaves barely shine
    const [tint, tall, sway, round] = [uniform(new THREE.Vector3(...shade)), uniform(height), uniform(loose), uniform(soften)];
    const s = texture(colour);
    const far = length(cameraPosition.sub(positionWorld));
    // Small leaves would fade away with distance, so they are held on to a little longer.
    const shape = s.a.mul(clamp(far.mul(0.022), 0, 0.75).add(1));
    m.opacityNode = clamp(shape.sub(0.5).div(max(fwidth(shape), 0.001)).add(0.5), 0, 1);
    m.alphaTest = 0.5;
    m.colorNode = s.rgb.mul(tint).mul(mix(1, 0.72, this.wetness));
    // Lit partly as single leaves and partly as one soft shape.
    const outward = normalize(vec3(positionGeometry.x, positionGeometry.y.sub(tall.mul(0.42)).mul(0.55).add(tall.mul(0.2)), positionGeometry.z));
    const soft = normalize(mix(normalLocal, outward, round));
    m.normalNode = cameraViewMatrix.transformDirection(soft);
    // Sunlight coming through from behind.
    const view = normalize(positionWorld.sub(cameraPosition));
    const through = clamp(dot(view, key), 0, 1).pow(3).mul(0.5).add(clamp(dot(soft, key).negate(), 0, 1).mul(0.1));
    m.emissiveNode = s.rgb.mul(vec3(0.9, 1, 0.5)).mul(keyColour).mul(through).mul(0.085);
    m.positionNode = this.swaying(tall, sway);
    return m;
  }

  /** Stiff at the root, loose at the tip, and never two alike. */
  swaying(tall, amount) {
    return Fn(() => {
      const up = clamp(positionGeometry.y.div(tall), 0, 1.2);
      const loose = up.mul(up).add(length(positionGeometry.xz).mul(0.12)).mul(amount);
      const place = positionLocal.x.mul(0.35).add(positionLocal.z.mul(0.27));
      const slow = sin(this.clock.mul(0.9).add(place));
      const quick = sin(this.clock.mul(3.1).add(place.mul(5)).add(positionLocal.y.mul(2.3)));
      const push = this.wind.mul(slow.mul(0.075).add(quick.mul(0.022)).add(this.wind.mul(0.07)));
      return positionLocal.add(vec3(push.mul(0.45), push.abs().mul(-0.12), push.negate()).mul(loose));
    })();
  }
}

/** Unpacks a compressed shape into ordinary numbers, in place. */
function plain(mesh) {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const from = mesh.geometry.getAttribute(name);
    const to = new Float32Array(from.count * size);
    for (let i = 0; i < from.count; i++) for (let k = 0; k < size; k++) to[i * size + k] = from.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(to, size));
  }
  g.setIndex(mesh.geometry.index.clone());
  g.applyMatrix4(mesh.matrixWorld);
  return g;
}
