/* =============================================================================
 * game.js — survival loop, world simulation, camera, objectives, feedback.
 *
 * A run: survive three nights in the valley. The flame burns fuel constantly,
 * faster at night, in rain and in the cold water. Braziers are the only warmth;
 * lighting one costs fuel but pays it back and keeps the ash-wisps away.
 * ========================================================================== */

import { clamp, clamp01, damp, lerp, makeRng, smoothstep } from '../engine/math.js';
import { computeSky } from '../gfx/palette.js';
import { World } from './world.js';
import { Player, PLAYER } from './player.js';
import { Particles, Wisp } from './entities.js';

const BASE_VIEW_HEIGHT = 780;
const DAY_LENGTH = 82;
const NIGHT_LENGTH = 64;
const NIGHTS_TO_WIN = 3;
const BRAZIER_COST = 22;
const HEAT_RADIUS = 430;

export class Game {
  /**
   * @param {{renderer: any, ui: any, audio: any, input: any, save: any, state: object}} deps
   */
  constructor(deps) {
    this.renderer = deps.renderer;
    this.ui = deps.ui;
    this.audio = deps.audio;
    this.input = deps.input;
    this.saveData = deps.save;

    this.state = 'title';
    this.time = 0;
    this.clock = 0;

    this.world = new World(1234);
    this.player = new Player(this.world);
    this.player.flame = this.renderer.flame;

    this.particles = new Particles(1500);
    this.wisps = [];
    this.rng = makeRng(2024);

    this.camera = { x: this.world.spawn.x, y: this.world.spawn.y + 120, zoom: 1, shakeX: 0, shakeY: 0 };
    this.shake = 0;
    this.flash = 0;
    this.flashCol = [1, 0.45, 0.15];

    this.phase = 'day';
    this.phaseTime = 30;
    this.night = 1;
    this.nightsSurvived = 0;
    this.dayT = 0.5;

    this.weather = { wind: 0.25, rain: 0, squallTimer: 34, squallActive: 0 };
    this.lights = [];
    this.sprites = [];
    this.glows = [];
    this.particleList = [];

    this.prompt = null;
    this.hint = null;
    this.hintTimer = 0;
    this.wispsSpawned = 0;
    this.wispTimer = 12;
    this.toastCooldown = 0;
    this.stats = { fuelCollected: 0, braziersLit: 0, wispsScattered: 0, timeAlive: 0 };

    this.aspect = 16 / 9;
    this.view = { x: BASE_VIEW_HEIGHT * this.aspect, y: BASE_VIEW_HEIGHT };

    this.attractAngle = 0;
    this._frame = {
      camera: this.camera,
      env: null,
      world: this.world,
      sprites: this.sprites,
      glows: this.glows,
      player: { x: 0, y: 0, energy: 1, chill: 0, scale: 1, alpha: 1, tintAdd: [0, 0, 0], heat: 0.6, windX: 0 },
      particles: this.particleList,
      lights: this.lights,
      post: {},
      time: 0,
      dt: 0.016
    };
  }

  /* ------------------------------------------------------------------ state */

  setAspect(w, h) {
    this.aspect = w / Math.max(1, h);
    this.view.y = BASE_VIEW_HEIGHT;
    this.view.x = BASE_VIEW_HEIGHT * this.aspect;
  }

  startRun() {
    const seed = (Math.random() * 100000) | 0;
    this.world = new World(seed);
    this.player.reset(this.world);
    this.player.flame = this.renderer.flame;
    this.particles.clear();
    this.wisps.length = 0;
    this.stats = { fuelCollected: 0, braziersLit: 0, wispsScattered: 0, timeAlive: 0 };

    this.phase = 'day';
    this.phaseTime = 6;
    this.night = 1;
    this.nightsSurvived = 0;
    this.dayT = 0.33;
    this.weather = { wind: 0.28, rain: 0, squallTimer: 40, squallActive: 0 };
    this.camera.x = this.player.x;
    this.camera.y = this.player.y + 120;
    this.shake = 0;
    this.flash = 0;

    this.state = 'playing';
    this.ui.setScreen('game');
    this.ui.hideToast();
    const touch = document.body.dataset.touch === 'true';
    this.hint = this.saveData.tutorialSeen ? null
      : (touch ? 'Drag to move · tap ⬈ to leap · E to kindle' : 'A / D to move · SPACE to leap · E to kindle');
    this.hintTimer = this.saveData.tutorialSeen ? 0 : 9;
    this.saveData.tutorialSeen = true;
    this.ui.syncHud(this.hudData());
  }

