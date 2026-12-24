/* =============================================================================
 * renderer.js — the custom renderer.
 *
 * Frame graph
 *   1. flame buffer      the supplied flame shader renders the player offscreen
 *   2. scene (HDR-ish)   sky → terrain mesh → lit sprites → flame → particles
 *   3. bloom             bright pass + separable blur (half res)
 *   4. composite         bloom, tonemap, painterly blend, grade, grain, vignette
 *
 * The renderer owns no game logic: the game hands it a frame description.
 * ========================================================================== */

import { Program, RenderTarget, FullscreenQuad, SpriteBatch, createTexture, canvasTexture } from './gl.js';
import {
  SKY_VS, SKY_FS, TERRAIN_VS, TERRAIN_FS,
  SPRITE_VS, SPRITE_FS, ADDITIVE_VS, ADDITIVE_FS,
  FLAME_VS, FLAME_FS, BRIGHT_FS, BLUR_FS, COMPOSITE_FS
} from './shaders.js';
import { buildAtlas, buildFXTextures } from './atlas.js';
import { FlameSprite } from './flame.js';
import { clamp } from '../engine/math.js';

const MAX_LIGHTS = 8;
const BASE_VIEW_HEIGHT = 780;

export class Renderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.gl = opts.gl;
    this.ext = opts.ext;
    this.quality = opts.quality || 'high';

    const gl = this.gl;

    this.quad = new FullscreenQuad(gl);

    this.sky = new Program(gl, SKY_VS, SKY_FS, 'sky');
    this.terrain = new Program(gl, TERRAIN_VS, TERRAIN_FS, 'terrain');
    this.sprite = new Program(gl, SPRITE_VS, SPRITE_FS, 'sprite');
    this.additive = new Program(gl, ADDITIVE_VS, ADDITIVE_FS, 'additive');
    this.flameComp = new Program(gl,
      /* glsl */`#version 300 es
      precision highp float;
      layout(location = 0) in vec2 a_corner;
      uniform vec2 u_origin; uniform vec2 u_size; uniform vec2 u_cam; uniform vec2 u_view;
      out vec2 v_uv;
      void main() {
        vec2 world = u_origin + (a_corner - vec2(0.5, 0.0)) * u_size;
        vec2 uv = (world - u_cam) / u_view + 0.5;
        gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
        v_uv = a_corner;
      }`, FLAME_FS, 'flameComp');
    this.bright = new Program(gl,
      /* glsl */`#version 300 es
      precision highp float;
      layout(location = 0) in vec2 a_pos; out vec2 v_uv;
      void main(){ v_uv = a_pos*0.5+0.5; gl_Position = vec4(a_pos,0.0,1.0); }`, BRIGHT_FS, 'bright');
    this.blur = new Program(gl,
      /* glsl */`#version 300 es
      precision highp float;
      layout(location = 0) in vec2 a_pos; out vec2 v_uv;
      void main(){ v_uv = a_pos*0.5+0.5; gl_Position = vec4(a_pos,0.0,1.0); }`, BLUR_FS, 'blur');
    this.composite = new Program(gl,
      /* glsl */`#version 300 es
      precision highp float;
      layout(location = 0) in vec2 a_pos; out vec2 v_uv;
      void main(){ v_uv = a_pos*0.5+0.5; gl_Position = vec4(a_pos,0.0,1.0); }`, COMPOSITE_FS, 'composite');

    // ---- painted atlas -----------------------------------------------------
    this.atlas = buildAtlas(2048);
    this.atlasTex = canvasTexture(gl, this.atlas.canvas, { mipmap: true, flipY: true });
    this.fx = buildFXTextures();
    this.fxTex = {
      glow: canvasTexture(gl, this.fx.glow, { mipmap: true }),
      soft: canvasTexture(gl, this.fx.soft, { mipmap: true }),
      spark: canvasTexture(gl, this.fx.spark, { mipmap: true }),
      smoke: canvasTexture(gl, this.fx.smoke, { mipmap: true }),
      streak: canvasTexture(gl, this.fx.streak, { mipmap: true }),
      ring: canvasTexture(gl, this.fx.ring, { mipmap: true })
    };

    // ---- flame -------------------------------------------------------------
    this.flame = new FlameSprite(gl, { unitScale: 112 });

    // ---- geometry ----------------------------------------------------------
    this.flameVao = gl.createVertexArray();
    const fvbo = gl.createBuffer();
    gl.bindVertexArray(this.flameVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fvbo);
    // two triangles, corner space 0..1
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.flameVbo = fvbo;

    this.terrainVao = gl.createVertexArray();
    this.terrainVbo = gl.createBuffer();
    gl.bindVertexArray(this.terrainVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainVbo);
    gl.bufferData(gl.ARRAY_BUFFER, 64000 * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
    gl.bindVertexArray(null);
    this.terrainData = new Float32Array(64000);
    this.terrainVerts = 0;

    // ---- batches -----------------------------------------------------------
    this.batchSprite = new SpriteBatch(gl, 900);
    this.batchSpriteFront = new SpriteBatch(gl, 900);
    this.batchGlow = new SpriteBatch(gl, 900, { additive: true });
    this.batchGlowFront = new SpriteBatch(gl, 900, { additive: true });
    this.batchAdd = new SpriteBatch(gl, 2600, { additive: true });
    this.batchSmoke = new SpriteBatch(gl, 900);

    // ---- targets -----------------------------------------------------------
    this.sceneTarget = new RenderTarget(gl, 8, 8, { float: false });
    this.bloomA = new RenderTarget(gl, 8, 8, { float: false });
    this.bloomB = new RenderTarget(gl, 8, 8, { float: false });

    this.width = 1;
    this.height = 1;
    this.renderScale = 1;
    this.stats = { drawCalls: 0, sprites: 0, particles: 0, lights: 0 };

    this.camera = { x: 0, y: 0, zoom: 1, shakeX: 0, shakeY: 0 };
    this.view = { x: 1, y: 1 };
    this.env = null;
    this._lightPos = new Float32Array(MAX_LIGHTS * 3);
    this._lightCol = new Float32Array(MAX_LIGHTS * 3);
    this._lightRad = new Float32Array(MAX_LIGHTS);

    this.setQuality(this.quality);
  }

  setQuality(tier) {
    this.quality = tier;
    const table = {
      high: { scale: 1.0, lod: 1, bloomDiv: 2, blurPasses: 2, particles: 1.0 },
      balanced: { scale: 0.82, lod: 1, bloomDiv: 2, blurPasses: 1, particles: 0.7 },
      low: { scale: 0.66, lod: 0, bloomDiv: 4, blurPasses: 1, particles: 0.45 }
    };
    this.tier = table[tier] || table.high;
    this._needsResize = true;
  }

  resize(cssW, cssH, dpr) {
    const gl = this.gl;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.width = this.canvas.width;
    this.height = this.canvas.height;

    const rw = Math.max(2, Math.round(this.width * this.tier.scale));
    const rh = Math.max(2, Math.round(this.height * this.tier.scale));
    this.sceneTarget.resize(rw, rh);
    const bw = Math.max(2, Math.round(rw / this.tier.bloomDiv));
    const bh = Math.max(2, Math.round(rh / this.tier.bloomDiv));
    this.bloomA.resize(bw, bh);
    this.bloomB.resize(bw, bh);
    this._needsResize = false;

    // flame buffer: keep the creature crisp on retina panels
    const flameH = Math.round(clamp(rh * 0.32, 240, 420));
    const flameW = Math.round(flameH * 1.4);
    if (Math.abs(this.flame.height - flameH) > 2) this.flame.resizeTarget(flameW, flameH);
  }

  /* ---------------------------------------------------------------------- */

  /**
   * @param {object} frame
   * @param {object} frame.camera
   * @param {object} frame.env      sky palette from computeSky()
   * @param {object} frame.world    { heightAt(x), bounds:{minX,maxX} }
   * @param {Array}  frame.sprites  [{[x,y,w,h,uv,tint,rot,light,glow,pivot]}]
   * @param {Array}  frame.glows    additive sprites
   * @param {object} frame.player   { x, y, scale, alpha, tintAdd, heat }
   * @param {Array}  frame.particles
   * @param {Array}  frame.lights
   * @param {object} frame.post     { bloom, exposure, grain, vignette, painterly, flash, flashCol, saturation }
   * @param {number} frame.time
   */
  render(frame) {
    const gl = this.gl;
    const cam = this.camera;
    const shipped = frame.camera;
    cam.x = shipped.x;
    cam.y = shipped.y;
    cam.zoom = shipped.zoom || 1;
    cam.shakeX = shipped.shakeX || 0;
    cam.shakeY = shipped.shakeY || 0;

    const aspect = this.sceneTarget.width / Math.max(1, this.sceneTarget.height);
    this.view.y = BASE_VIEW_HEIGHT / cam.zoom;
    this.view.x = this.view.y * aspect;

    const cx = cam.x + cam.shakeX;
    const cy = cam.y + cam.shakeY;

    this.stats.drawCalls = 0;
    this.stats.sprites = 0;
    this.stats.particles = 0;

    // ---- lighting block ----------------------------------------------------
    const lights = frame.lights || [];
    const n = Math.min(MAX_LIGHTS, lights.length);
    for (let i = 0; i < n; i++) {
      const L = lights[i];
      this._lightPos[i * 3] = L.x;
      this._lightPos[i * 3 + 1] = L.y;
      this._lightPos[i * 3 + 2] = 0;
      this._lightCol[i * 3] = L.r;
      this._lightCol[i * 3 + 1] = L.g;
      this._lightCol[i * 3 + 2] = L.b;
      this._lightRad[i] = L.radius;
    }
    this.stats.lights = n;
    this.env = frame.env;

    const setWorld = (prog) => {
      prog.f('u_time', frame.time)
        .v2('u_cam', [cx, cy])
        .v2('u_view', [this.view.x, this.view.y])
        .f('u_night', frame.env.night)
        .v3('u_ambient', frame.env.ambient)
        .v3('u_fogCol', frame.env.fogCol)
        .f('u_fogAmt', frame.env.fogAmt)
        .f('u_wind', frame.env.wind)
        .f('u_lod', this.tier.lod)
        .i('u_lightCount', n);
      prog.v3('u_lightPos', this._lightPos);
      prog.v3('u_lightCol', this._lightCol);
      const l = prog.loc('u_lightRad');
      if (l) gl.uniform1fv(l, this._lightRad);
    };

    // ---- 1. render the flame to its own buffer ------------------------------
    this.flame.update(frame.dt || 0.016);
    this.flame.mod.energy = frame.player.energy;
    this.flame.mod.chill = frame.player.chill;
    this.flame.mod.windX = frame.player.windX || 0;
    this.flame.mod.coreKick *= Math.exp(-3.2 * (frame.dt || 0.016));
    this.flame.render();

    // ---- 2. scene ----------------------------------------------------------
    this.sceneTarget.bind();
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // sky - full-screen
    gl.disable(gl.BLEND);
    const env = frame.env;
    this.sky.use();
    this.sky
      .f2('u_res', this.sceneTarget.width, this.sceneTarget.height)
      .f('u_aspect', aspect)
      .f('u_time', frame.time)
      .v2('u_cam', [cx, cy])
      .f('u_lod', this.tier.lod)
      .f('u_wind', env.wind)
      .v3('u_fogCol', env.fogCol)
      .v3('u_skyTop', env.skyTop)
      .v3('u_skyMid', env.skyMid)
      .v3('u_skyHorizon', env.skyHorizon)
      .v3('u_skyGlow', env.skyGlow)
      .v3('u_sunCol', env.sunCol)
      .v2('u_sunPos', env.sunPos)
      .v2('u_moonPos', env.moonPos)
      .f('u_sunVis', env.sunVis)
      .f('u_moonVis', env.moonVis)
      .f('u_starVis', env.starVis)
      .f('u_aurora', env.aurora)
      .f('u_cloud', env.cloud);
    this.quad.draw();
    this.stats.drawCalls++;

    // terrain
    this._buildTerrain(frame.world, cx, cy, frame.time);
    if (this.terrainVerts > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.terrain.use();
      setWorld(this.terrain);
      this.terrain
        .v3('u_mossDark', [0.115, 0.145, 0.098])
        .v3('u_mossLight', [0.30, 0.35, 0.17])
        .v3('u_soil', [0.175, 0.128, 0.098])
        .v3('u_rock', [0.105, 0.112, 0.135])
        .v3('u_deep', [0.050, 0.041, 0.041]);
      gl.bindVertexArray(this.terrainVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.terrainVerts);
      gl.bindVertexArray(null);
      this.stats.drawCalls++;
    }

    // ---- sprites split around the player ----------------------------------
    const sprites = frame.sprites || [];
    sprites.sort((a, b) => b.y - a.y); // far (high y) first
    const glows = (frame.glows || []).slice().sort((a, b) => b.y - a.y);
    const playerY = frame.player.y;
    // The flame always composites above the prop layer: a player hidden behind a
    // bush or rock is worse than a small depth cheat.
    const split = sprites.length;
    const gsplit = glows.length;

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.sprite.use();
    setWorld(this.sprite);
    this.sprite.tex('u_atlas', this.atlasTex);
    this._drawSpriteRange(sprites, 0, split, this.batchSprite);

    gl.blendFunc(gl.ONE, gl.ONE);
    this.additive.use();
    this._setAdditiveWorld(setWorld);
    this.additive.tex('u_atlas', this.fxTex.glow);
    this._drawGlowRange(glows, 0, gsplit, this.batchGlow);

    // ---- flame -------------------------------------------------------------
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this._drawFlame(frame, cx, cy);

    // ---- front layers ------------------------------------------------------
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.sprite.use();
    setWorld(this.sprite);
    this.sprite.tex('u_atlas', this.atlasTex);
    this._drawSpriteRange(sprites, split, sprites.length, this.batchSpriteFront);

    gl.blendFunc(gl.ONE, gl.ONE);
    this.additive.use();
    this._setAdditiveWorld(setWorld);
    this.additive.tex('u_atlas', this.fxTex.glow);
    this._drawGlowRange(glows, gsplit, glows.length, this.batchGlowFront);

    // ---- particles ---------------------------------------------------------
    this._drawParticles(frame.particles || [], setWorld, cx, cy);

    // ---- 3. bloom ----------------------------------------------------------
    gl.disable(gl.BLEND);
    this.bright.use();
    this.bright
      .f('u_threshold', 0.86)
      .f('u_knee', 0.4)
      .tex('u_scene', this.sceneTarget.texture);
    this.bloomA.bind();
    this.quad.draw();
    this.stats.drawCalls++;

    this.blur.use();
    const passes = this.tier.blurPasses;
    for (let i = 0; i < passes; i++) {
      // horizontal
      this.bloomB.bind();
      this.blur.f2('u_dir', 1 / this.bloomA.width, 0).f('u_radius', 1.15 + i * 1.4)
        .tex('u_src', this.bloomA.texture);
      this.quad.draw();
      // vertical
      this.bloomA.bind();
      this.blur.f2('u_dir', 0, 1 / this.bloomA.height).f('u_radius', 1.15 + i * 1.4)
        .tex('u_src', this.bloomB.texture);
      this.quad.draw();
      this.stats.drawCalls += 2;
    }

    // ---- 4. composite to screen -------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);
    const post = frame.post || {};
    const flameScreen = [
      (frame.player.x - cx) / this.view.x + 0.5,
      (frame.player.y + this.flame.quadHeight * 0.10 - cy) / this.view.y + 0.5
    ];
    this.composite.use();
    this.composite
      .f2('u_res', this.width, this.height)
      .f('u_time', frame.time)
      .f('u_bloom', post.bloom ?? 1.1)
      .f('u_exposure', (post.exposure ?? env.exposure))
      .f('u_grain', post.grain ?? 0.035)
      .f('u_vignette', post.vignette ?? 0.85)
      .f('u_painterly', post.painterly ?? 0.55)
      .f('u_night', env.night)
      .f('u_saturation', post.saturation ?? 1.04)
      .f('u_flash', post.flash || 0)
      .v3('u_flashCol', post.flashCol || [1, 0.5, 0.2])
      .v2('u_flameScreen', flameScreen)
      .f('u_flameHeatAmt', frame.player.heat ?? 0.6)
      .tex('u_scene', this.sceneTarget.texture)
      .tex('u_bloomTex', this.bloomA.texture);
    this.quad.draw();
    this.stats.drawCalls++;
  }

  /* ---------------------------------------------------------------------- */

  _setAdditiveWorld(setWorld) {
    const gl = this.gl;
    // additive program needs the same world uniforms but no lighting
    setWorld(this.additive);
    gl.bindVertexArray(null);
  }

  _drawSpriteRange(list, from, to, batch) {
    if (to <= from) return;
    batch.begin();
    for (let i = from; i < to; i++) {
      const s = list[i];
      batch.push(s.x, s.y, s.w, s.h, s.uv, s.tint, s.rot || 0, s.light ?? 1, s.glow || 0, s.pivot || [0.5, 0]);
    }
    this._flush(batch, this.sprite, this.atlasTex, (c) => { this.stats.sprites += c; });
  }

  _drawGlowRange(list, from, to, batch) {
    if (to <= from) return;
    batch.begin();
    for (let i = from; i < to; i++) {
      const s = list[i];
      batch.push(s.x, s.y, s.w, s.h, s.uv || [0, 0, 1, 1], s.tint, s.rot || 0, 0, 1, s.pivot || [0.5, 0.5]);
    }
    this._flush(batch, this.additive, this.fxTex.glow, (c) => { this.stats.sprites += c; });
  }

  _flush(batch, prog, tex, done) {
    const gl = this.gl;
    if (!batch.count) return;
    batch.upload();
    prog.use();
    prog.tex('u_atlas', tex);
    batch.draw();
    this.stats.drawCalls++;
    done(batch.count);
  }

  _drawFlame(frame, cx, cy) {
    const gl = this.gl;
    const f = this.flame;
    const scale = frame.player.scale || 1;
    const w = f.quadWidth * scale;
    const h = f.quadHeight * scale;
    const origin = [
      frame.player.x,
      frame.player.y - f.footOffset * scale
    ];
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.flameComp.use();
    this.flameComp
      .v2('u_origin', origin)
      .v2('u_size', [w, h])
      .v2('u_cam', [cx, cy])
      .v2('u_view', [this.view.x, this.view.y])
      .f('u_alpha', frame.player.alpha ?? 1)
      .v3('u_tintAdd', frame.player.tintAdd || [0, 0, 0])
      .f('u_time', frame.time)
      .f('u_distort', 1.0)
      .tex('u_flame', f.texture);
    gl.bindVertexArray(this.flameVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
    this.stats.drawCalls++;
  }

  _drawParticles(particles, setWorld, cx, cy) {
    const gl = this.gl;
    if (!particles.length) return;

    // ---- additive (embers, sparks, rain, fireflies)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.additive.use();
    setWorld(this.additive);
    const batch = this.batchAdd;
    batch.begin();
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.additive) continue;
      batch.push(p.x, p.y, p.size, p.size * (p.stretch || 1), [0, 0, 1, 1],
        [p.r, p.g, p.b, p.alpha], p.rot || 0, 0, 1, [0.5, 0.5]);
    }
    if (batch.count) {
      batch.upload();
      this.additive.tex('u_atlas', this.fxTex.spark);
      batch.draw();
      this.stats.particles += batch.count;
      this.stats.drawCalls++;
    }

    // ---- smoke / ash / leaves (alpha)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.sprite.use();
    setWorld(this.sprite);
    const sb = this.batchSmoke;
    sb.begin();
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.additive) continue;
      sb.push(p.x, p.y, p.size, p.size * (p.stretch || 1), [0, 0, 1, 1],
        [p.r, p.g, p.b, p.alpha], p.rot || 0, p.lit ?? 0.35, 0, [0.5, 0.5]);
    }
    if (sb.count) {
      sb.upload();
      this.sprite.tex('u_atlas', this.fxTex.smoke);
      sb.draw();
      this.stats.particles += sb.count;
      this.stats.drawCalls++;
    }
  }

  _buildTerrain(world, cx, cy, time) {
    const gl = this.gl;
    const halfW = this.view.x * 0.5 + 60;
    const left = Math.max(world.bounds.minX - 40, cx - halfW);
    const right = Math.min(world.bounds.maxX + 40, cx + halfW);
    const bottom = cy - this.view.y * 0.5 - 140;
    const step = 4;
    const data = this.terrainData;
    let o = 0;
    let prevX = left;
    let prevY = world.heightAt(left);
    for (let x = left + step; x <= right; x += step) {
      const y = world.heightAt(x);
      // two triangles per quad strip cell
      data[o++] = prevX; data[o++] = prevY; data[o++] = prevY;
      data[o++] = x; data[o++] = y; data[o++] = y;
      data[o++] = prevX; data[o++] = bottom; data[o++] = prevY;

      data[o++] = x; data[o++] = y; data[o++] = y;
      data[o++] = x; data[o++] = bottom; data[o++] = y;
      data[o++] = prevX; data[o++] = bottom; data[o++] = prevY;
      prevX = x;
      prevY = y;
      if (o > data.length - 24) break;
    }
    this.terrainVerts = o / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, o);
  }

  dispose() {
    this.sceneTarget.dispose();
    this.bloomA.dispose();
    this.bloomB.dispose();
    this.flame.dispose();
  }
}
