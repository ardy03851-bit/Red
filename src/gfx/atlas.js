/* =============================================================================
 * atlas.js — procedural painterly art.
 *
 * The game ships no bitmaps. Every prop is "painted" at load time with layered
 * brush strokes on a 2D canvas, packed into one atlas and uploaded once. The
 * rules that make it read as oil paint:
 *   · never fill a shape flat — build it from overlapping translucent dabs
 *   · light comes from the upper-left, baked softly, so dynamic light can layer
 *   · every edge is broken up by bristle strokes instead of being a clean path
 * ========================================================================== */

import { makeRng } from '../engine/math.js';

/* -------------------------------------------------------------------------- */
/* painting kit                                                               */
/* -------------------------------------------------------------------------- */

class Painter {
  constructor(ctx, seed = 1) {
    this.ctx = ctx;
    this.rng = makeRng(seed);
  }
  rand(a = 0, b = 1) { return a + (b - a) * this.rng(); }
  pick(arr) { return arr[(this.rng() * arr.length) | 0]; }

  /** Soft translucent paint dab. */
  dab(x, y, rx, ry, color, alpha = 0.5, rot = 0) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** A brush stroke along a quadratic curve, with bristle streaks. */
  stroke(x0, y0, x1, y1, x2, y2, width, color, alpha = 0.6, bristles = 3) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();