  enterTitle() {
    this.state = 'title';
    this.ui.setScreen('title');
    this.wisps.length = 0;
    this.particles.clear();
    this.phase = 'day';
    this.phaseTime = 30;
    this.dayT = 0.705;
    this.weather.wind = 0.35;
    this.weather.rain = 0;
    // frame the attract shot in an uncluttered stretch of the valley
    const spot = this.world.clearSpot(560);
    this.player.reset(this.world);
    this.player.x = spot;
    this.player.y = this.world.heightAt(spot);
    this.player.flame = this.renderer.flame;
    this.camera.x = this.player.x - 210;
    this.camera.y = this.player.y + 120;
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.ui.setScreen('pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.setScreen('game');
  }

  die() {
    if (this.state === 'dead') return;
    this.state = 'dead';
    this.deadTimer = 0;
    this.audio.play('extinguish');
    this.shake = 1.2;
    this.flash = 0.7;
    this.flashCol = [0.9, 0.35, 0.15];
    this.burst(this.player.x, this.player.y + 60, 46, 'dying');
    this.saveData.bestNights = Math.max(this.saveData.bestNights, this.nightsSurvived);
    this.saveData.runs = (this.saveData.runs || 0) + 1;
    this.ui.persist(this.saveData);
  }

  victory() {
    if (this.state === 'victory') return;
    this.state = 'victory';
    this.audio.play('dawn');
    this.flash = 0.5;
    this.flashCol = [1, 0.82, 0.5];
    this.saveData.bestNights = Math.max(this.saveData.bestNights, this.nightsSurvived);
    this.ui.persist(this.saveData);
  }

  /* ------------------------------------------------------------------ update */

  update(dt) {
    this.time += dt;
    this.clock += dt;
    this.toastCooldown = Math.max(0, this.toastCooldown - dt);
    this.hintTimer = Math.max(0, this.hintTimer - dt);
    if (this.hintTimer <= 0 && this.hint && !this.prompt) this.hint = null;

    if (this.state === 'title') {
      this.updateAttract(dt);
    } else if (this.state === 'playing') {
      this.updatePlaying(dt);
    } else if (this.state === 'dead' || this.state === 'victory') {
      this.deadTimer = (this.deadTimer || 0) + dt;
      this.updateVisuals(dt, true);
    } else {
      // paused: keep the world alive but frozen
      this.updateVisuals(dt, true);
    }

    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.updateCamera(dt, this.state === 'title');
  }

  updateAttract(dt) {
    this.player.flame.setAnimation('idle', 6);
    this.player.flame.facingTarget = 1;
    this.player.flame.mod.energy = 0.85;
    this.player.flame.mod.chill = 0;
    this.player.flame.mod.windX = -0.2;
    this.attractAngle += dt * 0.12;
    this.camera.x = this.player.x - 120 + Math.sin(this.attractAngle) * 220;
    this.camera.y = this.player.y + 118;
    this.updateWeather(dt, true);
    this.spawnAmbient(dt, true);
    this.updateVisuals(dt, true);
    // a few drifting embers to keep the title screen alive
    if (this.rng() < dt * 6) {
      this.particles.spawn({
        x: this.player.x + (this.rng() - 0.5) * 180,
        y: this.player.y + 40 + this.rng() * 90,
        vx: (this.rng() - 0.5) * 30,
        vy: 40 + this.rng() * 60,
        life: 2 + this.rng() * 2,
        size: 4 + this.rng() * 6,
        r: 1, g: 0.55, b: 0.2, alpha: 0.85, additive: true, drag: 0.5, gravity: -6
      });
    }
  }

  updatePlaying(dt) {
    const p = this.player;
    const input = this.input;
    input.sample();

    if (input.interactPressed && this.paused) return;

    // ---- time of day -----------------------------------------------------
    this.phaseTime += dt;
    if (this.phase === 'day' && this.phaseTime >= DAY_LENGTH) {
      this.phase = 'night';
      this.phaseTime = 0;
      this.ui.syncHud(this.hudData());
      this.ui.toast(`Night ${this.night} · the cold comes`);
      this.audio.play('warning');
      this.hint = 'Kindle the waystones — E — they are your only warmth';
      this.hintTimer = 8;
      this.wispTimer = 8;
    } else if (this.phase === 'night' && this.phaseTime >= NIGHT_LENGTH) {
      this.phase = 'day';
      this.phaseTime = 0;
      this.nightsSurvived++;
      this.night = this.nightsSurvived + 1;
      this.wisps.length = 0;
      this.wispTimer = 9;
      this.world.refillPickups(this.rng);
      this.audio.play('dawn');
      this.ui.toast(`Dawn ${this.nightsSurvived} · you are still burning`);
      if (this.nightsSurvived >= NIGHTS_TO_WIN) {
        this.victory();
        return;
      }
    }
    this.updateDayT();

    // ---- weather ---------------------------------------------------------
    this.updateWeather(dt, false);

    // ---- heat / brazier status ------------------------------------------
    let heat = 0;
    for (const b of this.world.braziers) {
      if (!b.lit) { b.heat = 0; continue; }
      b.heat = Math.min(1, b.heat + dt * 1.4);
      b.litTimer += dt;
      const d = Math.hypot(p.x - b.x, (p.y + 60) - (b.y + 80));
      heat = Math.max(heat, clamp01(1 - d / HEAT_RADIUS));
    }

    // ---- player ----------------------------------------------------------
    const gust = this.weather.wind > 0.62 ? (this.weather.wind - 0.62) * 2.2 : 0;
    p.update(dt, input, {
      night: this.nightAmount(),
      rain: this.weather.rain,
      wind: this.weather.wind,
      gust,
      nearbyHeat: heat
    });

    for (const ev of p.events) this.handlePlayerEvent(ev);
    p.events.length = 0;

    this.stats.timeAlive += dt;

    if (p.dead && this.state === 'playing') {
      this.die();
      return;
    }

    // ---- pickups ---------------------------------------------------------
    for (const pk of this.world.pickups) {
      if (pk.taken) continue;
      const dx = Math.abs(p.x - pk.x);
      const dy = Math.abs(p.y - pk.y);
      if (dx < 54 && dy < 90) {
        pk.taken = true;
        const gained = p.addFuel(pk.fuel);
        this.stats.fuelCollected += gained;
        this.audio.play('pickup', { pan: this.panFor(pk.x) });
        this.ui.toast(`+${Math.round(gained)} ember`, true);
        this.flash = 0.14;
        this.flashCol = [1, 0.62, 0.25];
        this.burst(pk.x, pk.y + 14, 12, 'pickup');
      }
    }

    // ---- brazier interaction --------------------------------------------
    this.prompt = null;
    const near = this.world.brazierNear(p.x, p.y, 150);
    if (near && !near.lit) {
      if (p.fuel >= BRAZIER_COST) {
        this.prompt = (document.body.dataset.touch === 'true' ? 'E · ' : 'E · ') + 'Kindle the waystone';
        if (input.interactPressed) this.igniteBrazier(near);
      } else {
        this.prompt = `Needs ${BRAZIER_COST} ember to kindle`;
      }
    } else if (near && near.lit) {
      this.prompt = `${near.name} · burning`;
    }

    // ---- wisps -----------------------------------------------------------
    this.updateWisps(dt);

    // ---- ambient particles ----------------------------------------------
    this.spawnAmbient(dt, false);
    this.updateVisuals(dt, false);

    // ---- hud -------------------------------------------------------------
    this.ui.syncHud(this.hudData());
  }

  updateDayT() {
    if (this.phase === 'day') {
      const f = clamp01(this.phaseTime / DAY_LENGTH);
      this.dayT = 0.30 + f * 0.42;
    } else {
      const f = clamp01(this.phaseTime / NIGHT_LENGTH);
      this.dayT = 0.72 + f * 0.53;
    }
  }

  nightAmount() {
    const env = this._env || computeSky(this.dayT, this.weather);
    return env.night;
  }

  ignitionCheck() {}

  igniteBrazier(b) {
    const p = this.player;
    if (p.fuel < BRAZIER_COST) return;
    p.fuel = clamp(p.fuel - BRAZIER_COST, 0, p.maxFuel);
    b.lit = true;
    b.heat = 0;
    b.litTimer = 0;
    this.stats.braziersLit++;
    this.audio.play('ignite', { pan: this.panFor(b.x) });
    this.flash = 0.34;
    this.flashCol = [1, 0.55, 0.2];
    this.shake = 0.55;
    if (p.flame) p.flame.kick(0.85);
    this.burst(b.x, b.y + 120, 34, 'ignite');
    this.ui.toast(`${b.name} is burning`);
    this.hintTimer = 0;
    this.hint = null;
  }

  handlePlayerEvent(ev) {
    const p = this.player;
    switch (ev.type) {
      case 'jump':
        this.audio.play('jump');
        break;
      case 'land':
        if (ev.data.impact > 0.25) {
          this.audio.play('land');
          this.dust(p.x, p.y, 8 + Math.round(ev.data.impact * 10));
          if (ev.data.impact > 0.6) this.shake = Math.max(this.shake, 0.18);
        }
        break;
      case 'dash':
        this.audio.play('dash');
        this.burst(p.x, p.y + 40, 14, 'dash');
        this.shake = Math.max(this.shake, 0.16);
        break;
      case 'step':
        this.dust(p.x, p.y, 2);
        break;
      case 'hurt':
        this.audio.play('hit');
        this.flash = 0.4;
        this.flashCol = [1, 0.35, 0.2];
        this.shake = Math.max(this.shake, 0.5);
        this.burst(p.x, p.y + 60, 20, 'hurt');
        break;
      case 'extinguish':
        this.die();
        break;
      default:
        break;
    }
  }

  /* -------------------------------------------------------------- weather */

  updateWeather(dt, attract) {
    const w = this.weather;
    // slow breathing wind
    w.wind = clamp01(0.22 + 0.22 * Math.sin(this.time * 0.17) + 0.16 * Math.sin(this.time * 0.41 + 1.7) + 0.08 * Math.sin(this.time * 1.3));
    if (attract) {
      w.rain = Math.max(0, w.rain - dt * 0.4);
      return;
    }
    w.squallTimer -= dt;
    if (w.squallTimer <= 0 && w.squallActive <= 0) {
      w.squallActive = 10 + this.rng() * 12;
      w.squallTimer = 38 + this.rng() * 30;
      if (this.phase === 'night' || this.rng() < 0.4) {
        this.ui.toast('A squall rolls in');
      }
    }
    if (w.squallActive > 0) {
      w.squallActive -= dt;
      w.rain = Math.min(0.85, w.rain + dt * 0.5);
      w.wind = Math.min(1, w.wind + 0.35);
    } else {
      w.rain = Math.max(0, w.rain - dt * 0.3);
    }
  }

  /* ------------------------------------------------------------------ wisps */

  updateWisps(dt) {
    const p = this.player;
    const night = this.nightAmount();
    const maxWisps = this.phase === 'night' ? Math.min(7, 2 + this.nightsSurvived * 2) : 1;

    this.wispTimer -= dt;
    if (this.phase === 'night' && this.wisps.length < maxWisps && this.wispTimer <= 0) {
      this.wispTimer = 5.5 - this.nightsSurvived * 0.6;
      const side = this.rng() < 0.5 ? -1 : 1;
      const sx = clamp(p.x + side * (this.view.x * 0.55 + 120), this.world.bounds.minX + 40, this.world.bounds.maxX - 40);
      const sy = this.world.heightAt(sx) + 120 + this.rng() * 160;
      this.wisps.push(new Wisp(sx, sy));
    }

    for (let i = this.wisps.length - 1; i >= 0; i--) {
      const wisp = this.wisps[i];
      const res = wisp.update(dt, p, this.world.braziers, { night });
      // dash through a wisp scatters it
      if (p.dashing && wisp.alive) {
        const d = Math.hypot(p.x - wisp.x, (p.y + 50) - wisp.y);
        if (d < 110) {
          wisp.alive = false;
          this.stats.wispsScattered++;
          p.addFuel(5);
          this.audio.play('wisp', { pan: this.panFor(wisp.x) });
          this.burst(wisp.x, wisp.y, 22, 'wisp');
          this.flash = 0.22;
          this.flashCol = [0.5, 0.75, 1];
        }
      }
      if (res.hit) {
        this.burst(wisp.x, wisp.y, 12, 'wisp');
      }
      if (!wisp.alive) {
        this.burst(wisp.x, wisp.y, 16, 'wisp');
        this.wisps.splice(i, 1);
      }
    }
  }

  /* -------------------------------------------------------------- particles */

  burst(x, y, n, kind) {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const sp = 40 + rng() * 220;
      switch (kind) {
        case 'ignite':
          this.particles.spawn({
            x, y, vx: Math.cos(a) * sp * 0.8, vy: Math.abs(Math.sin(a)) * sp + 60,
            life: 0.7 + rng() * 0.9, size: 5 + rng() * 10, grow: 6,
            r: 1, g: 0.55 + rng() * 0.3, b: 0.16, alpha: 0.95, additive: true,
            gravity: -60, drag: 0.9
          });
          if (i % 3 === 0) {
            this.particles.spawn({
              x, y: y + 30, vx: (rng() - 0.5) * 60, vy: 70 + rng() * 80,
              life: 1.6 + rng(), size: 26 + rng() * 30, grow: 26,
              r: 0.3, g: 0.28, b: 0.3, alpha: 0.22, additive: false, drag: 0.5, gravity: -10, lit: 0.7
            });
          }
          break;
        case 'pickup':
          this.particles.spawn({
            x, y, vx: Math.cos(a) * sp * 0.5, vy: 60 + Math.abs(Math.sin(a)) * sp * 0.8,
            life: 0.5 + rng() * 0.5, size: 3 + rng() * 4,
            r: 1, g: 0.78, b: 0.34, alpha: 0.9, additive: true, gravity: -30, drag: 1.2
          });
          break;
        case 'dash':
          this.particles.spawn({
            x, y, vx: Math.cos(a) * sp * 0.5, vy: Math.sin(a) * sp * 0.3,
            life: 0.4 + rng() * 0.5, size: 6 + rng() * 10, grow: 14,
            r: 0.5, g: 0.52, b: 0.58, alpha: 0.3, additive: false, drag: 1.4, lit: 0.4
          });
          break;
        case 'hurt':
        case 'dying':
          this.particles.spawn({
            x, y, vx: Math.cos(a) * sp, vy: Math.abs(Math.sin(a)) * sp * 0.9,
            life: 0.6 + rng() * 0.9, size: 5 + rng() * 8, grow: 8,
            r: 1, g: 0.35, b: 0.12, alpha: 0.85, additive: true, gravity: -40, drag: 0.9
          });
          this.particles.spawn({
            x, y, vx: Math.cos(a) * sp * 0.4, vy: 40 + Math.abs(Math.sin(a)) * 60,
            life: 1.2 + rng(), size: 22 + rng() * 26, grow: 24,
            r: 0.16, g: 0.15, b: 0.16, alpha: 0.3, additive: false, drag: 0.7, lit: 0.3
          });
          break;
        case 'wisp':
          this.particles.spawn({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
            life: 0.5 + rng() * 0.7, size: 4 + rng() * 7, grow: 4,
            r: 0.55, g: 0.78, b: 1.0, alpha: 0.9, additive: true, drag: 1.4
          });
          break;
        default:
          break;
      }
    }
  }

