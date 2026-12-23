import { currentGust } from './rules/game.js';
import { weatherAt } from './rules/calendar.js';
import { FIRE } from './rules/world.js';

/** Rough generated sound: enough to play by ear. Step 3 replaces it. */
export class Sound {
  constructor() {
    this.muted = false;
  }

  /** Browsers only allow sound after a click, so this runs from the Start button. */
  start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.surf = this.loop('lowpass', 420, 0.5);
    this.rain = this.loop('highpass', 2600, 0.5);
    this.wind = this.loop('bandpass', 320, 1.2);
    this.gust = this.loop('bandpass', 700, 3);
    this.nextCrackle = 0;
  }

  loop(type, frequency, q) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    Object.assign(filter, { type });
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const pan = this.ctx.createStereoPanner();
    source.connect(filter).connect(gain).connect(pan).connect(this.master);
    source.start(0, Math.random() * 2);
    return { filter, gain, pan };
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.7;
  }

  pause() {
    this.ctx?.suspend();
  }

  blip(frequency, length = 0.09, volume = 0.12, type = 'triangle', slide = 1) {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(frequency, t);
    o.frequency.exponentialRampToValueAtTime(frequency * slide, t + length);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + length);
  }

  event({ type, kind }) {
    if (!this.ctx) return;
    if (type.startsWith('take-')) this.blip(330);
    else if (type === 'stack' || type === 'feed') this.blip(170, 0.12, 0.2);
    else if (type === 'patch' || type === 'cook' || type === 'light') this.blip(440, 0.25, 0.14, 'triangle', 1.5);
    else if (type === 'refused') this.blip(190, 0.1, 0.05);
    else if (type === 'ping') {
      this.blip(kind === 'cold' ? 740 : 659, 0.22, 0.1, 'sine');
      setTimeout(() => this.blip(kind === 'cold' ? 622 : 880, 0.3, 0.1, 'sine'), 170);
    }
  }

  update(state, me, yaw) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const set = (param, value) => param.setTargetAtTime(value, now, 0.25);
    const { rain, wind } = weatherAt(state.time);
    const gust = currentGust(state);
    set(this.surf.gain.gain, 0.15 + 0.1 * wind);
    set(this.rain.gain.gain, rain * 0.075);
    set(this.wind.gain.gain, 0.02 + wind * 0.2);
    set(this.wind.filter.frequency, 300 + Math.sin(now * 0.4) * 70);
    // A gust is just the wind breathing in, from the side it comes from.
    set(this.gust.gain.gain, gust ? gust.strength * 0.4 : 0);
    set(this.gust.filter.frequency, 380 + (gust ? gust.strength * 260 : 0));
    if (gust) set(this.gust.pan.pan, 0.7 * (Math.cos(gust.angle) * Math.cos(yaw) - Math.sin(gust.angle) * Math.sin(yaw)));

    const near = Math.max(0, 1 - Math.hypot(me.x - FIRE.x, me.z - FIRE.z) / 14);
    if (state.fire.lit && near > 0 && now > this.nextCrackle) {
      this.nextCrackle = now + 0.05 + Math.random() * 0.25;
      this.blip(900 + Math.random() * 2200, 0.02, near * 0.09 * Math.random(), 'square');
    }
  }
}