    for (let i = 0; i < bristles; i++) {
      const off = this.rand(-width * 0.45, width * 0.45);
      const off2 = this.rand(-width * 0.5, width * 0.5);
      ctx.globalAlpha = alpha * this.rand(0.25, 0.6);
      ctx.lineWidth = Math.max(0.6, width * this.rand(0.12, 0.3));
      ctx.beginPath();
      ctx.moveTo(x0 + off * 0.3, y0 + off);
      ctx.quadraticCurveTo(x1 + off * 0.5, y1 + off2, x2 + off2 * 0.4, y2 + off2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Fill a path built by the callback, then break it up with brush texture. */
  brushedPath(path, baseColor, opts = {}) {
    const {
      alpha = 1,
      strokes = 40,
      strokeColor = 'rgba(255,255,255,0.05)',
      strokeWidth = 3,
      jitter = 1
    } = opts;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    path(ctx);
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = baseColor;
    ctx.fill();
    ctx.clip();
    for (let i = 0; i < strokes; i++) {
      const x = this.rand(0, ctx.canvas.width);
      const y = this.rand(0, ctx.canvas.height);
      const len = this.rand(10, 60);
      const ang = this.rand(-0.5, 0.5) + this.rand(-0.15, 0.15);
      ctx.globalAlpha = this.rand(0.05, 0.22) * jitter;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = this.rand(strokeWidth * 0.4, strokeWidth);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5,
        x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Radial soft cloud built from stacked dabs. */
  cloud(x, y, radius, color, count = 22, alpha = 0.16) {
    for (let i = 0; i < count; i++) {
      const a = this.rand(0, Math.PI * 2);
      const r = this.rand(0, radius * 0.75);
      this.dab(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.65,
        this.rand(radius * 0.25, radius * 0.6), this.rand(radius * 0.18, radius * 0.5),
        color, alpha * this.rand(0.5, 1));
    }
  }
}

/* -------------------------------------------------------------------------- */
/* individual props                                                           */
/* -------------------------------------------------------------------------- */

function paintPine(p, w, h, variant) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const baseY = h - 4;
  const topY = h * 0.055;
  const canopyBase = h * 0.925;

  // contact shadow
  const g = ctx.createRadialGradient(cx, baseY, 2, cx, baseY, w * 0.46);
  g.addColorStop(0, 'rgba(6,8,10,0.44)');
  g.addColorStop(1, 'rgba(6,8,10,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.46, h * 0.030, 0, 0, Math.PI * 2);
  ctx.fill();

  const palette = [
    { deep: [13, 25, 22], mid: [33, 52, 40], lit: [92, 108, 66], cool: [45, 74, 82] },
    { deep: [11, 23, 21], mid: [28, 47, 38], lit: [82, 102, 62], cool: [40, 68, 78] },
    { deep: [17, 28, 21], mid: [42, 58, 38], lit: [104, 112, 66], cool: [54, 80, 78] }
  ][variant % 3];
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ---- trunk -------------------------------------------------------------
  const trunkW = w * (0.040 + variant * 0.004);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - trunkW * 0.55, topY + h * 0.10);
  ctx.quadraticCurveTo(cx - trunkW * 0.75, h * 0.55, cx - trunkW * 1.05, baseY);
  ctx.lineTo(cx + trunkW * 1.05, baseY);
  ctx.quadraticCurveTo(cx + trunkW * 0.7, h * 0.55, cx + trunkW * 0.55, topY + h * 0.10);
  ctx.closePath();
  ctx.fillStyle = 'rgba(38,30,27,0.98)';
  ctx.fill();
  ctx.clip();
  for (let i = 0; i < 60; i++) {
    const y = p.rand(topY, baseY);
    p.dab(cx + p.rand(-trunkW, trunkW), y, p.rand(1.5, 5), p.rand(2, 8),
      p.rand() < 0.5 ? 'rgba(20,16,16,0.5)' : 'rgba(122,92,66,0.28)', 0.6, p.rand(-0.1, 0.1));
  }
  ctx.restore();
  // lit left edge
  p.stroke(cx - trunkW * 0.5, topY + h * 0.12, cx - trunkW * 0.55, h * 0.6, cx - trunkW * 0.65, baseY,
    trunkW * 0.4, 'rgba(158,120,84,0.38)', 0.8, 2);
  // root flare
  p.stroke(cx - trunkW * 1.4, baseY, cx, baseY - h * 0.012, cx + trunkW * 1.4, baseY,
    trunkW * 1.1, 'rgba(34,26,24,0.9)', 0.7, 2);

  // ---- canopy: a painted conical mass ------------------------------------
  // Silhouette: for each row, a half width; tiny irregularities keep it organic.
  const rowH = 5;
  const silhouette = [];
  for (let y = topY; y <= canopyBase; y += rowH) {
    const t = (y - topY) / (canopyBase - topY);         // 0 top, 1 bottom
    let hw = (w * 0.50) * Math.pow(t, 0.82) * (1.0 + 0.10 * Math.sin(t * 13.0 + variant * 2.1));
    hw *= 0.92 + 0.12 * p.rand();
    // low branches droop and get ragged
    silhouette.push({ y, hw });
  }

  // 0. SOLID canopy base so the tree is opaque, not a swarm of grey dabs
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  for (let i = 0; i < silhouette.length; i++) {
    const r = silhouette[i];
    ctx.lineTo(cx + r.hw, r.y);
  }
  ctx.lineTo(cx + w * 0.03, canopyBase + h * 0.01);
  ctx.lineTo(cx - w * 0.03, canopyBase + h * 0.01);
  for (let i = silhouette.length - 1; i >= 0; i--) {
    const r = silhouette[i];
    ctx.lineTo(cx - r.hw, r.y);
  }
  ctx.closePath();
  ctx.fillStyle = rgba(palette.deep, 1);
  ctx.fill();
  ctx.clip();
  // graded shadow: darker at the bottom, warmer at the crown
  const cg = ctx.createLinearGradient(0, topY, 0, canopyBase);
  cg.addColorStop(0, rgba(palette.mid, 0.85));
  cg.addColorStop(0.35, rgba(palette.deep, 0.25));
  cg.addColorStop(1, 'rgba(8,14,13,0.55)');
  ctx.fillStyle = cg;
  ctx.fillRect(0, topY, w, canopyBase - topY);
  ctx.restore();

  // 1. solid mass of dabs inside the silhouette, bottom-lit darker
  for (let i = 0; i < 2600; i++) {
    const row = silhouette[(p.rand() * silhouette.length) | 0];
    const u = p.rand(-1, 1);
    const x = cx + u * row.hw;
    const yJit = row.y + p.rand(-rowH, rowH);
    const t = (yJit - topY) / (canopyBase - topY);
    // light from upper-left: brighter top rows and left side
    const lightBias = (1 - t) * 0.5 + (1 - u) * 0.5;
    const col = lightBias > 0.94 ? palette.lit : (lightBias > 0.68 ? palette.mid : palette.deep);
    const alpha = 0.10 + 0.26 * p.rand() * (0.5 + 0.5 * (1 - Math.abs(u)));
    const rx = p.rand(w * 0.012, w * 0.05) * (1.2 - t * 0.35);
    p.dab(x, yJit, rx, rx * p.rand(0.45, 0.9), rgba(col, alpha), 0.6, p.rand(-0.4, 0.4));
  }

  // 2. drooping branch clusters along the mass: darker, define the tiers
  const tiers = 9;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = topY + (canopyBase - topY) * (0.10 + f * 0.88);
    const hw = (w * 0.50) * Math.pow((y - topY) / (canopyBase - topY), 0.82);
    for (let side = -1; side <= 1; side += 2) {
      // branch spine
      const reach = hw * p.rand(0.72, 1.0);
      p.stroke(cx + side * 2, y, cx + side * reach * 0.5, y + 6, cx + side * reach, y + p.rand(4, 14),
        p.rand(1.2, 2.6), rgba(palette.deep, 0.55), 0.7, 1);
      // soft shadow under the tier gives the canopy its stacked, painted read
      for (let k = 0; k < 9; k++) {
        const u = k / 9;
        p.dab(cx + side * reach * u, y + 12 + p.rand(-2, 5),
          p.rand(w * 0.02, w * 0.055), p.rand(4, 9), rgba(palette.deep, 0.22), 0.6, p.rand(-0.3, 0.3));
      }
      // needle tufts hanging under the branch
      for (let k = 0; k < 12; k++) {
        const u = k / 12;
        const nx = cx + side * reach * u;
        const ny = y + 6 * u;
        const len = (6 + 16 * (1 - u)) * p.rand(0.6, 1.2);
        for (let q = 0; q < 3; q++) {
          const ang = 1.15 + p.rand(-0.5, 0.5);
          p.stroke(nx, ny, nx + side * len * 0.35, ny + len * 0.5,
            nx + side * len * p.rand(0.5, 0.95), ny + len * p.rand(0.7, 1.2),
            p.rand(0.8, 1.9), rgba(q === 0 ? palette.lit : palette.deep, q === 0 ? 0.18 : 0.6), 0.7, 0);
        }
      }
    }
  }

  // 3. ragged silhouette: poke bristles out past the edge so it isn't a cone
  for (let i = 0; i < 320; i++) {
    const row = silhouette[(p.rand() * silhouette.length) | 0];
    const side = p.rand() < 0.5 ? -1 : 1;
    const x = cx + side * row.hw * p.rand(0.82, 1.0);
    const t = (row.y - topY) / (canopyBase - topY);
    const len = p.rand(4, 16) * (1 - t * 0.4);
    p.stroke(x, row.y, x + side * len * 0.5, row.y + len * 0.4, x + side * len, row.y + len * p.rand(0.5, 1.1),
      p.rand(0.7, 1.8), rgba(p.rand() < 0.35 ? palette.lit : palette.deep, 0.55), 0.7, 0);
  }

  // 5. rim light on the top-left edge and cool bounce on the right
  for (let i = 0; i < 130; i++) {
    const row = silhouette[(p.rand() * silhouette.length) | 0];
    const left = p.rand() < 0.58;
    const x = cx + (left ? -1 : 1) * row.hw * p.rand(0.94, 1.02);
    p.dab(x, row.y + p.rand(-5, 3), p.rand(1.0, 3.0), p.rand(0.7, 1.8),
      left ? rgba(palette.lit, 0.30) : rgba(palette.cool, 0.16), 0.6, p.rand(-0.5, 0.2));
  }

  // 6. top spire
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const y = topY + t * h * 0.055;
    p.stroke(cx - (1 - t) * w * 0.02, y, cx, y + 4, cx + (1 - t) * w * 0.02, y,
      1.4, rgba(palette.deep, 0.7), 0.7, 0);
  }
}

function paintDeadTree(p, w, h, variant) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const baseY = h - 4;

