// Sand, forest floor and rock, blended by where they would really be.
import * as THREE from 'three/webgpu';
import {
  Fn, texture3D, cameraPosition, exp, length, clamp, float, max, mix, normalWorld, normalize, positionWorld, pow, reflect, sin, smoothstep,
  texture, uniform, vec2, vec3, dot, abs,
} from 'three/tsl';
import { GROUND, heightAt, inland } from '../nature/terrain.js';
import { relief } from './relief.js';
import { groundNoise } from './textures.js';

const { size, segments } = GROUND;

/** The height of the land as a picture, so the sea knows how deep it is. */
export function heightPicture(n = 384) {
  const data = new Uint16Array(n * n * 4);
  for (let j = 0, at = 0; j < n; j++)
    for (let i = 0; i < n; i++, at += 4) {
      const x = (i / (n - 1) - 0.5) * size;
      const z = (j / (n - 1) - 0.5) * size;
      data[at] = THREE.DataUtils.toHalfFloat(heightAt(x, z));
      data[at + 1] = THREE.DataUtils.toHalfFloat(inland(x, z));
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  const spot = (xz) => xz.div(size).add(0.5).mul((n - 1) / n).add(0.5 / n);
  return { texture: t, at: (xz) => texture(t, spot(xz)).level(0) };
}

export class Ground {
  constructor(scene, sky, heights) {
    this.noise = groundNoise();
    this.seaLevel = uniform(0);
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments).rotateX(-Math.PI / 2);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
    geometry.computeVertexNormals();

    const noise = (scale) => texture(this.noise, positionWorld.xz.mul(scale));
    const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    const land = heights.at(positionWorld.xz);
    const broad = noise(1 / 37);
    const lumps = noise(1 / 5.3);
    const grain = noise(1 / 0.9);
    const near = noise(1 / 0.37);
    const steep = float(1).sub(normalWorld.y);
    const clear = exp(length(cameraPosition.sub(positionWorld)).mul(-0.075)); // fine detail fades with distance

    const rocky = smoothstep(0.24, 0.4, steep.add(lumps.a.sub(0.5).mul(0.16)));
    const wooded = smoothstep(15, 27, land.g.add(broad.r.sub(0.5).mul(20)).add(lumps.a.sub(0.5).mul(5)));
    const hilly = smoothstep(3.4, 6.5, positionWorld.y.add(lumps.a.mul(1.6)));
    const wet = smoothstep(0.17, 0.01, positionWorld.y.sub(this.seaLevel).add(lumps.a.sub(0.5).mul(0.05))).mul(float(1).sub(rocky.mul(0.6)));
    this.wet = wet;

    // Ripples the wind leaves in dry sand, bent by the broad patches.
    const lines = sin(positionWorld.z.mul(17).add(positionWorld.x.mul(3.5)).add(broad.r.mul(46)).add(lumps.a.mul(7)));
    const rippled = smoothstep(0.42, 0.62, broad.r).mul(float(1).sub(wooded)).mul(float(1).sub(wet)).mul(smoothstep(2, 6, land.g));

    const sand = mix(vec3(0.4, 0.315, 0.215), vec3(0.52, 0.43, 0.31), broad.r).mul(near.g.mul(0.42).add(0.79))
      .mul(lines.mul(0.05).mul(rippled).add(1)).mul(mix(1, 0.72, smoothstep(0.6, 0.85, noise(1 / 1.9).b).mul(0.5)));
    const needles = mix(vec3(0.085, 0.055, 0.032), vec3(0.15, 0.1, 0.055), grain.g);
    const moss = mix(vec3(0.045, 0.062, 0.018), vec3(0.09, 0.11, 0.035), grain.g.mul(0.6).add(lumps.a.mul(0.4)));
    const forest = mix(needles, moss, smoothstep(0.47, 0.6, lumps.a.mul(0.6).add(broad.r.mul(0.4)))).mul(lumps.b.mul(0.45).add(0.72));
    const solid = texture3D(sky.noise, positionWorld.mul(0.13));
    const solidFine = texture3D(sky.noise, positionWorld.mul(0.46));
    const stone = mix(vec3(0.11, 0.105, 0.098), vec3(0.27, 0.255, 0.23), solid.r.mul(0.6).add(solidFine.r.mul(0.4))).mul(solidFine.g.mul(0.5).add(0.75));
    const grown = mix(stone, moss, smoothstep(0.55, 0.75, broad.r.add(normalWorld.y.sub(0.8))).mul(0.7));

    const dry = mix(mix(sand, forest, max(wooded, hilly)), grown, rocky);
    material.colorNode = dry.mul(mix(1, 0.42, wet));
    material.roughnessNode = mix(mix(float(0.95), 0.86, rocky), 0.34, wet);
    const dents = noise(1 / 2.3).a.mul(0.028); // scuffs and old footprints
    material.normalNode = relief(
      lines.mul(0.0055).mul(rippled).add(dents).add(lumps.a.mul(mix(0.03, 0.13, max(wooded, rocky)))).add(near.g.mul(0.0011)).add(grain.b.mul(mix(0.0015, 0.016, wooded))).add(solid.r.mul(0.5).add(solidFine.r.mul(0.16)).mul(rocky)).mul(mix(1, 0.2, wet)).mul(clear.mul(0.85).add(0.15)),
    );
    // Wet sand mirrors the sky.
    material.emissiveNode = Fn(() => {
      const view = normalize(cameraPosition.sub(positionWorld));
      const bounce = reflect(view.negate(), normalize(mix(vec3(0, 1, 0), normalWorld, 0.4)));
      const shine = pow(clamp(float(1).sub(abs(dot(view, vec3(0, 1, 0)))), 0, 1), 4).mul(0.75).add(0.025);
      return sky.reflected(normalize(vec3(bounce.x, max(bounce.y, 0.02), bounce.z))).mul(shine).mul(wet).mul(float(1).sub(rocky.mul(0.7)));
    })();
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }
}
