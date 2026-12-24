/* =============================================================================
 * player.js — the flame itself.
 *
 * All eight animations from the supplied asset are used and divided between
 * states: idle / walk / run (speed tiers), jump / fall (airborne), crouch
 * (held), dash (impulse) and hit (damage). Fuel is the life force: it drives
 * the flame's size, colour, light radius and animation energy.
 * ========================================================================== */

import { clamp, clamp01, damp, lerp, smoothstep } from '../engine/math.js';

export const PLAYER = {
  walkSpeed: 208,
  runSpeed: 352,
  crouchSpeed: 96,
  accelGround: 1750,
  accelAir: 820,
  frictionGround: 12,
  frictionAir: 1.6,
  gravity: 1980,
  jumpSpeed: 720,
  maxFall: 1500,
  stepHeight: 22,
  maxSlope: 0.92,
  dashSpeed: 840,
  dashTime: 0.18,
  dashCooldown: 0.85,
  dashCost: 4.5,
  maxFuel: 100
};

export class Player {
  constructor(world) {
    this.world = world;
    this.flame = null; // injected by the game (needs the renderer's GL context)
    this.reset(world);
  }

  reset(world = this.world) {
    this.world = world;
    this.x = world.spawn.x;
    this.y = world.heightAt(this.x);
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;
    this.onGround = true;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.crouching = false;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.dashDir = 1;
    this.fuel = PLAYER.maxFuel;
    this.maxFuel = PLAYER.maxFuel;
    this.invuln = 0;
    this.hitTimer = 0;
    this.anim = 'idle';
    this.speed = 0;
    this.landImpact = 0;
    this.stepTimer = 0;
    this.events = [];
    this.lastGroundY = this.y;
    this.dead = false;
    this.warmth = 0;
    this.dustTimer = 0;
    this._gust = 0;
  }

  get fuelNorm() { return clamp01(this.fuel / this.maxFuel); }
  get dashing() { return this.dashTimer > 0; }

  emit(type, data) { this.events.push({ type, data }); }