  ctx.save();
  const g = ctx.createRadialGradient(cx, baseY, 2, cx, baseY, w * 0.4);
  g.addColorStop(0, 'rgba(8,10,14,0.3)');
  g.addColorStop(1, 'rgba(8,10,14,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.4, h * 0.03, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const drawBranch = (x, y, ang, len, width, depth) => {
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    p.stroke(x, y, x + Math.cos(ang) * len * 0.55 + p.rand(-6, 6), y + Math.sin(ang) * len * 0.55,
      ex, ey, width, 'rgba(40,33,31,0.95)', 0.9, 2);
    p.stroke(x, y - width * 0.2, x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5,
      ex, ey - width * 0.25, Math.max(1, width * 0.3), 'rgba(112,90,70,0.35)', 0.55, 1);
    if (depth <= 0) return;
    const n = p.rand() < 0.65 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      drawBranch(ex, ey, ang + p.rand(-0.85, 0.85) + (i - 0.5) * 0.5, len * p.rand(0.48, 0.72),
        width * 0.62, depth - 1);
    }
  };

  drawBranch(cx, baseY, -Math.PI / 2 + p.rand(-0.08, 0.08), h * 0.42, w * 0.06, 3 + variant);
  // knots and bark
  for (let i = 0; i < 16; i++) {
    p.dab(cx + p.rand(-w * 0.05, w * 0.05), baseY - p.rand(h * 0.05, h * 0.4), p.rand(2, 6), p.rand(2, 5),
      'rgba(18,15,15,0.5)', 0.5, p.rand(0, 3));
  }
}

function paintRock(p, w, h, variant) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const baseY = h - 3;
  const cy = h * 0.62;
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const stone = variant % 3 === 0
    ? { dark: [43, 44, 52], mid: [86, 84, 88], lit: [138, 130, 120], cool: [58, 74, 92] }
    : variant % 3 === 1
      ? { dark: [46, 43, 40], mid: [92, 84, 74], lit: [146, 132, 110], cool: [62, 74, 84] }
      : { dark: [40, 44, 48], mid: [84, 86, 84], lit: [134, 132, 118], cool: [56, 72, 88] };

  // ---- contact shadow ----------------------------------------------------
  const g = ctx.createRadialGradient(cx, baseY, 2, cx, baseY, w * 0.55);
  g.addColorStop(0, 'rgba(5,7,10,0.5)');
  g.addColorStop(1, 'rgba(5,7,10,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.55, h * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // ---- silhouette: rounded, asymmetric boulder ---------------------------
  const N = 34;
  const seedOff = variant * 2.9;
  const pts = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const radial = 0.90
      + 0.10 * Math.sin(a * 2 + seedOff)
      + 0.055 * Math.sin(a * 5 - seedOff * 2)
      + 0.03 * Math.sin(a * 9 + seedOff);
    const rx = w * 0.46 * radial;
    const ry = h * 0.44 * radial;
    let px = cx + Math.cos(a) * rx;
    let py = cy + Math.sin(a) * ry;
    if (Math.sin(a) > 0.25) py = Math.min(py, baseY);      // squat base
    pts.push([px, py]);
  }
  const path = (c) => {
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      c.quadraticCurveTo(prev[0], prev[1], (prev[0] + cur[0]) * 0.5, (prev[1] + cur[1]) * 0.5);
    }
    c.closePath();
  };

  ctx.save();
  ctx.beginPath();
  path(ctx);
  ctx.closePath();
  ctx.fillStyle = rgba(stone.mid, 1);
  ctx.fill();
  ctx.clip();

  // body: broad planar tone blocks, softened
  for (let i = 0; i < 70; i++) {
    const x = p.rand(cx - w * 0.5, cx + w * 0.5);
    const y = p.rand(cy - h * 0.5, baseY);
    const lightBias = (cy - y) / h + (cx - x) / w * 0.55;
    const col = lightBias > 0.28 ? stone.lit : (lightBias > -0.02 ? stone.mid : stone.dark);
    p.dab(x, y, p.rand(w * 0.08, w * 0.24), p.rand(h * 0.05, h * 0.16), rgba(col, p.rand(0.05, 0.16)), 0.55, p.rand(-0.7, 0.7));
  }
  // fine brush tooth across the stone
  for (let i = 0; i < 220; i++) {
    const x = p.rand(cx - w * 0.5, cx + w * 0.5);
    const y = p.rand(cy - h * 0.5, baseY);
    const lightBias = (cy - y) / h + (cx - x) / w * 0.5;
    const col = lightBias > 0.2 ? stone.lit : (lightBias > -0.1 ? stone.mid : stone.dark);
    p.stroke(x, y, x + p.rand(-h * 0.10, h * 0.10), y + p.rand(-h * 0.03, h * 0.03),
      x + p.rand(-h * 0.2, h * 0.2), y + p.rand(-h * 0.05, h * 0.05),
      p.rand(0.8, 2.4), rgba(col, p.rand(0.10, 0.3)), 0.7, 0);
  }
  // a couple of soft fracture lines (not hard seams)
  for (let i = 0; i < 4; i++) {
    const sx = p.rand(cx - w * 0.3, cx + w * 0.3);
    const sy = p.rand(cy - h * 0.25, baseY - h * 0.1);
    const ex = sx + p.rand(-w * 0.18, w * 0.18);
    const ey = sy + p.rand(h * 0.06, h * 0.22);
    p.stroke(sx, sy, (sx + ex) * 0.5 + p.rand(-8, 8), (sy + ey) * 0.5, ex, ey,
      p.rand(1.2, 2.4), 'rgba(22,22,28,0.35)', 0.6, 0);
    p.stroke(sx, sy - 2, (sx + ex) * 0.5 + p.rand(-8, 8), (sy + ey) * 0.5 - 2, ex, ey - 2,
      p.rand(1.0, 1.8), 'rgba(196,190,180,0.16)', 0.6, 0);
  }
  // cool bounce light low on the right, warm crest on the left
  for (let i = 0; i < 90; i++) {
    const x = cx + p.rand(w * 0.02, w * 0.44);
    const y = cy + p.rand(-h * 0.1, h * 0.42);
    p.dab(x, y, p.rand(4, 14), p.rand(3, 9), rgba(stone.cool, p.rand(0.05, 0.16)), 0.6, p.rand(-0.4, 0.4));
  }
  // ---- moss / lichen on the upper surfaces ------------------------------
  const mossN = 60 + (variant % 3) * 20;
  for (let i = 0; i < mossN; i++) {
    const a = p.rand(-Math.PI, 0.15);
    const r = p.rand(0.55, 1.0);
    const x = cx + Math.cos(a) * w * 0.44 * r;
    const y = cy + Math.sin(a) * h * 0.42 * r;
    const mossY = Math.min(y, cy - h * 0.12);
    const green = p.rand() < 0.5 ? [64, 82, 48] : [88, 100, 52];
    p.dab(x, mossY, p.rand(3, 11), p.rand(2, 6), rgba(green, p.rand(0.16, 0.42)), 0.6, p.rand(-0.5, 0.5));
  }
  // darker damp underside
  for (let i = 0; i < 60; i++) {
    p.dab(p.rand(cx - w * 0.45, cx + w * 0.45), p.rand(cy + h * 0.18, baseY),
      p.rand(6, 20), p.rand(4, 10), 'rgba(16,18,22,0.16)', 0.6, p.rand(-0.3, 0.3));
  }
  ctx.restore();

  // rim light on the lit crest
  ctx.save();
  ctx.beginPath();
  path(ctx);
  ctx.closePath();
  ctx.clip();
  for (let i = 0; i < 70; i++) {
    const a = p.rand(-Math.PI * 0.95, -Math.PI * 0.15);
    const x = cx + Math.cos(a) * w * 0.45;
    const y = cy + Math.sin(a) * h * 0.43;
    p.dab(x, y, p.rand(2, 6), p.rand(1.4, 3.4), rgba(stone.lit, p.rand(0.18, 0.42)), 0.6, p.rand(-0.6, 0.2));
  }
  ctx.restore();
}

