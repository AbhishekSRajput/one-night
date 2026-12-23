// Sand, forest floor and rock, blended by where they would really be.
import * as THREE from 'three/webgpu';
import {
  Fn, If, cos, dFdx, dFdy, normalWorldGeometry, property, texture3D, cameraPosition, cameraViewMatrix, exp, length, clamp, float, max, mix, normalWorld, normalize, positionWorld, pow, reflect, sin, smoothstep,
  texture, uniform, vec2, vec3, dot, abs,
} from 'three/tsl';
import { GROUND, heightAt, inland } from '../nature/terrain.js';
import { relief } from './relief.js';
import { unpack } from './scans.js';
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

  /** Swaps in the scanned sand, forest floor and rock, blended where one grows over another. */
  dress({ sand, forest, leaves, rock }, scans, sky, heights) {
    const rgb = property('vec3', 'groundColour');
    const rough = property('float', 'groundRough');
    const tilt = property('vec2', 'groundTilt');
    const wetness = property('float', 'groundWet');
    const up = normalWorldGeometry;

    const mixGround = Fn(() => {
      const p = positionWorld;
      const [across, down] = [dFdx(p).toVar(), dFdy(p).toVar()];
      const patch = (scale) => texture(this.noise, p.xz.mul(scale));
      const broad = patch(1 / 37).toVar();
      const lumps = patch(1 / 6.1).toVar();
      const land = heights.at(p.xz).toVar();

      const steep = float(1).sub(up.y);
      const hilly = smoothstep(3.2, 6.2, p.y.add(lumps.a.mul(1.6)));
      const soil = smoothstep(15, 25, land.g.add(broad.r.sub(0.5).mul(18)).add(lumps.a.sub(0.5).mul(6)));
      const wF = max(soil, hilly).toVar();
      const wL = wF.mul(smoothstep(0.42, 0.72, broad.r.mul(0.6).add(lumps.r.mul(0.4)))).mul(0.85).toVar();
      const wR = smoothstep(0.2, 0.4, steep.add(lumps.a.sub(0.5).mul(0.2))).toVar();
      const wet = smoothstep(0.17, 0.01, p.y.sub(this.seaLevel).add(lumps.a.sub(0.5).mul(0.05))).mul(float(1).sub(wR.mul(0.6))).toVar();
      const smooth = smoothstep(5.5, 2.2, land.g).mul(float(1).sub(wF)).toVar(); // washed flat by the tide

      /** Reads one surface. Two turns are mixed so it never looks tiled. */
      const read = (surface, scale, coords, dx, dy, twice) => {
        const c = texture(surface.colour, coords.mul(scale)).grad(dx.mul(scale), dy.mul(scale)).toVar();
        const d = unpack(texture(surface.detail, coords.mul(scale)).grad(dx.mul(scale), dy.mul(scale)));
        const out = { rgb: c.rgb.toVar(), high: c.a.toVar(), tilt: d.tilt.toVar(), rough: d.rough.toVar() };
        if (twice) {
          const turn = (v) => vec2(v.x.mul(0.83).sub(v.y.mul(0.56)), v.x.mul(0.56).add(v.y.mul(0.83)));
          const other = turn(coords).mul(scale * 0.71).add(0.37);
          const mixer = smoothstep(0.42, 0.58, lumps.a.mul(0.5).add(broad.r.mul(0.5))).toVar();
          If(mixer.greaterThan(0.01), () => {
            const [ex, ey] = [turn(dx).mul(scale * 0.71), turn(dy).mul(scale * 0.71)];
            const c2 = texture(surface.colour, other).grad(ex, ey).toVar();
            const d2 = unpack(texture(surface.detail, other).grad(ex, ey));
            const back = vec2(d2.tilt.x.mul(0.83).add(d2.tilt.y.mul(0.56)), d2.tilt.y.mul(0.83).sub(d2.tilt.x.mul(0.56)));
            out.rgb.assign(mix(out.rgb, c2.rgb, mixer));
            out.high.assign(mix(out.high, c2.a, mixer));
            out.tilt.assign(mix(out.tilt, back, mixer));
            out.rough.assign(mix(out.rough, d2.rough, mixer));
          });
        }
        out.high.assign(out.high.sub(0.27).div(0.73));
        return out;
      };
      const flat = [p.xz, across.xz, down.xz];
      const grey = (c, amount) => mix(c, vec3(dot(c, vec3(0.32, 0.52, 0.16))), amount);
      // Whatever stands higher at the border shows through first.
      const over = (weight, high, under) => smoothstep(0, 0.32, weight.mul(1.5).sub(0.42).add(high.sub(under).mul(0.5)).clamp(0, 1)).mul(smoothstep(0, 0.08, weight));
      const height = float(0.5).toVar();
      rgb.assign(vec3(0.4));
      rough.assign(0.9);
      tilt.assign(vec2(0));

      If(wF.lessThan(0.98), () => {
        const s = read(sand, 1 / 2.9, ...flat, true);
        const lines = p.z.mul(17).add(p.x.mul(3.5)).add(broad.r.mul(46)).add(lumps.a.mul(7)).toVar();
        const rippled = smoothstep(0.44, 0.62, broad.r).mul(float(1).sub(wF)).mul(float(1).sub(wet)).mul(smoothstep(2, 6, land.g)).mul(float(1).sub(wR)).toVar();
        const pale = s.rgb.mul(vec3(1.62, 1.55, 1.46)).add(vec3(0.055, 0.045, 0.03));
        // Bleached sand, with the wind's ripples left in dry places.
        rgb.assign(mix(pale, mix(vec3(0.42, 0.345, 0.25), pale, 0.45), smooth).mul(sin(lines).mul(0.045).mul(rippled).add(1)));
        rough.assign(s.rough);
        tilt.assign(s.tilt.mul(0.75).add(vec2(0, rippled.mul(cos(lines)).mul(0.13))));
        height.assign(s.high);
      });
      If(wF.greaterThan(0.02), () => {
        const f = read(forest, 1 / 2.4, ...flat, true);
        const t = over(wF, f.high, height).toVar();
        rgb.assign(mix(rgb, grey(f.rgb, 0.18).mul(vec3(0.74, 0.72, 0.6)), t));
        rough.assign(mix(rough, f.rough, t));
        tilt.assign(mix(tilt, f.tilt.mul(1.15), t));
        height.assign(mix(height, f.high, t));
      });
      If(wL.greaterThan(0.03), () => {
        const l = read(leaves, 1 / 2.1, ...flat, false);
        const t = over(wL, l.high, height).toVar();
        rgb.assign(mix(rgb, grey(l.rgb, 0.4).mul(vec3(0.72, 0.68, 0.56)), t));
        rough.assign(mix(rough, l.rough, t));
        tilt.assign(mix(tilt, l.tilt.mul(1.1), t));
        height.assign(mix(height, l.high, t));
      });
      If(wR.greaterThan(0.02), () => {
        // Rock is wrapped round steep faces from the side.
        const side = abs(up.x).greaterThan(abs(up.z));
        const from = (v) => side.select(vec2(v.z, v.y.negate()), vec2(v.x, v.y.negate())).toVar();
        const r = read(rock, 1 / 4.6, from(p), from(across), from(down), false);
        const t = over(wR, r.high, height).toVar();
        rgb.assign(mix(rgb, grey(r.rgb, 0.62).mul(vec3(0.95, 0.98, 1.02)), t));
        rough.assign(mix(rough, r.rough, t));
        tilt.assign(mix(tilt, r.tilt.mul(1.25), t));
      });

      const rained = scans.wetness.mul(0.75);
      wetness.assign(wet);
      tilt.mulAssign(float(1).sub(max(wet, smooth.mul(0.6)).mul(0.75)));
      rough.assign(mix(clamp(rough, 0.55, 1), 0.32, max(wet, rained.mul(0.7))));
      return rgb.mul(broad.r.mul(0.3).add(0.86)).mul(mix(1, 0.44, max(wet, rained)));
    });

    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    m.colorNode = mixGround();
    m.roughnessNode = rough;
    m.normalNode = Fn(() => {
      // Lay the tilt onto the slope of the land.
      const across = normalize(vec3(up.y, up.x.negate(), 0));
      const away = normalize(vec3(0, up.z, up.y.negate()));
      return cameraViewMatrix.transformDirection(normalize(up.add(across.mul(tilt.x)).add(away.mul(tilt.y))));
    })();
    // Wet sand mirrors the sky.
    m.emissiveNode = Fn(() => {
      const shine = vec3(0).toVar();
      If(wetness.greaterThan(0.01), () => {
        const view = normalize(cameraPosition.sub(positionWorld));
        const bounce = reflect(view.negate(), normalize(mix(vec3(0, 1, 0), up, 0.4)));
        const edge = pow(clamp(float(1).sub(abs(view.y)), 0, 1), 4).mul(0.75).add(0.025);
        shine.assign(sky.reflected(normalize(vec3(bounce.x, max(bounce.y, 0.02), bounce.z))).mul(edge).mul(wetness));
      });
      return shine;
    })();
    this.mesh.material = m;
  }
}
