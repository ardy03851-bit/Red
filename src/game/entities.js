/* =============================================================================
 * entities.js — particle pool and the ash-wisps that hunt the flame at night.
 * ========================================================================== */

import { clamp, clamp01, makeRng, smoothstep, TAU } from '../engine/math.js';

/* -------------------------------------------------------------------------- */

const PARTICLE_FIELDS = 17;

export class Particles {
  constructor(capacity = 1400) {
    this.capacity = capacity;
    this.pool = new Array(capacity);
    this.live = [];
    for (let i = 0; i < capacity; i++) this.pool[i] = { alive: false };
    this._cursor = 0;
    this.rng = makeRng(9182);
  }

  _take() {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.pool[this._cursor];
      this._cursor = (this._cursor + 1) % this.capacity;
      if (!p.alive) return p;
    }
    return this.pool[0];
  }

  spawn(opts) {
    const p = this._take();
    p.alive = true;
    p.x = opts.x;
    p.y = opts.y;
    p.vx = opts.vx || 0;
    p.vy = opts.vy || 0;
    p.life = 0;
    p.maxLife = opts.life || 1;
    p.size = opts.size || 6;
    p.grow = opts.grow || 0;
    p.rot = opts.rot || 0;
    p.spin = opts.spin || 0;
    p.r = opts.r ?? 1;
    p.g = opts.g ?? 0.7;
    p.b = opts.b ?? 0.3;
    p.alpha = opts.alpha ?? 1;
    p.additive = !!opts.additive;
    p.stretch = opts.stretch || 1;
    p.gravity = opts.gravity || 0;
    p.drag = opts.drag ?? 0.6;
    p.lit = opts.lit ?? 0.2;
    p.fadeIn = opts.fadeIn ?? 0.08;
    return p;
  }

  update(dt, wind = 0) {
    const live = this.live;
    live.length = 0;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.alive = false;
        continue;
      }
      p.vx += wind * 26 * dt;
      p.vy += p.gravity * dt;
      p.vx *= Math.exp(-p.drag * dt);
      p.vy *= Math.exp(-p.drag * 0.5 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.size += p.grow * dt;
      const t = p.life / p.maxLife;
      const fadeIn = p.fadeIn > 0 ? smoothstep(0, p.fadeIn, p.life) : 1;
      p.renderAlpha = clamp01(p.alpha * fadeIn * (1 - smoothstep(0.45, 1.0, t)));
      if (p.renderAlpha > 0.002) live.push(p);
    }
    return live;
  }

  clear() {
    for (const p of this.pool) p.alive = false;
    this.live.length = 0;
  }
}

/* -------------------------------------------------------------------------- */

export class Wisp {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.phase = Math.random() * TAU;
    this.age = 0;
    this.alive = true;
    this.hitCooldown = 0;
    this.stagger = 0;
    this.scale = 0.85 + Math.random() * 0.4;
    this.seed = Math.random() * 100;
    this.spawnT = 0;
  }

  update(dt, player, braziers, ctx) {
    this.age += dt;
    this.spawnT = Math.min(1, this.spawnT + dt * 1.6);
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    this.stagger = Math.max(0, this.stagger - dt);

    const dx = player.x - this.x;
    const dy = (player.y + 60) - this.y;
    const dist = Math.hypot(dx, dy);

    // hunt when the flame is dim; hesitate when it blazes
    const bravery = 0.55 + (1 - player.fuelNorm) * 0.55;
    const aggro = dist < 760 * bravery;

    let ax = 0;
    let ay = 0;
    if (aggro && this.stagger <= 0) {
      ax = (dx / (dist || 1)) * 130;
      ay = (dy / (dist || 1)) * 90;
    }

    // repel from lit braziers
    let heat = 0;
    for (const b of braziers) {
      if (!b.lit) continue;
      const bx = b.x - this.x;
      const by = b.y + 90 - this.y;
      const bd = Math.hypot(bx, by);
      if (bd < 380) {
        const push = (1 - bd / 380);
        ax -= (bx / (bd || 1)) * push * 320;
        ay -= (by / (bd || 1)) * push * 200;
        heat = Math.max(heat, push);
        if (bd < 175) this.alive = false; // burned away by the light
      }
    }

    // ambient drift
    ax += Math.sin(this.age * 0.9 + this.phase) * 26;
    ay += Math.cos(this.age * 1.3 + this.phase * 1.7) * 18 + 6;

    this.vx += ax * dt;
    this.vy += ay * dt;
    const drag = Math.exp(-2.4 * dt);
    this.vx *= drag;
    this.vy *= drag;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // contact
    if (this.hitCooldown <= 0 && dist < 95 && this.spawnT > 0.5) {
      if (player.damage(12, this.x)) {
        this.hitCooldown = 2.4;
        this.stagger = 1.1;
        this.vx = -(dx / (dist || 1)) * 240;
        this.vy = -(dy / (dist || 1)) * 180;
        return { hit: true, heat };
      }
    }
    return { hit: false, heat };
  }

  get light() {
    return {
      x: this.x,
      y: this.y,
      r: 0.18,
      g: 0.34,
      b: 0.62,
      radius: 130 * this.spawnT
    };
  }
}
