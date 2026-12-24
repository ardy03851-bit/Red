/* =============================================================================
 * loop.js — fixed-timestep game loop with accumulator + render interpolation.
 *
 * Simulation runs at a stable 60 Hz no matter the display refresh (60/90/120 Hz,
 * ProMotion iPads), which keeps physics, fuel drain and animation blending
 * identical on every device. Rendering happens once per animation frame.
 * ========================================================================== */

export class GameLoop {
  /**
   * @param {(dt: number, elapsed: number) => void} update
   * @param {(dt: number, alpha: number, elapsed: number) => void} render
   */
  constructor(update, render, { fixedStep = 1 / 60, maxSteps = 5 } = {}) {
    this.update = update;
    this.render = render;
    this.fixedStep = fixedStep;
    this.maxSteps = maxSteps;
    this.accumulator = 0;
    this.elapsed = 0;
    this.last = 0;
    this.running = false;
    this.fps = 60;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this._raf = 0;
    this._tick = this._tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this._raf = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _tick(now) {
    if (!this.running) return;
    this._raf = requestAnimationFrame(this._tick);

    let delta = (now - this.last) * 0.001;
    this.last = now;
    if (delta > 0.25) delta = 0.25; // tab was hidden / long hitch
    if (delta < 0) delta = 0;

    this.accumulator += delta;
    let steps = 0;
    while (this.accumulator >= this.fixedStep && steps < this.maxSteps) {
      this.update(this.fixedStep, this.elapsed);
      this.elapsed += this.fixedStep;
      this.accumulator -= this.fixedStep;
      steps++;
    }
    if (steps === this.maxSteps) this.accumulator = 0;

    const alpha = this.accumulator / this.fixedStep;
    this.render(delta, alpha, this.elapsed);

    this._fpsAcc += delta;
    this._fpsFrames++;
    if (this._fpsAcc > 0.5) {
      this.fps = this._fpsFrames / this._fpsAcc;
      this._fpsAcc = 0;
      this._fpsFrames = 0;
    }
  }
}
