const TURN = 0.0022;

/** Keyboard and mouse. Uses pointer lock, or click-and-drag where the browser refuses it. */
export class Controls {
  constructor(canvas, { onKey, onUnlock }) {
    this.canvas = canvas;
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.facing = 0; // where the body points, in third person
    this.thirdPerson = true;
    this.enabled = false;

    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      this.keys.add(e.code);
      onKey(e.code, e);
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyE') onKey('KeyE-up', e);
    });
    addEventListener('blur', () => {
      if (this.keys.has('KeyE')) onKey('KeyE-up');
      this.keys.clear();
    });
    addEventListener('mousemove', (e) => {
      if (!this.enabled || !(this.locked || e.buttons & 1)) return;
      this.glide = null;
      this.yaw -= e.movementX * TURN;
      const [low, high] = this.thirdPerson ? [-1.1, 0.4] : [-1.3, 1.3];
      this.pitch = Math.max(low, Math.min(high, this.pitch - e.movementY * TURN));
    });
    canvas.addEventListener('click', () => this.enabled && this.lock());
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked && this.enabled) onUnlock();
    });
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  async lock(retry = true) {
    if (this.locked) return;
    try {
      await this.canvas.requestPointerLock();
    } catch {
      // Browsers refuse for about a second after Esc. Dragging still works meanwhile.
      if (retry) setTimeout(() => this.enabled && this.lock(false), 1400);
    }
  }

  start(yaw) {
    this.enabled = true;
    if (yaw !== undefined) {
      this.yaw = this.facing = yaw;
      this.pitch = this.thirdPerson ? -0.12 : 0;
    }
    this.lock();
  }

  stop() {
    this.enabled = false;
    this.keys.clear();
    if (this.locked) document.exitPointerLock();
  }

  /** Swings the camera gently round to a view, unless the mouse takes over. */
  glideTo(yaw, pitch) {
    this.glide = { yaw: this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)), pitch };
  }

  follow(seconds) {
    if (!this.glide) return;
    const t = 1 - Math.exp(-seconds * 1.8);
    this.yaw += (this.glide.yaw - this.yaw) * t;
    this.pitch += (this.glide.pitch - this.pitch) * t;
    if (Math.abs(this.glide.yaw - this.yaw) < 0.002) this.glide = null;
  }

  /** Turns the body smoothly: towards what it is working on, or else the way it walks. */
  turnBody(seconds, player, workSpot) {
    if (!this.thirdPerson) return void (this.facing = this.yaw);
    const { x, z } = this.move;
    let goal;
    if (workSpot) goal = Math.atan2(player.x - workSpot.x, player.z - workSpot.z);
    else if (x || z) goal = this.yaw - Math.atan2(x, z);
    else return;
    const turn = Math.atan2(Math.sin(goal - this.facing), Math.cos(goal - this.facing));
    this.facing += turn * (1 - Math.exp(-seconds * 14));
  }

  get move() {
    const on = (...codes) => codes.some((c) => this.keys.has(c));
    return {
      type: 'move',
      x: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'),
      z: on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'),
      run: on('ShiftLeft', 'ShiftRight'),
      yaw: this.yaw,
      face: this.facing,
    };
  }
}