  dust(x, y, n) {
    for (let i = 0; i < n; i++) {
      this.particles.spawn({
        x: x + (this.rng() - 0.5) * 26,
        y: y + 4 + this.rng() * 8,
        vx: (this.rng() - 0.5) * 60 - this.player.vx * 0.12,
        vy: 20 + this.rng() * 40,
        life: 0.5 + this.rng() * 0.6,
        size: 8 + this.rng() * 14,
        grow: 20,
        r: 0.42, g: 0.37, b: 0.3, alpha: 0.26, additive: false, drag: 1.6, lit: 0.5
      });
    }
  }

  spawnAmbient(dt, attract) {
    const cam = this.camera;
    const left = cam.x - this.view.x * 0.6;
    const right = cam.x + this.view.x * 0.6;
    const rng = this.rng;
    const fire = this.player.fuelNorm;

    // embers rising from the player's flame
    const emberRate = (attract ? 10 : 16) * (0.4 + fire * 0.8);
    if (rng() < dt * emberRate) {
      this.particles.spawn({
        x: this.player.x + (rng() - 0.5) * 46,
        y: this.player.y + 40 + rng() * 70,
        vx: (rng() - 0.5) * 26 - this.weather.wind * 40,
        vy: 45 + rng() * 90,
        life: 1.4 + rng() * 1.9,
        size: 2.5 + rng() * 5,
        r: 1, g: 0.55, b: 0.2, alpha: 0.9, additive: true, gravity: -12, drag: 0.35
      });
    }

    // smoke from the flame when it is struggling
    if (fire < 0.5 && rng() < dt * 8) {
      this.particles.spawn({
        x: this.player.x + (rng() - 0.5) * 30,
        y: this.player.y + 90 + rng() * 60,
        vx: (rng() - 0.5) * 18, vy: 30 + rng() * 40,
        life: 1.6 + rng(), size: 18 + rng() * 18, grow: 22,
        r: 0.2, g: 0.2, b: 0.22, alpha: 0.22, drag: 0.6, lit: 0.4
      });
    }

    // braziers: flames, sparks and smoke
    for (const b of this.world.braziers) {
      if (!b.lit) continue;
      if (b.x < left - 200 || b.x > right + 200) continue;
      if (rng() < dt * 26) {
        this.particles.spawn({
          x: b.x + (rng() - 0.5) * 40,
          y: b.y + 175 + rng() * 20,
          vx: (rng() - 0.5) * 30, vy: 60 + rng() * 90,
          life: 1 + rng() * 1.4, size: 3 + rng() * 5,
          r: 1, g: 0.6, b: 0.22, alpha: 0.95, additive: true, gravity: -30, drag: 0.5
        });
      }
      if (rng() < dt * 7) {
        this.particles.spawn({
          x: b.x + (rng() - 0.5) * 30,
          y: b.y + 210,
          vx: (rng() - 0.5) * 22 - this.weather.wind * 26, vy: 50 + rng() * 50,
          life: 2 + rng() * 1.6, size: 26 + rng() * 26, grow: 32,
          r: 0.22, g: 0.21, b: 0.2, alpha: 0.26, drag: 0.4, lit: 0.8
        });
      }
    }

    // wind-borne ash / leaves
    if (rng() < dt * (4 + this.weather.wind * 22)) {
      const x = cam.x + (rng() - 0.5) * this.view.x * 1.2;
      this.particles.spawn({
        x, y: this.world.heightAt(x) + 20 + rng() * 220,
        vx: this.weather.wind * 120 + 20, vy: (rng() - 0.5) * 40,
        life: 2.4 + rng() * 2.4, size: 3 + rng() * 5,
        r: 0.55, g: 0.5, b: 0.42, alpha: 0.5, drag: 0.25,
        rot: rng() * 6.28, spin: (rng() - 0.5) * 4, lit: 0.6
      });
    }

    // rain
    if (this.weather.rain > 0.05) {
      const count = Math.round(this.weather.rain * 90 * dt * 60 * 0.25);
      for (let i = 0; i < count; i++) {
        const x = cam.x + (rng() - 0.5) * this.view.x * 1.4;
        this.particles.spawn({
          x, y: cam.y + this.view.y * 0.6 + rng() * 120,
          vx: -this.weather.wind * 260 - 60, vy: -900 - rng() * 300,
          life: 1.4, size: 22 + rng() * 14, stretch: 0.16,
          r: 0.55, g: 0.68, b: 0.82, alpha: 0.22, additive: true, drag: 0.05,
          rot: -0.16
        });
      }
    }

    // fireflies in the warm hours
    if (this.phase === 'day' || attract) {
      if (rng() < dt * 3) {
        this.particles.spawn({
          x: cam.x + (rng() - 0.5) * this.view.x * 1.1,
          y: this.world.heightAt(cam.x) + 40 + rng() * 200,
          vx: (rng() - 0.5) * 24, vy: (rng() - 0.5) * 20,
          life: 3 + rng() * 3, size: 4 + rng() * 4,
          r: 1, g: 0.86, b: 0.42, alpha: 0.55, additive: true, drag: 0.3
        });
      }
    }
  }

