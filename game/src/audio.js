// Tangerine Turbo GP — synthesized sound effects (WebAudio, no assets).

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    return true;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone(freq, dur = 0.15, type = 'sine', vol = 0.25, slideTo = null, delay = 0) {
    if (!this.ensure() || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noise(dur = 0.25, vol = 0.18, delay = 0) {
    if (!this.ensure() || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0);
  }

  startEngine() {
    if (!this.ensure() || this.engineOsc) return;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    this.engineOsc.connect(filter).connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
  }

  setEngine(speedFrac, racing) {
    if (!this.engineOsc) return;
    const target = racing && !this.muted ? 0.05 + speedFrac * 0.05 : 0;
    this.engineGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    this.engineOsc.frequency.setTargetAtTime(55 + speedFrac * 165, this.ctx.currentTime, 0.06);
  }

  stopEngine() {
    if (this.engineOsc) {
      try { this.engineOsc.stop(); } catch { /* already stopped */ }
      this.engineOsc = null;
      this.engineGain = null;
    }
  }

  play(event) {
    switch (event) {
      case 'go': this.tone(880, 0.35, 'square', 0.2); break;
      case 'launch': this.tone(300, 0.4, 'sawtooth', 0.22, 900); this.noise(0.3, 0.12); break;
      case 'item': this.tone(660, 0.12, 'triangle', 0.25); this.tone(990, 0.16, 'triangle', 0.25, null, 0.09); break;
      case 'use:boost': case 'use:star': this.tone(240, 0.45, 'sawtooth', 0.2, 1100); this.noise(0.35, 0.14); break;
      case 'use:shield': this.tone(520, 0.3, 'sine', 0.25, 780); break;
      case 'use:banana': this.tone(700, 0.18, 'sine', 0.22, 350); break;
      case 'pad': this.tone(420, 0.25, 'square', 0.16, 840); break;
      case 'drift-boost': this.tone(500, 0.22, 'triangle', 0.2, 1000); break;
      case 'spin': this.tone(800, 0.5, 'sine', 0.25, 160); this.noise(0.3, 0.15); break;
      case 'lap': this.tone(784, 0.14, 'triangle', 0.25); this.tone(1047, 0.2, 'triangle', 0.25, null, 0.12); break;
      case 'finish':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.28, null, i * 0.16));
        break;
      case 'count': this.tone(440, 0.15, 'square', 0.18); break;
      case 'click': this.tone(600, 0.06, 'triangle', 0.15); break;
      default: break;
    }
  }
}
