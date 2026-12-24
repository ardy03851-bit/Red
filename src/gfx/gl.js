/* =============================================================================
 * gl.js — thin, explicit WebGL2 layer used by the renderer.
 * No frameworks: just programs, render targets, textures and instanced batches.
 * ========================================================================== */

export function createContext(canvas, opts = {}) {
  const attrs = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
    desynchronized: true,
    ...opts
  };
  const gl = canvas.getContext('webgl2', attrs);
  if (!gl) throw new Error('This game needs WebGL 2 (available in every current desktop browser and iPadOS 15+).');

  // float render targets give us a real HDR-ish pipeline for bloom + tonemapping
  const ext = {
    colorFloat: gl.getExtension('EXT_color_buffer_float'),
    colorHalfFloat: gl.getExtension('EXT_color_buffer_half_float'),
    floatLinear: gl.getExtension('OES_texture_float_linear'),
    loseContext: gl.getExtension('WEBGL_lose_context')
  };

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.STENCIL_TEST);
  gl.clearColor(0, 0, 0, 1);

  return { gl, ext };
}

/* -------------------------------------------------------------------------- */

export class Program {
  constructor(gl, vsSource, fsSource, name = 'program') {
    this.gl = gl;
    this.name = name;
    const vs = compile(gl, gl.VERTEX_SHADER, vsSource, name + ':vs');
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource, name + ':fs');
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`[${name}] link failed: ${log}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = prog;
    this._locs = new Map();
    this._unit = 0;
  }

  use() {
    this.gl.useProgram(this.program);
    this._unit = 0;
    return this;
  }

  loc(name) {
    let l = this._locs.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(this.program, name);
      this._locs.set(name, l);
    }
    return l;
  }

  f(n, v) { const l = this.loc(n); if (l) this.gl.uniform1f(l, v); return this; }
  i(n, v) { const l = this.loc(n); if (l) this.gl.uniform1i(l, v); return this; }
  f2(n, x, y) { const l = this.loc(n); if (l) this.gl.uniform2f(l, x, y); return this; }
  f3(n, x, y, z) { const l = this.loc(n); if (l) this.gl.uniform3f(l, x, y, z); return this; }
  f4(n, x, y, z, w) { const l = this.loc(n); if (l) this.gl.uniform4f(l, x, y, z, w); return this; }
  v2(n, a) { const l = this.loc(n); if (l) this.gl.uniform2fv(l, a); return this; }
  v3(n, a) { const l = this.loc(n); if (l) this.gl.uniform3fv(l, a); return this; }
  v4(n, a) { const l = this.loc(n); if (l) this.gl.uniform4fv(l, a); return this; }

  tex(n, texture, target = this.gl.TEXTURE_2D) {
    const gl = this.gl;
    const l = this.loc(n);
    if (!l) return this;
    const unit = this._unit++;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, texture);
    gl.uniform1i(l, unit);
    return this;
  }

  dispose() {
    this.gl.deleteProgram(this.program);
  }
}

function compile(gl, type, source, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh);
    const numbered = source
      .split('\n')
      .map((l, i) => String(i + 1).padStart(4) + ' | ' + l)
      .join('\n');
    // eslint-disable-next-line no-console
    console.error(`Shader compile error in ${label}:\n${info}\n\n${numbered}`);
    gl.deleteShader(sh);
    throw new Error(`[${label}] compile failed: ${info}`);
  }
  return sh;
}

/* -------------------------------------------------------------------------- */

export class RenderTarget {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {number} width  pixels
   * @param {number} height pixels
   * @param {{float?: boolean, filter?: number, wrap?: number, format?: string}} [opts]
   */
  constructor(gl, width, height, opts = {}) {
    this.gl = gl;
    this.opts = opts;
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.fbo = gl.createFramebuffer();
    this.texture = gl.createTexture();
    this._allocate();
  }

  _allocate() {
    const gl = this.gl;
    const { filter = gl.LINEAR } = this.opts;
    const internal = this.opts.float ? gl.RGBA16F : gl.RGBA8;
    const type = this.opts.float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, this.width, this.height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Framebuffer incomplete: 0x' + status.toString(16));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize(width, height) {
    width = Math.max(1, width | 0);
    height = Math.max(1, height | 0);
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this._allocate();
  }

  bind() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
    return this;
  }

  dispose() {
    const gl = this.gl;
    gl.deleteFramebuffer(this.fbo);
    gl.deleteTexture(this.texture);
  }
}

export function createTexture(gl, width, height, opts = {}) {
  const {
    internalFormat = gl.RGBA8,
    format = gl.RGBA,
    type = gl.UNSIGNED_BYTE,
    filter = gl.LINEAR,
    wrap = gl.CLAMP_TO_EDGE,
    data = null
  } = opts;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return tex;
}

/** Upload a canvas/ImageBitmap to a mipmapped texture (used for the painted atlas). */
export function canvasTexture(gl, source, { mipmap = true, flipY = true } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY ? 1 : 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  return tex;
}

/* -------------------------------------------------------------------------- */

/** Fullscreen triangle-pair used by every screen-space pass. */
export class FullscreenQuad {
  constructor(gl) {
    this.gl = gl;
    this.vao = gl.createVertexArray();
    this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  draw() {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}

/* -------------------------------------------------------------------------- */

const INSTANCE_FLOATS = 17;
const INSTANCE_STRIDE = INSTANCE_FLOATS * 4;

/**
 * Instanced textured-quad batch. Every visible prop, pickup, glow and particle
 * in a layer goes through one of these, which is what keeps the draw-call count
 * low enough for an iPad.
 */
export class SpriteBatch {
  constructor(gl, capacity, { additive = false } = {}) {
    this.gl = gl;
    this.capacity = capacity;
    this.count = 0;
    this.additive = additive;
    this.data = new Float32Array(capacity * INSTANCE_FLOATS);

    this.vao = gl.createVertexArray();
    this.quad = gl.createBuffer();
    this.instances = gl.createBuffer();

    gl.bindVertexArray(this.vao);

    // unit quad: (0,0) bottom-left .. (1,1) top-right
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);

    const stride = INSTANCE_STRIDE;
    const attr = (index, size, offset) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(index, 1);
    };
    attr(1, 2, 0); // a_pos
    attr(2, 2, 8); // a_size
    attr(3, 4, 16); // a_uv
    attr(4, 4, 32); // a_tint
    attr(5, 1, 48); // a_rot
    attr(6, 1, 52); // a_light (0..1 lighting influence)
    attr(7, 1, 56); // a_glow  (emissive add)
    attr(8, 2, 60); // a_pivot (0..1 anchor within quad)

    gl.bindVertexArray(null);

    this._dirtyStart = 0;
    this._dirtyEnd = 0;
  }

  begin() {
    this.count = 0;
    return this;
  }

  /**
   * @param {number} x world x of anchor
   * @param {number} y world y of anchor (bottom)
   * @param {number} w world width
   * @param {number} h world height
   * @param {number[]} uv [u0,v0,u1,v1]
   * @param {number[]} tint [r,g,b,a]
   * @param {number} rot radians
   * @param {number} light 0..1 how much scene light affects it
   * @param {number} glow additive emissive amount
   * @param {number[]} pivot [px,py] anchor inside the quad (0.5,0 = bottom center)
   */
  push(x, y, w, h, uv, tint, rot, light, glow, pivot) {
    if (this.count >= this.capacity) return;
    const d = this.data;
    const o = this.count * INSTANCE_FLOATS;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = w;
    d[o + 3] = h;
    d[o + 4] = uv[0];
    d[o + 5] = uv[1];
    d[o + 6] = uv[2];
    d[o + 7] = uv[3];
    d[o + 8] = tint[0];
    d[o + 9] = tint[1];
    d[o + 10] = tint[2];
    d[o + 11] = tint[3];
    d[o + 12] = rot;
    d[o + 13] = light;
    d[o + 14] = glow;
    d[o + 15] = pivot[0];
    d[o + 16] = pivot[1];
    this.count++;
  }

  upload() {
    const gl = this.gl;
    if (!this.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * INSTANCE_FLOATS);
  }

  draw() {
    if (!this.count) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.instances);
  }
}
