/* =============================================================================
 * ui.js — HUD, screens, settings, the supplied flame-button effect and the
 * supplied flame scene transition. Layout-first; the game only feeds it state.
 * ========================================================================== */

import { writeSave } from '../engine/save.js';
import { clamp01 } from '../engine/math.js';

const SCREENS = ['boot', 'title', 'howto', 'settings', 'pause', 'dead', 'victory'];

export class UI {
  constructor({ audio, saveData, onAction }) {
    this.audio = audio;
    this.saveData = saveData;
    this.onAction = onAction || (() => {});
    this.screen = 'boot';
    this.flameButtons = [];
    this.toastTimer = 0;
    this.cache = {};
    this.debugOn = false;
    this._settingsReturn = 'title';

    this.dom = {
      hud: document.getElementById('hud'),
      fuelFill: document.getElementById('fuel-fill'),
      fuelValue: document.getElementById('fuel-value'),
      fuelHint: document.getElementById('fuel-hint'),
      emberMeter: document.querySelector('.ember-meter'),
      phaseName: document.getElementById('phase-name'),
      phaseTime: document.getElementById('phase-time'),
      phaseFill: document.getElementById('phase-fill'),
      phaseSub: document.getElementById('phase-sub'),
      waystones: document.getElementById('waystone-count'),
      prompt: document.getElementById('prompt'),
      promptText: document.getElementById('prompt-text'),
      hint: document.getElementById('hint'),
      toast: document.getElementById('toast'),
      debug: document.getElementById('debug'),
      bestNights: document.getElementById('best-nights'),
      touch: document.getElementById('touch-ui'),
      deadStats: document.getElementById('dead-stats'),
      victoryStats: document.getElementById('victory-stats'),
      deadSub: document.getElementById('dead-sub'),
      pauseSub: document.getElementById('pause-sub'),
      quality: document.getElementById('quality-select'),
      volume: document.getElementById('volume-range'),
      music: document.getElementById('music-range'),
      touchSelect: document.getElementById('touch-select'),
      transitionMount: document.getElementById('transition-mount')
    };

    this.screens = {};
    document.querySelectorAll('.screen').forEach((el) => {
      this.screens[el.dataset.screen] = el;
    });

    this._bindButtons();
    this._bindSettings();
    this._bindKeys();
    this.transition = this._makeTransition();
    this.updateBestLabel();
  }

  /* ------------------------------------------------------------- transitions */

  _makeTransition() {
    if (typeof window.WebGLPainterlyFlameTransition !== 'function') return null;
    try {
      return new window.WebGLPainterlyFlameTransition({
        mount: this.dom.transitionMount,
        duration: 2000,
        mode: 'sweep',
        letterbox: true
      });
    } catch (err) {
      console.warn('transition unavailable', err);
      return null;
    }
  }

