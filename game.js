/*************************************************************************
 * 1. GAMEPIX SDK SAFE WRAPPER
 *************************************************************************/
const GamePixSafe = {
  _call(name, ...args) {
    try {
      const sdk = window.GamePix;
      if (!sdk || typeof sdk[name] !== 'function') return undefined;
      const result = sdk[name](...args);
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return result;
    } catch (e) { return undefined; }
  },
  loaded() { this._call('loaded'); },
  updateScore(s) { this._call('updateScore', s); },
  happyMoment() { this._call('happyMoment'); },
  silent: false,
  pause() { if (!this.silent) this._call('pause'); },
  resume() { if (!this.silent) this._call('resume'); },
  listen(onPause, onResume) {
    try {
      const sdk = window.GamePix;
      if (!sdk) return;
      const sub = typeof sdk.on === 'function' ? sdk.on.bind(sdk)
                : typeof sdk.addEventListener === 'function' ? sdk.addEventListener.bind(sdk) : null;
      if (!sub) return;
      ['pause', 'adStart', 'adStarted', 'interstitialStart'].forEach(n => { try { sub(n, onPause); } catch (e) {} });
      ['resume', 'adEnd', 'adEnded', 'adComplete', 'interstitialEnd'].forEach(n => { try { sub(n, onResume); } catch (e) {} });
    } catch (e) {}
  }
};

/*************************************************************************
 * 1B. PAUSABLE TIME: game clock, timers and the pause controller
 *************************************************************************/
const GameClock = {
  offset: 0, pausedAt: 0, paused: false,
  now() { return (this.paused ? this.pausedAt : performance.now()) - this.offset; },
  pause() { if (this.paused) return; this.paused = true; this.pausedAt = performance.now(); },
  resume() { if (!this.paused) return; this.offset += performance.now() - this.pausedAt; this.paused = false; }
};

const GameTimers = {
  list: new Map(), seq: 0,
  set(fn, ms) {
    const id = ++this.seq;
    const rec = { fn, remaining: Math.max(0, ms), start: 0, handle: 0 };
    this.list.set(id, rec);
    if (!Pause.active) this._arm(id, rec);
    return id;
  },
  _arm(id, rec) {
    rec.start = performance.now();
    rec.handle = setTimeout(() => { this.list.delete(id); rec.handle = 0; rec.fn(); }, rec.remaining);
  },
  clear(id) {
    const rec = this.list.get(id);
    if (!rec) return;
    clearTimeout(rec.handle);
    this.list.delete(id);
  },
  clearAll() {
    this.list.forEach(rec => clearTimeout(rec.handle));
    this.list.clear();
  },
  pauseAll() {
    const t = performance.now();
    this.list.forEach(rec => {
      if (!rec.handle) return;
      clearTimeout(rec.handle); rec.handle = 0;
      rec.remaining = Math.max(0, rec.remaining - (t - rec.start));
    });
  },
  resumeAll() {
    Array.from(this.list.entries()).forEach(([id, rec]) => { if (!rec.handle) this._arm(id, rec); });
  }
};

const Pause = {
  reasons: new Set(),
  get active() { return this.reasons.size > 0; },
  has(reason) { return this.reasons.has(reason); },
  add(reason) {
    if (this.reasons.has(reason)) return;
    const was = this.active;
    this.reasons.add(reason);
    this.refreshUI();
    if (!was) this.apply(true);
  },
  remove(reason) {
    if (!this.reasons.has(reason)) return;
    this.reasons.delete(reason);
    this.refreshUI();
    if (!this.active) this.apply(false);
  },
  apply(paused) {
    if (paused) {
      GameClock.pause();
      GameTimers.pauseAll();
      SoundFX.suspend();
      if (typeof PhoneVoice !== 'undefined') PhoneVoice.stop();
      document.body.classList.add('is-paused');
      try { Object.keys(keys).forEach(k => { keys[k] = false; }); } catch (e) {}
      const tip = document.getElementById('hover-tooltip');
      if (tip) tip.classList.add('hidden');
      GamePixSafe.pause();
    } else {
      GameClock.resume();
      GameTimers.resumeAll();
      SoundFX.resumeCtx();
      document.body.classList.remove('is-paused');
      GamePixSafe.resume();
    }
  },
  refreshUI() {
    const ov = document.getElementById('pause-overlay');
    if (ov) ov.classList.toggle('visible', this.reasons.has('menu'));
    const btn = document.getElementById('hud-pause-btn');
    if (btn) btn.setAttribute('aria-pressed', this.reasons.has('menu') ? 'true' : 'false');
  }
};

/*************************************************************************
 * 2. WEB AUDIO API PROCEDURAL SOUND ENGINE (Music, SFX & Ending Stingers)
 *************************************************************************/
const SoundFX = {
  ctx: null, out: null, musicBus: null, sfxBus: null, endingBus: null,
  muted: false,
  musicTimer: 0,
  musicStep: 0,
  musicRunning: false,
  endingNodes: [],

  init() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          this.ctx = new AC();
          this.out = this.ctx.createGain();
          this.out.gain.value = this.muted ? 0 : 1;
          this.out.connect(this.ctx.destination);

          this.musicBus = this.ctx.createGain();
          this.musicBus.gain.value = 0.28;
          this.musicBus.connect(this.out);

          this.sfxBus = this.ctx.createGain();
          this.sfxBus.gain.value = 1.0;
          this.sfxBus.connect(this.out);

          this.endingBus = this.ctx.createGain();
          this.endingBus.gain.value = 0.9;
          this.endingBus.connect(this.out);
        }
      }
      if (this.ctx && !Pause.active && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
      if (this.ctx && !this.musicRunning && !Pause.active) {
        this.startMusic();
      }
    } catch (e) {}
  },

  suspend() {
    try {
      if (this.ctx && this.ctx.state === 'running') {
        const p = this.ctx.suspend();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) {}
  },

  resumeCtx() {
    try {
      if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) {}
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.out && this.ctx) {
      this.out.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
    if (this.muted && typeof PhoneVoice !== 'undefined') PhoneVoice.stop();
    const icon = this.muted ? '🔇' : '🔊';
    ['cover-mute-icon', 'hud-mute-icon'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = icon;
    });
    ['cover-mute-btn', 'hud-mute-btn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.setAttribute('aria-pressed', this.muted ? 'true' : 'false');
    });
  },

  // --- Atmospheric New Year's Eve time-loop ambient loop ---
  startMusic() {
    if (!this.ctx || this.musicRunning) return;
    this.musicRunning = true;
    const chords = [
      [146.83, 220.00, 261.63, 329.63], // Dm7
      [130.81, 196.00, 246.94, 293.66], // Cmaj7add9
      [116.54, 174.61, 220.00, 261.63], // Bbmaj7
      [110.00, 164.81, 207.65, 246.94]  // Am(maj7) subtle tension
    ];
    const scheduleBar = () => {
      if (!this.musicRunning) return;
      if (this.ctx && !Pause.active && !this.muted && this.ctx.state === 'running') {
        const t = this.ctx.currentTime;
        const m = (typeof loopState !== 'undefined') ? loopState.inGameMinutes : 0;
        const tension = Math.min(1, Math.max(0, (m - 15) / 15));
        const notes = chords[this.musicStep % chords.length];

        notes.forEach((freq, idx) => {
          const o = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          const f = this.ctx.createBiquadFilter();
          o.type = idx === 0 ? 'triangle' : 'sine';
          o.frequency.setValueAtTime(freq, t);
          f.type = 'lowpass';
          f.frequency.setValueAtTime(420 + tension * 340, t);

          const peak = (idx === 0 ? 0.055 : 0.028) * (0.9 + tension * 0.35);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(peak, t + 1.4);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 4.4);

          o.connect(f); f.connect(g); g.connect(this.musicBus);
          o.start(t); o.stop(t + 4.5);
        });

        // Soft clockwork pulse during the final minutes before midnight
        if (m >= 24 && m < 30 && typeof loopState !== 'undefined' && loopState.phase === 'house') {
          this.playTick(m >= 29);
        }
        this.musicStep += 1;
      }
      this.musicTimer = window.setTimeout(scheduleBar, 4000);
    };
    scheduleBar();
  },

  stopMusic() {
    this.musicRunning = false;
    if (this.musicTimer) {
      clearTimeout(this.musicTimer);
      this.musicTimer = 0;
    }
  },

  // --- Sound Effects ---
  playTick(urgent = false) {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = urgent ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(urgent ? 980 : 620, t);
    g.gain.setValueAtTime(urgent ? 0.055 : 0.022, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.065);
  },

  playRing() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    [0, 0.25].forEach(d => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(740, t + d); o.frequency.setValueAtTime(880, t + d + 0.08);
      g.gain.setValueAtTime(0.06, t + d); g.gain.exponentialRampToValueAtTime(0.001, t + d + 0.22);
      o.connect(g); g.connect(this.sfxBus); o.start(t + d); o.stop(t + d + 0.23);
    });
  },

  playStep() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(98 + Math.random() * 28, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.055);
    g.gain.setValueAtTime(0.022, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.065);
  },

  playPickup() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    [587.33, 880.00, 1174.66].forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t + i * 0.065);
      g.gain.setValueAtTime(0.055, t + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.065 + 0.35);
      o.connect(g); g.connect(this.sfxBus);
      o.start(t + i * 0.065); o.stop(t + i * 0.065 + 0.38);
    });
  },

  playDrawerUnlock() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    const click = this.ctx.createOscillator(), cg = this.ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(1400, t);
    click.frequency.exponentialRampToValueAtTime(320, t + 0.05);
    cg.gain.setValueAtTime(0.04, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    click.connect(cg); cg.connect(this.sfxBus);
    click.start(t); click.stop(t + 0.06);

    const slide = this.ctx.createOscillator(), sg = this.ctx.createGain();
    slide.type = 'triangle';
    slide.frequency.setValueAtTime(160, t + 0.08);
    slide.frequency.exponentialRampToValueAtTime(95, t + 0.28);
    sg.gain.setValueAtTime(0.05, t + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    slide.connect(sg); sg.connect(this.sfxBus);
    slide.start(t + 0.08); slide.stop(t + 0.32);
  },

  playDialogueBlip() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(420 + Math.random() * 60, t);
    g.gain.setValueAtTime(0.015, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.05);
  },

  playChoiceClick() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(560, t);
    o.frequency.exponentialRampToValueAtTime(840, t + 0.06);
    g.gain.setValueAtTime(0.04, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.1);
  },

  playChime() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, t + i * 0.14);
      g.gain.setValueAtTime(0.06, t + i * 0.14); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 1.3);
      o.connect(g); g.connect(this.sfxBus); o.start(t + i * 0.14); o.stop(t + i * 0.14 + 1.4);
    });
  },

  playRewind() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(1400, t + 0.45);
    o.frequency.exponentialRampToValueAtTime(120, t + 1.0);
    g.gain.setValueAtTime(0.038, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 1.1);
  },

  playWarmChord() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    [261.63, 329.63, 392.00, 493.88].forEach(f => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.045, t + 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
      o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 3.6);
    });
  },

  playMidnightBell() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    [146.83, 220.0, 293.66, 440.0].forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = i === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(i === 0 ? 0.14 : 0.055, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6 - i * 0.35);
      o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 2.7);
    });
  },

  playRatchetTick(pitch = 1.0) {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(520 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(240 * pitch, t + 0.03);
    g.gain.setValueAtTime(0.024, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + 0.04);
  },

  playHeartbeatBoom() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    [0, 0.24].forEach((delay, idx) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(idx === 0 ? 115 : 88, t + delay);
      o.frequency.exponentialRampToValueAtTime(36, t + delay + 0.28);
      g.gain.setValueAtTime(idx === 0 ? 0.22 : 0.16, t + delay);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.34);
      o.connect(g); g.connect(this.sfxBus);
      o.start(t + delay); o.stop(t + delay + 0.36);
    });
  },

  playFireworkCrackle() {
    if (this.muted || !this.ctx || Pause.active) return;
    const t = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.45);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600 + Math.random() * 1400, t);
    filter.Q.setValueAtTime(1.2, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
    noise.connect(filter); filter.connect(g); g.connect(this.sfxBus);
    noise.start(t); noise.stop(t + 0.45);
  },

  // --- Distinct Ending Stingers ---
  stopEndingAudio() {
    this.endingNodes.forEach(n => {
      try { n.stop(); } catch (e) {}
    });
    this.endingNodes = [];
    if (this.endingBus && this.ctx) {
      const t = this.ctx.currentTime;
      this.endingBus.gain.cancelScheduledValues(t);
      this.endingBus.gain.setValueAtTime(0.9, t);
    }
  },

  playEndingStinger(type) {
    this.stopEndingAudio();
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const schedule = (freq, start, dur, wave = 'sine', vol = 0.08) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = wave;
      o.frequency.setValueAtTime(freq, t + start);
      g.gain.setValueAtTime(0.0001, t + start);
      g.gain.linearRampToValueAtTime(vol, t + start + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
      o.connect(g); g.connect(this.endingBus);
      o.start(t + start); o.stop(t + start + dur + 0.05);
      this.endingNodes.push(o);
    };

    if (type === 'bad') {
      schedule(220.00, 0.0, 2.8, 'triangle', 0.10);
      schedule(207.65, 0.45, 2.6, 'sine', 0.06);
      schedule(146.83, 0.9, 3.4, 'triangle', 0.12);
      schedule(110.00, 1.4, 3.8, 'sine', 0.08);
    } else if (type === 'secret') {
      [261.63, 329.63, 392.00, 493.88, 587.33].forEach((f, i) => {
        schedule(f, i * 0.22, 4.4 - i * 0.2, 'sine', 0.065);
      });
    } else if (type === 'clueless') {
      schedule(164.81, 0.0, 3.2, 'sine', 0.07);
      schedule(233.08, 0.35, 3.0, 'sine', 0.05);
      schedule(123.47, 0.8, 3.6, 'triangle', 0.07);
    } else {
      [246.94, 254.0, 185.0, 190.5].forEach((f, i) => {
        schedule(f, i * 0.16, 3.6, 'sawtooth', 0.025);
      });
      this.playRewind();
    }
  }
};

/*************************************************************************
 * 2B. VINTAGE BRASS CLOCK ANIMATION CONTROLLER (00:00 & REWIND)
 *************************************************************************/
