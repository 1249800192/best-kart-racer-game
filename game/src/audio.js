// Tangerine Turbo GP — synthesised WebAudio: engine, wind, item chimes.
// No audio files, no network. Everything is oscillators + filtered noise.

export class SoundDeck {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    // Engine: two detuned saws through a lowpass, pitch follows speed.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filter);
    this.engineOsc2.connect(filter);
    filter.connect(this.engineGain).connect(ctx.destination);
    this.engineOsc.start();
    this.engineOsc2.start();
    // Wind: looped noise buffer through a bandpass.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 700;
    band.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(band).connect(this.windGain).connect(ctx.destination);
    noise.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      if (this.muted) this.ctx.suspend();
      else this.ctx.resume();
    }
    return this.muted;
  }

  update(state) {
    if (!this.ctx || this.muted) return;
    const p = state.player;
    const racing = state.phase === 'racing' || state.phase === 'countdown';
    const speedPct = Math.min(1.3, p.speed / 10800);
    const rev = state.phase === 'countdown' ? 0.35 + Math.sin(state.time * 9) * 0.08 : speedPct;
    const freq = 55 + rev * 165 + (p.boost > 0 ? 38 : 0);
    const t = this.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.05);
    this.engineGain.gain.setTargetAtTime(racing ? 0.045 + speedPct * 0.05 : 0.012, t, 0.1);
    this.windGain.gain.setTargetAtTime(state.phase === 'racing' ? speedPct * speedPct * 0.06 : 0, t, 0.15);
  }

  blip(freq, dur = 0.12, type = 'sine', gain = 0.14, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  event(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'countBeep': this.blip(440, 0.16, 'square', 0.1); break;
      case 'go':
        this.blip(880, 0.4, 'square', 0.14);
        this.blip(1320, 0.4, 'sine', 0.1, null, 0.02);
        break;
      case 'itemPickup':
        this.blip(660, 0.09, 'sine', 0.12);
        this.blip(880, 0.09, 'sine', 0.12, null, 0.07);
        this.blip(1100, 0.12, 'sine', 0.12, null, 0.14);
        break;
      case 'itemReady': this.blip(1560, 0.14, 'triangle', 0.13); break;
      case 'boost': case 'driftBoost': case 'pad':
        this.blip(300, 0.42, 'sawtooth', 0.1, 980);
        break;
      case 'shield': this.blip(520, 0.3, 'sine', 0.12, 1040); break;
      case 'shieldBlock': this.blip(1180, 0.18, 'triangle', 0.14, 700); break;
      case 'peelDrop': this.blip(500, 0.16, 'sine', 0.1, 240); break;
      case 'spin': case 'rivalSpin':
        this.blip(900, 0.5, 'square', 0.09, 180);
        break;
      case 'bump': this.blip(140, 0.12, 'square', 0.12, 90); break;
      case 'overtake':
        this.blip(784, 0.1, 'triangle', 0.11);
        this.blip(1046, 0.14, 'triangle', 0.11, null, 0.08);
        break;
      case 'lap':
        this.blip(880, 0.12, 'triangle', 0.12);
        this.blip(1174, 0.16, 'triangle', 0.12, null, 0.1);
        break;
      case 'finalLap':
        [880, 880, 1174].forEach((f, i) => this.blip(f, 0.14, 'square', 0.1, null, i * 0.13));
        break;
      case 'finish':
        [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.blip(f, 0.22, 'triangle', 0.13, null, i * 0.15));
        break;
      default: break;
    }
  }
}