  /* ---------------------------------------------------------------- visuals */

  updateVisuals(dt, frozen) {
    const p = this.player;
    // keep the environment in sync even on frames that are not rendered
    this._env = computeSky(this.dayT, this.weather);
    this.particleList = this.particles.update(frozen ? 0 : dt, this.weather.wind * 0.6 - 0.3);

    // lights: flame + lit braziers + wisps (max 8 by renderer)
    const lights = this.lights;
    lights.length = 0;
    lights.push(p.light);
    for (const b of this.world.braziers) {
      if (!b.lit) continue;
      if (Math.abs(b.x - this.camera.x) > this.view.x) continue;
      const flick = 0.9 + 0.1 * Math.sin(this.time * 9 + b.flicker) + 0.05 * Math.sin(this.time * 23 + b.flicker * 3);
      const heatUp = 0.5 + b.heat * 0.5;
      lights.push({
        x: b.x, y: b.y + 168,
        r: 1.15 * flick * heatUp, g: 0.55 * flick * heatUp, b: 0.18 * flick * heatUp,
        radius: 360 + b.heat * 190
      });
    }
    for (const w of this.wisps) {
      if (lights.length >= 8) break;
      lights.push(w.light);
    }

    // sprite list
    this.buildSprites();
  }

  buildSprites() {
    const sprites = this.sprites;
    const glows = this.glows;
    sprites.length = 0;
    glows.length = 0;

    const frames = this.renderer.atlas.frames;
    const uv = this.renderer.atlas.uvs;
    const cam = this.camera;
    const halfW = this.view.x * 0.62;
    const left = cam.x - halfW;
    const right = cam.x + halfW;

    const night = this.nightAmount();

    // ---- static scatter ---------------------------------------------------
    for (const prop of this.world.props) {
      if (prop.x < left - 700 || prop.x > right + 700) continue;
      const f = frames[prop.frame];
      if (!f) continue;
      const flip = prop.flip;
      const u = uv[prop.frame];
      const uv4 = flip ? [u[2], u[1], u[0], u[3]] : u;
      sprites.push({
        x: prop.x, y: prop.y, w: prop.w, h: prop.h,
        uv: uv4,
        tint: prop.alpha ? [1, 1, 1, prop.alpha] : [1, 1, 1, 1],
        rot: prop.rot || 0,
        light: prop.light,
        glow: 0,
        pivot: [0.5, 0]
      });
    }

    // ---- pickups ----------------------------------------------------------
    for (const pk of this.world.pickups) {
      if (pk.taken) continue;
      if (pk.x < left - 200 || pk.x > right + 200) continue;
      const bob = Math.sin(this.time * 2 + pk.phase) * 3;
      const u = uv[pk.frame];
      sprites.push({
        x: pk.x, y: pk.y + 10 + bob, w: pk.w, h: pk.h, uv: u,
        tint: [1, 1, 1, 1], rot: 0, light: 1, glow: 0.06, pivot: [0.5, 0]
      });
      const glowAmt = 0.14 + night * 0.34 + 0.06 * Math.sin(this.time * 3 + pk.phase);
      glows.push({
        x: pk.x, y: pk.y + pk.h * 0.55, w: 104, h: 78,
        tint: [1, 0.6, 0.24, glowAmt], y: pk.y
      });
    }

    // ---- braziers ---------------------------------------------------------
    for (const b of this.world.braziers) {
      if (b.x < left - 300 || b.x > right + 300) continue;
      const u = uv.brazier;
      sprites.push({
        x: b.x, y: b.y + 4, w: 150, h: 210, uv: u,
        tint: b.lit ? [1.12, 1.0, 0.9, 1] : [1, 1, 1, 1],
        rot: 0, light: 1, glow: b.lit ? 0.15 : 0, pivot: [0.5, 0]
      });
      if (b.lit) {
        const flick = 0.84 + 0.16 * Math.sin(this.time * 11 + b.flicker) + 0.07 * Math.sin(this.time * 27 + b.flicker * 2.3);
        glows.push({
          x: b.x, y: b.y + 178, w: 260 * flick, h: 250 * flick,
          tint: [1, 0.42, 0.13, 0.17 * flick], y: b.y + 176
        });
        glows.push({
          x: b.x, y: b.y + 150, w: 78 * flick, h: 120 * flick,
          tint: [1, 0.70, 0.32, 0.42 * flick], y: b.y + 150
        });
      } else {
        glows.push({
          x: b.x, y: b.y + 150, w: 96, h: 96,
          tint: [1, 0.42, 0.12, 0.05], y: b.y + 150
        });
      }
    }

    // ---- wisps ------------------------------------------------------------
    for (const wisp of this.wisps) {
      if (wisp.x < left - 200 || wisp.x > right + 200) continue;
      const s = wisp.scale * wisp.spawnT;
      sprites.push({
        x: wisp.x, y: wisp.y, w: 120 * s, h: 120 * s,
        uv: uv.wisp, tint: [0.9, 0.95, 1.1, 0.92 * wisp.spawnT],
        rot: 0, light: 0.4, glow: 0.15, pivot: [0.5, 0.5]
      });
      glows.push({
        x: wisp.x, y: wisp.y, w: 150 * s, h: 150 * s,
        tint: [0.35, 0.62, 1.0, 0.38 * wisp.spawnT], y: wisp.y
      });
    }

    // ---- player: ground shadow + glow ------------------------------------
    const p = this.player;
    const shadowW = 150 * (0.75 + p.fuelNorm * 0.3);
    sprites.push({
      x: p.x, y: p.y + 2, w: shadowW, h: shadowW * 0.36,
      uv: uv.shadow, tint: [0, 0, 0, 0.42], rot: 0, light: 0, glow: 0, pivot: [0.5, 0]
    });
    const fuel = p.fuelNorm;
    const flick = 0.9 + 0.1 * Math.sin(this.time * 13);
    const gs = (0.5 + fuel * 0.55) * flick;
    glows.push({
      x: p.x, y: p.y + 80 * p.visualScale, w: 300 * gs, h: 300 * gs,
      tint: [1, 0.42, 0.12, 0.13 + fuel * 0.13], y: p.y + 70
    });
    glows.push({
      x: p.x, y: p.y + 55 * p.visualScale, w: 104 * gs, h: 156 * gs,
      tint: [1, 0.62, 0.26, 0.24], y: p.y + 40
    });
  }

