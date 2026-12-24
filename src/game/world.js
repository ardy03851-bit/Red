/* =============================================================================
 * world.js — procedural valley: terrain heightfield, painted scatter, braziers.
 *
 * The terrain is sampled once into a heightfield (1 sample every 2 world units).
 * The same samples drive the rendered mesh and the collision queries, so what
 * you see is exactly what you stand on.
 * ========================================================================== */

import { clamp, fbm1, hash1, makeRng, smoothstep, noise1 } from '../engine/math.js';

const SAMPLE_STEP = 2;

export class World {
  constructor(seed = 1234) {
    this.seed = seed;
    this.bounds = { minX: 0, maxX: 15000 };
    this.samples = null;
    this.props = [];
    this.braziers = [];
    this.pickups = [];
    this.puddles = [];
    this.spawn = { x: 900, y: 0 };
    this.generate(seed);
  }

  /* ---------------------------------------------------------------- terrain */

  rawHeight(x) {
    const s = this.seed;
    // broad hills
    let h = (fbm1(x * 0.00085, 3, s) - 0.5) * 420;
    // medium undulation
    h += (fbm1(x * 0.0032, 4, s + 31) - 0.5) * 96;
    // fine detail
    h += (noise1(x * 0.022, s + 77) - 0.5) * 7;
    // a few known landmarks: a wide shelf at the hearth, a deeper valley later
    const shelf = smoothstep(620, 170, Math.abs(x - 900));
    h = h * (1 - shelf * 0.85) + 26 * shelf;
    const valley = smoothstep(1600, 0, Math.abs(x - 5600));
    h -= valley * 120;
    return h;
  }

  generate(seed) {
    this.seed = seed;
    const { minX, maxX } = this.bounds;
    const count = Math.floor((maxX - minX) / SAMPLE_STEP) + 2;
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) raw[i] = this.rawHeight(minX + i * SAMPLE_STEP);

