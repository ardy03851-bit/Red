/* =============================================================================
 * main.js — boot, wiring and the frame loop.
 * ========================================================================== */

import { createContext } from './gfx/gl.js';
import { Renderer } from './gfx/renderer.js';
import { Game } from './game/game.js';
import { UI } from './ui/ui.js';
import { Input } from './engine/input.js';
import { AudioEngine } from './engine/audio.js';
import { GameLoop } from './engine/loop.js';
import { loadSave } from './engine/save.js';

const app = document.getElementById('app');
const canvas = document.getElementById('game-canvas');

const saveData = loadSave();
const audio = new AudioEngine();
const input = new Input();

let renderer = null;
let game = null;
let ui = null;
let lastState = 'boot';
let deathTimer = 0;
let panelReturn = 'title';

/* ------------------------------------------------------------------ sizing */

function detectMobile() {
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 1;
}

function resolveQuality() {
  const pref = saveData.settings.quality || 'auto';
  if (pref !== 'auto') return pref;
  return detectMobile() ? 'balanced' : 'high';
}

function resize() {
  if (!renderer) return;
  const w = app.clientWidth || window.innerWidth;
  const h = app.clientHeight || window.innerHeight;
  const mobile = detectMobile();
  const dprCap = resolveQuality() === 'high' ? 2 : 1.5;
  const dpr = Math.min(window.devicePixelRatio || 1, dprCap, mobile ? 2 : 2);
  renderer.resize(w, h, dpr);
  if (game) game.setAspect(w, h);
}

/* ------------------------------------------------------------------- actions */

function applyTouchMode() {
  const pref = saveData.settings.showTouch || 'auto';
  const on = pref === 'on' || (pref === 'auto' && detectMobile());
  if (ui) ui.setTouchVisible(on);
}

function handleAction(action, value) {
  switch (action) {
    case 'start':
    case 'restart': {
      audio.unlock();
      audio.applySettings?.();
      panelReturn = 'title';
      ui.hideToast();
      ui.transitionTo(() => {
        game.startRun();
        audio.setNightIntensity(0.2);
      }, { mode: 'sweep', duration: 2100 });
      break;
    }
    case 'pause':
      if (!game) break;
      if (game.state === 'playing') game.pause();
      else if (game.state === 'paused') game.resume();
      break;
    case 'resume':
      if (game) game.resume();
      break;
    case 'menu':
      game.enterTitle();
      break;
    case 'howto':
      panelReturn = ui.screen;
      ui.setScreen('howto');
      break;
    case 'settings':
      panelReturn = ui.screen;
      ui.openSettings(panelReturn);
      break;
    case 'close':
      ui.setScreen(panelReturn || 'title');
      break;
    case 'quality': {
      saveData.settings.quality = value;
      renderer.setQuality(resolveQuality());
      ui.persist(saveData);
      resize();
      break;
    }
    case 'touchmode':
      saveData.settings.showTouch = value;
      ui.persist(saveData);
      applyTouchMode();
      break;
    default:
      break;
  }
}

/* ---------------------------------------------------------------------- boot */

function fail(message) {
  const boot = document.querySelector('[data-screen="boot"]');
  if (!boot) return;
  boot.classList.add('is-active');
  boot.innerHTML = `<div class="loading"><p style="max-width:520px;line-height:1.9;text-transform:none;letter-spacing:.02em;font-size:13px">${message}</p></div>`;
}

function boot() {
  ui = new UI({ audio, saveData, onAction: handleAction });
  applyTouchMode();
  input.bindTouch({
    stick: document.getElementById('stick'),
    jump: document.getElementById('btn-jump'),
    dash: document.getElementById('btn-dash'),
    interact: document.getElementById('btn-interact')
  });

  // let the loading screen paint before we build the atlas
  requestAnimationFrame(() => setTimeout(() => {
    try {
      const { gl, ext } = createContext(canvas, { alpha: false });
      renderer = new Renderer(canvas, { gl, ext, quality: resolveQuality() });
      game = new Game({ renderer, ui, audio, input, save: saveData });
      resize();
      ui.applyAudioSettings();
      game.enterTitle();
      ui.setScreen('title');
      audio.setNightIntensity(0.2);
      startLoop();
      window.addEventListener('resize', resize);
      window.addEventListener('orientationchange', () => setTimeout(resize, 250));
      if (window.ResizeObserver) new ResizeObserver(resize).observe(app);
    } catch (err) {
      console.error(err);
      fail(`The valley could not be kindled:<br><br>${err.message}`);
    }
  }, 30));
}

/* ---------------------------------------------------------------------- loop */

function startLoop() {
  const loop = new GameLoop(
    (dt, elapsed) => {
      if (!game) return;
      // keyboard pause shortcut
      game.update(dt);
      if (game.state === 'dead' || game.state === 'victory') deathTimer += dt;
    },
    (dt) => {
      if (!game) return;
      game.render(dt);
      input.endFrame();

      // ---- route state changes into the UI + supplied flame transition ----
      if (game.state !== lastState) {
        if (game.state === 'paused') ui.setScreen('pause');
        else if (game.state === 'playing') ui.setScreen('game');
        if (game.state === 'dead') {
          deathTimer = 0;
          ui.showDeathStats({
            ...game.stats,
            nightReached: game.nightsSurvived + 1,
            nightsSurvived: game.nightsSurvived
          });
          setTimeout(() => {
            if (!game || game.state !== 'dead') return;
            ui.transitionTo(() => ui.setScreen('dead'), { mode: 'iris', duration: 2000 });
          }, 900);
        }
        if (game.state === 'victory') {
          deathTimer = 0;
          ui.showVictoryStats(game.stats);
          setTimeout(() => {
            if (!game || game.state !== 'victory') return;
            ui.transitionTo(() => ui.setScreen('victory'), { mode: 'iris', duration: 2200 });
          }, 700);
        }
        lastState = game.state;
      }

      if (ui.debugOn) {
        ui.updateDebug({
          fps: loop.fps,
          width: canvas.width,
          height: canvas.height,
          scale: renderer.tier.scale,
          quality: renderer.quality,
          drawCalls: renderer.stats.drawCalls,
          sprites: renderer.stats.sprites,
          particles: renderer.stats.particles,
          lights: renderer.stats.lights,
          fuel: game.player.fuel,
          state: game.state
        });
      }

      // ---- audio ambience -------------------------------------------------
      if (game && (game.state === 'playing' || game.state === 'title')) {
        const night = game._env ? game._env.night : 0;
        audio.update(dt, {
          wind: game.weather.wind,
          rain: game.weather.rain,
          fire: 0.25 + game.player.fuelNorm * 0.6,
          night
        });
      }
    }
  );
  loop.start();
  window.__emberwild = { loop, game, renderer, ui, input, audio };
}

/* ------------------------------------------------------------ housekeeping */

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && game.state === 'playing') game.pause();
  if (!document.hidden && game && game.state === 'paused') {
    // remain paused; the player chooses when to continue
  }
});
window.addEventListener('beforeunload', () => {
  if (ui) ui.persist(saveData);
});
document.addEventListener('gesturestart', (e) => e.preventDefault());

boot();
