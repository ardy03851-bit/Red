/* =============================================================================
 * input.js — one input model for keyboard, mouse and multi-touch (iPad).
 *
 * The game only ever reads: move (-1..1), run, jump, dash, interact, crouch.
 * Touch controls are DOM elements so they stay crisp and accessible; the
 * joystick is analogue which drives the walk / run animation split naturally.
 * ========================================================================== */

export class Input {
  constructor() {
    this.keys = new Set();
    this._pressed = new Set();
    this._released = new Set();

    this.move = 0;
    this.moveY = 0;
    this.run = false;
    this.crouch = false;
    this.jumpPressed = false;
    this.jumpHeld = false;
    this.dashPressed = false;
    this.interactPressed = false;
    this.dashQueued = 0;

    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.usingTouch = false;

    this._stick = { id: null, active: false, ox: 0, oy: 0, x: 0, y: 0 };
    this._buttons = { jump: false, dash: false, interact: false };

    this._onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      if (this._isGameKey(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      this._pressed.add(k);
      if (k === 'shift') this.keys.add('shift');
    };
    this._onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      this._released.add(k);
    };
    this._onBlur = () => {
      this.keys.clear();
      this._buttons.jump = this._buttons.dash = this._buttons.interact = false;
      this._stick.active = false;
      this._stick.id = null;
      this._stick.x = this._stick.y = 0;
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  _isGameKey(k) {
    return ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'spacebar'].includes(k);
  }

  /** Bind the on-screen controls created by the HUD. */
  bindTouch({ stick, jump, dash, interact }) {
    if (stick) this._bindStick(stick);
    const bindBtn = (el, name) => {
      if (!el) return;
      const down = (e) => {
        e.preventDefault();
        el.classList.add('is-down');
        this._buttons[name] = true;
        this.usingTouch = true;
        if (name === 'jump') this._pressed.add('virtual-jump');
        if (name === 'dash') this._pressed.add('virtual-dash');
        if (name === 'interact') this._pressed.add('virtual-interact');
      };
      const up = (e) => {
        e.preventDefault();
        el.classList.remove('is-down');
        this._buttons[name] = false;
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', (e) => { if (this._buttons[name]) up(e); });
    };
    bindBtn(jump, 'jump');
    bindBtn(dash, 'dash');
    bindBtn(interact, 'interact');
  }

  _bindStick(el) {
    const zone = el;
    const knob = el.querySelector('.stick-knob');
    const radius = () => zone.clientWidth * 0.32;

    const setFromEvent = (e) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const r = rect.width * 0.5;
      const len = Math.hypot(dx, dy);
      if (len > r) { dx = (dx / len) * r; dy = (dy / len) * r; }
      this._stick.x = dx / r;
      this._stick.y = dy / r;
      if (knob) knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    const down = (e) => {
      e.preventDefault();
      this.usingTouch = true;
      this._stick.id = e.pointerId;
      this._stick.active = true;
      zone.setPointerCapture?.(e.pointerId);
      setFromEvent(e);
    };
    const move = (e) => {
      if (!this._stick.active || e.pointerId !== this._stick.id) return;
      setFromEvent(e);
    };
    const up = (e) => {
      if (e.pointerId !== this._stick.id) return;
      this._stick.active = false;
      this._stick.id = null;
      this._stick.x = this._stick.y = 0;
      if (knob) knob.style.transform = 'translate(0px, 0px)';
    };
    zone.addEventListener('pointerdown', down);
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
  }

  /** Called once per fixed simulation step, before game logic. */
  sample() {
    const left = this.keys.has('a') || this.keys.has('arrowleft') || this._stick.x < -0.22;
    const right = this.keys.has('d') || this.keys.has('arrowright') || this._stick.x > 0.22;
    let move = (right ? 1 : 0) - (left ? 1 : 0);
    // analogue magnitude from the stick
    if (this._stick.active) {
      const mag = Math.min(1, Math.abs(this._stick.x) * 1.15);
      move = (this._stick.x > 0 ? 1 : -1) * mag;
      if (Math.abs(this._stick.x) < 0.18) move = 0;
    }

    this.move = move;
    this.run = (this.keys.has('shift') || this._stick.active && Math.abs(this._stick.x) > 0.86) && move !== 0;
    this.crouch = this.keys.has('s') || this.keys.has('arrowdown') || (this._stick.active && this._stick.y > 0.62);

    this.jumpPressed = this._pressed.has(' ') || this._pressed.has('spacebar') ||
      this._pressed.has('w') || this._pressed.has('arrowup') || this._pressed.has('virtual-jump');
    this.jumpHeld = this.keys.has(' ') || this.keys.has('spacebar') || this.keys.has('w') ||
      this.keys.has('arrowup') || this._buttons.jump;

    this.dashPressed = this._pressed.has('j') || this._pressed.has('k') || this._pressed.has('control') ||
      this._pressed.has('virtual-dash') || this._pressed.has('x');
    this.interactPressed = this._pressed.has('e') || this._pressed.has('f') ||
      this._pressed.has('virtual-interact');
  }

  /** Called at the end of every rendered frame. */
  endFrame() {
    this._pressed.clear();
    this._released.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }
}
