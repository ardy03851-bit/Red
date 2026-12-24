/* =============================================================================
 * flame.js — the player.
 *
 * Wraps the supplied "realistic fire character" asset: its eight divided
 * animations (idle, walk, run, dash, jump, fall, crouch, hit) are solved here
 * exactly as the asset does, then rendered into an off-screen buffer through
 * the asset's own fragment shader. The renderer composites that buffer as a
 * world-space sprite, which keeps the authored flame look intact while letting
 * the game light the world with it, scale it with fuel and tint it when the
 * flame is running cold.
 * ========================================================================== */

import {
  ANIMATIONS,
  VERTEX_SHADER_SOURCE,
  FRAGMENT_SHADER_SOURCE,
  lerpPose
} from '../vendor/flame-core.js';
import { RenderTarget } from './gl.js';

function compile(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(`[flame:${label}] ${gl.getShaderInfoLog(sh)}`);
  }
  return sh;
}

export class FlameSprite {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {{width?: number, height?: number, scale?: number, unitScale?: number}} opts
   */
  constructor(gl, opts = {}) {
    this.gl = gl;
    this.width = opts.width || 448;
    this.height = opts.height || 320;
    /** shader px per logical unit */
    this.shaderScale = opts.scale || 110;
    /** world units per logical unit (how big the creature reads in the world) */
    this.unitScale = opts.unitScale || 148;

    this.target = new RenderTarget(gl, this.width, this.height, { float: false, filter: gl.LINEAR });

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE, 'vs');
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE, 'fs');
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('[flame] link failed: ' + gl.getProgramInfoLog(prog));
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = prog;

    this.vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.vbo = vbo;

    const names = ['u_res', 'u_scale', 'u_time', 'u_facing', 'u_pos', 'u_wind',
      'u_flameCtrl', 'u_vfxCtrl', 'u_hitCtrl', 'u_emberInt', 'u_hitSeed'];
    this.u = {};
    for (const n of names) this.u[n] = gl.getUniformLocation(prog, n);

    // ---- animation state (mirrors the asset's solver) ----------------------
    this.time = 0;
    this.animTime = 0;
    this.prevAnimTime = 0;
    this.anim = opts.anim || 'idle';
    this.prevAnim = this.anim;
    this.blend = 1;
    this.blendSpeed = 6.2;
    this.facing = 1;
    this.facingTarget = 1;
    this.hitTimer = 9;
    this.hitSeed = 1 + Math.random() * 97;
    this.returnAnim = null;
    this.returnTimer = 0;
    this.pose = ANIMATIONS[this.anim](0);
    this.state = null;

    // gameplay modulation (fuel, cold, gusts, dash flare)
    this.mod = {
      energy: 1,
      chill: 0,
      windX: 0,
      windY: 0,
      coreKick: 0,
      scale: 1
    };

    /** world-space quad size, computed once */
    // The creature's lowest visible point sits at about -0.74 shader units.
    this.feetUnit = 0.74;
    this.quadWidth = (this.width / this.shaderScale) * this.unitScale;
    this.quadHeight = (this.height / this.shaderScale) * this.unitScale;
    /** how far the quad bottom sits below the world origin (the feet) */
    this.footOffset = (this.height * 0.5 / this.shaderScale - this.feetUnit) * this.unitScale;
  }

  get texture() { return this.target.texture; }

  setAnimation(name, blendSpeed = 6.2) {
    if (!ANIMATIONS[name] || name === this.anim) return;
    this.prevAnim = this.anim;
    this.prevAnimTime = this.animTime;
    this.anim = name;
    this.animTime = 0;
    this.blend = 0;
    this.blendSpeed = blendSpeed;
  }

  /** One-shot gust: shear, soot and ballistic embers (asset behaviour). */
  triggerHit() {
    const back = this.anim === 'hit' ? (this.returnAnim || 'idle') : this.anim;
    this.setAnimation('hit', 22);
    this.hitTimer = 0;
    this.returnAnim = back;
    this.returnTimer = 1.05;
  }

  /** Bump the flame for one moment (igniting a brazier, collecting fuel). */
  kick(amount = 0.35) {
    this.mod.coreKick = Math.min(1.5, this.mod.coreKick + amount);
  }

  update(dt) {
    const prevLoop = Math.floor(this.animTime / 1.25);
    this.time += dt;
    this.animTime += dt;
    this.prevAnimTime += dt;
    if (this.hitTimer < 9) this.hitTimer += dt;

    if (this.anim === 'hit' && !this.returnAnim && Math.floor(this.animTime / 1.25) !== prevLoop) {
      this.hitSeed = 1 + Math.random() * 97;
    }
    if (this.returnAnim) {
      this.returnTimer -= dt;
      if (this.returnTimer <= 0) {
        const target = this.returnAnim;
        this.returnAnim = null;
        this.setAnimation(target, 6.2);
      }
    }
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt * this.blendSpeed);
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    const cur = ANIMATIONS[this.anim](this.animTime);
    this.pose = this.blend < 1 ? lerpPose(ANIMATIONS[this.prevAnim](this.prevAnimTime), cur, k) : cur;

    this.facing += (this.facingTarget - this.facing) * (1 - Math.exp(-12 * dt));
    const dir = this.facing >= 0 ? 1 : -1;
    const p = this.pose;
    const hitClock = this.anim === 'hit' && !this.returnAnim ? this.animTime % 1.25 : this.hitTimer;

    this.state = {
      dir,
      posX: p.posX * dir,
      posY: p.posY,
      windX: p.windX * dir,
      windY: p.windY,
      turbAmp: p.turbAmp,
      turbSpeed: p.turbSpeed,
      swirl: p.swirl,
      compaction: p.compaction,
      coreBoost: p.coreBoost,
      wake: p.wake,
      jet: p.jet,
      baseVapor: p.baseVapor,
      hitImpulse: p.hitImpulse,
      hitSmoke: p.hitSmoke,
      hitTime: hitClock,
      hitStrength: p.hitStrength,
      emberInt: p.emberIntensity,
      hitSeed: this.hitSeed
    };
  }

  /** Render the flame into its own buffer. Must be called before compositing. */
  render() {
    const gl = this.gl;
    const s = this.state;
    if (!s) return;

    const m = this.mod;
    const energy = Math.max(0.2, m.energy);
    const chill = m.chill;

    this.target.bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(this.u.u_res, this.width, this.height);
    gl.uniform1f(this.u.u_scale, this.shaderScale);
    gl.uniform1f(this.u.u_time, this.time);
    gl.uniform1f(this.u.u_facing, s.dir);
    gl.uniform2f(this.u.u_pos, s.posX, s.posY);
    gl.uniform2f(this.u.u_wind, s.windX + m.windX, s.windY + m.windY);
    gl.uniform4f(this.u.u_flameCtrl, s.turbAmp, s.turbSpeed, s.swirl, s.compaction);

    // fuel level feeds the combustion core: low fuel = colder, tighter flame
    const vfxCore = s.coreBoost * (0.55 + 0.75 * energy) + m.coreKick * 0.4 + chill * 0.16;
    gl.uniform4f(this.u.u_vfxCtrl, vfxCore, s.wake, s.jet, s.baseVapor + chill * 0.2);
    gl.uniform4f(this.u.u_hitCtrl, s.hitImpulse, s.hitSmoke, s.hitTime, s.hitStrength);
    gl.uniform1f(this.u.u_emberInt, s.emberInt * (0.45 + 0.75 * energy) * (1 - chill * 0.45));
    gl.uniform1f(this.u.u_hitSeed, s.hitSeed);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  resizeTarget(width, height) {
    this.target.resize(width, height);
    this.width = this.target.width;
    this.height = this.target.height;
    this.quadWidth = (this.width / this.shaderScale) * this.unitScale;
    this.quadHeight = (this.height / this.shaderScale) * this.unitScale;
    this.footOffset = (this.height * 0.5 / this.shaderScale - this.feetUnit) * this.unitScale;
  }

  dispose() {
    this.target.dispose();
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.vbo);
  }
}