  /* --------------------------------------------------------------- camera */

  updateCamera(dt, attract) {
    const p = this.player;
    const cam = this.camera;
    if (!attract) {
      const lookAhead = p.facing * 110 + p.vx * 0.16;
      const targetX = p.x + lookAhead;
      const targetY = p.y + this.view.y * 0.155 + (p.onGround ? 0 : clamp(p.vy * 0.08, -60, 90));
      cam.x = damp(cam.x, targetX, 4.2, dt);
      cam.y = damp(cam.y, targetY, 3.6, dt);
      const halfW = this.view.x * 0.5;
      cam.x = clamp(cam.x, this.world.bounds.minX + halfW * 0.55, this.world.bounds.maxX - halfW * 0.55);
      cam.y = clamp(cam.y, -260, 420);
    }
    const amp = this.shake * 18;
    cam.shakeX = amp ? (Math.random() - 0.5) * amp : 0;
    cam.shakeY = amp ? (Math.random() - 0.5) * amp : 0;
    this.time = this.time;
  }

  panFor(x) {
    const d = (x - this.camera.x) / (this.view.x * 0.5);
    return clamp(d, -1, 1);
  }

  hudData() {
    const p = this.player;
    const phaseFrac = this.phase === 'day'
      ? this.phaseTime / DAY_LENGTH
      : this.phaseTime / NIGHT_LENGTH;
    const secondsLeft = Math.max(0, Math.ceil((this.phase === 'day' ? DAY_LENGTH : NIGHT_LENGTH) - this.phaseTime));
    return {
      state: this.state,
      fuel: p.fuel,
      maxFuel: p.maxFuel,
      phase: this.phase,
      phaseFrac,
      secondsLeft,
      night: this.night,
      nightsSurvived: this.nightsSurvived,
      nightsToWin: NIGHTS_TO_WIN,
      braziersLit: this.world.litBrazierCount(),
      braziersTotal: this.world.braziers.length,
      prompt: this.prompt,
      hint: this.hintTimer > 0 ? this.hint : null,
      rain: this.weather.rain,
      wind: this.weather.wind,
      nearUnlit: !!this.world.brazierNear(p.x, p.y, 260)
    };
  }

