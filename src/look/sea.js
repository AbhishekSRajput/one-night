// Moving water: the tested waves, small ripples, reflections of the sky, and foam on the sand.
import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, clamp, cos, dot, exp, float, length, max, min, mix, normalize, positionLocal, pow, reflect, sin,
  smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { WAVES, seaLevelAt, seaStateAt } from '../nature/waves.js';
import { rippleSlopes } from './textures.js';

const [ACROSS, OUT] = [260, 260];

/** Small squares by the beach, growing towards the horizon. */
function fan() {
  const positions = new Float32Array((ACROSS + 1) * (OUT + 1) * 3);
  for (let j = 0, at = 0; j <= OUT; j++) {
    const v = j / OUT;
    const z = 6 + 85 * v + 2300 * v ** 5;
    for (let i = 0; i <= ACROSS; i++, at += 3) {
      const u = (i / ACROSS) * 2 - 1;
      positions[at] = Math.sign(u) * (95 * Math.abs(u) + (80 + z * 1.25) * Math.abs(u) ** 4);
      positions[at + 2] = z;
    }
  }
  const index = [];
  for (let j = 0; j < OUT; j++)
    for (let i = 0; i < ACROSS; i++) {
      const a = j * (ACROSS + 1) + i;
      const b = a + ACROSS + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(positions.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(index);
  return geometry;
}

export class Sea {
  constructor(scene, sky, heights, ground) {
    const { u } = sky;
    this.level = uniform(0);
    this.state = uniform(1);
    this.clock = uniform(0);
    this.turns = WAVES.map(() => uniform(0));
    const ripples = rippleSlopes();
    const lace = ground.noise;

    const flat = varying(positionLocal.xz, 'v_seaFlat');
    const shallowsAt = (xz) => smoothstep(0, 2.4, heights.at(xz).r.negate());
    const phase = (w, i, xz) => xz.x.mul(w.kx).add(xz.y.mul(w.kz)).sub(this.turns[i]);
    // Waves too small for the far, coarse part of the mesh fade out of its shape.
    const shown = (w, far) => exp(far.div((Math.PI * 2 * 13) / w.k).pow(2).negate());

    const material = new THREE.MeshBasicNodeMaterial({ transparent: true });
    material.positionNode = Fn(() => {
      const xz = positionLocal.xz;
      const far = length(xz.sub(cameraPosition.xz));
      let h = float(0);
      WAVES.forEach((w, i) => (h = h.add(sin(phase(w, i, xz)).mul(w.height).mul(shown(w, far)))));
      return vec3(positionLocal.x, h.mul(this.state).mul(shallowsAt(xz)).add(this.level), positionLocal.z);
    })();

    const surface = varying(material.positionNode.y, 'v_seaHeight');
    const paint = Fn(() => {
      const place = vec3(flat.x, surface, flat.y);
      const toEye = cameraPosition.sub(place);
      const far = length(toEye).toVar();
      const view = toEye.div(far).toVar();
      const depth = surface.sub(heights.at(flat).r).toVar();
      const shallows = shallowsAt(flat).toVar();

      const slope = vec2(0).toVar();
      WAVES.forEach((w, i) => {
        const c = cos(phase(w, i, flat)).mul(w.height).mul(exp(far.mul(-w.k / 260)));
        slope.addAssign(vec2(w.kx, w.kz).mul(c));
      });
      slope.mulAssign(this.state.mul(shallows.mul(0.85).add(0.15)));
      const small = (scale, dx, dz) => texture(ripples, flat.mul(scale).add(vec2(dx, dz).mul(this.clock))).rg.sub(0.502);
      const fine = small(1 / 9.7, 0.021, 0.034).add(small(1 / 4.1, -0.033, 0.047)).add(small(1 / 1.7, 0.05, 0.071).mul(0.7));
      slope.addAssign(fine.mul(0.3).mul(this.state.mul(0.6).add(0.4)).mul(exp(far.mul(-0.006))).mul(smoothstep(0, 0.5, depth).mul(0.75).add(0.25)));
      const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();

      // What the surface reflects. Far water is seen edge-on, so its average tilt lifts the reflection.
      const facing = clamp(dot(normal, view), 0.001, 1);
      const mirror = pow(float(1).sub(facing), 5).mul(0.98).add(0.02).mul(mix(1, 0.72, smoothstep(60, 900, far))).toVar();
      const r = reflect(view.negate(), normal);
      const up = normalize(vec3(r.x, max(r.y.abs(), 0.015).add(smoothstep(40, 700, far).mul(0.1)), r.z));
      const sheen = sky.reflected(up);

      // Glitter of the sun or moon.
      const half = normalize(view.add(u.key));
      const rough = mix(0.075, 0.2, smoothstep(10, 320, far)).add(this.state.mul(0.02));
      const a2 = rough.mul(rough).mul(rough).mul(rough);
      const nh = clamp(dot(normal, half), 0, 1);
      const spread = nh.mul(nh).mul(a2.sub(1)).add(1);
      const glint = a2.div(spread.mul(spread).mul(Math.PI)).mul(mirror.mul(0.9).add(0.05)).div(facing.mul(4).add(0.25));
      const sparkle = u.keyColour.rgb.mul(u.night.mul(5).add(1)).mul(min(glint, 24)).mul(smoothstep(-0.01, 0.04, u.key.y));

      // Light that goes in: sand seen through shallows, green-blue further out.
      const lit = u.dome.rgb.add(u.keyColour.rgb.mul(max(u.key.y, 0))).div(Math.PI).toVar();
      const seen = exp(max(depth, 0).mul(vec3(1.25, 0.42, 0.34)).negate());
      const sand = vec3(0.24, 0.19, 0.125).mul(lit).mul(seen);
      const body = vec3(0.006, 0.034, 0.04).mul(lit).mul(vec3(1).sub(exp(max(depth, 0).mul(-0.55))));
      const crest = vec3(0.01, 0.055, 0.045).mul(lit).mul(clamp(surface.sub(this.level).mul(2.4), 0, 1));
      const water = sand.add(body).add(crest);

      // Foam: a lacy edge that slides with the water, and lines where small waves tumble.
      const drift = vec2(this.clock.mul(0.02), this.clock.mul(-0.035));
      const web = texture(lace, flat.mul(0.42).add(drift)).b.mul(0.6).add(texture(lace, flat.mul(1.15).sub(drift.mul(1.7))).b.mul(0.4)).toVar();
      const patches = texture(lace, flat.mul(0.045).add(drift.mul(0.4))).r;
      const edge = smoothstep(0.13, 0.015, depth).mul(smoothstep(0.38, 0.62, web.add(patches.mul(0.35))));
      const rolling = sin(depth.mul(8.5).add(this.clock.mul(1.05)).add(patches.mul(9)).add(flat.x.mul(0.07)));
      const tumbling = smoothstep(0.72, 1, rolling).mul(smoothstep(0.95, 0.35, depth)).mul(smoothstep(0.08, 0.24, depth)).mul(smoothstep(0.42, 0.7, web.add(patches.mul(0.3))));
      const caps = smoothstep(0.24, 0.5, surface.sub(this.level)).mul(smoothstep(1.1, 1.5, this.state)).mul(smoothstep(0.5, 0.75, web)).mul(exp(far.mul(-0.01)));
      const foam = clamp(edge.mul(0.85).add(tumbling.mul(0.75)).add(caps.mul(0.6)), 0, 1);

      const colour = mix(water.mul(float(1).sub(mirror)).add(sheen.mul(mirror)).add(sparkle), vec3(0.8).mul(lit), foam);
      return vec4(colour, smoothstep(0, 0.05, depth).mul(0.92).add(smoothstep(0.05, 0.4, depth).mul(0.08)).max(foam.mul(smoothstep(-0.005, 0.01, depth))));
    });
    material.colorNode = paint();
    this.mesh = new THREE.Mesh(fan(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  update(time) {
    this.level.value = seaLevelAt(time);
    this.state.value = seaStateAt(time);
    this.clock.value = time;
    // Whole turns are dropped so the numbers stay small and exact however long you stay.
    WAVES.forEach((w, i) => (this.turns[i].value = (w.speed * time - w.start) % (Math.PI * 2)));
  }
}