const ClockAnim = {
  active: false, mode: 'midnight', startTime: 0, duration: 2400, rewindStartMinutes: 15,
  onComplete: null, rafId: null, timers: [], lastRatchet: 0, particles: [], shockwaves: [],
  fireworks: [], sparks: [], impactDone: false, canvas: null, ctx: null,
  init() { this.canvas = document.getElementById('clock-canvas'); this.ctx = this.canvas.getContext('2d'); },
  resize() {
    if (!this.canvas) this.init();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = w * dpr; this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  },
  playMidnight(onComplete) {
    if (this.active) return;
    this.impactDone = false; this.shockwaves = [];
    this.sparks = Array.from({ length: 64 }, () => {
      const a = Math.random() * Math.PI * 2, spd = 120 + Math.random() * 340;
      return { x: 0, y: 0, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 60, size: 1.8 + Math.random() * 3.5, color: Math.random() > 0.35 ? '#fde047' : (Math.random() > 0.5 ? '#f59e0b' : '#f87171'), life: 1.0, decay: 0.45 + Math.random() * 0.6 };
    });
    this.fireworks = [
      { delay: 0.32, x: 0.22, y: 0.26, color: '#fde047', triggered: false, pts: [] },
      { delay: 0.48, x: 0.78, y: 0.24, color: '#fb923c', triggered: false, pts: [] },
      { delay: 0.64, x: 0.5,  y: 0.18, color: '#f8fafc', triggered: false, pts: [] },
      { delay: 0.76, x: 0.34, y: 0.34, color: '#f59e0b', triggered: false, pts: [] }
    ];
    this.start('midnight', 3600, onComplete);
    SoundFX.playTick(true);
    const overlay = document.getElementById('clock-overlay');
    overlay.classList.remove('shake-now', 'shake-heavy');
    this.timers.push(GameTimers.set(() => { SoundFX.playHeartbeatBoom(); SoundFX.playMidnightBell(); overlay.classList.add('shake-heavy'); }, 620));
    this.timers.push(GameTimers.set(() => { SoundFX.playMidnightBell(); }, 1680));
  },
  playRewind(onComplete, fromInGameMinutes = 45) {
    if (this.active) return;
    this.rewindStartMinutes = Math.max(-29, Math.min(15, fromInGameMinutes - 30));
    this.particles = Array.from({ length: 46 }, (_, i) => ({ angle: (i / 46) * Math.PI * 2 + Math.random() * 0.3, radius: 0.25 + Math.random() * 0.55, speed: 1.8 + Math.random() * 2.8, size: 1.6 + Math.random() * 3.0, alpha: 0.35 + Math.random() * 0.6 }));
    this.start('rewind', 2600, onComplete);
    SoundFX.playRewind();
  },
  playParty(onComplete) {
    if (this.active) return;
    this.impactDone = false; this.shockwaves = [];
    this.sparks = Array.from({ length: 56 }, () => {
      const a = Math.random() * Math.PI * 2, spd = 110 + Math.random() * 300;
      return { x: 0, y: 0, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 60, size: 1.8 + Math.random() * 3.2, color: Math.random() > 0.4 ? '#fde047' : '#f59e0b', life: 1.0, decay: 0.45 + Math.random() * 0.6 };
    });
    this.fireworks = [
      { delay: 0.58, x: 0.20, y: 0.26, color: '#fde047', triggered: false, pts: [] },
      { delay: 0.65, x: 0.80, y: 0.24, color: '#fb923c', triggered: false, pts: [] },
      { delay: 0.72, x: 0.50, y: 0.16, color: '#f8fafc', triggered: false, pts: [] },
      { delay: 0.80, x: 0.34, y: 0.34, color: '#f59e0b', triggered: false, pts: [] }
    ];
    this.start('party', 7600, onComplete);
    SoundFX.playTick(false);
  },
  playRushHome(onComplete) {
    if (this.active) return;
    this.particles = Array.from({ length: 28 }, (_, i) => ({ angle: (i / 28) * Math.PI * 2 + Math.random() * 0.2, radius: 0.3 + Math.random() * 0.45, speed: 1.2 + Math.random() * 1.8, size: 1.4 + Math.random() * 2.4, alpha: 0.25 + Math.random() * 0.45 }));
    this.start('rush', 2200, onComplete);
    SoundFX.playTick(true);
  },
  start(mode, duration, onComplete) {
    if (!this.canvas) this.init();
    this.resize();
    this.active = true; this.mode = mode; this.duration = duration; this.startTime = GameClock.now(); this.lastRatchet = 0; this.onComplete = onComplete;
    const overlay = document.getElementById('clock-overlay');
    overlay.classList.remove('mode-midnight', 'mode-rewind', 'mode-party', 'shake-now', 'shake-heavy');
    overlay.classList.add('active', mode === 'midnight' ? 'mode-midnight' : (mode === 'party' ? 'mode-party' : 'mode-rewind'));
    const readout = document.getElementById('clock-readout-time'), sub = document.getElementById('clock-readout-sub');
    if (mode === 'party') { readout.textContent = '11:30 PM'; readout.style.color = '#fde68a'; sub.textContent = 'THE PARTY GOES ON...'; sub.style.color = '#fcd34d'; }
    else if (mode === 'midnight') { readout.textContent = '00:00'; readout.style.color = '#fecaca'; sub.textContent = 'TIME HAS RUN OUT'; sub.style.color = '#fca5a5'; }
    else if (mode === 'rush') { readout.textContent = '11:30 PM'; readout.style.color = '#fde68a'; sub.textContent = 'RUSHING HOME TO DAD...'; sub.style.color = '#fcd34d'; }
    else { readout.textContent = formatClock(this.rewindStartMinutes + 30); readout.style.color = '#fde68a'; sub.textContent = 'REWINDING TIME...'; sub.style.color = '#fcd34d'; }
    if (this.rafId) cancelAnimationFrame(this.rafId);
    const gen = this.gen = (this.gen || 0) + 1;
    const loop = () => {
      if (!this.active || gen !== this.gen) return;
      if (!Pause.active) this.render(GameClock.now());
      if (this.active && gen === this.gen) this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  },
  cancel() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null; this.gen = (this.gen || 0) + 1;
    this.timers.forEach(id => GameTimers.clear(id)); this.timers = [];
    this.active = false; this.onComplete = null;
    const overlay = document.getElementById('clock-overlay');
    if (overlay) overlay.classList.remove('active', 'mode-midnight', 'mode-rewind', 'mode-party', 'shake-now', 'shake-heavy');
  },
  drawClockDial(ctx, cx, cy, R, isRewind) {
    ctx.save();
    const bezelGrad = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.18);
    bezelGrad.addColorStop(0, '#5a4320'); bezelGrad.addColorStop(0.25, '#c4a259'); bezelGrad.addColorStop(0.55, '#8c6d32'); bezelGrad.addColorStop(0.85, '#b89448'); bezelGrad.addColorStop(1, '#3b2a12');
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.14, 0, Math.PI * 2); ctx.fillStyle = bezelGrad; ctx.fill();
    ctx.strokeStyle = 'rgba(40, 26, 8, 0.28)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.99, cy + Math.sin(a) * R * 0.99); ctx.lineTo(cx + Math.cos(a) * R * 1.12, cy + Math.sin(a) * R * 1.12); ctx.stroke(); }
    const dialGrad = ctx.createRadialGradient(cx, cy - R * 0.1, R * 0.1, cx, cy, R);
    dialGrad.addColorStop(0, isRewind ? 'rgba(255, 246, 214, 0.96)' : 'rgba(232, 224, 198, 0.94)');
    dialGrad.addColorStop(0.7, isRewind ? 'rgba(224, 198, 140, 0.92)' : 'rgba(196, 188, 160, 0.92)');
    dialGrad.addColorStop(1, 'rgba(98, 86, 62, 0.95)');
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2); ctx.fillStyle = dialGrad; ctx.fill();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI / 2, isHour = i % 5 === 0;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * (isHour ? 0.80 : 0.86), cy + Math.sin(a) * R * (isHour ? 0.80 : 0.86));
      ctx.lineTo(cx + Math.cos(a) * R * 0.93, cy + Math.sin(a) * R * 0.93);
      ctx.strokeStyle = '#18140f'; ctx.lineWidth = isHour ? Math.max(4, R * 0.022) : Math.max(1.5, R * 0.008); ctx.stroke();
    }
    ctx.fillStyle = '#15120d'; ctx.font = `800 ${Math.round(R * 0.145)}px "Inter", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let h = 1; h <= 12; h++) { const a = (h / 12) * Math.PI * 2 - Math.PI / 2; ctx.fillText(String(h), cx + Math.cos(a) * R * 0.68, cy + Math.sin(a) * R * 0.68); }
    ctx.restore();
  },
  drawHand(ctx, cx, cy, angle, length, width, color, alpha = 1) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(angle); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(-width * 0.9, 18); ctx.lineTo(-width * 0.35, -length); ctx.lineTo(width * 0.35, -length); ctx.lineTo(width * 0.9, 18); ctx.closePath(); ctx.fill(); ctx.restore();
  },
  render(now) {
    const ctx = this.ctx, w = window.innerWidth, h = window.innerHeight, p = Math.min(1, (now - this.startTime) / this.duration);
    ctx.clearRect(0, 0, w, h);
    const R = Math.min(w * 0.46, h * 0.72), cx = w * 0.5, cy = h * 0.76;
    this.drawClockDial(ctx, cx, cy, R, this.mode === 'rewind');
    let minAngle = 0, hrAngle = 0, secAngle = 0;
    if (this.mode === 'midnight') {
      const readoutEl = document.getElementById('clock-readout-time'), subEl = document.getElementById('clock-readout-sub');
      if (p < 0.18) {
        const eased = Math.pow(p / 0.18, 2); minAngle = (-6 + 6 * eased) * (Math.PI / 180); secAngle = (-18 + 18 * eased) * (Math.PI / 180);
        readoutEl.textContent = '00:00'; readoutEl.style.color = '#fecaca'; subEl.textContent = 'MIDNIGHT STRIKES...';
      } else {
        if (!this.impactDone) { this.impactDone = true; this.shockwaves.push({ r: R * 0.15, maxR: R * 1.85, alpha: 0.95, color: '#fde047', w: 12 }, { r: R * 0.08, maxR: R * 1.5, alpha: 0.85, color: '#ef4444', w: 8 }); }
        const shudder = Math.sin((p - 0.18) * Math.PI * 18) * Math.exp(-(p - 0.18) * 4.5) * 0.05; minAngle = shudder; secAngle = shudder * 2.0;
        if (p >= 0.42) { readoutEl.textContent = '12:00 AM • 2027'; readoutEl.style.color = '#fef08a'; subEl.textContent = 'HAPPY NEW YEAR 2027'; subEl.style.color = '#fde68a'; }
      }
      this.shockwaves.forEach(sw => { sw.r += (sw.maxR - sw.r) * 0.055; sw.alpha = Math.max(0, sw.alpha - 0.014); ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, sw.r, 0, Math.PI * 2); ctx.strokeStyle = sw.color; ctx.globalAlpha = sw.alpha; ctx.lineWidth = sw.w * sw.alpha; ctx.stroke(); ctx.restore(); });
      if (this.impactDone) this.sparks.forEach(sp => { sp.x += sp.vx * 0.016; sp.y += sp.vy * 0.016; sp.vy += 220 * 0.016; sp.life = Math.max(0, sp.life - sp.decay * 0.016); if (sp.life > 0) { ctx.save(); ctx.globalAlpha = sp.life; ctx.fillStyle = sp.color; ctx.beginPath(); ctx.arc(cx + sp.x, cy - R * 0.35 + sp.y, sp.size, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } });
      this.fireworks.forEach(fw => {
        if (p >= fw.delay && !fw.triggered) { fw.triggered = true; SoundFX.playFireworkCrackle(); fw.pts = Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2 + Math.random() * 0.2, spd = 65 + Math.random() * 145; return { x: 0, y: 0, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, life: 1.0 }; }); }
        if (fw.triggered) fw.pts.forEach(pt => { pt.x += pt.vx * 0.016; pt.y += pt.vy * 0.016; pt.vy += 70 * 0.016; pt.life = Math.max(0, pt.life - 0.018); if (pt.life > 0) { ctx.save(); ctx.globalAlpha = pt.life; ctx.fillStyle = fw.color; ctx.beginPath(); ctx.arc(fw.x * w + pt.x, fw.y * h + pt.y, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } });
      });
      this.drawHand(ctx, cx, cy, hrAngle, R * 0.56, R * 0.036, '#14110c', 1); this.drawHand(ctx, cx, cy, minAngle, R * 0.84, R * 0.028, '#14110c', 1); this.drawHand(ctx, cx, cy, secAngle, R * 0.88, R * 0.009, '#dc2626', 0.95);
    } else if (this.mode === 'party') {
      const readoutEl = document.getElementById('clock-readout-time'), subEl = document.getElementById('clock-readout-sub'), overlay = document.getElementById('clock-overlay');
      const pm = Math.min(1, p / 0.86), minutesVal = -30 + pm * 45;
      minAngle = (minutesVal / 60) * Math.PI * 2; hrAngle = (minutesVal / 720) * Math.PI * 2; secAngle = pm * Math.PI * 2 * 38;
      readoutEl.textContent = formatClock(Math.floor(minutesVal) + 30);
      if (pm < 1 && now - this.lastRatchet > (minutesVal < 0 ? 150 : 110)) { this.lastRatchet = now; SoundFX.playTick(minutesVal >= -5); }
      if (minutesVal >= 0 && !this.impactDone) { this.impactDone = true; SoundFX.playHeartbeatBoom(); SoundFX.playMidnightBell(); overlay.classList.add('shake-heavy'); this.shockwaves.push({ r: R * 0.15, maxR: R * 1.85, alpha: 0.95, color: '#fde047', w: 12 }, { r: R * 0.08, maxR: R * 1.5, alpha: 0.85, color: '#fb923c', w: 8 }); }
      subEl.textContent = !this.impactDone ? 'THE PARTY GOES ON...' : (pm < 1 ? 'HAPPY NEW YEAR 2027' : '12:15 AM • THE NEW YEAR HAS BEGUN');
      subEl.style.color = !this.impactDone ? '#fcd34d' : (pm < 1 ? '#fde68a' : '#fef08a');
      this.shockwaves.forEach(sw => { sw.r += (sw.maxR - sw.r) * 0.055; sw.alpha = Math.max(0, sw.alpha - 0.014); ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, sw.r, 0, Math.PI * 2); ctx.strokeStyle = sw.color; ctx.globalAlpha = sw.alpha; ctx.lineWidth = sw.w * sw.alpha; ctx.stroke(); ctx.restore(); });
      if (this.impactDone) this.sparks.forEach(sp => { sp.x += sp.vx * 0.016; sp.y += sp.vy * 0.016; sp.vy += 220 * 0.016; sp.life = Math.max(0, sp.life - sp.decay * 0.016); if (sp.life > 0) { ctx.save(); ctx.globalAlpha = sp.life; ctx.fillStyle = sp.color; ctx.beginPath(); ctx.arc(cx + sp.x, cy - R * 0.35 + sp.y, sp.size, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } });
      this.fireworks.forEach(fw => {
        if (p >= fw.delay && !fw.triggered) { fw.triggered = true; SoundFX.playFireworkCrackle(); fw.pts = Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2 + Math.random() * 0.2, spd = 65 + Math.random() * 145; return { x: 0, y: 0, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, life: 1.0 }; }); }
        if (fw.triggered) fw.pts.forEach(pt => { pt.x += pt.vx * 0.016; pt.y += pt.vy * 0.016; pt.vy += 70 * 0.016; pt.life = Math.max(0, pt.life - 0.018); if (pt.life > 0) { ctx.save(); ctx.globalAlpha = pt.life; ctx.fillStyle = fw.color; ctx.beginPath(); ctx.arc(fw.x * w + pt.x, fw.y * h + pt.y, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } });
      });
      if (pm < 1) this.drawHand(ctx, cx, cy, minAngle - 0.06, R * 0.84, R * 0.028, '#f59e0b', 0.12);
      this.drawHand(ctx, cx, cy, hrAngle, R * 0.56, R * 0.036, '#14110c', 1); this.drawHand(ctx, cx, cy, minAngle, R * 0.84, R * 0.028, '#14110c', 1); this.drawHand(ctx, cx, cy, secAngle, R * 0.88, R * 0.009, '#dc2626', 0.95);
    } else if (this.mode === 'rush') {
      const eased = 1 - Math.pow(1 - p, 2.6), minutesVal = -30 + eased * 15;
      minAngle = (minutesVal / 60) * Math.PI * 2; hrAngle = (minutesVal / 720) * Math.PI * 2; secAngle = eased * Math.PI * 6;
      document.getElementById('clock-readout-time').textContent = `11:${String(60 + Math.round(minutesVal)).padStart(2, '0')} PM`;
      if (now - this.lastRatchet > Math.max(70, 180 - eased * 95)) { this.lastRatchet = now; SoundFX.playTick(p > 0.65); }
      for (let trail = 2; trail >= 1; trail--) { const ta = trail * 0.07; this.drawHand(ctx, cx, cy, minAngle - ta, R * 0.84, R * 0.028, '#f59e0b', 0.14 * (3 - trail) * 0.6); this.drawHand(ctx, cx, cy, secAngle - ta * 2.0, R * 0.88, R * 0.009, '#fde047', 0.18 * (3 - trail) * 0.6); }
      this.drawHand(ctx, cx, cy, hrAngle, R * 0.56, R * 0.036, '#14110c', 1); this.drawHand(ctx, cx, cy, minAngle, R * 0.84, R * 0.028, '#14110c', 1); this.drawHand(ctx, cx, cy, secAngle, R * 0.88, R * 0.009, '#b45309', 0.95);
    } else {
      const eased = 1 - Math.pow(1 - p, 2.2), startMin = this.rewindStartMinutes, minutesVal = startMin - eased * (startMin + 30);
      minAngle = (minutesVal / 60) * Math.PI * 2; hrAngle = (minutesVal / 720) * Math.PI * 2; secAngle = -eased * Math.PI * 10;
      const displayMin = Math.round(minutesVal);
      document.getElementById('clock-readout-time').textContent = displayMin >= 0 ? `12:${String(displayMin).padStart(2, '0')} AM` : `11:${String(60 + displayMin).padStart(2, '0')} PM`;
      if (now - this.lastRatchet > 95) { this.lastRatchet = now; SoundFX.playRatchetTick(0.85 + eased * 0.65); }
      this.particles.forEach(pt => { const a = pt.angle - eased * pt.speed * Math.PI * 2.2, r = R * (pt.radius + 0.12 * Math.sin(eased * 6 + pt.angle)); ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, pt.size, 0, Math.PI * 2); ctx.fillStyle = `rgba(253, 224, 71, ${pt.alpha * (1 - p * 0.35)})`; ctx.fill(); });
      for (let trail = 3; trail >= 1; trail--) { const ta = trail * 0.085; this.drawHand(ctx, cx, cy, minAngle + ta, R * 0.84, R * 0.028, '#f59e0b', 0.14 * (4 - trail) * 0.6); this.drawHand(ctx, cx, cy, secAngle + ta * 2.4, R * 0.88, R * 0.009, '#fde047', 0.18 * (4 - trail) * 0.6); }
      this.drawHand(ctx, cx, cy, hrAngle, R * 0.56, R * 0.036, '#14110c', 1); this.drawHand(ctx, cx, cy, minAngle, R * 0.84, R * 0.028, '#14110c', 1); this.drawHand(ctx, cx, cy, secAngle, R * 0.88, R * 0.009, '#b45309', 0.95);
    }
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.045, 0, Math.PI * 2); ctx.fillStyle = '#c4a259'; ctx.fill();
    if (p >= 1) { this.active = false; document.getElementById('clock-overlay').classList.remove('active', 'mode-midnight', 'mode-rewind', 'mode-party', 'shake-now', 'shake-heavy'); if (this.onComplete) this.onComplete(); }
  }
};

/*************************************************************************
 * 3. GAME STATE (Persistent vs Loop State)
 *************************************************************************/
let manualOpen = false;
const CLUELESS_IDLE_LOOPS = 3, HOLD_WALKAWAY_LIMIT = 4, SAVE_DAD_LIMIT = 3, HOLD_STAY_RADIUS = 2.1, HOLD_UNTIL_MINUTES = 45;
const persistentState = { loopCount: 1, hasSeenStopwatch: false, hasReadMythology: false, hasDecodedLetters: false, idleLoops: 0, holdWalkAways: 0, saveDadCount: 0 };
function resetPersistentState() { persistentState.loopCount = 1; persistentState.hasSeenStopwatch = false; persistentState.hasReadMythology = false; persistentState.hasDecodedLetters = false; persistentState.idleLoops = 0; persistentState.holdWalkAways = 0; persistentState.saveDadCount = 0; }
function newLoopState(phase) { return { phase, inGameMinutes: 0, hasKey: false, hidMedication: false, isHoldingHand: false, zukaState: 'praying', triggeredMedDialogue: false, triggeredMidnightDeath: false, triggeredUrgentChime: false, rewinding: false, helpedDad: false, zukaToBedEarly: false, bedArriveBy: 0, zukaOnBed: false, sceneLock: false }; }
let loopState = newLoopState('cover');
function resetLoopState() { closingToken++; loopState = newLoopState('phone'); }
function keyFound() { return loopState.hasKey || persistentState.hasSeenStopwatch; }
function allCluesFound() { return keyFound() && persistentState.hasReadMythology && persistentState.hasDecodedLetters && persistentState.hasSeenStopwatch; }
function hasMeaningfulProgress() { return keyFound() || loopState.helpedDad || persistentState.hasReadMythology || persistentState.hasDecodedLetters || persistentState.hasSeenStopwatch; }

let closingToken = 0;
function playClosingScene(lines, endingType, reason = '') { playScene(lines, () => { if (loopState.phase !== 'ending') triggerEnding(endingType, reason); }); }
function playScene(lines, onFinish = null) {
  const token = ++closingToken; let finished = false; loopState.sceneLock = true; pendingInteract = null; playerPath = [];
  const finish = () => { if (finished || token !== closingToken) return; finished = true; loopState.sceneLock = false; hideDialogue(); if (onFinish) onFinish(); };
  showConversation(lines, finish);
  const schedule = () => {
    const left = convoQueue.length;
    GameTimers.set(() => {
      if (finished || token !== closingToken) return;
      if (manualOpen) { schedule(); return; }
      if (convoQueue.length === left) { if (left > 0) advanceDialogue(); else { finish(); return; } }
      schedule();
    }, 3400);
  };
  schedule();
}
function resetClueProgress() { persistentState.hasSeenStopwatch = false; persistentState.hasReadMythology = false; persistentState.hasDecodedLetters = false; }
function abortActivity() {
  GameTimers.clearAll(); ClockAnim.cancel(); Storybook.abort(); StoryCutscene.abort();
  SoundFX.stopEndingAudio(); PhoneVoice.stop();
  closingToken++; pendingInteract = null; playerPath = []; fireworkGlowTimer = 0; hideDialogue();
  const flash = document.getElementById('rewind-flash'); if (flash) flash.classList.remove('active');
  ['ending-screen', 'phone-overlay', 'game-hud'].forEach(id => document.getElementById(id).classList.add('hidden'));
}
function fullRestart() { abortActivity(); resetPersistentState(); document.getElementById('ending-screen').classList.add('hidden'); startPhoneIntro(); }
function quitToTitle() { abortActivity(); resetPersistentState(); loopState = newLoopState('cover'); updateClueBadges(); document.getElementById('cover-screen').classList.remove('hidden'); }

function triggerRunBackTime(fromEnding = false) {
  if (loopState.rewinding || ClockAnim.active || loopState.sceneLock) return;
  SoundFX.init();
  if (!fromEnding) {
    persistentState.idleLoops = hasMeaningfulProgress() ? 0 : persistentState.idleLoops + 1;
    if (persistentState.idleLoops >= CLUELESS_IDLE_LOOPS) {
      playClosingScene([['Igawa', '"Dad...? Dad, please... what is happening? Why won\'t you wake up?"'], ['Igawa', '"I don\'t understand any of this... Somebody tell me what I\'m supposed to do!"']], 'clueless');
      return;
    }
  }
  loopState.rewinding = true;
  const startMinutes = fromEnding ? 45 : loopState.inGameMinutes, lostProgress = hasMeaningfulProgress();
  hideDialogue();
  if (fromEnding) document.getElementById('ending-screen').classList.add('hidden');
  else showDialogue('Igawa', lostProgress ? '"No... not again! The watch—it\'s pulling me back! Everything I found is slipping away..." (Your clues fade. The quest begins again.)' : '"No... not again! The watch—it\'s pulling me back!"');
  ClockAnim.playRewind(() => {
    const flash = document.getElementById('rewind-flash'); flash.classList.add('active');
    GameTimers.set(() => {
      flash.classList.remove('active'); resetClueProgress(); persistentState.loopCount += 1;
      if (persistentState.loopCount > 4) triggerEnding('crazy', 'loops'); else startPhoneIntro();
    }, 650);
  }, startMinutes);
}

function showDialogue(speaker, text, choices = null) {
  SoundFX.playDialogueBlip();
  convoQueue = []; convoDone = null;
  document.getElementById('dialogue-close-btn').textContent = 'Close ✕';
  document.getElementById('dialogue-speaker').textContent = speaker;
  const noteEl = document.getElementById('dialogue-note'), noteMatch = /^([\s\S]*?)\s*\(([^()]+)\)\s*$/.exec(text);
  if (noteMatch && noteMatch[1].trim().length > 0) {
    document.getElementById('dialogue-text').textContent = noteMatch[1];
    document.getElementById('dialogue-note-text').textContent = `(${noteMatch[2]})`;
    noteEl.classList.remove('hidden');
  } else { document.getElementById('dialogue-text').textContent = text; noteEl.classList.add('hidden'); }
  const portraitEl = document.getElementById('dialogue-portrait-art');
  if (/^\s*mr\.?\s*zuka/i.test(speaker)) { portraitEl.src = './mr.zuka.png'; portraitEl.alt = 'Mr. Zuka'; }
  else { portraitEl.src = './mr.igawa.png'; portraitEl.alt = 'Igawa'; }
  const box = document.getElementById('dialogue-box'); box.classList.remove('hidden'); box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
  const menu = document.getElementById('choice-menu');
  if (choices && choices.length > 0) {
    menu.innerHTML = '';
    choices.forEach(c => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = c.primary ? 'dlg-choice primary' : 'dlg-choice';
      const diamond = document.createElement('span'); diamond.className = 'dlg-diamond';
      const label = document.createElement('span'); label.className = 'dlg-choice-label'; label.textContent = c.label.replace(/\s*▸\s*$/, '');
      btn.appendChild(diamond); btn.appendChild(label);
      if (c.primary) {
        const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        chev.setAttribute('class', 'dlg-chevron'); chev.setAttribute('viewBox', '0 0 24 24'); chev.setAttribute('fill', 'none'); chev.setAttribute('stroke', '#fff1c9'); chev.setAttribute('stroke-width', '3.2'); chev.setAttribute('stroke-linecap', 'round'); chev.setAttribute('stroke-linejoin', 'round');
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M9 5l7 7-7 7'); chev.appendChild(p); btn.appendChild(chev);
      }
      btn.addEventListener('click', () => { SoundFX.playChoiceClick(); c.action(); });
      menu.appendChild(btn);
    });
    menu.classList.remove('hidden');
  } else menu.classList.add('hidden');
}

function hideDialogue() {
  convoQueue = []; convoDone = null;
  document.getElementById('dialogue-close-btn').textContent = 'Close ✕';
  document.getElementById('dialogue-box').classList.add('hidden');
  document.getElementById('choice-menu').classList.add('hidden');
}
let convoQueue = [], convoDone = null;
function showConversation(lines, onDone = null) {
  const [first, ...rest] = lines; showDialogue(first[0], first[1]); convoQueue = rest; convoDone = onDone;
  document.getElementById('dialogue-close-btn').textContent = rest.length ? 'Next ▸' : 'Close ✕';
}
function advanceDialogue() {
  SoundFX.playChoiceClick();
  if (convoQueue.length === 0) { const done = convoDone; hideDialogue(); if (done) done(); return; }
  const [next, ...rest] = convoQueue, done = convoDone; showDialogue(next[0], next[1]); convoQueue = rest; convoDone = done;
  document.getElementById('dialogue-close-btn').textContent = rest.length ? 'Next ▸' : 'Close ✕';
}
function formatClock(minutesFrom1130) {
  const total = 23 * 60 + 30 + Math.floor(minutesFrom1130), h24 = Math.floor(total / 60) % 24, m = total % 60;
  return `${h24 % 12 === 0 ? 12 : h24 % 12}:${String(m).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
}
function updateClueBadges() {
  const setBadge = (id, active) => {
    const el = document.getElementById(id); if (!el) return;
    if (active) { el.classList.remove('text-slate-400'); el.classList.add('text-amber-300'); el.style.borderColor = 'rgba(245, 185, 66, 0.75)'; el.style.background = 'rgba(245, 185, 66, 0.16)'; }
    else { el.classList.add('text-slate-400'); el.classList.remove('text-amber-300'); el.style.borderColor = ''; el.style.background = ''; }
  };
  setBadge('badge-key', keyFound()); setBadge('badge-myth', persistentState.hasReadMythology); setBadge('badge-letters', persistentState.hasDecodedLetters); setBadge('badge-watch', persistentState.hasSeenStopwatch);
  updateQuestCard();
}
function updateQuestCard() {
  let title, objective;
  if (loopState.isHoldingHand) { title = 'Stay Beside Dad'; objective = 'Do not let go. Stay with him until 12:15 AM.'; }
  else if (allCluesFound()) { title = 'Stay With Dad'; objective = loopState.zukaOnBed ? 'Choose: Hold My Hand, or try to Save Dad.' : 'Wait for Dad to settle into bed, then go to his side.'; }
  else if (loopState.helpedDad && !keyFound()) { title = 'Find the Key'; objective = 'Dad said a key holds every answer. Search the house.'; }
  else if (!persistentState.hasReadMythology) { title = 'Investigate the Ancient Books'; objective = "Find the hidden clue in Dad's study."; }
  else if (!persistentState.hasDecodedLetters) { title = 'Decode the Strange Letters'; objective = 'Use the Celestial Cipher to read the letters.'; }
  else if (!loopState.hasKey) { title = 'Find the Brass Key'; objective = 'Look under the kitchen Teapot.'; }
  else { title = 'Open the Locked Drawer'; objective = 'Use the small brass key on the drawer.'; }
  const titleEl = document.getElementById('quest-title'), objEl = document.getElementById('quest-objective'), card = document.getElementById('quest-card');
  if (!titleEl || !objEl || !card) return;
  if (titleEl.textContent !== title) { titleEl.textContent = title; objEl.textContent = objective; card.classList.remove('quest-updated'); void card.offsetWidth; card.classList.add('quest-updated'); }
  else if (objEl.textContent !== objective) objEl.textContent = objective;
}