function paintBrazier(p, w, h) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const baseY = h - 4;
  const bowlY = h * 0.40;

  // shadow
  const g = ctx.createRadialGradient(cx, baseY, 2, cx, baseY, w * 0.44);
  g.addColorStop(0, 'rgba(5,7,10,0.44)');
  g.addColorStop(1, 'rgba(5,7,10,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.44, h * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();

  // bowl silhouette
  const bowl = (c) => {
    c.moveTo(cx - w * 0.31, bowlY);
    c.quadraticCurveTo(cx - w * 0.33, bowlY + h * 0.23, cx, bowlY + h * 0.30);
    c.quadraticCurveTo(cx + w * 0.33, bowlY + h * 0.23, cx + w * 0.31, bowlY);
    c.closePath();
  };

  // stone legs
  for (let i = 0; i < 3; i++) {
    const lx = cx + (i - 1) * w * 0.16;
    p.stroke(lx, bowlY + h * 0.24, lx + (i - 1) * 4, bowlY + h * 0.36, lx + (i - 1) * 8, baseY,
      w * 0.055, 'rgba(44,40,40,0.95)', 0.9, 2);
  }
  // cross brace
  p.stroke(cx - w * 0.2, baseY - h * 0.05, cx, baseY - h * 0.09, cx + w * 0.2, baseY - h * 0.05,
    w * 0.024, 'rgba(38,34,34,0.85)', 0.8, 1);

  // body
  ctx.save();
  ctx.beginPath();
  bowl(ctx);
  ctx.fillStyle = 'rgba(62,55,52,0.99)';
  ctx.fill();
  ctx.clip();
  for (let i = 0; i < 46; i++) {
    p.dab(p.rand(cx - w * 0.34, cx + w * 0.34), p.rand(bowlY - 6, bowlY + h * 0.32),
      p.rand(3, 15), p.rand(2, 10),
      p.rand() < 0.55 ? 'rgba(22,20,24,0.32)' : 'rgba(140,118,92,0.26)', 0.6, p.rand(-0.6, 0.6));
  }
  // hammered facets
  for (let i = 0; i < 9; i++) {
    p.dab(p.rand(cx - w * 0.26, cx + w * 0.26), p.rand(bowlY + 6, bowlY + h * 0.24),
      p.rand(8, 22), p.rand(4, 12), 'rgba(96,84,74,0.16)', 0.5, p.rand(-0.5, 0.5));
  }
  // iron bands (clipped inside the bowl)
  for (let b = 0; b < 2; b++) {
    const by = bowlY + h * (0.095 + b * 0.085);
    const spread = w * (0.305 - b * 0.012);
    ctx.strokeStyle = 'rgba(26,22,24,0.9)';
    ctx.lineWidth = Math.max(2, w * 0.030);
    ctx.beginPath();
    ctx.moveTo(cx - spread, by);
    ctx.quadraticCurveTo(cx, by + h * 0.055, cx + spread, by);
    ctx.stroke();
    for (let r = 0; r < 5; r++) {
      p.dab(cx - spread * 0.82 + r * spread * 0.41, by + h * 0.018, 1.7, 1.7,
        'rgba(168,144,110,0.55)', 0.8, 0);
    }
  }
  // warm edge light on the left shoulder
  p.stroke(cx - w * 0.30, bowlY + h * 0.01, cx - w * 0.325, bowlY + h * 0.14, cx - w * 0.17, bowlY + h * 0.27,
    w * 0.028, 'rgba(198,150,100,0.24)', 0.6, 1);
  ctx.restore();

  // rim
  ctx.save();
  ctx.strokeStyle = 'rgba(112,102,88,0.95)';
  ctx.lineWidth = Math.max(2.5, w * 0.038);
  ctx.beginPath();
  ctx.ellipse(cx, bowlY, w * 0.31, h * 0.058, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(22,18,18,0.98)';
  ctx.beginPath();
  ctx.ellipse(cx, bowlY, w * 0.272, h * 0.045, 0, 0, Math.PI * 2);
  ctx.fill();
  // ash
  for (let i = 0; i < 24; i++) {
    p.dab(cx + p.rand(-w * 0.23, w * 0.23), bowlY + p.rand(-h * 0.018, h * 0.018),
      p.rand(2, 7), p.rand(1, 3), p.rand() < 0.6 ? 'rgba(158,148,134,0.6)' : 'rgba(56,46,42,0.7)', 0.6, 0);
  }
  ctx.restore();

  // cold charred logs
  p.stroke(cx - w * 0.13, bowlY + 2, cx - w * 0.04, bowlY - h * 0.055, cx + w * 0.10, bowlY - h * 0.095,
    w * 0.05, 'rgba(30,24,22,0.92)', 0.9, 3);
  p.stroke(cx + w * 0.11, bowlY + 3, cx + w * 0.02, bowlY - h * 0.045, cx - w * 0.10, bowlY - h * 0.085,
    w * 0.038, 'rgba(42,32,26,0.88)', 0.85, 2);
  // ember hints in the ash
  for (let i = 0; i < 5; i++) {
    p.dab(cx + p.rand(-w * 0.2, w * 0.2), bowlY + p.rand(-6, 6), p.rand(1.5, 3), p.rand(1.5, 3),
      'rgba(190,96,48,0.45)', 0.7, 0);
  }
}

function paintBranch(p, w, h) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const cy = h * 0.62;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.16);
  p.stroke(-w * 0.42, 6, -w * 0.05, -h * 0.12, w * 0.42, -4, w * 0.075, 'rgba(96,66,42,0.98)', 0.9, 3);
  p.stroke(-w * 0.4, 1, -w * 0.02, -h * 0.2, w * 0.4, -8, w * 0.02, 'rgba(190,150,104,0.5)', 0.7, 1);
  // twigs
  p.stroke(w * 0.05, -3, w * 0.16, -h * 0.3, w * 0.3, -h * 0.42, w * 0.022, 'rgba(88,60,40,0.9)', 0.8, 1);
  p.stroke(-w * 0.1, 2, -w * 0.2, -h * 0.22, -w * 0.34, -h * 0.34, w * 0.02, 'rgba(88,60,40,0.9)', 0.8, 1);
  // dry leaves
  for (let i = 0; i < 5; i++) {
    p.dab(p.rand(-w * 0.35, w * 0.35), p.rand(-h * 0.28, 4), p.rand(3, 8), p.rand(2, 5),
      'rgba(146,96,52,0.55)', 0.7, p.rand(-1, 1));
  }
  ctx.restore();
}

