/**
 * Web Audio API 实时音频合成模块（src/audio.js）
 * 零外部音频文件，纯代码实时合成发动机锯齿波、螺旋桨 LFO 脉动、随速风噪、失速警报与过环音效。
 */
// All sounds are synthesised live with the Web Audio API, so there are no audio files to load.
export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Browsers only allow audio after a click or key press, so call this from one.
  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = (this.ctx = new AudioContextClass());

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(ctx.destination);
    this.noise = this.createNoiseBuffer(2);

    // Engine: a buzzy sawtooth plus a sub-octave, softened by a low-pass filter
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.osc = ctx.createOscillator();
    this.osc.type = 'sawtooth';
    this.osc.connect(this.engineFilter);
    this.sub = ctx.createOscillator();
    this.sub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    this.sub.connect(subGain).connect(this.engineFilter);

    // Propeller "thrum": wobble the engine volume at the blade-pass rate
    this.lfo = ctx.createOscillator();
    this.lfoDepth = ctx.createGain();
    this.lfoDepth.gain.value = 0;
    this.lfo.connect(this.lfoDepth).connect(this.engineGain.gain);

    // Wind: looping noise through a band-pass filter, louder with speed
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.8;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);

    // Stall warning horn
    this.horn = ctx.createOscillator();
    this.horn.type = 'square';
    this.horn.frequency.value = 520;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain).connect(this.master);

    for (const node of [this.osc, this.sub, this.lfo, wind, this.horn]) node.start();
  }

  createNoiseBuffer(seconds) {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  update({ throttle, speed, active, stall }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 0.3 + throttle * 0.7;
    const frequency = 45 + rpm * 85;
    this.osc.frequency.setTargetAtTime(frequency, t, 0.15);
    this.sub.frequency.setTargetAtTime(frequency / 2, t, 0.15);
    this.lfo.frequency.setTargetAtTime(frequency / 3, t, 0.15);
    this.engineFilter.frequency.setTargetAtTime(250 + rpm * 1100, t, 0.15);
    this.engineGain.gain.setTargetAtTime(active ? 0.08 + throttle * 0.1 : 0, t, 0.1);
    this.lfoDepth.gain.setTargetAtTime(active ? 0.03 : 0, t, 0.1);
    this.windGain.gain.setTargetAtTime(active ? Math.min(speed / 80, 1.2) * 0.22 : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(300 + speed * 14, t, 0.2);
    this.hornGain.gain.setTargetAtTime(active && stall ? 0.04 : 0, t, 0.03);
  }

  chime(final = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = final ? [784, 988, 1175, 1568] : [880, 1320];
    notes.forEach((frequency, i) => {
      const start = t + i * 0.09;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.6);
      osc.connect(gain).connect(this.master);
      osc.start(start);
      osc.stop(start + 0.65);
    });
  }

  crash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(70, t + 2.5);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.9, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 2.8);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t);
    source.stop(t + 3);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.6;
    return this.muted;
  }
}