    // two smoothing passes: keeps slopes walkable, silhouette painted-soft
    const smooth = new Float32Array(count);
    const radius = 5;
    for (let pass = 0; pass < 2; pass++) {
      const src = pass === 0 ? raw : this.samples;
      for (let i = 0; i < count; i++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const j = clamp(i + k, 0, count - 1);
          sum += src[j];
          n++;
        }
        smooth[i] = sum / n;
      }
      if (pass === 0) {
        this.samples = new Float32Array(smooth);
      } else {
        this.samples = smooth;
      }
    }

    this.props = [];
    this.braziers = [];
    this.puddles = [];
    this.spawn = { x: 900, y: this.heightAt(900) };

    const rng = makeRng(seed * 7919 + 13);

    // ---- braziers: landmarks across the valley ----------------------------
    const brazierXs = [760, 2650, 4300, 6100, 7900, 9650, 11500, 13350];
    brazierXs.forEach((x, i) => {
      const y = this.heightAt(x);
      this.braziers.push({
        id: i,
        x,
        y,
        lit: false,
        litTimer: 0,
        heat: 0,
        flicker: rng() * 10,
        name: i === 0 ? 'The Hearth' : `Waystone ${i}`
      });
      // a carved shrine next to each brazier
      this.props.push({
        frame: 'shrine', x: x - 72, y: y + 2, w: 116, h: 220,
        rot: 0, light: 1, flip: rng() < 0.5, layer: 1
      });
    });

    // ---- trees -----------------------------------------------------------
    const treeFrames = ['pine_a', 'pine_b', 'pine_c'];
    for (let x = 120; x < maxX - 120; x += 150 + rng() * 260) {
      if (this.nearBrazier(x, 190)) continue;
      const y = this.heightAt(x);
      const r = rng();
      if (r < 0.30) {
        // background treeline: smaller, darker, further back visually
        const frame = treeFrames[(rng() * treeFrames.length) | 0];
        this.props.push({
          frame, x: x + rng() * 60, y: y + 26 + rng() * 18, w: 150 + rng() * 60, h: 340 + rng() * 100,
          rot: 0, light: 0.35, flip: rng() < 0.5, layer: 0
        });
      } else if (r < 0.42) {
        this.props.push({
          frame: rng() < 0.5 ? 'dead_a' : 'dead_b',
          x, y, w: 170 + rng() * 70, h: 320 + rng() * 110, rot: 0, light: 1, flip: rng() < 0.5, layer: 1
        });
      } else if (r < 0.72) {
        this.props.push({
          frame: treeFrames[(rng() * treeFrames.length) | 0],
          x, y, w: 210 + rng() * 110, h: 430 + rng() * 170, rot: 0, light: 1, flip: rng() < 0.5, layer: 1
        });
      } else {
        // gap: rocks / bushes
        this.props.push({
          frame: rng() < 0.5 ? 'bush_a' : 'bush_b',
          x, y, w: 110 + rng() * 50, h: 90 + rng() * 40, rot: 0, light: 1, flip: rng() < 0.5, layer: 1
        });
      }
    }

    // ---- rocks -----------------------------------------------------------
    for (let i = 0; i < 170; i++) {
      const x = 150 + rng() * (maxX - 300);
      if (this.nearBrazier(x, 130)) continue;
      const y = this.heightAt(x);
      const frame = ['rock_a', 'rock_b', 'rock_c'][(rng() * 3) | 0];
      this.props.push({
        frame, x, y: y - 2, w: 90 + rng() * 110, h: 70 + rng() * 90,
        rot: 0, light: 1, flip: rng() < 0.5, layer: 1
      });
    }

    // ---- ground dressing --------------------------------------------------
    for (let i = 0; i < 460; i++) {
      const x = 120 + rng() * (maxX - 240);
      const y = this.heightAt(x);
      const r = rng();
      if (r < 0.62) {
        const frame = ['grass_a', 'grass_b', 'grass_c'][(rng() * 3) | 0];
        const fg = rng() < 0.18;
        this.props.push({
          frame, x, y: y - (fg ? 22 : 4), w: fg ? 120 + rng() * 70 : 50 + rng() * 60,
          h: fg ? 110 + rng() * 60 : 45 + rng() * 50,
          rot: 0, light: fg ? 0.25 : 1, flip: rng() < 0.5, layer: fg ? 2 : 1
        });
      } else if (r < 0.9) {
        this.props.push({
          frame: rng() < 0.5 ? 'bush_a' : 'bush_b',
          x, y, w: 70 + rng() * 70, h: 60 + rng() * 60, rot: 0, light: 1, flip: rng() < 0.5, layer: 1
        });
      } else {
        this.props.push({
          frame: 'mushroom', x, y, w: 26 + rng() * 22, h: 26 + rng() * 22,
          rot: 0, light: 1, flip: rng() < 0.5, layer: 1
        });
      }
    }

    // ---- puddles / damp hollows (gameplay: they drain fuel fast) ----------
    for (let i = 0; i < 14; i++) {
      const x = 900 + rng() * (maxX - 1800);
      const y = this.heightAt(x);
      const w = 150 + rng() * 190;
      this.puddles.push({ x, y, w, h: w * 0.34 });
      this.props.push({
        frame: 'puddle', x, y: y + 2, w, h: w * 0.34, rot: 0, light: 1, flip: false, layer: 1
      });
    }

    // ---- distant fog banks for depth -------------------------------------
    for (let i = 0; i < 16; i++) {
      const x = rng() * maxX;
      this.props.push({
        frame: 'fog', x, y: this.heightAt(x) + 30 + rng() * 90,
        w: 300 + rng() * 260, h: 130 + rng() * 90,
        rot: 0, light: 0.2, flip: rng() < 0.5, layer: 0, alpha: 0.26
      });
    }

    // sort props by layer then base y so the renderer can merge cheaply
    this.props.sort((a, b) => (a.layer - b.layer) || (b.y - a.y));

    this.spawnPickups(rng);
  }

  nearBrazier(x, dist) {
    for (const b of this.braziers) if (Math.abs(b.x - x) < dist) return true;
    return false;
  }

  /* ------------------------------------------------------------- pickups */

  spawnPickups(rng) {
    this.pickups = [];
    const { minX, maxX } = this.bounds;
    const kinds = [
      { frame: 'branch', kind: 'branch', fuel: 9, w: 74, h: 42, label: 'branch' },
      { frame: 'log', kind: 'log', fuel: 18, w: 92, h: 54, label: 'log' },
      { frame: 'drygrass', kind: 'grass', fuel: 6, w: 58, h: 60, label: 'dry grass' }
    ];
    for (let i = 0; i < 46; i++) {
      const x = minX + 300 + rng() * (maxX - 600);
      if (this.nearBrazier(x, 90)) continue;
      const y = this.heightAt(x);
      const t = kinds[rng() < 0.5 ? (rng() < 0.5 ? 0 : 1) : 2];
      this.pickups.push({
        x, y: y + 4, frame: t.frame, kind: t.kind, fuel: t.fuel, w: t.w, h: t.h,
        taken: false, respawn: 0, bob: rng() * 6.28, phase: rng() * 6.28
      });
    }
  }

  refillPickups(rng) {
    this.spawnPickups(rng);
  }

  /* -------------------------------------------------------------- sampling */

  /** Widest gap between tall props, used to frame the title screen cleanly. */
  clearSpot(minGap = 520) {
    const tall = this.props.filter((p) => !p.layer && p.h > 150).map((p) => p.x).sort((a, b) => a - b);
    if (!tall.length) return this.spawn.x;
    let bestX = this.spawn.x;
    let bestGap = 0;
    for (let i = 0; i < tall.length - 1; i++) {
      const gap = tall[i + 1] - tall[i];
      const centre = (tall[i] + tall[i + 1]) * 0.5;
      if (gap > bestGap && centre > this.bounds.minX + 600 && centre < this.bounds.maxX - 600) {
        bestGap = gap;
        bestX = centre;
      }
    }
    return bestGap >= minGap ? bestX : this.spawn.x;
  }

  heightAt(x) {
    const s = this.samples;
    const { minX, maxX } = this.bounds;
    const cx = clamp(x, minX, maxX);
    const fi = (cx - minX) / SAMPLE_STEP;
    const i0 = Math.floor(fi);
    const i1 = Math.min(i0 + 1, s.length - 1);
    const f = fi - i0;
    return s[i0] * (1 - f) + s[i1] * f;
  }

  slopeAt(x, dir = 1) {
    return (this.heightAt(x + dir * 10) - this.heightAt(x)) / 10;
  }

  inPuddle(x) {
    for (const p of this.puddles) {
      if (Math.abs(x - p.x) < p.w * 0.42) return p;
    }
    return null;
  }

  brazierNear(x, y, dist = 120) {
    for (const b of this.braziers) {
      if (Math.abs(b.x - x) < dist && Math.abs(b.y - y) < 200) return b;
    }
    return null;
  }

  nearestUnlitBrazier(x) {
    let best = null;
    let bestD = Infinity;
    for (const b of this.braziers) {
      if (b.lit) continue;
      const d = Math.abs(b.x - x);
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  litBrazierCount() {
    return this.braziers.reduce((n, b) => n + (b.lit ? 1 : 0), 0);
  }
}