function paintLog(p, w, h) {
  const ctx = p.ctx;
  const cy = h * 0.6;
  ctx.save();
  ctx.translate(w * 0.5, cy);
  ctx.rotate(0.04);
  // body
  p.stroke(-w * 0.42, 0, 0, -h * 0.14, w * 0.42, 0, h * 0.52, 'rgba(74,52,36,0.98)', 0.92, 4);
  p.stroke(-w * 0.4, -h * 0.1, 0, -h * 0.24, w * 0.4, -h * 0.1, h * 0.14, 'rgba(126,94,62,0.5)', 0.7, 2);
  // end grain
  p.dab(w * 0.42, 0, h * 0.2, h * 0.24, 'rgba(150,112,72,0.95)', 0.9, 0);
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = 'rgba(88,60,38,0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(w * 0.42, 0, h * (0.05 + i * 0.035), h * (0.06 + i * 0.04), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // bark cracks
  for (let i = 0; i < 12; i++) {
    p.stroke(p.rand(-w * 0.36, w * 0.3), p.rand(-h * 0.2, h * 0.2),
      p.rand(-w * 0.3, w * 0.3), p.rand(-h * 0.24, h * 0.24),
      p.rand(-w * 0.2, w * 0.2), p.rand(-h * 0.2, h * 0.2),
      p.rand(1, 2.4), 'rgba(30,22,18,0.55)', 0.7, 1);
  }
  ctx.restore();
}

function paintDryGrass(p, w, h) {
  const cx = w * 0.5;
  const base = h * 0.92;
  for (let i = 0; i < 16; i++) {
    const dir = p.rand(-1, 1);
    const len = p.rand(h * 0.4, h * 0.86);
    const x1 = cx + dir * len * 0.35;
    const x2 = cx + dir * len * 0.85;
    p.stroke(cx + p.rand(-6, 6), base, x1, base - len * 0.6, x2, base - len,
      p.rand(1.2, 2.6), p.rand() < 0.5 ? 'rgba(168,136,72,0.85)' : 'rgba(124,104,58,0.85)', 0.8, 1);
  }
  // seed heads
  for (let i = 0; i < 7; i++) {
    const x = cx + p.rand(-w * 0.32, w * 0.32);
    const y = base - p.rand(h * 0.4, h * 0.8);
    p.dab(x, y, p.rand(2, 4), p.rand(4, 8), 'rgba(196,164,96,0.6)', 0.7, p.rand(-0.4, 0.4));
  }
}