  /**
   * Play the supplied full-screen flame wipe; the callback fires while the
   * screen is fully veiled.
   */
  transitionTo(cb, opts = {}) {
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!this.transition || reduceMotion) {
      try { cb(); } catch (e) { console.error(e); }
      return Promise.resolve();
    }
    const mode = opts.mode || 'sweep';
    return this.transition.play(() => {
      try { cb(); } catch (e) { console.error(e); }
    }, {
      mode,
      duration: opts.duration || 2000,
      originX: opts.originX ?? 0.5,
      originY: opts.originY ?? 0.55,
      letterbox: true
    });
  }

  /* ----------------------------------------------------------------- screens */

  setScreen(name) {
    if (!SCREENS.includes(name)) name = 'game';
    const prev = this.screen;
    this.screen = name;
    document.body.dataset.screen = name;

    for (const key of SCREENS) {
      const el = this.screens[key];
      if (!el) continue;
      el.classList.toggle('is-active', key === name);
    }
    // game screens keep the world visible; panels dim it
    if (name !== 'game' && name !== 'boot' && this.screens[name]) {
      this.screens[name].scrollTop = 0;
    }

    this._rebuildFlameButtons();
    if (name !== 'game' && name !== 'title') this.hideToast();

    if (name === 'pause') {
      const lit = this.cache.waystones || '0 / 8';
      this.dom.pauseSub.textContent = `${this.cache.nightName || 'Night 1'} · ${lit} waystones burning`;
    }
    if (prev === 'howto' || prev === 'settings') {
      // returning from a panel opened from the pause menu
      if (name === 'game' || name === 'pause') this._rebuildFlameButtons();
    }
  }

  _activeScreenEl() {
    return this.screens[this.screen] || null;
  }

  _rebuildFlameButtons() {
    for (const btn of this.flameButtons) {
      try { btn.destroy(); } catch (e) { /* ignore */ }
    }
    this.flameButtons.length = 0;
    // A destroyed button removes its DOM, so the slot must be allowed to build again.
    document.querySelectorAll('[data-flame]').forEach((el) => {
      delete el.dataset.built;
      if (!el.firstChild) el.innerHTML = '';
    });

    const screenEl = this._activeScreenEl();
    if (!screenEl || typeof window.WebGLPainterlyFlameButton !== 'function') return;
    const slots = screenEl.querySelectorAll('[data-flame]');
    slots.forEach((slot) => {
      if (slot.dataset.built === '1') return;
      const label = slot.dataset.label || 'Continue';
      const action = slot.dataset.action || 'close';
      try {
        const btn = new window.WebGLPainterlyFlameButton(slot, {
          label,
          onClick: () => {
            this.audio.play('click');
            this.onAction(action);
          }
        });
        slot.dataset.built = '1';
        this.flameButtons.push(btn);
      } catch (err) {
        // graceful fallback: a plain button so the game is never unplayable
        const fallback = document.createElement('button');
        fallback.className = 'btn';
        fallback.textContent = label;
        fallback.style.margin = '6px 0';
        fallback.addEventListener('click', () => this.onAction(action));
        slot.appendChild(fallback);
      }
    });
  }

  /* ------------------------------------------------------------------ events */

  _bindButtons() {
    document.querySelectorAll('[data-action]').forEach((el) => {
      if (el.hasAttribute('data-flame')) return;
      el.addEventListener('click', () => {
        const action = el.dataset.action;
        this.audio.play('click');
        this.onAction(action);
      });
    });
    const pauseBtn = document.getElementById('pause-btn');
    if (pauseBtn) pauseBtn.addEventListener('click', () => this.onAction('pause'));
  }

  _bindKeys() {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        if (this.screen === 'howto' || this.screen === 'settings') this.onAction('close');
        else this.onAction('pause');
      }
      if (k === 'f3' || (k === '`' && e.shiftKey)) {
        e.preventDefault();
        this.debugOn = !this.debugOn;
        this.dom.debug.hidden = !this.debugOn;
      }
    });
  }

  _bindSettings() {
    const s = this.saveData.settings;
    if (this.dom.quality) {
      this.dom.quality.value = s.quality || 'auto';
      this.dom.quality.addEventListener('change', () => {
        s.quality = this.dom.quality.value;
        this.onAction('quality', s.quality);
        this.persist(this.saveData);
      });
    }
    if (this.dom.volume) {
      this.dom.volume.value = String(Math.round((s.volume ?? 0.8) * 100));
      this.dom.volume.addEventListener('input', () => {
        s.volume = Number(this.dom.volume.value) / 100;
        this.audio.setVolume(s.volume);
        this.persist(this.saveData);
      });
    }
    if (this.dom.music) {
      this.dom.music.value = String(Math.round((s.music ?? 0.5) * 100));
      this.dom.music.addEventListener('input', () => {
        s.music = Number(this.dom.music.value) / 100;
        this.audio.setMusicVolume(s.music);
        this.persist(this.saveData);
      });
    }
    if (this.dom.touchSelect) {
      this.dom.touchSelect.value = s.showTouch || 'auto';
      this.dom.touchSelect.addEventListener('change', () => {
        s.showTouch = this.dom.touchSelect.value;
        this.onAction('touchmode', s.showTouch);
        this.persist(this.saveData);
      });
    }
  }

  applyAudioSettings() {
    const s = this.saveData.settings;
    this.audio.setVolume(s.volume ?? 0.8);
    this.audio.setMusicVolume(s.music ?? 0.5);
  }

  /* --------------------------------------------------------------------- HUD */

  syncHud(d) {
    if (!d) return;
    const c = this.cache;

    // fuel
    const pct = Math.round(clamp01(d.fuel / d.maxFuel) * 100);
    if (pct !== c.fuelPct) {
      c.fuelPct = pct;
      this.dom.fuelFill.style.width = pct + '%';
      this.dom.fuelValue.textContent = String(Math.max(0, Math.round(d.fuel)));
      const low = pct < 28;
      if (low !== c.low) {
        c.low = low;
        this.dom.emberMeter.classList.toggle('low', low);
        this.dom.fuelHint.textContent = low ? 'fading — gather fuel' : 'fuel burns faster in the dark';
      }
    }

    // phase
    const name = `${d.phase === 'night' ? 'NIGHT' : 'DAY'} ${d.night}`;
    if (name !== c.phaseName) {
      c.phaseName = name;
      c.nightName = `Night ${d.night}`;
      this.dom.phaseName.textContent = name;
      document.body.dataset.phase = d.phase;
      this.dom.phaseSub.textContent = d.phase === 'night' ? 'hold until dawn' : 'reach the next dawn';
    }
    const mm = Math.floor(d.secondsLeft / 60);
    const ss = d.secondsLeft % 60;
    const timeStr = `${mm}:${String(ss).padStart(2, '0')}`;
    if (timeStr !== c.timeStr) {
      c.timeStr = timeStr;
      this.dom.phaseTime.textContent = timeStr;
    }
    const fill = Math.round((1 - clamp01(d.phaseFrac)) * 100);
    if (fill !== c.fill) {
      c.fill = fill;
      this.dom.phaseFill.style.width = fill + '%';
    }

    // waystones
    const ws = `${d.braziersLit} / ${d.braziersTotal}`;
    if (ws !== c.waystones) {
      c.waystones = ws;
      this.dom.waystones.textContent = ws;
    }

    // prompt
    const prompt = d.prompt || '';
    if (prompt !== c.prompt) {
      c.prompt = prompt;
      if (prompt) {
        const isKey = prompt.startsWith('E ');
        this.dom.prompt.hidden = false;
        this.dom.prompt.querySelector('kbd').style.display = isKey ? '' : 'none';
        this.dom.promptText.textContent = isKey ? prompt.slice(2) : prompt;
      } else {
        this.dom.prompt.hidden = true;
      }
    }

    // hint
    const hint = d.hint || '';
    if (hint !== c.hint) {
      c.hint = hint;
      this.dom.hint.hidden = !hint;
      this.dom.hint.textContent = hint;
    }
  }

  toast(message, small = false) {
    const el = this.dom.toast;
    el.textContent = message;
    el.classList.toggle('is-small', small);
    el.hidden = false;
    // force reflow so the transition replays for back-to-back toasts
    void el.offsetWidth;
    el.classList.add('is-on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.hideToast(), small ? 1400 : 2600);
  }

  hideToast() {
    const el = this.dom.toast;
    if (!el) return;
    el.classList.remove('is-on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { el.hidden = true; }, 300);
  }

  setTouchVisible(on) {
    document.body.dataset.touch = on ? 'true' : 'false';
    this.dom.touch.setAttribute('aria-hidden', on ? 'false' : 'true');
  }

  updateBestLabel() {
    const n = this.saveData.bestNights || 0;
    if (this.dom.bestNights) {
      this.dom.bestNights.textContent = n > 0
        ? `${n} night${n === 1 ? '' : 's'} survived`
        : 'no nights survived yet';
    }
  }

  showDeathStats(stats = {}) {
    const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
    const rows = [
      ['night', `${num(stats.nightReached, num(stats.nightsSurvived) + 1)}`],
      ['ember gathered', `${Math.round(num(stats.fuelCollected))}`],
      ['waystones lit', `${num(stats.braziersLit)}`],
      ['wisps scattered', `${num(stats.wispsScattered)}`]
    ];
    this.dom.deadStats.innerHTML = rows.map(([label, value]) =>
      `<div class="stat"><span class="stat-value">${value}</span><span class="stat-label">${label}</span></div>`
    ).join('');
    this.dom.deadSub.textContent = stats.nightsSurvived > 0
      ? `you lasted ${stats.nightsSurvived} night${stats.nightsSurvived === 1 ? '' : 's'}`
      : 'the dark closed in';
  }

  showVictoryStats(stats = {}) {
    const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
    const rows = [
      ['nights', `${num(stats.nightsSurvived)}`],
      ['ember gathered', `${Math.round(num(stats.fuelCollected))}`],
      ['waystones lit', `${num(stats.braziersLit)}`],
      ['wisps scattered', `${num(stats.wispsScattered)}`]
    ];
    this.dom.victoryStats.innerHTML = rows.map(([label, value]) =>
      `<div class="stat"><span class="stat-value">${value}</span><span class="stat-label">${label}</span></div>`
    ).join('');
  }

  persist(data) {
    writeSave(data);
    this.updateBestLabel();
  }

  updateDebug(info) {
    if (!this.debugOn) return;
    this.dom.debug.textContent =
      `fps ${info.fps.toFixed(0)}  ${info.width}×${info.height} @ ${info.scale.toFixed(2)}\n` +
      `quality ${info.quality}  draw calls ${info.drawCalls}\n` +
      `sprites ${info.sprites}  particles ${info.particles}  lights ${info.lights}\n` +
      `stamina ${info.fuel.toFixed(1)}  state ${info.state}`;
  }

  openSettings(returnTo) {
    this._settingsReturn = returnTo || this.screen;
    this.setScreen('settings');
  }

  closeSettings() {
    this.setScreen(this._settingsReturn || 'title');
  }
}