/*************************************************************************
 * 5. EXPRESSIVE PHONE CALL VOICEOVER, INTRO PHONE CALL & ENDINGS
 *************************************************************************/
const PhoneVoice = {
  supported: typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined',
  token: 0,

  stop() {
    this.token += 1;
    if (!this.supported) return;
    try { window.speechSynthesis.cancel(); } catch (e) {}
  },

  _pickVoice(profile) {
    if (!this.supported) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    const en = voices.filter(v => /^en/i.test(v.lang));
    const pool = en.length ? en : voices;
    const match = pool.find(v => profile.prefer.test(v.name));
    return match || pool[0];
  },

  _profileFor(speaker) {
    if (/friend/i.test(speaker)) {
      return { pitch: 1.18, rate: 1.14, volume: 0.9, prefer: /daniel|alex|fred|mark|david|google us english/i };
    }
    if (/unknown/i.test(speaker)) {
      return { pitch: 0.72, rate: 0.84, volume: 0.88, prefer: /george|arthur|oliver|thomas|google uk english male/i };
    }
    return { pitch: 1.02, rate: 1.04, volume: 0.95, prefer: /aaron|nathan|sam|ryan|google us english/i };
  },

  speakLines(lines) {
    this.stop();
    if (!this.supported || SoundFX.muted || Pause.active || !lines || !lines.length) return;
    const myToken = this.token;
    let i = 0;

    const speakNext = () => {
      if (myToken !== this.token || SoundFX.muted || Pause.active || i >= lines.length) return;
      const [speaker, rawText] = lines[i++];
      const text = rawText.replace(/\([^)]*\)/g, '').replace(/["“”]/g, '').trim();
      if (!text) { speakNext(); return; }

      try {
        const utter = new SpeechSynthesisUtterance(text);
        const profile = this._profileFor(speaker);
        const voice = this._pickVoice(profile);
        if (voice) utter.voice = voice;
        utter.pitch = profile.pitch;
        utter.rate = profile.rate;
        utter.volume = profile.volume;
        utter.onend = () => { if (myToken === this.token) setTimeout(speakNext, 260); };
        utter.onerror = () => { if (myToken === this.token) speakNext(); };
        window.speechSynthesis.speak(utter);
      } catch (e) {}
    };

    speakNext();
  }
};

function startPhoneIntro() {
  resetLoopState(); updateClueBadges(); hideDialogue();
  document.getElementById('game-hud').classList.add('hidden');
  document.getElementById('phone-overlay').classList.remove('hidden');
  document.getElementById('phone-meta').textContent = `11:30 PM • New Year's Eve 2026 • Loop ${persistentState.loopCount}/4`;
  SoundFX.playRing();

  const lines = {
    1: [
      ['Friend (background)', '"Hey Igawa! Come on man, countdown\'s in thirty minutes, put the phone away!"'],
      ['Unknown Caller', '"Igawa... listen carefully. Before midnight strikes, let go of the one you love."'],
      ['Igawa', '"Who is this? How did you get my number? ...Hello?" (Line goes dead)']
    ],
    2: [
      ['Igawa', '"11:30... No, I just saw him—he wasn\'t breathing! Why am I back here?!"'],
      ['Unknown Caller', '"You cannot outrun the hour, my son. Only understand it."'],
      ['Igawa', '"Wait—that voice... Dad?!"']
    ],
    3: [
      ['Igawa', '"I\'m not losing him again. There has to be something inside the house I missed."'],
      ['Unknown Caller', '"Look closer at what I left behind, Igawa. Do not fight the clock."']
    ],
    4: [
      ['Igawa', '"Again?! No, no, no—why won\'t anything I do keep him alive?!"'],
      ['Unknown Caller', '"If you refuse to let go, you will trap yourself in 2026 forever..."']
    ]
  };
  const chosen = lines[Math.min(persistentState.loopCount, 4)];
  const speakerClass = (spk) => /igawa/i.test(spk) ? 'spk-igawa' : (/unknown/i.test(spk) ? 'spk-unknown' : 'spk-friend');
  document.getElementById('phone-overlay').classList.remove('call-ended');
  document.getElementById('phone-dialogue-box').innerHTML = chosen.map(([spk, txt], i) => `
    <div class="call-row" style="animation-delay:${i * 0.35}s">
      <div class="call-name ${speakerClass(spk)}">${spk}:</div>
      <div class="call-bubble">${txt}</div>
    </div>`).join('');
  PhoneVoice.speakLines(chosen);
}

function enterHouseAt1145() {
  PhoneVoice.stop();
  document.getElementById('phone-overlay').classList.add('hidden');
  ClockAnim.playRushHome(() => {
    document.getElementById('game-hud').classList.remove('hidden');
    loopState.phase = 'house'; loopState.inGameMinutes = 15; loopState.zukaState = 'praying';
    resetPositionsForLoop();
    if (persistentState.loopCount === 1) {
      showConversation([
        ['Igawa', '"Dad? I\'m home! The party was loud, and I couldn\'t stop thinking about you. Are you feeling okay?"'],
        ['Mr. Zuka', '"Igawa? Back already? Come in, come in. You ought to be out celebrating at your age, not checking on an old man."'],
        ['Igawa', '"Celebrating can wait. I just wanted to see you tonight."'],
        ['Mr. Zuka', '"Hm. Then keep me company. It is a quiet night, and I do not mind the company."']
      ]);
    } else if (persistentState.loopCount === 2) {
      showConversation([
        ['Igawa', '"Dad, I\'m home. Please, take it easy tonight. Don\'t go running around the house, and tell me if anything hurts."'],
        ['Mr. Zuka', '"You sound as though you have seen a ghost, Igawa. Always rushing... hold the ones you love in your heart, and appreciate every moment."']
      ]);
    } else {
      showConversation([
        ['Igawa', '"Dad... I\'m here. I\'m not going anywhere this time."'],
        ['Mr. Zuka', '"Then sit. Breathe. Whatever is troubling you, it will keep for a minute."']
      ]);
    }
  });
}

/*************************************************************************
 * 5B. "STAY WITH FRIENDS" PATH
 *************************************************************************/
const StoryCutscene = {
  rafId: 0, running: false, startedAt: 0, lastCaption: '', fired: new Set(), onComplete: null, overlay: null,
  caption(text) {
    if (text === this.lastCaption) return; this.lastCaption = text;
    const el = document.getElementById('story-caption'); el.classList.remove('caption-in'); void el.offsetWidth; el.textContent = text; el.classList.add('caption-in');
  },
  setShot(name) {
    const ov = this.overlay; if (!ov) return;
    ov.classList.remove('shot-establish', 'shot-walk', 'shot-arrive', 'shot-door', 'shot-room', 'shot-reveal', 'shot-hand', 'shot-face', 'shot-wide');
    ov.classList.add(`shot-${name}`);
  },
  fire(key, callback) { if (this.fired.has(key)) return; this.fired.add(key); callback(); },
  play(onComplete) {
    this.stop(); this.running = true; this.onComplete = onComplete || null; this.overlay = document.getElementById('story-overlay'); this.startedAt = GameClock.now(); this.lastCaption = ''; this.fired.clear();
    const ov = this.overlay; ov.classList.remove('inside', 'walking', 'arrived', 'door-open', 'enter-room', 'kneel', 'dim', 'flatline', 'cinematic-bars', 'shot-establish', 'shot-walk', 'shot-arrive', 'shot-door', 'shot-room', 'shot-reveal', 'shot-hand', 'shot-face', 'shot-wide');
    document.getElementById('story-fade').style.opacity = '0'; document.getElementById('lamp-glow').style.opacity = ''; document.getElementById('room-dark').style.opacity = ''; void ov.offsetWidth;
    ov.classList.add('active', 'cinematic-bars', 'walking'); this.setShot('establish');
    this.caption('JANUARY 1, 2027. The celebrations had ended, but Igawa was still on his way home.');
    const tick = () => {
      if (!this.running) return;
      if (Pause.active) { this.rafId = requestAnimationFrame(tick); return; }
      const t = (GameClock.now() - this.startedAt) / 1000;
      if (t >= 0.1) this.fire('establish', () => this.setShot('establish'));
      if (t >= 1.0) this.fire('walk', () => { this.setShot('walk'); this.caption('The streets were quiet. Only the distant echo of fireworks remained.'); });
      if (t >= 5.8) this.fire('arrive', () => { ov.classList.add('arrived'); ov.classList.remove('walking'); this.setShot('arrive'); this.caption('Something felt wrong. The front door was already unlocked.'); SoundFX.playTick(true); });
      if (t >= 7.0) this.fire('door', () => { ov.classList.add('door-open'); this.setShot('door'); this.caption('Igawa hesitated, then slowly pushed the door open...'); });
      if (t >= 9.0) this.fire('room', () => { ov.classList.add('inside', 'enter-room'); this.setShot('room'); this.caption('The house was far too silent. "Dad...? Are you awake?"'); });
      if (t >= 13.0) this.fire('reveal', () => { this.setShot('reveal'); this.caption('A small light was still burning beside the bed. Mr. Zuka did not move.'); });
      if (t >= 17.0) this.fire('hand', () => { ov.classList.add('dim'); this.setShot('hand'); this.caption('Mr. Zuka lay still in bed. His hand was already cold.'); SoundFX.playHeartbeatBoom(); });
      if (t >= 21.0) this.fire('face', () => { ov.classList.add('kneel', 'flatline'); this.setShot('face'); this.caption('Igawa: "Dad...? I\'m sorry I\'m late. Happy New Year..."'); });
      if (t >= 25.0) this.fire('breakdown', () => { this.caption('Igawa: "No... no, Dad... please... I should have been here."'); SoundFX.playMidnightBell(); });
      if (t >= 29.0) this.fire('wide', () => { this.setShot('wide'); this.caption('The room stayed silent. The new year had begun without him.'); document.getElementById('story-fade').style.opacity = '0.18'; });
      if (t >= 32.0) { document.getElementById('story-fade').style.opacity = '1'; this.finish(this.onComplete); return; }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  },
  stop() { if (this.rafId) cancelAnimationFrame(this.rafId); this.rafId = 0; this.running = false; this.fired.clear(); },
  abort() { this.stop(); this.onComplete = null; const ov = this.overlay || document.getElementById('story-overlay'); if (ov) ov.classList.remove('active', 'walking', 'arrived', 'door-open', 'inside', 'enter-room', 'kneel', 'dim', 'flatline', 'cinematic-bars', 'shot-establish', 'shot-walk', 'shot-arrive', 'shot-door', 'shot-room', 'shot-reveal', 'shot-hand', 'shot-face', 'shot-wide'); document.getElementById('story-fade').style.opacity = '0'; },
  finish(onComplete) { if (!this.running) return; this.stop(); const ov = this.overlay || document.getElementById('story-overlay'); ov.classList.remove('active', 'walking', 'arrived', 'door-open', 'inside', 'enter-room', 'kneel', 'dim', 'flatline', 'cinematic-bars', 'shot-establish', 'shot-walk', 'shot-arrive', 'shot-door', 'shot-room', 'shot-reveal', 'shot-hand', 'shot-face', 'shot-wide'); document.getElementById('story-fade').style.opacity = '0'; if (onComplete) onComplete(); }
};

const Storybook = {
  pages: Array.from({ length: 8 }, (_, i) => `./bad-ending/page-${String(i + 1).padStart(2, '0')}.jpg`),
  totalMs: 20000, flipMs: 850, running: false, index: 0, els: [], onComplete: null, autoTimer: 0, capTimer: 0, barRaf: 0, startedAt: 0, lastFlip: 0, preloaded: false,
  preload() { if (this.preloaded) return; this.preloaded = true; this.pages.forEach(src => { const im = new Image(); im.src = src; }); },
  pageMs() { return this.totalMs / this.pages.length; },
  play(onComplete) {
    this.stop(); this.running = true; this.onComplete = onComplete || null; this.index = 0; this.lastFlip = 0; this.startedAt = GameClock.now();
    const ov = document.getElementById('storybook-overlay'), book = document.getElementById('sb-book'), dots = document.getElementById('sb-dots');
    book.innerHTML = ''; dots.innerHTML = '';
    this.els = this.pages.map((src, i) => {
      const page = document.createElement('div'); page.className = 'sb-page'; page.style.zIndex = String(this.pages.length - i);
      const img = document.createElement('img'); img.src = src; img.alt = `Story page ${i + 1}`; img.draggable = false;
      page.appendChild(img); book.appendChild(page); dots.appendChild(document.createElement('span')); return page;
    });
    this.updateDots(); const bar = document.querySelector('#sb-timer i'); bar.style.width = '0%';
    ov.classList.add('active'); void ov.offsetWidth; ov.classList.add('visible'); SoundFX.playTick(false);
    this.scheduleAuto(); this.capTimer = GameTimers.set(() => this.finish(), this.totalMs);
    const tickBar = () => { if (!this.running) return; bar.style.width = `${Math.min(100, ((GameClock.now() - this.startedAt) / this.totalMs) * 100)}%`; this.barRaf = requestAnimationFrame(tickBar); };
    this.barRaf = requestAnimationFrame(tickBar);
  },
  scheduleAuto() { GameTimers.clear(this.autoTimer); this.autoTimer = GameTimers.set(() => this.next(), this.pageMs()); },
  updateDots() { Array.from(document.getElementById('sb-dots').children).forEach((d, i) => d.classList.toggle('on', i === this.index)); },
  next() {
    if (!this.running || Pause.active) return;
    const now = performance.now(); if (now - this.lastFlip < 350) return; this.lastFlip = now;
    if (this.index >= this.pages.length - 1) { this.finish(); return; }
    this.els[this.index].classList.add('turned'); this.index += 1; this.updateDots(); SoundFX.playTick(false);
    if (this.index === 5) SoundFX.playHeartbeatBoom(); if (this.index === this.pages.length - 1) SoundFX.playMidnightBell();
    this.scheduleAuto();
  },
  stop() { this.running = false; GameTimers.clear(this.autoTimer); GameTimers.clear(this.capTimer); if (this.barRaf) cancelAnimationFrame(this.barRaf); this.autoTimer = 0; this.capTimer = 0; this.barRaf = 0; },
  abort() { this.stop(); this.onComplete = null; const ov = document.getElementById('storybook-overlay'); ov.classList.remove('visible', 'active'); document.getElementById('sb-book').innerHTML = ''; },
  finish() { if (!this.running) return; this.stop(); const ov = document.getElementById('storybook-overlay'); ov.classList.remove('visible'); const done = this.onComplete; this.onComplete = null; GameTimers.set(() => { ov.classList.remove('active'); document.getElementById('sb-book').innerHTML = ''; if (done) done(); }, 500); }
};

function stayWithFriends() {
  PhoneVoice.stop();
  if (loopState.phase !== 'phone' || ClockAnim.active) return;
  loopState.phase = 'party';
  document.getElementById('phone-overlay').classList.add('hidden');
  document.getElementById('game-hud').classList.add('hidden');
  Storybook.preload();
  ClockAnim.playParty(() => { loopState.phase = 'cutscene'; Storybook.play(() => triggerEnding('bad')); });
}

function triggerEnding(type, reason = '') {
  loopState.phase = 'ending'; loopState.sceneLock = false; loopState.isHoldingHand = false; closingToken++; hideDialogue();
  PhoneVoice.stop();
  document.getElementById('phone-overlay').classList.add('hidden');
  document.getElementById('game-hud').classList.add('hidden');
  const screen = document.getElementById('ending-screen');
  screen.classList.remove('hidden', 'theme-bad', 'theme-secret', 'theme-crazy', 'theme-clueless');
  const badge = document.getElementById('ending-badge'), titleContainer = document.getElementById('ending-title-container'), textEl = document.getElementById('ending-text');
  GamePixSafe.happyMoment();
  SoundFX.playEndingStinger(type);

  if (type === 'bad') {
    screen.classList.add('theme-bad'); badge.textContent = 'ENDING 1 — BAD ENDING'; badge.style.color = '#fde68a';
    titleContainer.innerHTML = `<h2 class="font-title text-2xl sm:text-4xl font-extrabold tracking-wider bg-gradient-to-b from-rose-200 via-rose-300 to-rose-500 bg-clip-text text-transparent drop-shadow-[0_3px_14px_rgba(244,63,94,0.45)]">MISSED MIDNIGHT</h2>`;
    textEl.textContent = 'Igawa stayed at the party as fireworks lit up 2027. When he finally walked through his front door at 12:15 AM, the house was cold and silent. His father had already passed away. He never got to say goodbye.';
    GamePixSafe.updateScore(100);
  } else if (type === 'secret') {
    screen.classList.add('theme-secret'); badge.textContent = 'ENDING 2 — SECRET ENDING'; badge.style.color = '#fef08a';
    titleContainer.innerHTML = `<h2 class="morph-hold absolute font-title text-2xl sm:text-4xl font-extrabold text-amber-200 tracking-wider drop-shadow-[0_3px_16px_rgba(253,224,71,0.55)]">HOLD MY HAND</h2><h2 class="morph-letgo absolute font-title text-2xl sm:text-4xl font-extrabold text-amber-50 tracking-[0.28em] drop-shadow-[0_3px_18px_rgba(253,224,71,0.7)]">LET GO</h2>`;
    textEl.textContent = 'Igawa never let go. He stayed beside his father through the stroke of midnight and the quiet minutes after it, until at 12:15 AM Mr. Zuka dissolved into warm golden light, ascending to keep the wheels of time turning forever. Igawa held his father\'s lingering warmth—finally understanding that love means knowing when to let go.';
    GamePixSafe.updateScore(1000);
  } else if (type === 'clueless') {
    screen.classList.add('theme-clueless'); badge.textContent = 'ENDING 4 — CLUELESS ENDING'; badge.style.color = '#bfdbfe';
    titleContainer.innerHTML = `<h2 class="font-title text-2xl sm:text-4xl font-extrabold tracking-wider bg-gradient-to-b from-sky-100 via-sky-200 to-slate-400 bg-clip-text text-transparent drop-shadow-[0_2px_12px_rgba(125,160,210,0.35)]">WITHOUT A CLUE</h2>`;
    textEl.textContent = 'Night after night, Igawa rushed home to his father and watched him slip away, never knowing why. He never opened a single book, never read a single letter, never asked the right question. When the clock struck midnight the third time, all he could do was hold a cold hand and wonder what he had missed.';
    GamePixSafe.updateScore(50);
  } else {
    screen.classList.add('theme-crazy'); badge.textContent = 'ENDING 3 — CRAZY ENDING'; badge.style.color = '#cbd5e1';
    titleContainer.innerHTML = `<h2 class="font-title text-2xl sm:text-4xl font-extrabold tracking-wider bg-gradient-to-b from-slate-100 via-slate-300 to-slate-500 bg-clip-text text-transparent drop-shadow-[0_2px_12px_rgba(148,163,184,0.3)]">TRAPPED IN 2026</h2>`;
    if (reason === 'hold') textEl.textContent = 'Again and again Igawa reached for his father\'s hand, and again and again he let go before the new year could reach them. A promise made and never kept—the final minutes of 2026 closed around him, and he never left.';
    else if (reason === 'save') textEl.textContent = 'Igawa refused to let his father go. Each time fate came to take him, he tried to rewrite it—until time itself stopped answering. He saved Dad a hundred times, and lost him a hundred more, trapped forever in the last minutes of 2026.';
    else textEl.textContent = 'Refusing to accept his father\'s fate, Igawa shattered the boundary of time—trapping himself forever in an endless loop of the final minutes of 2026.';
    GamePixSafe.updateScore(300);
  }
}

/*************************************************************************
 * 6. PROCEDURAL CANVASTEXTURES
 *************************************************************************/
function createWoodPlankTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const ctx = c.getContext('2d');
  ctx.fillStyle = '#a87243'; ctx.fillRect(0, 0, 512, 512);
  const planks = 12, h = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const shade = Math.floor((Math.random() - 0.5) * 24);
    ctx.fillStyle = `rgb(${176 + shade}, ${118 + shade}, ${68 + Math.floor(shade * 0.7)})`; ctx.fillRect(0, i * h, 512, h - 1);
    ctx.strokeStyle = 'rgba(72, 42, 18, 0.14)'; ctx.lineWidth = 1;
    for (let g = 0; g < 6; g++) { ctx.beginPath(); const gy = i * h + Math.random() * h; ctx.moveTo(0, gy); ctx.lineTo(512, gy + (Math.random() - 0.5) * 4); ctx.stroke(); }
    const jx = (i * 173 + 90) % 512; ctx.fillStyle = 'rgba(60, 34, 14, 0.35)'; ctx.fillRect(jx, i * h, 2, h); ctx.fillRect(0, i * h, 512, 1.5);
  }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3.5, 3.5); return tex;
}
function createCarpetTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const ctx = c.getContext('2d');
  ctx.fillStyle = '#b9b5ad'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) { const v = 165 + Math.floor(Math.random() * 42); ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`; ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 3); return tex;
}
function createLivingRugTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const ctx = c.getContext('2d');
  ctx.fillStyle = '#c5c7ca'; ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#9ca1a8'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(360, 0); ctx.lineTo(0, 420); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8b9098'; ctx.beginPath(); ctx.moveTo(512, 180); ctx.lineTo(512, 512); ctx.lineTo(180, 512); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, 420); ctx.lineTo(360, 0); ctx.stroke(); ctx.beginPath(); ctx.moveTo(180, 512); ctx.lineTo(512, 180); ctx.stroke();
  return new THREE.CanvasTexture(c);
}
function createDiningRugTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const ctx = c.getContext('2d'); const cx = 256, cy = 256;
  ctx.fillStyle = '#6f747b'; ctx.beginPath(); ctx.arc(cx, cy, 250, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 10;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 245, cy + Math.sin(a) * 245); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(cx, cy, 185, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, 120, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#8b9098'; ctx.beginPath(); ctx.arc(cx, cy, 90, 0, Math.PI * 2); ctx.fill(); return new THREE.CanvasTexture(c);
}
function createStoneTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const ctx = c.getContext('2d');
  ctx.fillStyle = '#9e978e'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) { const v = 135 + Math.floor(Math.random() * 50); ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`; ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(2, 2); return tex;
}