function paintGrassTuft(p, w, h, variant) {
  const cx = w * 0.5;
  const base = h * 0.96;
  const cols = [
    ['rgba(38,52,32,0.92)', 'rgba(78,98,50,0.85)', 'rgba(126,136,66,0.7)'],
    ['rgba(32,46,36,0.92)', 'rgba(70,90,52,0.85)', 'rgba(120,134,64,0.7)'],
    ['rgba(48,52,34,0.92)', 'rgba(98,102,54,0.85)', 'rgba(150,142,74,0.7)']
  ][variant % 3];
  const blades = 64 + variant * 8;
  // soft base shadow so the tuft sits in the ground
  p.dab(cx, base - 2, w * 0.30, h * 0.055, 'rgba(10,14,12,0.34)', 0.6, 0);
  for (let i = 0; i < blades; i++) {
    const off = p.rand(-1, 1);
    const dir = off * 1.15;
    const len = p.rand(h * 0.30, h * 0.95) * (1 - Math.abs(off) * 0.35);
    const bend = p.rand(-0.5, 0.5);
    const sx = cx + off * w * 0.26;
    const col = Math.abs(off) < 0.4 ? cols[2] : (p.rand() < 0.5 ? cols[1] : cols[0]);
    p.stroke(sx, base, sx + dir * len * 0.28 + bend * 4, base - len * 0.6,
      sx + dir * len * 0.52 + bend * 10, base - len,
      p.rand(1.8, 3.8) * (1 - Math.abs(off) * 0.35), col, p.rand(0.55, 1), 1);
  }
  // sunlit tips
  for (let i = 0; i < 18; i++) {
    const off = p.rand(-1, 1);
    p.dab(cx + off * w * 0.4, base - p.rand(h * 0.45, h * 0.98),
      p.rand(1.2, 2.8), p.rand(0.9, 2.0), 'rgba(178,182,110,0.34)', 0.6, p.rand(-0.6, 0.6));
  }
}

function paintBush(p, w, h, variant) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const base = h - 4;
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const pal = variant % 2 === 0
    ? { deep: [24, 40, 28], mid: [48, 68, 40], lit: [96, 112, 58], cool: [40, 62, 66] }
    : { deep: [28, 38, 26], mid: [56, 66, 38], lit: [110, 112, 60], cool: [44, 60, 58] };

  // ground shadow
  const g = ctx.createRadialGradient(cx, base, 2, cx, base, w * 0.44);
  g.addColorStop(0, 'rgba(6,9,8,0.4)');
  g.addColorStop(1, 'rgba(6,9,8,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, base - h * 0.12, w, h * 0.12);

  // solid leaf mass: union of overlapping lobes
  const lobes = [[0.5, 0.62, 0.30], [0.28, 0.72, 0.22], [0.72, 0.72, 0.22], [0.5, 0.42, 0.22], [0.36, 0.5, 0.18], [0.66, 0.5, 0.18]];
  ctx.save();
  ctx.beginPath();
  for (const [lx, ly, lr] of lobes) {
    ctx.moveTo(cx + (lx - 0.5) * w + lr * w, h * ly);
    ctx.arc(cx + (lx - 0.5) * w, h * ly, lr * w, 0, Math.PI * 2);
  }
  ctx.fillStyle = rgba(pal.deep, 1);
  ctx.fill();
  ctx.clip();
  const cg = ctx.createLinearGradient(0, h * 0.2, 0, base);
  cg.addColorStop(0, rgba(pal.lit, 0.55));
  cg.addColorStop(0.4, rgba(pal.mid, 0.75));
  cg.addColorStop(1, 'rgba(10,16,12,0.6)');
  ctx.fillStyle = cg;
  ctx.fillRect(0, 0, w, h);

  // leaf clusters
  for (let i = 0; i < 700; i++) {
    const a = p.rand(0, Math.PI * 2);
    const r = Math.pow(p.rand(), 0.55);
    const lx = cx + Math.cos(a) * r * w * 0.44;
    const ly = h * 0.62 + Math.sin(a) * r * h * 0.36;
    const up = (h * 0.62 - ly) / (h * 0.5);
    const col = up > 0.45 && p.rand() < 0.7 ? pal.lit : (up > 0.05 ? pal.mid : pal.deep);
    p.dab(lx, ly, p.rand(2.0, 7), p.rand(1.4, 4), rgba(col, p.rand(0.20, 0.55)), 0.65, p.rand(-0.9, 0.9));
  }
  // scalloped leaf edge
  for (let i = 0; i < 200; i++) {
    const a = p.rand(-Math.PI, 0);
    const lx = cx + Math.cos(a) * w * 0.42;
    const ly = h * 0.62 + Math.sin(a) * h * 0.34;
    p.dab(lx, ly, p.rand(3, 9), p.rand(2, 6), rgba(p.rand() < 0.35 ? pal.lit : pal.deep, p.rand(0.2, 0.5)), 0.6, p.rand(0, 3));
  }
  ctx.restore();
  // a few twiggy stems at the base
  for (let i = 0; i < 7; i++) {
    const sx = cx + p.rand(-w * 0.22, w * 0.22);
    p.stroke(sx, base, sx + p.rand(-6, 6), base - h * 0.16, sx + p.rand(-10, 10), base - h * 0.3,
      p.rand(1, 2), 'rgba(38,32,26,0.6)', 0.7, 0);
  }
}