  /* ----------------------------------------------------------------- render */

  render(dt) {
    const env = computeSky(this.dayT, this.weather);
    this._env = env;

    // flame presentation
    const p = this.player;
    const flame = this.renderer.flame;
    p.flame = flame;
    flame.facingTarget = p.state === 'title' ? 1 : p.facing;

    const chill = smoothstep(48, 8, p.fuel);
    const frame = this._frame;
    frame.dt = dt;
    frame.time = this.time;
    frame.camera = this.camera;
    frame.env = env;
    frame.world = this.world;
    frame.player.x = p.x;
    frame.player.y = p.y;
    frame.player.energy = 0.35 + 0.65 * p.fuelNorm;
    frame.player.chill = chill;
    frame.player.scale = p.visualScale;
    frame.player.alpha = this.state === 'dead' && this.deadTimer > 0.35 ? Math.max(0, 1 - this.deadTimer) : 1;
    frame.player.tintAdd = [chill * 0.06, chill * 0.12, chill * 0.5];
    frame.player.heat = 0.4 + p.fuelNorm * 0.8;
    frame.player.windX = -this.weather.wind * 0.3;

    // rain keeps the post a touch cooler
    frame.post = {
      bloom: 0.46 + env.night * 0.38,
      exposure: env.exposure * (this.state === 'title' ? 1.02 : 1),
      grain: 0.032,
      vignette: 0.38,
      painterly: 0.5,
      flash: this.flash,
      flashCol: this.flashCol,
      saturation: 1.06 - this.weather.rain * 0.12,
      night: env.night,
      ...(this.postOverride || {})
    };

    this.renderer.render(frame);
  }
}