/*************************************************************************
 * 7. THREE.JS SCENE & "TWELVE MINUTES" TOP-DOWN CAMERA
 *************************************************************************/
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = null;
scene.fog = new THREE.Fog(0x0c1122, 34, 62);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
const CAM_BASE_HEIGHT = 20.5;
const CAM_BASE_Z_OFF = 5.2;
const CAM_BASE_DIST = Math.hypot(CAM_BASE_HEIGHT, CAM_BASE_Z_OFF);
const CAM_MAX_DIST = 34;
const HOUSE_HALF_W = 10.6;
const HOUSE_HALF_D = 9.4;

camera.position.set(-1.5, CAM_BASE_HEIGHT, -1.0 + CAM_BASE_Z_OFF);
camera.lookAt(-1.5, 0, -1.0);

let camScale = 1, camHalfVisX = 99, camHalfVisZ = 99, camPanX = 0, camPanZ = 0;

function fitCamera() {
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const needDistX = HOUSE_HALF_W / (tanV * camera.aspect);
  const needDist = Math.min(Math.max(CAM_BASE_DIST, needDistX), CAM_MAX_DIST);
  camScale = needDist / CAM_BASE_DIST;
  camHalfVisX = tanV * camera.aspect * needDist * 0.92;
  camHalfVisZ = tanV * needDist * 0.78;
  scene.fog.near = needDist + 9;
  scene.fog.far = needDist + 36;
  placeCamera(0, true);
}

function placeCamera(dt, snap) {
  if (Pause.active && !snap) return;
  const hasIgawa = typeof igawa !== 'undefined';
  const focusX = hasIgawa ? igawa.position.x : 0;
  const focusZ = hasIgawa ? igawa.position.z : 0;
  const maxPanX = Math.max(0.8, HOUSE_HALF_W - Math.min(camHalfVisX, HOUSE_HALF_W - 0.8));
  const maxPanZ = Math.max(0.8, HOUSE_HALF_D - Math.min(camHalfVisZ, HOUSE_HALF_D - 0.8));
  const wantX = Math.max(-maxPanX, Math.min(maxPanX, focusX * 0.65));
  const wantZ = Math.max(-maxPanZ, Math.min(maxPanZ, focusZ * 0.55));
  const alpha = snap ? 1 : Math.min(1, dt * 4.2);
  camPanX += (wantX - camPanX) * alpha;
  camPanZ += (wantZ - camPanZ) * alpha;
  camera.position.set(camPanX, CAM_BASE_HEIGHT * camScale, camPanZ + CAM_BASE_Z_OFF * camScale);
  camera.lookAt(camPanX, 0, camPanZ);
}

const hemiLight = new THREE.HemisphereLight(0xdce6ff, 0x3b2c20, 0.72); scene.add(hemiLight);
const moonLight = new THREE.DirectionalLight(0xa3c2ff, 0.85);
moonLight.position.set(-14, 24, -12); moonLight.castShadow = true;
moonLight.shadow.mapSize.width = 1024; moonLight.shadow.mapSize.height = 1024;
moonLight.shadow.camera.near = 4; moonLight.shadow.camera.far = 55;
moonLight.shadow.camera.left = -15; moonLight.shadow.camera.right = 15; moonLight.shadow.camera.top = 15; moonLight.shadow.camera.bottom = -15;
scene.add(moonLight);

const addWarmLamp = (x, y, z, intensity = 1.0, dist = 12) => { const l = new THREE.PointLight(0xffcb80, intensity, dist, 1.5); l.position.set(x, y, z); scene.add(l); };
addWarmLamp(-4.2, 4.2, -4.5, 1.05, 14); addWarmLamp(5.2, 4.2, -4.5, 1.1, 14); addWarmLamp(-6.8, 3.2, 3.0, 0.85, 8); addWarmLamp(-6.8, 3.2, 7.4, 0.85, 8); addWarmLamp(8.2, 3.2, 4.5, 0.8, 9);

const fireworkGlow = new THREE.PointLight(0xfde047, 0, 32, 1.2); fireworkGlow.position.set(0, 12, -2); scene.add(fireworkGlow);
let fireworkGlowTimer = 0;

const woodFloorMat = new THREE.MeshStandardMaterial({ map: createWoodPlankTexture(), roughness: 0.55, metalness: 0.04 });
const carpetMat = new THREE.MeshStandardMaterial({ map: createCarpetTexture(), roughness: 0.95 });
const wallSideMat = new THREE.MeshStandardMaterial({ color: 0xf1eee8, roughness: 0.85 });
const wallTopMat = new THREE.MeshStandardMaterial({ color: 0x8c96a6, roughness: 0.7 });
const stoneMat = new THREE.MeshStandardMaterial({ map: createStoneTexture(), roughness: 0.5 });
const cabinetMat = new THREE.MeshStandardMaterial({ color: 0xb9743c, roughness: 0.55 });
const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f6, roughness: 0.45 });
const lightWoodMat = new THREE.MeshStandardMaterial({ color: 0xd9b382, roughness: 0.6 });
const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.45, metalness: 0.45 });

const WH = 2.6, wallRects = [];
function addWall(w, d, x, z, h = WH) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [wallSideMat, wallSideMat, wallTopMat, wallSideMat, wallSideMat, wallSideMat]);
  wallRects.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  m.position.set(x, h / 2, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
}
function addBox(w, h, d, matOrColor, x, y, z, emissive = 0x000000, ei = 0) {
  const mat = typeof matOrColor === 'number' ? new THREE.MeshStandardMaterial({ color: matOrColor, roughness: 0.65, emissive, emissiveIntensity: ei }) : matOrColor;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
}

const walkFloor = new THREE.Mesh(new THREE.PlaneGeometry(20, 18), new THREE.MeshBasicMaterial({ visible: false }));
walkFloor.rotation.x = -Math.PI / 2; walkFloor.position.set(0, 0.01, 0); scene.add(walkFloor);
const woodFloor = new THREE.Mesh(new THREE.PlaneGeometry(20, 18), woodFloorMat); woodFloor.rotation.x = -Math.PI / 2; woodFloor.receiveShadow = true; scene.add(woodFloor);
const zukaCarpet = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 8.8), carpetMat); zukaCarpet.rotation.x = -Math.PI / 2; zukaCarpet.position.set(-5.4, 0.015, 4.5); zukaCarpet.receiveShadow = true; scene.add(zukaCarpet);
const igawaCarpet = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 5.2), carpetMat); igawaCarpet.rotation.x = -Math.PI / 2; igawaCarpet.position.set(5.3, 0.015, 6.4); igawaCarpet.receiveShadow = true; scene.add(igawaCarpet);