function paintPuddle(p, w, h) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const cy = h * 0.55;
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.42);
  g.addColorStop(0, 'rgba(54,80,96,0.65)');
  g.addColorStop(0.7, 'rgba(38,60,78,0.42)');
  g.addColorStop(1, 'rgba(38,60,78,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.42, h * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  // ripples
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = 'rgba(160,190,205,0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx + p.rand(-8, 8), cy + p.rand(-3, 3), w * (0.12 + i * 0.08), h * (0.06 + i * 0.05), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function paintMushroom(p, w, h) {
  const cx = w * 0.5;
  const base = h * 0.92;
  p.stroke(cx, base, cx - 2, base - h * 0.2, cx, base - h * 0.3, 4, 'rgba(196,180,150,0.9)', 0.9, 1);
  p.dab(cx, base - h * 0.36, w * 0.24, h * 0.16, 'rgba(156,72,52,0.95)', 0.95, 0);
  p.dab(cx - w * 0.06, base - h * 0.42, w * 0.12, h * 0.07, 'rgba(196,120,84,0.6)', 0.7, -0.2);
  p.dab(cx + w * 0.08, base - h * 0.33, 2, 2, 'rgba(232,220,190,0.6)', 0.8, 0);
}

function paintWisp(p, w, h) {
  const cx = w * 0.5;
  const cy = h * 0.5;
  for (let i = 0; i < 30; i++) {
    const a = p.rand(0, Math.PI * 2);
    const r = p.rand(0, w * 0.34);
    p.dab(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.85, p.rand(8, 22), p.rand(6, 16),
      p.rand() < 0.6 ? 'rgba(26,28,36,0.5)' : 'rgba(46,52,66,0.4)', 0.5, a);
  }
  // torn trailing tail
  for (let i = 0; i < 14; i++) {
    p.dab(cx + p.rand(-w * 0.3, w * 0.3), cy + p.rand(h * 0.14, h * 0.38), p.rand(3, 10), p.rand(2, 7),
      'rgba(30,34,44,0.4)', 0.5, p.rand(0, 3));
  }
  // hot inner core (cold ember — reads as unlit fire)
  const g = p.ctx.createRadialGradient(cx, cy, 1, cx, cy, w * 0.2);
  g.addColorStop(0, 'rgba(150,205,255,0.85)');
  g.addColorStop(0.5, 'rgba(96,152,220,0.35)');
  g.addColorStop(1, 'rgba(60,90,160,0)');
  p.ctx.fillStyle = g;
  p.ctx.beginPath();
  p.ctx.arc(cx, cy, w * 0.2, 0, Math.PI * 2);
  p.ctx.fill();
}

function paintShadow(p, w, h) {
  const ctx = p.ctx;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.42)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, h / w);
  ctx.translate(-cx, -cy);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function paintFogPuff(p, w, h) {
  const cx = w * 0.5;
  const cy = h * 0.58;
  // layered horizontal wisps: very low alpha, feathered edges, no readable shape
  for (let i = 0; i < 70; i++) {
    const u = p.rand(-1, 1);
    const v = p.rand(-1, 1) * Math.pow(p.rand(), 0.7);
    const x = cx + u * w * 0.46;
    const y = cy + v * h * 0.30;
    const a = (1 - Math.abs(u)) * (1 - Math.abs(v)) * 0.082;
    p.dab(x, y, p.rand(w * 0.10, w * 0.26), p.rand(h * 0.05, h * 0.14),
      'rgba(188,198,210,1)', a, p.rand(-0.12, 0.12));
  }
}

function paintShrine(p, w, h) {
  // a waystone: survivors mark safe campfires with carved stones
  const cx = w * 0.5;
  const base = h - 4;
  const top = h * 0.12;
  const path = (c) => {
    c.moveTo(cx - w * 0.16, base);
    c.quadraticCurveTo(cx - w * 0.20, h * 0.5, cx - w * 0.12, top + 10);
    c.quadraticCurveTo(cx, top - 8, cx + w * 0.12, top + 10);
    c.quadraticCurveTo(cx + w * 0.20, h * 0.5, cx + w * 0.16, base);
    c.closePath();
  };
  p.brushedPath(path, 'rgba(66,64,72,0.97)', { strokes: 50, strokeColor: 'rgba(160,164,180,0.10)', strokeWidth: 3 });
  p.ctx.save();
  p.ctx.beginPath();
  path(p.ctx);
  p.ctx.clip();
  // carved rune, warm
  p.ctx.strokeStyle = 'rgba(212,140,72,0.55)';
  p.ctx.lineWidth = 3;
  p.ctx.beginPath();
  p.ctx.moveTo(cx, h * 0.34);
  p.ctx.lineTo(cx - w * 0.08, h * 0.46);
  p.ctx.moveTo(cx, h * 0.34);
  p.ctx.lineTo(cx + w * 0.08, h * 0.46);
  p.ctx.moveTo(cx, h * 0.34);
  p.ctx.lineTo(cx, h * 0.58);
  p.ctx.stroke();
  for (let i = 0; i < 30; i++) {
    p.dab(p.rand(cx - w * 0.18, cx + w * 0.18), p.rand(top, base), p.rand(2, 9), p.rand(2, 7),
      p.rand() < 0.5 ? 'rgba(24,24,30,0.3)' : 'rgba(140,140,152,0.16)', 0.5, p.rand(0, 3));
  }
  p.ctx.restore();
  // mossy base
  for (let i = 0; i < 18; i++) {
    p.dab(p.rand(cx - w * 0.2, cx + w * 0.2), p.rand(base - h * 0.1, base), p.rand(3, 9), p.rand(2, 4),
      'rgba(66,84,52,0.45)', 0.6, 0);
  }
}

/* -------------------------------------------------------------------------- */
/* atlas packing                                                              */
/* -------------------------------------------------------------------------- */