  /**
   * @param {number} dt fixed step
   * @param {object} input sampled input
   * @param {object} ctx { night, rain, wind, gust, nearbyHeat, time }
   */
  update(dt, input, ctx) {
    const P = PLAYER;
    const world = this.world;

    this.invuln = Math.max(0, this.invuln - dt);
    this.hitTimer = Math.max(0, this.hitTimer - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.dashTimer = Math.max(0, this.dashTimer - dt);
    this.landImpact = Math.max(0, this.landImpact - dt * 3.4);
    this._gust = damp(this._gust, ctx.gust || 0, 8, dt);

    this.crouching = input.crouch && this.onGround;

    // ---- dash ------------------------------------------------------------
    if (input.dashPressed && this.dashCooldown <= 0 && this.fuel > P.dashCost && !this.dashing) {
      this.dashTimer = P.dashTime;
      this.dashCooldown = P.dashCooldown;
      this.dashDir = input.move !== 0 ? Math.sign(input.move) : this.facing;
      this.facing = this.dashDir;
      this.fuel -= P.dashCost;
      this.emit('dash', { dir: this.dashDir });
    }

    // ---- horizontal ------------------------------------------------------
    const wantRun = input.run;
    let targetSpeed = 0;
    if (!this.dashing) {
      if (this.crouching) targetSpeed = P.crouchSpeed;
      else targetSpeed = wantRun ? P.runSpeed : P.walkSpeed;
      targetSpeed *= input.move;
    }

    if (this.dashing) {
      this.vx = this.dashDir * P.dashSpeed;
      this.vy = Math.max(this.vy, -40);
    } else {
      const accel = (this.onGround ? P.accelGround : P.accelAir) * (this.crouching ? 0.7 : 1);
      const dv = targetSpeed - this.vx;
      const maxDelta = accel * dt;
      this.vx += clamp(dv, -maxDelta, maxDelta);
      if (Math.abs(input.move) < 0.05 && this.onGround) {
        this.vx *= Math.exp(-P.frictionGround * dt);
      } else if (!this.onGround) {
        this.vx *= Math.exp(-P.frictionAir * dt);
      }
    }

    if (input.move !== 0 && !this.dashing) this.facing = Math.sign(input.move);

    // ---- jumping ---------------------------------------------------------
    this.coyote = this.onGround ? 0.1 : Math.max(0, this.coyote - dt);
    this.jumpBuffer = input.jumpPressed ? 0.12 : Math.max(0, this.jumpBuffer - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0 && !this.crouching) {
      this.vy = P.jumpSpeed;
      this.onGround = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.emit('jump', {});
    }
    // variable jump height: release early cuts the arc
    if (!input.jumpHeld && this.vy > 0) this.vy -= P.gravity * 1.35 * dt;

    // ---- gravity ---------------------------------------------------------
    this.vy -= P.gravity * dt;
    // wind pushes the flame around
    const gustForce = this._gust * (this.onGround ? 120 : 320);
    this.vx += gustForce * dt * (this.crouching ? 0.25 : 1);
    this.vx = clamp(this.vx, -P.dashSpeed, P.dashSpeed);
    this.vy = Math.max(this.vy, -P.maxFall);

    // ---- integrate + collide --------------------------------------------
    const wasGround = this.onGround;
    const prevX = this.x;
    let nx = this.x + this.vx * dt;

    // slope check: refuse to climb walls, allow small steps
    const dir = Math.sign(nx - this.x) || this.facing;
    const aheadH = world.heightAt(nx + dir * 12);
    const slope = world.slopeAt(nx, dir);
    if (this.onGround && aheadH - this.y > P.stepHeight && slope > P.maxSlope) {
      nx = this.x;
      this.vx *= 0.2;
    }
    this.x = clamp(nx, world.bounds.minX + 20, world.bounds.maxX - 20);
    if (this.x !== nx) this.vx = 0;

    this.y += this.vy * dt;
    const groundY = world.heightAt(this.x);
    if (this.y <= groundY) {
      if (!wasGround) {
        this.landImpact = clamp01(Math.abs(this.vy) / 900);
        this.emit('land', { impact: this.landImpact });
      }
      this.y = groundY;
      this.vy = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    // safety: never fall out of the world
    if (this.y < -900) {
      this.y = groundY;
      this.vy = 0;
    }

    this.speed = Math.abs(this.vx);
    this.x = clamp(this.x, world.bounds.minX + 20, world.bounds.maxX - 20);

    // ---- fuel ------------------------------------------------------------
    const base = 0.92;
    const nightDrain = ctx.night * 0.62;
    const rainDrain = (ctx.rain || 0) * 1.5;
    const windDrain = (ctx.wind || 0) * 0.34 * (this.crouching ? 0.35 : 1);
    const moveDrain = (this.speed / PLAYER.runSpeed) * 0.35;
    const wet = world.inPuddle(this.x) ? 2.9 : 0;
    let drain = base + nightDrain + rainDrain + windDrain + moveDrain + wet;
    if (this.dashing) drain += 1.2;

    // braziers are the only source of warmth out here
    const heat = ctx.nearbyHeat || 0;
    this.warmth = damp(this.warmth, heat, 4.5, dt);
    if (this.warmth > 0.01) drain -= this.warmth * 4.6;

    this.fuel = clamp(this.fuel - drain * dt, 0, this.maxFuel);
    if (this.fuel <= 0 && !this.dead) {
      this.dead = true;
      this.emit('extinguish', {});
    }

    // ---- animation state -------------------------------------------------
    this.anim = this.resolveAnimation();
    if (this.flame) {
      this.flame.setAnimation(this.anim, this.anim === 'hit' ? 22 : 9);
      this.flame.facingTarget = this.facing;
      this.flame.mod.energy = 0.35 + 0.65 * this.fuelNorm;
      this.flame.mod.chill = smoothstep(50, 10, this.fuel);
      this.flame.mod.windX = (ctx.wind || 0) * -0.35 - this._gust * 0.5;
      this.flame.mod.windY = this.vy > 0 ? 0.08 : -0.04;
    }

    // ---- footfall dust ---------------------------------------------------
    if (this.onGround && Math.abs(this.vx) > 40) {
      this.dustTimer -= dt * (0.6 + Math.abs(this.vx) / 400);
      if (this.dustTimer <= 0) {
        this.dustTimer = 0.24;
        this.emit('step', { impact: 0.5 });
      }
    }
  }

  resolveAnimation() {
    if (this.hitTimer > 0) return 'hit';
    if (this.dashing) return 'dash';
    if (this.crouching) return 'crouch';
    if (!this.onGround) return this.vy > 40 ? 'jump' : 'fall';
    if (this.speed > 285) return 'run';
    if (this.speed > 26) return 'walk';
    return 'idle';
  }

  /** Called by the game when something hurts the flame. */
  damage(amount, sourceX) {
    if (this.invuln > 0 || this.dead) return false;
    this.fuel = clamp(this.fuel - amount, 0, this.maxFuel);
    this.invuln = 1.0;
    this.hitTimer = 0.55;
    const dir = Math.sign(this.x - (sourceX ?? this.x - this.facing)) || 1;
    this.vx = dir * 360;
    this.vy = 260;
    this.onGround = false;
    if (this.flame) {
      this.flame.triggerHit();
      this.flame.kick(0.6);
      this.flame.facingTarget = -dir;
    }
    this.emit('hurt', { amount });
    if (this.fuel <= 0 && !this.dead) {
      this.dead = true;
      this.emit('extinguish', {});
    }
    return true;
  }

  addFuel(amount) {
    const before = this.fuel;
    this.fuel = clamp(this.fuel + amount, 0, this.maxFuel);
    const gained = this.fuel - before;
    if (gained > 0 && this.flame) this.flame.kick(0.18 + gained * 0.01);
    return gained;
  }

  /** Light description consumed by the renderer. */
  get light() {
    const n = this.fuelNorm;
    const flicker = 0.94 + 0.06 * Math.sin(performance.now() * 0.012) + 0.03 * Math.sin(performance.now() * 0.037);
    const radius = lerp(190, 335, n) * flicker;
    const intensity = lerp(0.55, 1.25, n) * flicker;
    const chill = smoothstep(45, 8, this.fuel);
    return {
      x: this.x,
      y: this.y + 70,
      r: lerp(1.0, 0.55, chill) * intensity,
      g: lerp(0.47, 0.72, chill) * intensity,
      b: lerp(0.16, 1.0, chill) * intensity,
      radius
    };
  }

  get visualScale() {
    const n = this.fuelNorm;
    let s = lerp(0.84, 1.04, n);
    if (this.crouching) s *= 0.86;
    if (this.dashing) s *= 1.06;
    s *= 1 + this.landImpact * 0.05;
    return s;
  }
}