addWall(11.0, 0.45, 4.5, -9.0); addWall(1.4, 0.45, -9.3, -9.0); addWall(20.0, 0.45, 0, 9.0); addWall(0.45, 18.4, -10.0, 0); addWall(0.45, 18.4, 10.0, 0);
addWall(9.0, 0.35, -5.5, -1.4); addWall(6.6, 0.35, -6.7, -0.1); addWall(1.2, 0.35, -1.6, -0.1);
addWall(0.32, 4.0, 1.8, -1.4); addWall(8.0, 0.35, 5.8, 0.3); addWall(0.32, 2.2, 1.9, 2.4);
addWall(8.2, 0.35, 5.9, 3.6); addWall(0.35, 8.8, -1.1, 4.5); addWall(0.35, 5.2, 0.7, 6.3); addWall(1.8, 0.35, -0.2, 3.6);

const PLAYER_RADIUS = 0.27, NAV_BOUNDS = { minX: -9.2, maxX: 9.2, minZ: -8.2, maxZ: 8.2 };
const NAV_CELL = 0.1, NAV_MINX = -10, NAV_MINZ = -9, NAV_W = 200, NAV_H = 180;
function isWalkable(x, z) {
  if (x < NAV_BOUNDS.minX || x > NAV_BOUNDS.maxX || z < NAV_BOUNDS.minZ || z > NAV_BOUNDS.maxZ) return false;
  const r2 = PLAYER_RADIUS * PLAYER_RADIUS;
  for (let k = 0; k < wallRects.length; k++) {
    const w = wallRects[k], dx = Math.max(w.minX - x, 0, x - w.maxX), dz = Math.max(w.minZ - z, 0, z - w.maxZ);
    if (dx * dx + dz * dz < r2) return false;
  }
  return true;
}
const navGrid = new Uint8Array(NAV_W * NAV_H);
for (let j = 0; j < NAV_H; j++) for (let i = 0; i < NAV_W; i++) navGrid[j * NAV_W + i] = isWalkable(NAV_MINX + (i + 0.5) * NAV_CELL, NAV_MINZ + (j + 0.5) * NAV_CELL) ? 1 : 0;
const navCellI = (x) => Math.max(0, Math.min(NAV_W - 1, Math.floor((x - NAV_MINX) / NAV_CELL)));
const navCellJ = (z) => Math.max(0, Math.min(NAV_H - 1, Math.floor((z - NAV_MINZ) / NAV_CELL)));
const navCenterX = (i) => NAV_MINX + (i + 0.5) * NAV_CELL;
const navCenterZ = (j) => NAV_MINZ + (j + 0.5) * NAV_CELL;
function lineWalkable(ax, az, bx, bz) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.05));
  for (let k = 0; k <= n; k++) if (!isWalkable(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return false;
  return true;
}
function navFloodFill(startIdx) {
  const mask = new Uint8Array(NAV_W * NAV_H), stack = [startIdx]; mask[startIdx] = 1;
  while (stack.length) {
    const idx = stack.pop(), i = idx % NAV_W, j = (idx - i) / NAV_W;
    if (i > 0 && navGrid[idx - 1] && !mask[idx - 1]) { mask[idx - 1] = 1; stack.push(idx - 1); }
    if (i < NAV_W - 1 && navGrid[idx + 1] && !mask[idx + 1]) { mask[idx + 1] = 1; stack.push(idx + 1); }
    if (j > 0 && navGrid[idx - NAV_W] && !mask[idx - NAV_W]) { mask[idx - NAV_W] = 1; stack.push(idx - NAV_W); }
    if (j < NAV_H - 1 && navGrid[idx + NAV_W] && !mask[idx + NAV_W]) { mask[idx + NAV_W] = 1; stack.push(idx + NAV_W); }
  }
  return mask;
}
function navNearestInMask(ci, cj, mask) {
  if (mask[cj * NAV_W + ci]) return { i: ci, j: cj };
  const maxR = Math.max(NAV_W, NAV_H);
  for (let r = 1; r <= maxR; r++) {
    let best = null, bestD = Infinity;
    for (let dj = -r; dj <= r; dj++) {
      const j = cj + dj; if (j < 0 || j >= NAV_H) continue;
      const step = Math.abs(dj) === r ? 1 : 2 * r;
      for (let di = -r; di <= r; di += step) {
        const i = ci + di; if (i < 0 || i >= NAV_W) continue;
        if (mask[j * NAV_W + i]) { const d = di * di + dj * dj; if (d < bestD) { bestD = d; best = { i, j }; } }
      }
    }
    if (best) return best;
  }
  return null;
}
const NAV_DIRS = [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.4142],[1,-1,1.4142],[-1,1,1.4142],[-1,-1,1.4142]];
function findPath(sx, sz, gx, gz) {
  const sc = navNearestInMask(navCellI(sx), navCellJ(sz), navGrid); if (!sc) return null;
  const startIdx = sc.j * NAV_W + sc.i, reach = navFloodFill(startIdx), gc = navNearestInMask(navCellI(gx), navCellJ(gz), reach); if (!gc) return null;
  const goalIdx = gc.j * NAV_W + gc.i, N = NAV_W * NAV_H, gScore = new Float32Array(N).fill(Infinity), fScore = new Float32Array(N), prev = new Int32Array(N).fill(-1), closed = new Uint8Array(N), heap = [];
  const heapPush = (idx) => { heap.push(idx); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (fScore[heap[p]] <= fScore[heap[c]]) break; const t = heap[p]; heap[p] = heap[c]; heap[c] = t; c = p; } };
  const heapPop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { const l = 2 * p + 1, r = l + 1; let m = p; if (l < heap.length && fScore[heap[l]] < fScore[heap[m]]) m = l; if (r < heap.length && fScore[heap[r]] < fScore[heap[m]]) m = r; if (m === p) break; const t = heap[p]; heap[p] = heap[m]; heap[m] = t; p = m; } } return top; };
  const heuristic = (i, j) => { const dx = Math.abs(i - gc.i), dz = Math.abs(j - gc.j); return dx + dz - 0.5858 * Math.min(dx, dz); };
  gScore[startIdx] = 0; fScore[startIdx] = heuristic(sc.i, sc.j); heapPush(startIdx); let found = false;
  while (heap.length) {
    const cur = heapPop(); if (closed[cur]) continue; closed[cur] = 1; if (cur === goalIdx) { found = true; break; }
    const ci = cur % NAV_W, cj = (cur - ci) / NAV_W;
    for (let d = 0; d < NAV_DIRS.length; d++) {
      const ni = ci + NAV_DIRS[d][0], nj = cj + NAV_DIRS[d][1]; if (ni < 0 || ni >= NAV_W || nj < 0 || nj >= NAV_H) continue;
      const nIdx = nj * NAV_W + ni; if (!navGrid[nIdx] || closed[nIdx]) continue;
      if (NAV_DIRS[d][0] !== 0 && NAV_DIRS[d][1] !== 0 && (!navGrid[cj * NAV_W + ni] || !navGrid[nj * NAV_W + ci])) continue;
      const ng = gScore[cur] + NAV_DIRS[d][2];
      if (ng < gScore[nIdx]) { gScore[nIdx] = ng; fScore[nIdx] = ng + heuristic(ni, nj); prev[nIdx] = cur; heapPush(nIdx); }
    }
  }
  if (!found) return null;
  const cells = []; for (let idx = goalIdx; idx !== -1; idx = prev[idx]) cells.push(idx); cells.reverse();
  const pts = [{ x: sx, z: sz }]; for (let k = 1; k < cells.length; k++) { const i = cells[k] % NAV_W, j = (cells[k] - i) / NAV_W; pts.push({ x: navCenterX(i), z: navCenterZ(j) }); }
  if (navCellI(gx) === gc.i && navCellJ(gz) === gc.j && isWalkable(gx, gz)) { if (cells.length > 1) pts[pts.length - 1] = { x: gx, z: gz }; else pts.push({ x: gx, z: gz }); }
  const out = []; let a = 0;
  while (a < pts.length - 1) { let b = Math.min(pts.length - 1, a + 80); while (b > a + 1 && !lineWalkable(pts[a].x, pts[a].z, pts[b].x, pts[b].z)) b--; out.push(new THREE.Vector3(pts[b].x, 0, pts[b].z)); a = b; }
  return out;
}

const interactables = [];
function registerInteractable(mesh, id, label, standPos) { mesh.userData.interactId = id; mesh.userData.label = label; mesh.userData.standPos = standPos; interactables.push(mesh); return mesh; }

addBox(1.8, 0.03, 1.1, 0x7a5c44, -7.5, 0.02, -8.3);
const frontDoor = addBox(0.14, 2.3, 1.9, whiteMat, -8.55, 1.15, -7.7); frontDoor.rotation.y = 0.25;
addBox(0.65, 0.35, 2.6, lightWoodMat, -9.45, 0.9, -4.2);
const mirrorRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.07, 10, 28), darkMetalMat); mirrorRing.rotation.y = Math.PI / 2; mirrorRing.position.set(-9.72, 1.95, -4.2); scene.add(mirrorRing);
addBox(3.4, 0.75, 0.85, whiteMat, -4.2, 0.38, -8.2); addBox(3.45, 0.08, 0.9, lightWoodMat, -4.2, 0.79, -8.2); addBox(2.5, 1.35, 0.12, 0x1e222a, -4.2, 1.55, -8.35);

const shelfGroup = new THREE.Group(); shelfGroup.position.set(-0.6, 0, -8.35);
[[-1.05, 0], [1.05, 0], [0, 0]].forEach(([bx]) => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.62), darkMetalMat); p.position.set(bx, 1.2, 0); shelfGroup.add(p); });
[0.25, 0.85, 1.45, 2.05].forEach(sy => {
  const plank = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.06, 0.6), darkMetalMat); plank.position.set(0, sy, 0); shelfGroup.add(plank);
  const books = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.38, 0.36), new THREE.MeshStandardMaterial({ color: 0x7c2d12, emissive: 0xf59e0b, emissiveIntensity: 0.25 }));
  books.position.set((sy === 0.85 ? 0.45 : -0.45), sy + 0.22, 0); shelfGroup.add(books);
});
scene.add(shelfGroup); registerInteractable(shelfGroup, 'bookshelf', 'Mythology Bookshelf', new THREE.Vector3(-0.6, 0, -6.9));

const lRug = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 3.8), new THREE.MeshStandardMaterial({ map: createLivingRugTexture(), roughness: 0.92 }));
lRug.rotation.x = -Math.PI / 2; lRug.position.set(-4.2, 0.02, -4.4); lRug.receiveShadow = true; scene.add(lRug);
addBox(1.85, 0.5, 1.65, whiteMat, -4.2, 0.25, -4.4);
const lettersMesh = addBox(0.85, 0.14, 0.65, 0xfde68a, -4.2, 0.58, -4.4, 0xf5b942, 0.7);
registerInteractable(lettersMesh, 'letters', 'Pile of Strange Letters', new THREE.Vector3(-4.2, 0, -3.1));

const sofaGroup = new THREE.Group(); sofaGroup.position.set(-4.2, 0, -2.5);
const sofaMat = new THREE.MeshStandardMaterial({ color: 0x8d95a0, roughness: 0.88 });
const sSeat = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.65, 1.35), sofaMat); sSeat.position.set(0, 0.325, 0); sSeat.castShadow = true; sofaGroup.add(sSeat);
const sBack = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.05, 0.35), sofaMat); sBack.position.set(0, 0.72, 0.55); sBack.castShadow = true; sofaGroup.add(sBack);
scene.add(sofaGroup); registerInteractable(sofaGroup, 'chair', 'Living Room Sofa (Lazy Chair)', new THREE.Vector3(-4.2, 0, -3.4));

const dRug = new THREE.Mesh(new THREE.CircleGeometry(2.1, 36), new THREE.MeshStandardMaterial({ map: createDiningRugTexture(), roughness: 0.92 }));
dRug.rotation.x = -Math.PI / 2; dRug.position.set(3.3, 0.02, -5.6); dRug.receiveShadow = true; scene.add(dRug);
const dTable = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.1, 28), cabinetMat); dTable.position.set(3.3, 0.95, -5.6); dTable.castShadow = true; scene.add(dTable);
const dPed = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 0.9, 16), cabinetMat); dPed.position.set(3.3, 0.45, -5.6); scene.add(dPed);
[0, 2.1, 4.2].forEach(ang => { const ch = addBox(0.62, 0.58, 0.62, 0x94a3b8, 3.3 + Math.cos(ang) * 1.55, 0.42, -5.6 + Math.sin(ang) * 1.55); ch.rotation.y = -ang; });
addBox(1.1, 1.1, 0.08, 0x262626, 2.4, 1.65, -8.72); addBox(0.95, 0.95, 0.09, 0xe5e7eb, 2.4, 1.65, -8.71);
addBox(1.1, 1.1, 0.08, 0x262626, 4.2, 1.65, -8.72); addBox(0.95, 0.95, 0.09, 0xf3e5d0, 4.2, 1.65, -8.71);

addBox(1.4, 1.05, 7.6, cabinetMat, 8.9, 0.525, -4.0); addBox(1.45, 0.08, 7.65, stoneMat, 8.9, 1.09, -4.0);
addBox(6.8, 1.05, 1.25, cabinetMat, 5.2, 0.525, -0.55); addBox(6.85, 0.08, 1.3, stoneMat, 5.2, 1.09, -0.55);
addBox(1.1, 1.05, 3.6, cabinetMat, 2.5, 0.525, -1.6); addBox(1.15, 0.08, 3.65, 0x33373d, 2.5, 1.09, -1.6);
addBox(1.4, 2.2, 1.75, 0x1e2024, 7.6, 1.1, -3.1);

const teapotMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.42, 16), new THREE.MeshStandardMaterial({ color: 0xd9a066, emissive: 0xf5b942, emissiveIntensity: 0.4, metalness: 0.3, roughness: 0.4 }));
teapotMesh.position.set(8.6, 1.34, -5.8); teapotMesh.castShadow = true; scene.add(teapotMesh);
registerInteractable(teapotMesh, 'teapot', 'Teapot (Lift to check)', new THREE.Vector3(7.1, 0, -5.8));

const medMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.44, 14), new THREE.MeshStandardMaterial({ color: 0x60a5fa, emissive: 0x38bdf8, emissiveIntensity: 0.45 }));
medMesh.position.set(7.6, 1.34, -0.55); scene.add(medMesh);
registerInteractable(medMesh, 'medication', 'Medication Bottle', new THREE.Vector3(6.8, 0, -1.8));

const shrineMesh = addBox(0.95, 0.95, 0.65, 0x7c2d12, 5.0, 1.6, -0.55, 0xf59e0b, 0.5);
registerInteractable(shrineMesh, 'shrine', 'Prayer Shrine', new THREE.Vector3(5.0, 0, -1.85));

addBox(1.8, 0.9, 1.0, cabinetMat, 3.3, 0.45, 1.05); addBox(0.65, 0.12, 0.55, whiteMat, 3.3, 0.95, 1.05);
addBox(0.95, 0.95, 1.25, whiteMat, 5.6, 0.48, 1.35); addBox(2.3, 0.72, 2.8, whiteMat, 8.4, 0.36, 1.95);

addBox(3.8, 0.72, 3.0, 0x4b5563, -7.2, 0.36, 5.2); addBox(0.28, 1.55, 3.2, 0x374151, -9.2, 0.78, 5.2);
addBox(0.65, 0.24, 1.15, whiteMat, -8.55, 0.84, 4.4); addBox(0.65, 0.24, 1.15, whiteMat, -8.55, 0.84, 6.0);
const furRug = addBox(1.9, 0.03, 2.4, 0x525864, -5.2, 0.025, 6.2); furRug.rotation.y = 0.2;
addBox(1.1, 0.75, 1.0, whiteMat, -8.8, 0.38, 2.95); addBox(0.45, 0.45, 0.45, 0xfef08a, -8.8, 1.0, 2.95, 0xf5b942, 0.9);
const lockedDrawer = addBox(1.1, 0.75, 1.0, whiteMat, -8.8, 0.38, 7.45, 0xf5b942, 0.28);
addBox(0.45, 0.45, 0.45, 0xfef08a, -8.8, 1.0, 7.45, 0xf5b942, 0.9);
registerInteractable(lockedDrawer, 'drawer', 'Locked Nightstand Drawer', new THREE.Vector3(-7.4, 0, 7.45));

const stopwatchMesh = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 12, 24), new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 1.6, metalness: 0.9, roughness: 0.2 }));
stopwatchMesh.position.set(-8.8, 1.55, 7.45); stopwatchMesh.visible = false; scene.add(stopwatchMesh);
addBox(0.95, 0.55, 3.2, whiteMat, -2.5, 0.28, 5.2);

addBox(3.7, 0.72, 3.0, whiteMat, 7.2, 0.36, 6.4); addBox(0.25, 1.45, 3.1, lightWoodMat, 9.15, 0.72, 6.4);
addBox(0.65, 0.24, 1.15, whiteMat, 8.5, 0.84, 5.6); addBox(0.65, 0.24, 1.15, whiteMat, 8.5, 0.84, 7.2);
addBox(0.4, 0.22, 0.95, 0x374151, 8.1, 0.92, 6.4); addBox(2.4, 0.85, 0.85, whiteMat, 4.5, 0.425, 4.35);
addBox(1.0, 0.75, 0.95, whiteMat, 8.8, 0.38, 4.4); addBox(0.42, 0.42, 0.42, 0xfef08a, 8.8, 0.98, 4.4, 0xf5b942, 0.85);

const igawa = new THREE.Group();
const igawaBody = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.25, 0.42), new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.6 }));
igawaBody.position.y = 0.62; igawaBody.castShadow = true;
const igawaHead = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 14), new THREE.MeshStandardMaterial({ color: 0xf1c27d }));
igawaHead.position.y = 1.48; igawaHead.castShadow = true;
igawa.add(igawaBody, igawaHead); igawa.position.set(-7.5, 0, -6.8); scene.add(igawa);

const zuka = new THREE.Group();
const zukaBody = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.15, 0.42), new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 }));
zukaBody.position.y = 0.58; zukaBody.castShadow = true;
const zukaHead = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 14), new THREE.MeshStandardMaterial({ color: 0xe8beac }));
zukaHead.position.y = 1.4; zukaHead.castShadow = true;
zuka.add(zukaBody, zukaHead); scene.add(zuka);
registerInteractable(zuka, 'zuka', 'Mr. Zuka (Dad)', new THREE.Vector3(-5.2, 0, 5.2));

