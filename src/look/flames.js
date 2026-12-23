// Fire as rising, tearing noise coloured by its heat, always turned to face you.
import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, clamp, cos, float, fract, hash, instanceIndex, length, mix, modelWorldMatrix, normalize, positionLocal, pow, sin,
  smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';

export class Flames {
  constructor(ground) {
    this.clock = uniform(0);
    this.size = uniform(1);
    this.glare = uniform(1);
    this.lean = uniform(new THREE.Vector2());
    this.group = new THREE.Group();
    const { noise } = ground;

    const upright = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
    upright.positionNode = Fn(() => {
      const middle = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
      const away = cameraPosition.sub(middle);
      const across = normalize(vec3(away.z, 0, away.x.negate()));
      const high = positionLocal.y;
      const wide = positionLocal.x.mul(this.size.mul(0.35).add(0.65));
      const bent = this.lean.mul(high.mul(high)).mul(0.7);
      return across.mul(wide).add(vec3(bent.x, high.mul(this.size), bent.y));
    })();
    upright.colorNode = Fn(() => {
      const p = uv();
      const t = this.clock;
      const wave = texture(noise, vec2(p.x.mul(0.16).add(0.37), p.y.mul(0.11).sub(t.mul(0.13)))).a.sub(0.5);
      const tear = texture(noise, vec2(p.x.mul(0.34).add(wave.mul(0.1)), p.y.mul(0.2).sub(t.mul(0.27)))).a;
      const lick = texture(noise, vec2(p.x.mul(0.75), p.y.mul(0.42).sub(t.mul(0.46)))).b;
      const x = p.x.sub(0.5).mul(2).add(wave.mul(p.y).mul(1.7));
      const body = float(1).sub(x.abs().div(pow(float(1).sub(p.y), 0.72).mul(0.82).add(0.02)));
      const heat = clamp(body.mul(1.25).add(tear.mul(1.35)).add(lick.mul(0.3)).sub(p.y.mul(1.15)).sub(0.72), 0, 1).mul(smoothstep(0, 0.1, p.y)).toVar();
      const colour = mix(vec3(0.75, 0.075, 0.004), vec3(1, 0.36, 0.045), smoothstep(0.05, 0.42, heat)).toVar();
      colour.assign(mix(colour, vec3(1, 0.74, 0.3), smoothstep(0.42, 0.95, heat)));
      return vec4(colour.mul(pow(heat, 1.15)).mul(this.glare).mul(1.9), 1);
    })();
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5, 6, 14).translate(0, 0.75, 0), upright);
    flame.frustumCulled = false;
    flame.renderOrder = 4;
    this.flame = flame;

    // Embers glowing between the logs.
    const bed = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    bed.colorNode = Fn(() => {
      const p = uv().sub(0.5);
      const spots = texture(noise, p.mul(0.35)).b;
      const pulse = sin(this.clock.mul(1.7).add(spots.mul(20))).mul(0.25).add(0.75);
      const glow = smoothstep(0.5, 0.12, length(p)).mul(smoothstep(0.35, 0.75, spots)).mul(pulse);
      return vec4(vec3(1, 0.17, 0.02).mul(glow).mul(this.glare).mul(1.3), 1);
    })();
    this.embers = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05).rotateX(-Math.PI / 2).translate(0, 0.05, 0), bed);
    this.embers.renderOrder = 3;

    // A few sparks drifting up.
    const spark = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const luck = (n) => hash(instanceIndex.add(n * 131));
    const life = fract(this.clock.mul(luck(1).mul(0.16).add(0.16)).add(luck(2)));
    const turn = luck(3).mul(6.3).add(life.mul(5));
    const path = vec3(
      cos(turn).mul(life.mul(0.4).add(0.1)).add(this.lean.x.mul(life.mul(1.8))),
      life.mul(luck(4).mul(1.6).add(1.5)).add(0.25),
      sin(turn).mul(life.mul(0.4).add(0.1)).add(this.lean.y.mul(life.mul(1.8))),
    );
    spark.positionNode = positionLocal.mul(float(1).sub(life).mul(this.size)).add(path);
    spark.colorNode = vec4(vec3(1, 0.34, 0.05).mul(this.glare).mul(2.4).mul(float(1).sub(life)), 1);
    this.sparks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.0085, 0), spark, 22);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 4;
    this.group.add(this.embers, flame, this.sparks);
  }

  update(seconds, size, glare, leanX, leanZ) {
    this.clock.value = seconds % 1000;
    this.size.value = size;
    this.glare.value = glare;
    this.lean.value.set(leanX, leanZ);
    this.group.visible = size > 0.02;
  }
}