const PAD = 8;

const PROPS = [
  { name: 'pine_a', w: 300, h: 720, draw: (p, w, h) => paintPine(p, w, h, 0) },
  { name: 'pine_b', w: 300, h: 720, draw: (p, w, h) => paintPine(p, w, h, 1) },
  { name: 'pine_c', w: 260, h: 640, draw: (p, w, h) => paintPine(p, w, h, 2) },
  { name: 'dead_a', w: 340, h: 640, draw: (p, w, h) => paintDeadTree(p, w, h, 0) },
  { name: 'dead_b', w: 260, h: 520, draw: (p, w, h) => paintDeadTree(p, w, h, 1) },
  { name: 'rock_a', w: 300, h: 240, draw: (p, w, h) => paintRock(p, w, h, 0) },
  { name: 'rock_b', w: 260, h: 200, draw: (p, w, h) => paintRock(p, w, h, 1) },
  { name: 'rock_c', w: 200, h: 150, draw: (p, w, h) => paintRock(p, w, h, 2) },
  { name: 'brazier', w: 240, h: 320, draw: paintBrazier },
  { name: 'shrine', w: 200, h: 380, draw: paintShrine },
  { name: 'branch', w: 200, h: 110, draw: paintBranch },
  { name: 'log', w: 220, h: 130, draw: paintLog },
  { name: 'drygrass', w: 140, h: 140, draw: paintDryGrass },
  { name: 'grass_a', w: 120, h: 120, draw: (p, w, h) => paintGrassTuft(p, w, h, 0) },
  { name: 'grass_b', w: 120, h: 120, draw: (p, w, h) => paintGrassTuft(p, w, h, 1) },
  { name: 'grass_c', w: 120, h: 120, draw: (p, w, h) => paintGrassTuft(p, w, h, 2) },
  { name: 'bush_a', w: 220, h: 180, draw: (p, w, h) => paintBush(p, w, h, 0) },
  { name: 'bush_b', w: 220, h: 180, draw: (p, w, h) => paintBush(p, w, h, 1) },
  { name: 'mushroom', w: 90, h: 90, draw: paintMushroom },
  { name: 'puddle', w: 320, h: 130, draw: paintPuddle },
  { name: 'wisp', w: 180, h: 180, draw: paintWisp },
  { name: 'fog', w: 320, h: 180, draw: paintFogPuff },
  { name: 'shadow', w: 220, h: 90, draw: paintShadow }
];

function packShelves(items, width) {
  let x = PAD;
  let y = PAD;
  let shelfH = 0;
  let height = 0;
  for (const it of items) {
    if (x + it.w + PAD > width) {
      x = PAD;
      y += shelfH + PAD;
      shelfH = 0;
    }
    it.x = x;
    it.y = y;
    x += it.w + PAD;
    shelfH = Math.max(shelfH, it.h);
    height = Math.max(height, y + it.h + PAD);
  }
  return height;
}

export function buildAtlas(size = 2048) {
  const items = PROPS.map((p) => ({ ...p }));
  const height = packShelves(items, size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = Math.max(512, Math.min(size, Math.ceil((height + 8) / 64) * 64));
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const frames = {};
  const uvs = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.beginPath();
    ctx.rect(0, 0, it.w, it.h);
    ctx.clip();
    const p = new Painter(ctx, 1234 + i * 977);
    it.draw(p, it.w, it.h);
    ctx.restore();

    const pad = 2;
    frames[it.name] = { x: it.x, y: it.y, w: it.w, h: it.h };
    // The atlas is uploaded with UNPACK_FLIP_Y so v=0 is the bottom of the
    // canvas image; sprite v=0 is the bottom of the prop.
    uvs[it.name] = [
      (it.x + pad) / canvas.width,
      1 - (it.y + it.h - pad) / canvas.height,
      (it.x + it.w - pad) / canvas.width,
      1 - (it.y + pad) / canvas.height
    ];
  }

  return { canvas, frames, uvs };
}

/* -------------------------------------------------------------------------- */
/* small FX textures (glow, spark, smoke, rain, grain)                        */
/* -------------------------------------------------------------------------- */

function radialCanvas(size, stops) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [t, col] of stops) g.addColorStop(t, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export function buildFXTextures() {
  const glow = radialCanvas(128, [
    [0, 'rgba(255,255,255,1)'],
    [0.22, 'rgba(255,244,214,0.62)'],
    [0.55, 'rgba(255,190,120,0.16)'],
    [1, 'rgba(255,150,80,0)']
  ]);

  const soft = radialCanvas(128, [
    [0, 'rgba(255,255,255,0.9)'],
    [0.5, 'rgba(255,255,255,0.28)'],
    [1, 'rgba(255,255,255,0)']
  ]);

  const spark = radialCanvas(64, [
    [0, 'rgba(255,255,255,1)'],
    [0.35, 'rgba(255,226,170,0.7)'],
    [1, 'rgba(255,160,70,0)']
  ]);

  const smoke = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const p = new Painter(ctx, 4242);
    for (let i = 0; i < 26; i++) {
      const a = p.rand(0, Math.PI * 2);
      const r = p.rand(0, 42);
      p.dab(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, p.rand(12, 32), p.rand(10, 26),
        'rgba(255,255,255,0.10)', 0.5, a);
    }
    return c;
  })();

  const streak = (() => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.8, 'rgba(255,255,255,0.25)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(5, 0, 6, 64);
    return c;
  })();

  const ring = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(255,235,200,0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.stroke();
    return c;
  })();

  return { glow, soft, spark, smoke, streak, ring };
}

/** Convenience: full set of atlas frames with sensible pivots. */
export function frameSet(atlas) {
  return {
    uv: atlas.uvs,
    frames: atlas.frames
  };
}