const destRing = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 28), new THREE.MeshBasicMaterial({ color: 0xf5b942, side: THREE.DoubleSide, transparent: true, opacity: 0 }));
destRing.rotation.x = -Math.PI / 2; destRing.position.y = 0.05; scene.add(destRing);

let playerTarget = new THREE.Vector3(-7.5, 0, -6.8), pendingInteract = null, playerPath = [];
const keys = {};
function setPlayerDestination(x, z) {
  const path = findPath(igawa.position.x, igawa.position.z, x, z);
  if (!path || path.length === 0) { playerPath = []; playerTarget.copy(igawa.position); return null; }
  playerPath = path; playerTarget.copy(path[path.length - 1]); return playerTarget;
}
let zukaPath = [], zukaGoalKey = '';
function zukaWalkTo(dt, x, z, minutesLeft) {
  const key = x.toFixed(2) + ',' + z.toFixed(2);
  if (key !== zukaGoalKey) { zukaGoalKey = key; zukaPath = findPath(zuka.position.x, zuka.position.z, x, z) || []; }
  while (zukaPath.length && Math.hypot(zukaPath[0].x - zuka.position.x, zukaPath[0].z - zuka.position.z) <= 0.03) zukaPath.shift();
  if (!zukaPath.length) return;
  let remaining = Math.hypot(zukaPath[0].x - zuka.position.x, zukaPath[0].z - zuka.position.z);
  for (let k = 1; k < zukaPath.length; k++) remaining += Math.hypot(zukaPath[k].x - zukaPath[k - 1].x, zukaPath[k].z - zukaPath[k - 1].z);
  const speed = Math.min(9, Math.max(1.8, remaining / Math.max(0.4, minutesLeft * 2)));
  let budget = speed * dt;
  while (budget > 0 && zukaPath.length) {
    const wp = zukaPath[0], dx = wp.x - zuka.position.x, dz = wp.z - zuka.position.z, d = Math.hypot(dx, dz);
    if (d <= budget) { zuka.position.x = wp.x; zuka.position.z = wp.z; budget -= d; zukaPath.shift(); }
    else { zuka.position.x += (dx / d) * budget; zuka.position.z += (dz / d) * budget; zuka.rotation.y = Math.atan2(dx, dz); budget = 0; }
  }
}
const ZUKA_BED_SPOT = { x: -7.0, z: 5.2 };
function zukaGoToBed(dt, minutesLeft) {
  zukaWalkTo(dt, ZUKA_BED_SPOT.x, ZUKA_BED_SPOT.z, minutesLeft);
  if (zukaPath.length === 0 && Math.hypot(zuka.position.x - ZUKA_BED_SPOT.x, zuka.position.z - ZUKA_BED_SPOT.z) < 0.35) {
    zuka.position.y = THREE.MathUtils.lerp(zuka.position.y, 0.78, dt * 2.0);
    zuka.rotation.y = THREE.MathUtils.lerp(zuka.rotation.y, 0, dt * 4.0);
    zuka.rotation.z = THREE.MathUtils.lerp(zuka.rotation.z, Math.PI / 2, dt * 2.0);
    if (!loopState.zukaOnBed && zuka.position.y > 0.7) { loopState.zukaOnBed = true; updateQuestCard(); }
  }
}
function resetPositionsForLoop() {
  igawa.position.set(-7.5, 0, -6.8); playerTarget.copy(igawa.position); playerPath = [];
  zukaPath = []; zukaGoalKey = ''; zuka.position.set(5.0, 0, -1.85); zuka.rotation.set(0, 0, 0);
  medMesh.visible = true; stopwatchMesh.visible = persistentState.hasSeenStopwatch;
}

/*************************************************************************
 * 8. INTERACTIONS
 *************************************************************************/
function handleInteraction(id) {
  if (id === 'chair') {
    showDialogue('Igawa', '"Dad\'s favorite spot. Every evening he just sits here staring up at the sky, like he\'s waiting for someone to call him home."');
  } else if (id === 'teapot') {
    if (!loopState.hasKey) {
      loopState.hasKey = true; updateClueBadges(); SoundFX.playPickup(); SoundFX.playChime();
      showDialogue('Igawa', '"Still warm from his morning tea... Wait. There\'s a small brass key taped underneath the base." (+ Small Brass Key)');
    } else {
      showDialogue('Igawa', '"Still warm from his morning tea. I already found the brass key underneath."');
    }
  } else if (id === 'shrine') {
    showDialogue('Mr. Zuka', '"The cycle of 2026 closes tonight... Grant my son strength when the new dawn arrives."');
  } else if (id === 'medication') {
    if (!loopState.hidMedication) {
      showDialogue('Igawa', 'Dad\'s night medication sits on the counter. Should I hide it?', [
        { label: 'Hide Medication', primary: true, action: () => { loopState.hidMedication = true; medMesh.visible = false; SoundFX.playPickup(); showDialogue('Igawa', '"If these pills are hurting him, I\'m hiding them tonight."'); }},
        { label: 'Leave It', action: () => hideDialogue() }
      ]);
    } else {
      showDialogue('Igawa', '"I already hid Dad\'s medication. Let\'s see if that changes anything."');
    }
  } else if (id === 'bookshelf') {
    persistentState.hasReadMythology = true; updateClueBadges(); SoundFX.playPickup(); SoundFX.playChime();
    showDialogue('Igawa', '"All of Dad\'s old books on ancient timekeepers and celestial gods. Look at these margin notes—he translated the symbols himself!" (+ Celestial Cipher Learned)');
  } else if (id === 'letters') {
    if (!persistentState.hasReadMythology) {
      showDialogue('Igawa', '"Stacks of letters postmarked from nowhere... The handwriting isn\'t any human language I\'ve ever seen." (Inspect the Mythology Bookshelf first!)');
    } else {
      persistentState.hasDecodedLetters = true; updateClueBadges(); SoundFX.playPickup(); SoundFX.playChime();
      showDialogue('Igawa', '"I can read it now... \'When the Chosen God of Time sheds his mortal vessel at year\'s end, no earthly medicine can hold him back. Only a loved one\'s touch can guide his spirit across midnight.\'" (+ Letters Decoded)');
    }
  } else if (id === 'drawer') {
    if (!loopState.hasKey) {
      showDialogue('Igawa', '"Locked tight. Dad never locks anything in this house." (Find the key under the kitchen Teapot!)');
    } else {
      persistentState.hasSeenStopwatch = true; stopwatchMesh.visible = true; updateClueBadges(); SoundFX.playDrawerUnlock(); SoundFX.playChime();
      showDialogue('Igawa', '"What is this... a golden stopwatch? It\'s warm to the touch, and the hands are spinning backward on their own. This isn\'t human." (+ Golden Stopwatch Discovered)');
    }
  } else if (id === 'zuka') {
    openDadMenu();
  }
}

/*************************************************************************
 * 8B. MR. ZUKA (DAD) CONVERSATION MENU
 *************************************************************************/
function zukaInKitchen() { return !loopState.zukaToBedEarly && !loopState.zukaOnBed && zuka.position.x > 1.9 && zuka.position.z < 0.1; }
function helpDadToBed() {
  playScene([
    ['Igawa', '"Dad, it\'s getting late. Come on, let me help you to bed."'],
    ['Mr. Zuka', '"Hm? Always fussing over me... Very well. Lend an old man your arm, Igawa."'],
    ['Mr. Zuka', '"Before I forget, there is a key in this house. Find it, and every answer you are searching for will follow." (Dad hinted at a hidden key.)'],
    ['Igawa', '"A key? What key, Dad? ...Dad?"'],
    ['Mr. Zuka', '"All in good time, my son. Now, to bed with me."']
  ], () => {
    loopState.helpedDad = true; loopState.zukaToBedEarly = true; loopState.bedArriveBy = loopState.inGameMinutes + 4; loopState.triggeredMedDialogue = true;
    SoundFX.playChime(); updateClueBadges();
  });
}
function adviseDad() {
  if (loopState.zukaOnBed) showConversation([['Igawa', '"Stay put, Dad. You don\'t need to get up for anything tonight. Just rest."'], ['Mr. Zuka', '"Bossy boy. Fine, fine, I am not going anywhere. Not tonight."']]);
  else showConversation([['Igawa', '"Dad, please don\'t move around so much tonight. Don\'t overexert yourself. Let me carry things for you."'], ['Mr. Zuka', '"I am old, Igawa, not made of glass. ...But very well. I will go slowly, for your sake."']]);
}
function sitQuietlyWithDad() {
  if (loopState.inGameMinutes >= 30) showDialogue('Igawa', '"..." (You sit in silence beside him. Only the ticking of the clock remains.)');
  else showConversation([['Igawa', '"..." (You sit quietly beside Dad. Neither of you says a word.)'], ['Mr. Zuka', '"Mm. Some nights, silence says it best. Thank you for staying, Igawa."']]);
}
function talkToDadAfterMidnight() {
  if (!(persistentState.hasSeenStopwatch && persistentState.hasDecodedLetters)) showConversation([['Igawa', '"Dad, answer me! It\'s past midnight—please, say something!"'], ['Mr. Zuka', '"I\'m right here, Igawa... I\'m not afraid. Why are you so afraid?"']]);
  else showConversation([['Igawa', '"I found the stopwatch, Dad. And the letters. You\'re... you\'re the Chosen of Time, aren\'t you?"'], ['Mr. Zuka', '"You finally see. My human time ends tonight so time itself can keep turning for everyone else. Just be here with me."']]);
}
function giveDadMedication() {
  if (loopState.inGameMinutes >= 30) showDialogue('Igawa', '"The medicine... Dad, please, just a little water." (He does not stir. No medicine can reach him now.)');
  else if (loopState.hidMedication) showDialogue('Mr. Zuka', '"Where did my pills go? ...Never mind. They would not have changed anything, Igawa."');
  else showDialogue('Mr. Zuka', '"They only ease a tired body, Igawa. They cannot stop what has already been written."');
}
function startHoldingHand() {
  loopState.isHoldingHand = true; SoundFX.playWarmChord(); updateClueBadges();
  showConversation([['Igawa', '"I\'m here, Dad. I won\'t run anymore. Take my hand."'], ['Mr. Zuka', '"Thank you, my son. Stay with me... just a little longer." (Stay beside Dad until 12:15 AM.)']]);
}
function breakHold() {
  if (!loopState.isHoldingHand) return;
  loopState.isHoldingHand = false; persistentState.holdWalkAways += 1; pendingInteract = null; updateClueBadges();
  if (persistentState.holdWalkAways >= HOLD_WALKAWAY_LIMIT) playClosingScene([['Igawa', '"I keep letting go... why can\'t I just stay with him?"'], ['Mr. Zuka', '"Time does not forgive a promise left unkept, my son..."']], 'crazy', 'hold');
  else showDialogue('Igawa', `"I can't just stand here..." (You let go of Dad's hand. The hold was broken: ${persistentState.holdWalkAways} / ${HOLD_WALKAWAY_LIMIT}.)`);
}
function completeHold() {
  loopState.isHoldingHand = false;
  playClosingScene([['Igawa', '"I\'m still here, Dad. I\'m not going anywhere."'], ['Mr. Zuka', '"Thank you, my son. Take care of yourself... Happy New Year, Igawa."']], 'secret');
}
function tryToSaveDad() {
  persistentState.saveDadCount += 1; SoundFX.playHeartbeatBoom();
  if (persistentState.saveDadCount >= SAVE_DAD_LIMIT) playClosingScene([['Igawa', '"I won\'t let you go. I\'ll save you, Dad—no matter how many times it takes!"'], ['Mr. Zuka', '"Oh, my son... what have you done to time?"']], 'crazy', 'save');
  else playScene([['Igawa', '"No. I refuse to let you go, Dad. I\'ll find another way—I\'ll save you!"'], ['Mr. Zuka', '"Igawa... fate is not a door you can hold shut." (The stopwatch trembles in your hand.)']], () => triggerRunBackTime(false));
}
function openDadMenu() {
  const afterMidnight = loopState.inGameMinutes >= 30, onBed = loopState.zukaOnBed;
  if (loopState.isHoldingHand) { showDialogue('Igawa', '"I\'m not letting go, Dad. Not tonight." (Stay beside him until 12:15 AM.)'); return; }
  const choices = [];
  if (zukaInKitchen()) choices.push({ label: 'Help Dad to Bed', primary: true, action: helpDadToBed });
  if (afterMidnight) choices.push({ label: 'Talk to Dad', action: talkToDadAfterMidnight });
  else choices.push({ label: onBed ? 'Tell Him to Rest Easy' : 'Advise Him Not to Overexert', action: adviseDad });
  if (onBed) choices.push({ label: 'Check Medication / Give Water', action: giveDadMedication });
  choices.push({ label: 'Be Quiet (Sit Beside Him)', action: sitQuietlyWithDad });
  if (onBed && allCluesFound()) { choices.push({ label: 'Hold My Hand', primary: true, action: startHoldingHand }); choices.push({ label: 'Save Dad', action: tryToSaveDad }); }
  showDialogue('Mr. Zuka', afterMidnight ? 'Your father lies still on the bed. His eyes are closed, and he does not answer.' : 'Your father looks up with a calm, gentle smile.', choices);
}

/*************************************************************************
 * 9. INPUT & HOVER TOOLTIP
 *************************************************************************/
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), tooltip = document.getElementById('hover-tooltip');
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || Pause.active || loopState.phase !== 'house') { tooltip.classList.add('hidden'); return; }
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1; pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(interactables, true);
  if (hits.length > 0) {
    let obj = hits[0].object; while (obj && !obj.userData.interactId && obj.parent) obj = obj.parent;
    if (obj && obj.userData.label) { tooltip.textContent = obj.userData.label; tooltip.style.left = `${e.clientX + 14}px`; tooltip.style.top = `${e.clientY + 14}px`; tooltip.classList.remove('hidden'); canvas.style.cursor = 'pointer'; return; }
  }
  tooltip.classList.add('hidden'); canvas.style.cursor = 'default';
});
canvas.addEventListener('pointerdown', (e) => {
  SoundFX.init();
  if (Pause.active || loopState.phase !== 'house' || loopState.sceneLock) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1; pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(interactables, true);
  if (hits.length > 0) {
    let obj = hits[0].object; while (obj && !obj.userData.interactId && obj.parent) obj = obj.parent;
    if (obj && obj.userData.interactId) {
      const id = obj.userData.interactId;
      if (loopState.isHoldingHand && id !== 'zuka') { breakHold(); if (loopState.sceneLock) return; }
      const target = id === 'zuka' ? new THREE.Vector3(Math.max(-9.0, zuka.position.x + 1.25), 0, zuka.position.z) : obj.userData.standPos.clone();
      const dest = setPlayerDestination(target.x, target.z); if (!dest) return;
      pendingInteract = id; destRing.position.set(dest.x, 0.06, dest.z); destRing.material.opacity = 0.85; return;
    }
  }
  const fHits = raycaster.intersectObject(walkFloor);
  if (fHits.length > 0) {
    const pt = fHits[0].point;
    if (loopState.isHoldingHand) { breakHold(); if (loopState.sceneLock) return; }
    const dest = setPlayerDestination(pt.x, pt.z); if (!dest) return;
    pendingInteract = null; destRing.position.set(dest.x, 0.06, dest.z); destRing.material.opacity = 0.85;
  }
});
window.addEventListener('keydown', (e) => {
  SoundFX.init();
  if (manualOpen) { if (e.key === 'Escape') Manual.close(); return; }
  if (e.key === 'Escape') { if (Pause.has('menu')) { PauseMenu.close(); return; } if (PauseMenu.canOpen()) { PauseMenu.open(); return; } }
  if (Pause.active) return;
  if (loopState.phase === 'ending') {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(Shift|Control|Alt|Meta|Tab|CapsLock|F\d+)$/.test(e.key)) return;
    fullRestart(); return;
  }
  keys[e.key.toLowerCase()] = true;
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h, false); fitCamera();
  if (ClockAnim.canvas) ClockAnim.resize();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => { setTimeout(onResize, 250); setTimeout(onResize, 700); });
if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

/*************************************************************************
 * 10. MAIN LOOP
 *************************************************************************/
