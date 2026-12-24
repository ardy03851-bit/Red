/* =============================================================================
 * audio.js — procedural soundscape. No audio files: noise beds, filters and
 * small envelopes generated with WebAudio. Starts only after a user gesture.
 * ========================================================================== */

import { clamp, clamp01 } from './math.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.volume = 0.8;
    this.musicVolume = 0.5;
    this._crackleAcc = 0;
    this._nextCrackle = 0.2;
    this._state = { wind: 0.1, rain: 0, fire: 0.2, night: 0, tension: 0 };
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18;
    this.comp.ratio.value = 3;
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVolume * 0.34;
    this.musicBus.connect(this.master);

    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.5;
    this.ambBus.connect(this.master);

    // ---- noise sources -----------------------------------------------------
    this.noiseBuf = this._makeNoise(3.0);
    this.brownBuf = this._makeBrownNoise(4.0);

    // wind: brown noise through a slowly sweeping lowpass
    this.windSrc = ctx.createBufferSource();
    this.windSrc.buffer = this.brownBuf;
    this.windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.06;
    this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.ambBus);
    this.windSrc.start();

    // rain: bright noise through a highpass
    this.rainSrc = ctx.createBufferSource();
    this.rainSrc.buffer = this.noiseBuf;
    this.rainSrc.loop = true;
    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = 'highpass';
    this.rainFilter.frequency.value = 1700;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.0;
    this.rainSrc.connect(this.rainFilter).connect(this.rainGain).connect(this.ambBus);
    this.rainSrc.start();

    // fire bed: bandpassed noise, gently modulated
    this.fireSrc = ctx.createBufferSource();
    this.fireSrc.buffer = this.noiseBuf;
    this.fireSrc.loop = true;
    this.fireFilter = ctx.createBiquadFilter();
    this.fireFilter.type = 'bandpass';
    this.fireFilter.frequency.value = 320;
    this.fireFilter.Q.value = 0.8;
    this.fireGain = ctx.createGain();
    this.fireGain.gain.value = 0.02;
    this.fireSrc.connect(this.fireFilter).connect(this.fireGain).connect(this.ambBus);
    this.fireSrc.start();

    // ---- ambient pad -------------------------------------------------------
    this.pad = ctx.createGain();
    this.pad.gain.value = 0.0001;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 700;
    this.padFilter.Q.value = 1.1;
    this.pad.connect(this.padFilter).connect(this.musicBus);
    this.padOscs = [];
    const chord = [55, 82.5, 110, 164.81];
    chord.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0.22 / (i + 1);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.03 + i * 0.017;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.09 / (i + 1);
      lfo.connect(lfoGain).connect(g.gain);
      lfo.start();
      osc.connect(g).connect(this.pad);
      osc.start();
      this.padOscs.push(osc);
    });
    this.pad.gain.setTargetAtTime(0.5, ctx.currentTime, 4);

    this.ready = true;
  }

  _makeNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _makeBrownNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.5;
    }
    return buf;
  }

  setVolume(v) {
    this.volume = clamp01(v);
    if (this.master) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.2);
  }

  setMusicVolume(v) {
    this.musicVolume = clamp01(v);
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicVolume * 0.34, this.ctx.currentTime, 0.3);
  }

  /** Drive the ambience from game state. */
  update(dt, state) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this._state;
    s.wind = state.wind;
    s.rain = state.rain;
    s.fire = state.fire;
    s.night = state.night;

    this.windGain.gain.setTargetAtTime(0.035 + s.wind * 0.24, t, 0.6);
    this.windFilter.frequency.setTargetAtTime(260 + s.wind * 780, t, 0.8);
    this.rainGain.gain.setTargetAtTime(s.rain * 0.11, t, 0.9);
    this.fireGain.gain.setTargetAtTime(0.012 + s.fire * 0.06, t, 0.35);
    this.padFilter.frequency.setTargetAtTime(320 + (1 - s.night) * 900, t, 3);
    if (this.padOscs.length) {
      const shift = s.night * 0.985 + (1 - s.night) * 1.0;
      for (let i = 0; i < this.padOscs.length; i++) {
        const base = [55, 82.5, 110, 164.81][i];
        this.padOscs[i].frequency.setTargetAtTime(base * shift, t, 4);
      }
    }

    // random crackles when there's fire nearby
    this._crackleAcc += dt;
    if (this._crackleAcc > 0.1) {
      this._crackleAcc = 0;
      if (Math.random() < 0.06 + s.fire * 0.5) this._crackle(s.fire);
    }
  }

  _crackle(amount) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.6 + Math.random() * 0.9;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 600 + Math.random() * 2600;
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    const dur = 0.03 + Math.random() * 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.03 + amount * 0.09, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.ambBus);
    src.start(t, Math.random() * 2, dur + 0.02);
  }

  play(name, opts = {}) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pan = typeof opts.pan === 'number' ? opts.pan : 0;

    const bus = ctx.createGain();
    bus.gain.value = 1;
    let panner = null;
    if (ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      bus.connect(panner).connect(this.sfxBus);
    } else {
      bus.connect(this.sfxBus);
    }

    const noiseBurst = (dur, type, freq, q, gain, rate = 1) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.playbackRate.value = rate;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(bus);
      src.start(t, Math.random(), dur + 0.05);
    };

    const tone = (freq, dur, type, gain, slideTo) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(bus);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    };

    switch (name) {
      case 'jump':
        noiseBurst(0.18, 'bandpass', 800, 1.2, 0.045, 1.4);
        tone(220, 0.16, 'sine', 0.035, 380);
        break;
      case 'land':
        noiseBurst(0.16, 'lowpass', 500, 0.7, 0.06, 0.7);
        break;
      case 'dash':
        noiseBurst(0.3, 'bandpass', 1200, 1.6, 0.075, 2.2);
        tone(420, 0.22, 'sawtooth', 0.02, 180);
        break;
      case 'pickup':
        tone(660, 0.18, 'triangle', 0.05, 990);
        tone(990, 0.26, 'sine', 0.03, 1320);
        noiseBurst(0.2, 'highpass', 3200, 0.8, 0.02, 1.6);
        break;
      case 'ignite':
        noiseBurst(0.9, 'lowpass', 1200, 0.9, 0.16, 0.9);
        noiseBurst(0.6, 'bandpass', 480, 1.4, 0.10, 0.7);
        tone(110, 1.0, 'sine', 0.06, 220);
        break;
      case 'hit':
        noiseBurst(0.34, 'bandpass', 900, 1.1, 0.13, 1.1);
        tone(180, 0.3, 'sawtooth', 0.05, 70);
        break;
      case 'wisp':
        tone(880, 0.4, 'sine', 0.05, 1760);
        noiseBurst(0.5, 'highpass', 2400, 0.9, 0.05, 1.9);
        break;
      case 'extinguish':
        noiseBurst(1.4, 'lowpass', 900, 0.8, 0.16, 0.5);
        tone(300, 1.3, 'sine', 0.06, 60);
        break;
      case 'dawn':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = f;
          const g = ctx.createGain();
          const st = t + i * 0.16;
          g.gain.setValueAtTime(0.0001, st);
          g.gain.exponentialRampToValueAtTime(0.05, st + 0.05);
          g.gain.exponentialRampToValueAtTime(0.0001, st + 1.6);
          osc.connect(g).connect(bus);
          osc.start(st);
          osc.stop(st + 1.7);
        });
        break;
      case 'click':
        tone(520, 0.08, 'triangle', 0.03, 380);
        break;
      case 'warning':
        tone(140, 0.5, 'sine', 0.06, 120);
        break;
      default:
        break;
    }
  }

  setNightIntensity(v) {
    if (!this.ready) return;
    this.pad.gain.setTargetAtTime(0.35 + v * 0.5, this.ctx.currentTime, 2);
  }
}
