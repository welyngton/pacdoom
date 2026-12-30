import { Rng } from './core/rng';

/** Sons gerados na hora pela Web Audio API, com eco de corredor: nenhum arquivo de som. */
class GameAudio {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private breath!: { gain: GainNode; pan: StereoPannerNode; osc: OscillatorNode; filter: BiquadFilterNode };
  private drone!: GainNode;
  private bite = false;

  /** Navegadores só liberam som depois de um toque ou tecla. */
  unlock(): void {
    if (!this.ctx) {
      if (!('AudioContext' in window)) return;
      const ctx = (this.ctx = new AudioContext());
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noise.getChannelData(0), rng = new Rng(4);
      for (let i = 0; i < data.length; i++) data[i] = rng.next() * 2 - 1;
      this.reverb(ctx, rng);
      this.ambience(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private reverb(ctx: AudioContext, rng: Rng): void {
    const length = Math.floor(ctx.sampleRate * 1.6), impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = impulse.getChannelData(c);
      for (let i = 0; i < length; i++) d[i] = (rng.next() * 2 - 1) * (1 - i / length) ** 3.2;
    }
    const hall = ctx.createConvolver();
    hall.buffer = impulse;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.35;
    this.wet.connect(hall).connect(this.master);
  }

  /** Zumbido grave do lugar e o rosnado do fantasma mais próximo, no lado em que ele está. */
  private ambience(ctx: AudioContext): void {
    this.drone = ctx.createGain();
    this.drone.gain.value = 0;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 170;
    for (const f of [41, 41.7, 61.6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(low);
      o.start();
    }
    const wind = ctx.createBufferSource(), band = ctx.createBiquadFilter(), windGain = ctx.createGain();
    wind.buffer = this.noise;
    wind.loop = true;
    band.type = 'bandpass';
    band.frequency.value = 260;
    band.Q.value = 0.8;
    windGain.gain.value = 0.35;
    wind.connect(band).connect(windGain).connect(this.drone);
    wind.start();
    low.connect(this.drone);
    this.drone.connect(this.master);

    const osc = ctx.createOscillator(), wobble = ctx.createOscillator(), depth = ctx.createGain();
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    osc.type = 'sawtooth';
    osc.frequency.value = 70;
    wobble.frequency.value = 5.5;
    depth.gain.value = 16;
    wobble.connect(depth).connect(osc.frequency);
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 2.5;
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(pan).connect(this.master);
    pan.connect(this.wet);
    osc.start();
    wobble.start();
    this.breath = { gain, pan, osc, filter };
  }

  /** `near` vai de 0 (longe) a 1 (colado); `side` de -1 a 1. */
  presence(playing: boolean, near: number, side: number, blue: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, b = this.breath;
    this.drone.gain.setTargetAtTime(playing ? 0.13 : 0.05, t, 0.4);
    b.gain.gain.setTargetAtTime(playing ? (blue ? 0.1 : near * near * 0.75) : 0, t, 0.08);
    b.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, side)), t, 0.08);
    b.osc.frequency.setTargetAtTime(blue ? 190 : 62 + near * 34, t, 0.1);
    b.filter.frequency.setTargetAtTime(blue ? 900 : 330 + near * 320, t, 0.1);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  private tone(wave: OscillatorType, from: number, to: number, time: number, volume: number, delay = 0): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + time);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + Math.min(0.012, time / 4));
    gain.gain.exponentialRampToValueAtTime(0.001, t + time);
    osc.connect(gain);
    gain.connect(this.master);
    gain.connect(this.wet);
    osc.start(t);
    osc.stop(t + time);
  }

  private burst(cutoff: number, time: number, volume: number, delay = 0, type: BiquadFilterType = 'lowpass'): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
    src.buffer = this.noise;
    filter.type = type;
    filter.frequency.setValueAtTime(cutoff, t);
    if (type === 'lowpass') filter.frequency.exponentialRampToValueAtTime(120, t + time);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + time);
    src.connect(filter).connect(gain);
    gain.connect(this.master);
    gain.connect(this.wet);
    src.start(t, Math.random() * 0.5);
    src.stop(t + time);
  }

  dot(): void {
    this.bite = !this.bite;
    if (this.bite) this.tone('triangle', 260, 560, 0.09, 0.32);
    else this.tone('triangle', 540, 240, 0.09, 0.32);
    this.burst(2400, 0.04, 0.09, 0, 'bandpass');
  }

  step(): void { this.burst(420, 0.07, 0.14); }
  power(): void { this.tone('sawtooth', 70, 420, 0.6, 0.2); this.tone('sine', 110, 880, 0.55, 0.25); this.burst(1800, 0.5, 0.25); }
  ghost(): void { this.tone('sawtooth', 900, 90, 0.45, 0.2); this.tone('square', 200, 1400, 0.35, 0.08, 0.05); this.burst(2600, 0.35, 0.4); }
  cherryShown(): void { [660, 880].forEach((f, i) => this.tone('sine', f, f, 0.25, 0.16, i * 0.13)); }
  cherry(): void { [784, 988, 1175, 1568].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.22, i * 0.07)); }
  life(): void { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.22, i * 0.09)); }
  click(): void { this.tone('sine', 520, 320, 0.06, 0.2); }
  ready(): void { [110, 110, 131, 98].forEach((f, i) => { this.tone('sawtooth', f, f, 0.34, 0.16, i * 0.42); this.tone('sine', f / 2, f / 2, 0.4, 0.4, i * 0.42); }); }

  death(): void {
    this.burst(900, 0.7, 0.7);
    for (let i = 0; i < 9; i++) this.tone('triangle', 720 - i * 62, 420 - i * 40, 0.17, 0.26, 0.15 + i * 0.15);
    this.tone('sawtooth', 120, 28, 1.5, 0.28);
  }

  clear(): void { [262, 330, 392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.32, 0.22, i * 0.11)); }
}

export const audio = new GameAudio();