let lastTime = performance.now(), tickAccum = 0, stepAccum = 0;
function playMidnightDialogueSequence() {
  const steps = [
    { speaker: 'Igawa', text: '"Dad? Dad, wake up! The clock just struck midnight—look outside, fireworks are lighting up the sky! It\'s 2027!"' },
    { speaker: 'Igawa', text: '"It\'s the New Year, Dad... My wish for you is peace, warmth, and no more pain. You\'ve carried so much for me my whole life."' },
    { speaker: 'Igawa', text: '"Thank you for every lesson, every warm cup of tea, and every quiet night you stayed by my side. Happy New Year, Dad... I love you."' },
    { speaker: 'Igawa', text: '"...Dad? Why aren\'t you answering? ...Dad?!"' }
  ];
  let idx = 0;
  const showStep = () => {
    const s = steps[idx], isLast = idx === steps.length - 1;
    showDialogue(s.speaker, s.text, isLast ? null : [{ label: 'Next ▸', primary: true, action: () => { idx += 1; showStep(); } }]);
  };
  showStep();
}
function animate(frameNow) {
  requestAnimationFrame(animate);
  const dt = Pause.active ? 0 : Math.min((frameNow - lastTime) / 1000, 0.1);
  lastTime = frameNow;
  const now = GameClock.now();
  if (fireworkGlowTimer > 0) {
    fireworkGlowTimer = Math.max(0, fireworkGlowTimer - dt);
    const pulse = 0.65 + 0.35 * Math.sin(now * 0.012);
    fireworkGlow.intensity = Math.min(2.4, fireworkGlowTimer * 0.9) * pulse;
    fireworkGlow.color.setHex(Math.sin(now * 0.004) > 0 ? 0xfde047 : 0xfb923c);
  } else fireworkGlow.intensity = 0;
  if (stopwatchMesh.visible) { stopwatchMesh.rotation.z += dt * 1.9; stopwatchMesh.position.y = 1.55 + Math.sin(now * 0.004) * 0.1; }
  if (destRing.material.opacity > 0) { destRing.material.opacity = Math.max(0, destRing.material.opacity - dt * 0.9); destRing.scale.setScalar(1 + (1 - destRing.material.opacity) * 0.35); }

  if (loopState.phase === 'house' && !loopState.rewinding && !manualOpen && !Pause.active) {
    const frozen = loopState.sceneLock;
    if (!frozen) loopState.inGameMinutes += dt * 0.5;
    const m = loopState.inGameMinutes;
    document.getElementById('hud-clock').textContent = formatClock(m);
    const loopEl = document.getElementById('hud-loop'), loopTxt = `Loop ${persistentState.loopCount} / 4`;
    if (loopEl.dataset.loop !== loopTxt) { loopEl.dataset.loop = loopTxt; loopEl.innerHTML = `<span>${loopTxt}</span><span class="hud-loop-date"> • Dec 31, 2026</span>`; }
    tickAccum += dt; const urgent = m >= 29 && m < 30;
    if (tickAccum >= (urgent ? 0.5 : 1.0)) { tickAccum = 0; if (!frozen) SoundFX.playTick(urgent); }
    if (m >= 29 && !loopState.triggeredUrgentChime) { loopState.triggeredUrgentChime = true; SoundFX.playChime(); }
    if (!frozen) {
      if (loopState.zukaToBedEarly && m < 30) zukaGoToBed(dt, Math.max(0.6, loopState.bedArriveBy - m));
      else if (m >= 18 && m < 20) {
        zukaWalkTo(dt, 6.8, -1.8, 20 - m);
        if (!loopState.triggeredMedDialogue) {
          loopState.triggeredMedDialogue = true;
          if (loopState.hidMedication) showDialogue('Mr. Zuka', '"Looking for my medicine? You always try to fix everything with your own two hands, don\'t you?"');
          else showConversation([['Igawa', '"Dad, you should sit down. Please don\'t tire yourself out tonight."'], ['Mr. Zuka', '"Just my evening pills, Igawa. They only ease a tired body—they cannot stop what has already been written."']]);
        }
      } else if (m >= 20 && m < 21.2) zukaWalkTo(dt, 0.4, 0.2, 21.2 - m);
      else if (m >= 21.2 && m < 22.5) zukaWalkTo(dt, -5.2, 5.2, 22.5 - m);
      else if (m >= 22.5 && m < 30) zukaGoToBed(dt, 23.5 - m);
    }
    if (!frozen && m >= 30 && !loopState.triggeredMidnightDeath) {
      loopState.triggeredMidnightDeath = true; const holding = loopState.isHoldingHand;
      ClockAnim.playMidnight(() => {
        fireworkGlowTimer = 4.5;
        if (holding && loopState.isHoldingHand) showConversation([['Igawa', '"Happy New Year, Dad... I\'m still here. I\'m not letting go."'], ['Mr. Zuka', '"I feel it, my son. Stay with me a little longer... until the clock is done with us." (Stay beside Dad until 12:15 AM.)']]);
        else { setPlayerDestination(-5.2, 5.2); playMidnightDialogueSequence(); }
      });
    }
    if (!frozen && loopState.isHoldingHand) {
      if (m >= HOLD_UNTIL_MINUTES) completeHold();
      else if (Math.hypot(igawa.position.x - zuka.position.x, igawa.position.z - zuka.position.z) > HOLD_STAY_RADIUS) breakHold();
    }
    if (!loopState.sceneLock && m >= HOLD_UNTIL_MINUTES && !loopState.rewinding) triggerRunBackTime(false);
    let vx = 0, vz = 0;
    if (!loopState.sceneLock) { if (keys['w'] || keys['arrowup']) vz -= 1; if (keys['s'] || keys['arrowdown']) vz += 1; if (keys['a'] || keys['arrowleft']) vx -= 1; if (keys['d'] || keys['arrowright']) vx += 1; }
    if ((vx !== 0 || vz !== 0) && loopState.isHoldingHand) { breakHold(); if (loopState.sceneLock) { vx = 0; vz = 0; } }
    if (vx !== 0 || vz !== 0) {
      const len = Math.hypot(vx, vz), sx = (vx / len) * dt * 5.2, sz = (vz / len) * dt * 5.2, px = igawa.position.x, pz = igawa.position.z;
      let nx = px, nz = pz;
      if (isWalkable(px + sx, pz + sz)) { nx = px + sx; nz = pz + sz; } else if (isWalkable(px + sx, pz)) nx = px + sx; else if (isWalkable(px, pz + sz)) nz = pz + sz;
      if (nx !== px || nz !== pz) { igawa.rotation.y = Math.atan2(nx - px, nz - pz); igawa.position.set(nx, 0, nz); stepAccum += dt; if (stepAccum > 0.34) { stepAccum = 0; SoundFX.playStep(); } }
      playerPath = []; playerTarget.copy(igawa.position); pendingInteract = null;
    } else while (playerPath.length && igawa.position.distanceTo(playerPath[0]) <= 0.05) playerPath.shift();
    if (playerPath.length) {
      const wp = playerPath[0], dist = igawa.position.distanceTo(wp), dir = wp.clone().sub(igawa.position).normalize(), step = Math.min(dist, dt * 5.2);
      const nx = igawa.position.x + dir.x * step, nz = igawa.position.z + dir.z * step;
      if (isWalkable(nx, nz)) { igawa.position.set(nx, 0, nz); igawa.rotation.y = Math.atan2(dir.x, dir.z); stepAccum += dt; if (stepAccum > 0.34) { stepAccum = 0; SoundFX.playStep(); } }
      else { playerPath = []; playerTarget.copy(igawa.position); }
    } else if (pendingInteract && igawa.position.distanceTo(playerTarget) <= 0.14) { const id = pendingInteract; pendingInteract = null; handleInteraction(id); }
  }
  placeCamera(dt, false);
  renderer.render(scene, camera);
  Tutorial.frame();
}

/*************************************************************************
 * 11. HOW TO PLAY MANUAL
 *************************************************************************/
const Manual = {
  storageKey: 'holdMyHand.manualSeen', onClose: null,
  seen() { try { return localStorage.getItem(this.storageKey) === '1'; } catch (e) { return this.seenInSession === true; } },
  markSeen() { this.seenInSession = true; try { localStorage.setItem(this.storageKey, '1'); } catch (e) {} },
  showTab(name) { ['desktop', 'mobile'].forEach(t => { document.getElementById(`manual-panel-${t}`).classList.toggle('hidden', t !== name); const tab = document.getElementById(`manual-tab-${t}`); tab.classList.toggle('active', t === name); tab.setAttribute('aria-selected', t === name ? 'true' : 'false'); }); },
  open(onClose = null) {
    this.onClose = onClose; document.getElementById('manual-close-btn').textContent = onClose ? 'START GAME' : 'GOT IT';
    this.showTab(window.matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop');
    manualOpen = true; Pause.add('manual'); const box = document.getElementById('manual-overlay'); box.classList.remove('hidden'); box.querySelector('.manual-card').scrollTop = 0; Object.keys(keys).forEach(k => { keys[k] = false; });
  },
  close() { if (!manualOpen) return; manualOpen = false; Pause.remove('manual'); document.getElementById('manual-overlay').classList.add('hidden'); this.markSeen(); const done = this.onClose; this.onClose = null; if (done) done(); }
};
document.getElementById('cover-manual-btn').addEventListener('click', () => { SoundFX.init(); Manual.open(); });
document.getElementById('hud-manual-btn').addEventListener('click', () => { SoundFX.init(); Manual.open(); });
document.getElementById('manual-close-btn').addEventListener('click', () => Manual.close());
document.getElementById('manual-tab-desktop').addEventListener('click', () => Manual.showTab('desktop'));
document.getElementById('manual-tab-mobile').addEventListener('click', () => Manual.showTab('mobile'));
document.getElementById('cover-mute-btn').addEventListener('click', () => { SoundFX.init(); SoundFX.toggleMute(); });
document.getElementById('hud-mute-btn').addEventListener('click', () => { SoundFX.init(); SoundFX.toggleMute(); });
document.getElementById('start-game-btn').addEventListener('click', () => {
  SoundFX.init();
  const begin = () => { document.getElementById('cover-screen').classList.add('hidden'); startPhoneIntro(); };
  if (typeof Tutorial !== 'undefined' && !Tutorial.seen()) Tutorial.start();
  else if (!Manual.seen()) Manual.open(begin);
  else begin();
});
document.getElementById('btn-stay-friends').addEventListener('click', () => { SoundFX.init(); stayWithFriends(); });
document.getElementById('story-skip-btn').addEventListener('click', () => StoryCutscene.finish(() => triggerEnding('bad')));
document.getElementById('storybook-overlay').addEventListener('click', () => Storybook.next());
document.getElementById('sb-skip-btn').addEventListener('click', (e) => { e.stopPropagation(); Storybook.finish(); });
document.getElementById('btn-rush-home').addEventListener('click', () => { SoundFX.init(); enterHouseAt1145(); });
document.getElementById('dialogue-close-btn').addEventListener('click', advanceDialogue);
if (questCardEl) {
  if (window.matchMedia('(max-width: 639px), (max-height: 500px)').matches) questCardEl.classList.add('compact');
  questCardEl.addEventListener('click', () => questCardEl.classList.toggle('compact'));
}
document.getElementById('restart-game-btn').addEventListener('click', fullRestart);

/*************************************************************************
 * 12. PAUSE MENU
 *************************************************************************/
const PauseMenuGame = {
  canOpen() { return window.__hmhReady === true && !manualOpen && !Pause.has('menu') && loopState.phase !== 'cover' && loopState.phase !== 'ending' && document.getElementById('cover-screen').classList.contains('hidden'); },
  open() { if (!this.canOpen()) return; SoundFX.init(); Pause.add('menu'); try { document.getElementById('pause-resume-btn').focus({ preventScroll: true }); } catch (e) {} },
  close() { if (!Pause.has('menu')) return; Pause.remove('menu'); try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {} SoundFX.init(); }
};
document.getElementById('hud-pause-btn').addEventListener('click', () => { SoundFX.init(); if (Pause.has('menu')) PauseMenu.close(); else PauseMenu.open(); });
document.getElementById('pause-resume-btn').addEventListener('click', () => PauseMenu.close());
document.getElementById('pause-restart-btn').addEventListener('click', () => { PauseMenu.close(); fullRestart(); });
document.getElementById('pause-manual-btn').addEventListener('click', () => { SoundFX.init(); Manual.open(); });
document.getElementById('pause-quit-btn').addEventListener('click', () => { PauseMenu.close(); quitToTitle(); });

/*************************************************************************
 * 13. VISIBILITY, FOCUS, AUDIO UNLOCK & GAMEPIX EVENTS
 *************************************************************************/
document.addEventListener('visibilitychange', () => { if (document.hidden) Pause.add('hidden'); else Pause.remove('hidden'); });
window.addEventListener('pagehide', () => Pause.add('hidden'));
window.addEventListener('pageshow', () => { if (!document.hidden) Pause.remove('hidden'); });
window.addEventListener('blur', () => Pause.add('blur'));
window.addEventListener('focus', () => Pause.remove('blur'));
if (document.hidden) Pause.add('hidden');
['pointerdown', 'touchstart', 'keydown'].forEach(type => {
  window.addEventListener(type, () => { if (Pause.has('blur') && !document.hidden) Pause.remove('blur'); SoundFX.init(); }, { capture: true, passive: true });
});
GamePixSafe.listen(
  () => { GamePixSafe.silent = true; try { Pause.add('sdk'); } finally { GamePixSafe.silent = false; } },
  () => { GamePixSafe.silent = true; try { Pause.remove('sdk'); } finally { GamePixSafe.silent = false; } }
);
window.addEventListener('load', () => { onResize(); });

/*************************************************************************
 * 14. LOADING SCREEN
 *************************************************************************/
function preloadImage(src, timeoutMs = 8000) {
  return new Promise(resolve => {
    let settled = false; const finish = () => { if (!settled) { settled = true; resolve(); } };
    const img = new Image();
    img.onload = () => { if (img.decode) img.decode().then(finish, finish); else finish(); };
    img.onerror = finish; setTimeout(finish, timeoutMs); img.src = src;
  });
}
function bootGame() {
  const screen = document.getElementById('loading-screen'), fill = document.getElementById('loading-bar-fill'), label = document.getElementById('loading-text');
  const assets = ['./cover-page.jpeg', './game-background.jpg', './mr.igawa.png', './mr.zuka.png', './bedroom-art.png'];
  const total = assets.length + 2; let done = 0;
  const step = (text) => { done += 1; if (fill) fill.style.width = `${Math.round((done / total) * 100)}%`; if (label && text) label.textContent = text; };
  onResize(); requestAnimationFrame(animate);
  const fonts = (document.fonts && document.fonts.load) ? Promise.race([Promise.all([document.fonts.load('700 20px Cinzel'), document.fonts.load('500 14px Inter')]), new Promise(r => setTimeout(r, 3500))]).catch(() => {}) : Promise.resolve();
  const jobs = [fonts.then(() => step('Preparing the house…'))].concat(assets.map(src => preloadImage(src).then(() => step())));
  Promise.all(jobs).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => {
    step('Ready'); window.__hmhReady = true; screen.setAttribute('aria-busy', 'false'); screen.classList.add('is-done');
    setTimeout(() => { screen.classList.add('is-gone'); }, 700); GamePixSafe.loaded(); setTimeout(() => Storybook.preload(), 2000);
  });
}
bootGame();

/*************************************************************************
 * 15. TUTORIAL MODE
 *************************************************************************/
const Tutorial = {
  storageKey: 'holdMyHand.tutorialDone',
  mode: false,
  declinedThisSession: false,
  index: 0,
  startPos: null,
  splashUntil: 0,
  spotEl: null,
  restoreCompact: false,
  seenInSession: false,
  shelfPoint: null,
  seen() {
    if (this.seenInSession || this.declinedThisSession) return true;
    if (/[?&]tutorial(=1|&|$)/.test(location.search)) return false;
    try { return localStorage.getItem(this.storageKey) === '1'; } catch (e) { return false; }
  },
  markSeen() {
    this.seenInSession = true;
    try { localStorage.setItem(this.storageKey, '1'); } catch (e) {}
  },
  holdsClock() { return this.mode; },
  steps() {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const tap = touch ? 'Tap' : 'Click';
    return [
      { title: 'Walk Around',
        text: touch ? '<strong>Tap</strong> the floor to walk there. Try walking a few steps.'
                    : '<strong>Click</strong> the floor to walk there (or use <strong>W A S D</strong> / arrow keys). Try walking a few steps.',
        gate: 'move' },
      { title: 'Inspect Things',
        text: `<strong>${tap}</strong> glowing furniture to inspect it. Go to the <strong>Mythology Bookshelf</strong> (follow the arrow) and inspect it.`,
        gate: 'interact', interactId: 'bookshelf', target: () => this.bookshelfPoint() },
      { title: 'Collect Clues',
        text: 'Each discovery becomes a clue. Find all four: <strong>Key</strong>, <strong>Mythology</strong>, <strong>Letters</strong> and <strong>Stopwatch</strong>. The Main Quest card always tells you what to do next.',
        spot: '#quest-card', next: true },
      { title: 'Watch the Clock',
        text: 'The night ends at <strong>12:15 AM</strong>. Then time rewinds and your clues reset, so use each loop well. In the tutorial the clock is paused.',
        spot: '.hud-countdown-pill', next: true },
      { title: 'Stay With Dad',
        text: `${tap} Dad to talk to him. Once you have all four clues, wait until he lies in bed, then choose <strong>Hold My Hand</strong> and stay beside him until 12:15 AM.`,
        target: () => new THREE.Vector3(zuka.position.x, 2.4, zuka.position.z), next: true, nextLabel: 'START THE NIGHT' }
    ];
  },
  bookshelfPoint() {
    if (!this.shelfPoint) {
      const b = new THREE.Box3().setFromObject(shelfGroup);
      this.shelfPoint = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y + 0.2, (b.min.z + b.max.z) / 2);
    }
    return this.shelfPoint;
  },
  syncButtons() {
    document.getElementById('hud-quit-btn').style.display = this.mode ? '' : 'none';
    document.getElementById('hud-tutorial-btn').style.display = this.mode ? 'none' : '';
  },
  start() {
    if (ClockAnim.active || loopState.rewinding) return;
    SoundFX.init();
    closingToken++;
    resetPersistentState();
    loopState = newLoopState('house');
    loopState.inGameMinutes = 15;
    hideDialogue(); updateClueBadges();
    document.getElementById('cover-screen').classList.add('hidden');
    document.getElementById('phone-overlay').classList.add('hidden');
    document.getElementById('ending-screen').classList.add('hidden');
    document.getElementById('game-hud').classList.remove('hidden');
    resetPositionsForLoop();
    placeCamera(0, true);
    this.mode = true; this.index = 0;
    this.syncButtons();
    const root = document.getElementById('tutorial');
    root.classList.remove('hidden');
    const splash = document.getElementById('tut-splash');
    splash.style.display = 'flex';
    splash.style.animation = 'none'; void splash.offsetWidth; splash.style.animation = '';
    this.splashUntil = performance.now() + 2600;
    setTimeout(() => { splash.style.display = 'none'; }, 2650);
    SoundFX.playChime();
    this.show();
  },
  show() {
    const steps = this.steps();
    const s = steps[this.index];
    this.spotOff();
    document.getElementById('tut-step').textContent = `Step ${this.index + 1} / ${steps.length}`;
    document.getElementById('tut-title').textContent = s.title;
    document.getElementById('tut-text').innerHTML = s.text;
    const nextBtn = document.getElementById('tut-next');
    nextBtn.style.display = s.next ? '' : 'none';
    nextBtn.textContent = s.nextLabel || 'NEXT';
    this.startPos = igawa.position.clone();
    if (s.spot) this.spotOn(s.spot);
    const card = document.getElementById('tut-card');
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  },
  advance() {
    if (!this.mode) return;
    SoundFX.playChime();
    this.index++;
    if (this.index >= this.steps().length) this.finish();
    else this.show();
  },
  hideUI() {
    this.spotOff();
    document.getElementById('tutorial').classList.add('hidden');
    document.getElementById('tut-splash').style.display = 'none';
    document.getElementById('tut-pointer').style.display = 'none';
  },
  finish() {
    this.mode = false; this.markSeen(); this.hideUI(); this.syncButtons();
    resetPersistentState();
    hideDialogue();
    startPhoneIntro();
  },
  quit() {
    if (!this.mode) return;
    this.mode = false; this.declinedThisSession = true; this.hideUI(); this.syncButtons();
    closingToken++;
    resetPersistentState();
    loopState = newLoopState('cover');
    hideDialogue(); updateClueBadges();
    resetPositionsForLoop();
    document.getElementById('game-hud').classList.add('hidden');
    document.getElementById('cover-screen').classList.remove('hidden');
  },
  spotOn(sel) {
    this.spotEl = document.querySelector(sel);
    if (!this.spotEl) return;
    this.spotEl.classList.add('tut-spot');
    if (this.spotEl.id === 'quest-card' && this.spotEl.classList.contains('compact')) {
      this.spotEl.classList.remove('compact');
      this.restoreCompact = true;
    }
  },
  spotOff() {
    if (!this.spotEl) return;
    this.spotEl.classList.remove('tut-spot');
    if (this.restoreCompact) this.spotEl.classList.add('compact');
    this.restoreCompact = false;
    this.spotEl = null;
  },
  onInteract(id) {
    if (!this.mode) return;
    const s = this.steps()[this.index];
    if (s.gate === 'interact' && id === s.interactId) this.advance();
  },
  frame() {
    if (!this.mode) return;
    const s = this.steps()[this.index];
    const splashing = performance.now() < this.splashUntil;
    if (splashing) this.startPos = igawa.position.clone();
    else if (s.gate === 'move' && igawa.position.distanceTo(this.startPos) > 2.2) { this.advance(); return; }

    const dlgOpen = !document.getElementById('dialogue-box').classList.contains('hidden');
    const away = splashing || dlgOpen || manualOpen || loopState.sceneLock;
    document.getElementById('tut-card').classList.toggle('away', away);

    const ptr = document.getElementById('tut-pointer');
    let shown = false;
    if (!away && s.target) {
      const rect = canvas.getBoundingClientRect();
      const v = s.target().clone().project(camera);
      const x = rect.left + (v.x * 0.5 + 0.5) * rect.width;
      const y = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
      if (v.z < 1 && x > 8 && x < window.innerWidth - 8 && y > 8 && y < window.innerHeight - 8) {
        ptr.style.left = `${x}px`; ptr.style.top = `${y}px`;
        shown = true;
      }
    }
    ptr.style.display = shown ? 'block' : 'none';
  }
};
document.getElementById('tut-next').addEventListener('click', () => { SoundFX.init(); Tutorial.advance(); });
document.getElementById('hud-quit-btn').addEventListener('click', () => { SoundFX.init(); Tutorial.quit(); });
document.getElementById('cover-tutorial-btn').addEventListener('click', () => Tutorial.start());
document.getElementById('hud-tutorial-btn').addEventListener('click', () => {
  SoundFX.init();
  if (loopState.phase === 'house' && !loopState.sceneLock &&
      !window.confirm('Leave this run and start the tutorial? Your current progress will be lost.')) return;
  Tutorial.start();
});
document.getElementById('btn-hang-up').addEventListener('click', () => {
  document.getElementById('phone-overlay').classList.add('call-ended');
});

/*************************************************************************
 * 12. PAUSE MENU
 *************************************************************************/
const PauseMenu = {
  canOpen() { return window.__hmhReady === true && !manualOpen && !Pause.has('menu') && loopState.phase !== 'cover' && loopState.phase !== 'ending' && document.getElementById('cover-screen').classList.contains('hidden'); },
  open() { if (!this.canOpen()) return; SoundFX.init(); Pause.add('menu'); try { document.getElementById('pause-resume-btn').focus({ preventScroll: true }); } catch (e) {} },
  close() { if (!Pause.has('menu')) return; Pause.remove('menu'); try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {} SoundFX.init(); }
};
document.getElementById('hud-pause-btn').addEventListener('click', () => { SoundFX.init(); if (Pause.has('menu')) PauseMenu.close(); else PauseMenu.open(); });
document.getElementById('pause-resume-btn').addEventListener('click', () => PauseMenu.close());
document.getElementById('pause-restart-btn').addEventListener('click', () => { PauseMenu.close(); fullRestart(); });
document.getElementById('pause-manual-btn').addEventListener('click', () => { SoundFX.init(); Manual.open(); });
document.getElementById('pause-quit-btn').addEventListener('click', () => { PauseMenu.close(); quitToTitle(); });

/*************************************************************************
 * 13. VISIBILITY, FOCUS, AUDIO UNLOCK & GAMEPIX EVENTS
 *************************************************************************/
document.addEventListener('visibilitychange', () => { if (document.hidden) Pause.add('hidden'); else Pause.remove('hidden'); });
window.addEventListener('pagehide', () => Pause.add('hidden'));
window.addEventListener('pageshow', () => { if (!document.hidden) Pause.remove('hidden'); });
window.addEventListener('blur', () => Pause.add('blur'));
window.addEventListener('focus', () => Pause.remove('blur'));
if (document.hidden) Pause.add('hidden');
['pointerdown', 'touchstart', 'keydown'].forEach(type => {
  window.addEventListener(type, () => { if (Pause.has('blur') && !document.hidden) Pause.remove('blur'); SoundFX.init(); }, { capture: true, passive: true });
});
GamePixSafe.listen(
  () => { GamePixSafe.silent = true; try { Pause.add('sdk'); } finally { GamePixSafe.silent = false; } },
  () => { GamePixSafe.silent = true; try { Pause.remove('sdk'); } finally { GamePixSafe.silent = false; } }
);
window.addEventListener('load', () => { onResize(); });

/*************************************************************************
 * 14. LOADING SCREEN
 *************************************************************************/
function preloadImage(src, timeoutMs = 8000) {
  return new Promise(resolve => {
    let settled = false; const finish = () => { if (!settled) { settled = true; resolve(); } };
    const img = new Image();
    img.onload = () => { if (img.decode) img.decode().then(finish, finish); else finish(); };
    img.onerror = finish; setTimeout(finish, timeoutMs); img.src = src;
  });
}
function bootGame() {
  const screen = document.getElementById('loading-screen'), fill = document.getElementById('loading-bar-fill'), label = document.getElementById('loading-text');
  const assets = ['./cover-page.jpeg', './game-background.jpg', './mr.igawa.png', './mr.zuka.png', './bedroom-art.png'];
  const total = assets.length + 2; let done = 0;
  const step = (text) => { done += 1; if (fill) fill.style.width = `${Math.round((done / total) * 100)}%`; if (label && text) label.textContent = text; };
  onResize(); requestAnimationFrame(animate);
  const fonts = (document.fonts && document.fonts.load) ? Promise.race([Promise.all([document.fonts.load('700 20px Cinzel'), document.fonts.load('500 14px Inter')]), new Promise(r => setTimeout(r, 3500))]).catch(() => {}) : Promise.resolve();
  const jobs = [fonts.then(() => step('Preparing the house…'))].concat(assets.map(src => preloadImage(src).then(() => step())));
  Promise.all(jobs).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => {
    step('Ready'); window.__hmhReady = true; screen.setAttribute('aria-busy', 'false'); screen.classList.add('is-done');
    setTimeout(() => { screen.classList.add('is-gone'); }, 700); GamePixSafe.loaded(); setTimeout(() => Storybook.preload(), 2000);
  });
}
bootGame();

/*************************************************************************
     * 15. TUTORIAL MODE
     * A separate practice night: PLAY on a first visit (or the Tutorial buttons) drops Igawa into the
     * house with a "TUTORIAL" title. The clock is paused and nothing carries over to the real game.
     *   - walk / inspect steps wait for the player's action; info steps use Next
     *   - the last step ("START THE NIGHT") begins the real game from the phone call
     *   - QUIT (top right) leaves the tutorial and returns to the title screen
     * Add ?tutorial=1 to the URL to treat every visit as a first visit while testing.
     *************************************************************************/
    const TutorialMode = {
      storageKey: 'holdMyHand.tutorialDone',   // new key: ignores flags saved by earlier builds
      mode: false,
      declinedThisSession: false,   // QUIT: don't push the tutorial again until the next visit           // true for the whole practice night
      index: 0,
      startPos: null,
      splashUntil: 0,
      spotEl: null,
      restoreCompact: false,
      seenInSession: false,
      shelfPoint: null,
      // Should PLAY open the tutorial? Yes until it has been completed once (or quit this session).
      seen() {
        if (this.seenInSession || this.declinedThisSession) return true;
        if (/[?&]tutorial(=1|&|$)/.test(location.search)) return false;
        try { return localStorage.getItem(this.storageKey) === '1'; } catch (e) { return false; }
      },
      markSeen() {
        this.seenInSession = true;
        try { localStorage.setItem(this.storageKey, '1'); } catch (e) {}
      },
      holdsClock() { return this.mode; },
      steps() {
        const touch = window.matchMedia('(pointer: coarse)').matches;
        const tap = touch ? 'Tap' : 'Click';
        return [
          { title: 'Walk Around',
            text: touch ? '<strong>Tap</strong> the floor to walk there. Try walking a few steps.'
                        : '<strong>Click</strong> the floor to walk there (or use <strong>W A S D</strong> / arrow keys). Try walking a few steps.',
            gate: 'move' },
          { title: 'Inspect Things',
            text: `<strong>${tap}</strong> glowing furniture to inspect it. Go to the <strong>Mythology Bookshelf</strong> (follow the arrow) and inspect it.`,
            gate: 'interact', interactId: 'bookshelf', target: () => this.bookshelfPoint() },
          { title: 'Collect Clues',
            text: 'Each discovery becomes a clue. Find all four: <strong>Key</strong>, <strong>Mythology</strong>, <strong>Letters</strong> and <strong>Stopwatch</strong>. The Main Quest card always tells you what to do next.',
            spot: '#quest-card', next: true },
          { title: 'Watch the Clock',
            text: 'The night ends at <strong>12:15 AM</strong>. Then time rewinds and your clues reset, so use each loop well. In the tutorial the clock is paused.',
            spot: '.hud-countdown-pill', next: true },
          { title: 'Stay With Dad',
            text: `${tap} Dad to talk to him. Once you have all four clues, wait until he lies in bed, then choose <strong>Hold My Hand</strong> and stay beside him until 12:15 AM.`,
            target: () => new THREE.Vector3(zuka.position.x, 2.4, zuka.position.z), next: true, nextLabel: 'START THE NIGHT' }
        ];
      },
      bookshelfPoint() {
        if (!this.shelfPoint) {
          const b = new THREE.Box3().setFromObject(shelfGroup);
          this.shelfPoint = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y + 0.2, (b.min.z + b.max.z) / 2);
        }
        return this.shelfPoint;
      },
      syncButtons() {
        document.getElementById('hud-quit-btn').style.display = this.mode ? '' : 'none';
        document.getElementById('hud-tutorial-btn').style.display = this.mode ? 'none' : '';
      },
      // Enter the practice night (from the title screen, first PLAY, or the HUD button)
      start() {
        if (ClockAnim.active || loopState.rewinding) return;
        SoundFX.init();
        closingToken++;                       // cancel timers from any running scene
        resetPersistentState();
        loopState = newLoopState('house');
        loopState.inGameMinutes = 15;         // 11:45 PM, frozen while the tutorial runs
        hideDialogue(); updateClueBadges();
        document.getElementById('cover-screen').classList.add('hidden');
        document.getElementById('phone-overlay').classList.add('hidden');
        document.getElementById('ending-screen').classList.add('hidden');
        document.getElementById('game-hud').classList.remove('hidden');
        resetPositionsForLoop();
        placeCamera(0, true);
        this.mode = true; this.index = 0;
        this.syncButtons();
        const root = document.getElementById('tutorial');
        root.classList.remove('hidden');
        const splash = document.getElementById('tut-splash');
        splash.style.display = 'flex';
        splash.style.animation = 'none'; void splash.offsetWidth; splash.style.animation = '';
        this.splashUntil = performance.now() + 2600;
        setTimeout(() => { splash.style.display = 'none'; }, 2650);
        SoundFX.playChime();
        this.show();
      },
      show() {
        const steps = this.steps();
        const s = steps[this.index];
        this.spotOff();
        document.getElementById('tut-step').textContent = `Step ${this.index + 1} / ${steps.length}`;
        document.getElementById('tut-title').textContent = s.title;
        document.getElementById('tut-text').innerHTML = s.text;
        const nextBtn = document.getElementById('tut-next');
        nextBtn.style.display = s.next ? '' : 'none';
        nextBtn.textContent = s.nextLabel || 'NEXT';
        this.startPos = igawa.position.clone();
        if (s.spot) this.spotOn(s.spot);
        const card = document.getElementById('tut-card');
        card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
      },
      advance() {
        if (!this.mode) return;
        SoundFX.playChime();
        this.index++;
        if (this.index >= this.steps().length) this.finish();
        else this.show();
      },
      hideUI() {
        this.spotOff();
        document.getElementById('tutorial').classList.add('hidden');
        document.getElementById('tut-splash').style.display = 'none';
        document.getElementById('tut-pointer').style.display = 'none';
      },
      // Completed: wipe the practice night and begin the real game with the opening phone call
      finish() {
        this.mode = false; this.markSeen(); this.hideUI(); this.syncButtons();
        resetPersistentState();
        hideDialogue();
        startPhoneIntro();
      },
      // QUIT: leave the practice night and return to the title screen
      quit() {
        if (!this.mode) return;
        this.mode = false; this.declinedThisSession = true; this.hideUI(); this.syncButtons();
        closingToken++;
        resetPersistentState();
        loopState = newLoopState('cover');
        hideDialogue(); updateClueBadges();
        resetPositionsForLoop();
        document.getElementById('game-hud').classList.add('hidden');
        document.getElementById('cover-screen').classList.remove('hidden');
      },
      spotOn(sel) {
        this.spotEl = document.querySelector(sel);
        if (!this.spotEl) return;
        this.spotEl.classList.add('tut-spot');
        if (this.spotEl.id === 'quest-card' && this.spotEl.classList.contains('compact')) {
          this.spotEl.classList.remove('compact');   // phones start collapsed: open it so the clue chips show
          this.restoreCompact = true;
        }
      },
      spotOff() {
        if (!this.spotEl) return;
        this.spotEl.classList.remove('tut-spot');
        if (this.restoreCompact) this.spotEl.classList.add('compact');
        this.restoreCompact = false;
        this.spotEl = null;
      },
      onInteract(id) {
        if (!this.mode) return;
        const s = this.steps()[this.index];
        if (s.gate === 'interact' && id === s.interactId) this.advance();
      },
      // Called every frame: checks the walk gate and places the pointer
      frame() {
        if (!this.mode) return;
        const s = this.steps()[this.index];
        const splashing = performance.now() < this.splashUntil;
        if (splashing) this.startPos = igawa.position.clone();   // movement during the title doesn't count
        else if (s.gate === 'move' && igawa.position.distanceTo(this.startPos) > 2.2) { this.advance(); return; }

        const dlgOpen = !document.getElementById('dialogue-box').classList.contains('hidden');
        const away = splashing || dlgOpen || manualOpen || loopState.sceneLock;
        document.getElementById('tut-card').classList.toggle('away', away);

        const ptr = document.getElementById('tut-pointer');
        let shown = false;
        if (!away && s.target) {
          const rect = canvas.getBoundingClientRect();
          const v = s.target().clone().project(camera);
          const x = rect.left + (v.x * 0.5 + 0.5) * rect.width;
          const y = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
          if (v.z < 1 && x > 8 && x < window.innerWidth - 8 && y > 8 && y < window.innerHeight - 8) {
            ptr.style.left = `${x}px`; ptr.style.top = `${y}px`;
            shown = true;
          }
        }
        ptr.style.display = shown ? 'block' : 'none';
      }
    };
    document.getElementById('tut-next').addEventListener('click', () => { SoundFX.init(); Tutorial.advance(); });
    document.getElementById('hud-quit-btn').addEventListener('click', () => { SoundFX.init(); Tutorial.quit(); });
    document.getElementById('cover-tutorial-btn').addEventListener('click', () => Tutorial.start());
    document.getElementById('hud-tutorial-btn').addEventListener('click', () => {
      SoundFX.init();
      if (loopState.phase === 'house' && !loopState.sceneLock &&
          !window.confirm('Leave this run and start the tutorial? Your current progress will be lost.')) return;
      Tutorial.start();
    });

    document.getElementById('cover-manual-btn').addEventListener('click', () => { SoundFX.init(); Manual.open(); });
    document.getElementById('hud-manual-btn').addEventListener('click', () => { SoundFX.init(); Manual.open(); });
    document.getElementById('manual-close-btn').addEventListener('click', () => Manual.close());
    document.getElementById('manual-tab-desktop').addEventListener('click', () => Manual.showTab('desktop'));
    document.getElementById('manual-tab-mobile').addEventListener('click', () => Manual.showTab('mobile'));

    document.getElementById('cover-mute-btn').addEventListener('click', () => { SoundFX.init(); SoundFX.toggleMute(); });
    document.getElementById('hud-mute-btn').addEventListener('click', () => { SoundFX.init(); SoundFX.toggleMute(); });
    document.getElementById('start-game-btn').addEventListener('click', () => {
      SoundFX.init();
      const begin = () => {
        document.getElementById('cover-screen').classList.add('hidden');
        startPhoneIntro();
      };
      // First visit: the tutorial comes first. Otherwise straight into the game.
      if (!Tutorial.seen()) Tutorial.start();
      else begin();
    });
    document.getElementById('btn-stay-friends').addEventListener('click', () => { SoundFX.init(); stayWithFriends(); });
    // Hang Up is cosmetic: it ends the ringing/waveform but the player must still choose
    document.getElementById('btn-hang-up').addEventListener('click', () => {
      document.getElementById('phone-overlay').classList.add('call-ended');
    });
    document.getElementById('story-skip-btn').addEventListener('click', () => {
      StoryCutscene.finish(() => triggerEnding('bad'));
    });
    document.getElementById('storybook-overlay').addEventListener('click', () => Storybook.next());
    document.getElementById('sb-skip-btn').addEventListener('click', (e) => { e.stopPropagation(); Storybook.finish(); });
    document.getElementById('btn-rush-home').addEventListener('click', () => { SoundFX.init(); enterHouseAt1145(); });
    document.getElementById('dialogue-close-btn').addEventListener('click', advanceDialogue);

    // Main Quest card: tap to collapse / expand; starts collapsed on phones & short landscape screens
    const questCardEl = document.getElementById('quest-card');
    if (window.matchMedia('(max-width: 639px), (max-height: 500px)').matches) questCardEl.classList.add('compact');
    questCardEl.addEventListener('click', () => questCardEl.classList.toggle('compact'));
    document.getElementById('restart-game-btn').addEventListener('click', fullRestart);

    window.onload = () => { onResize(); GamePixSafe.loaded(); requestAnimationFrame(animate); };
