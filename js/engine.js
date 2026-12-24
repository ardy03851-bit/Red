/* ============================================================================
 * RED engine — engine.js
 * The lean base: fixed-timestep loop, platformer physics, unified
 * keyboard/touch input, a follow camera, and plain flat-colour rendering.
 * No art, no audio, no particles, no content — just the skeleton the full
 * game gets built on. The flame character (vendor/flame-character.js) is
 * composited over the canvas by main.js and is the only styled thing here.
 *
 * Expand from here: add fields to `level`, systems beside `stepPlayer`,
 * and drawing inside `createRenderer` — main.js wires input -> sim ->
 * flame animation and shouldn't need to change for basic features.
 * ============================================================================ */
(function (global) {
    "use strict";

    var TUNING = {
        gravity: 1900,
        jumpVel: -770,
        jumpCutVel: -210,
        maxFall: 1150,
        runSpeed: 295,
        airAccel: 1500,
        groundAccel: 3000,
        dashSpeed: 740,
        dashTime: 0.18,
        dashCooldown: 0.85,
        coyoteTime: 0.11,
        jumpBufferTime: 0.13,
        dashBufferTime: 0.13,
        walkAnimSpeed: 26,   // |vx| above this -> walk anim
        runAnimSpeed: 185    // |vx| above this -> run anim
    };

    /* ---------------- level data (plain rectangles, nothing painted) ------- */

    function createLevel() {
        return {
            width: 2600,
            height: 720,
            // one-way tops: stand on plat.y when falling onto it
            platforms: [
                { x: -100, y: 620, w: 2800, h: 80 },   // ground
                { x: 520, y: 520, w: 180, h: 16 },
                { x: 900, y: 450, w: 180, h: 16 },
                { x: 1400, y: 515, w: 200, h: 16 },
                { x: 1900, y: 460, w: 180, h: 16 }
            ],
            spawn: { x: 160, y: 520 }
        };
    }

    /* ---------------- player physics (pure; node-testable) ----------------- */

    function createPlayer(level) {
        return {
            x: level.spawn.x, y: level.spawn.y, w: 30, h: 46,
            vx: 0, vy: 0,
            facing: 1,
            grounded: false,
            crouching: false,
            dashing: false, dashTimer: 0, dashCooldown: 0, dashDir: 1,
            coyote: 0, jumpBuffer: 0, dashBuffer: 0, jumpCutDone: false,
            anim: "idle" // the flame animation main.js should play
        };
    }

    function findSupport(level, p, prevFeet) {
        var cx = p.x + p.w / 2;
        var best = Infinity;
        for (var i = 0; i < level.platforms.length; i++) {
            var plat = level.platforms[i];
            if (cx > plat.x - 4 && cx < plat.x + plat.w + 4 && plat.y < best) {
                if (prevFeet <= plat.y + 12) best = plat.y; // only from above
            }
        }
        return best;
    }

    function stepPlayer(level, p, input, dt) {
        input = input || {};
        var steps = Math.max(1, Math.ceil(dt / (1 / 120)));
        var h = dt / steps;
        for (var s = 0; s < steps; s++) {
            stepOnce(level, p, input, h);
            // edge-triggered presses are consumed on the first sub-step
            input = { left: input.left, right: input.right, crouch: input.crouch,
                      jumpHeld: input.jumpHeld, jumpPressed: false, dashPressed: false };
        }
    }

    function stepOnce(level, p, input, dt) {
        // timers / input buffering (forgiving jumps & dashes)
        if (input.jumpPressed) p.jumpBuffer = TUNING.jumpBufferTime;
        else p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
        if (input.dashPressed) p.dashBuffer = TUNING.dashBufferTime;
        else p.dashBuffer = Math.max(0, p.dashBuffer - dt);
        p.coyote = p.grounded ? TUNING.coyoteTime : Math.max(0, p.coyote - dt);
        p.dashCooldown = Math.max(0, p.dashCooldown - dt);

        p.crouching = !!input.crouch && p.grounded && !p.dashing;

        // horizontal movement
        var moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        if (moveDir !== 0 && !p.dashing) p.facing = moveDir;

        if (p.dashing) {
            p.dashTimer -= dt;
            p.vx = p.dashDir * TUNING.dashSpeed;
            if (p.dashTimer <= 0) {
                p.dashing = false;
                p.vx = p.dashDir * TUNING.runSpeed * 1.15;
            }
        } else {
            var accel = p.grounded ? TUNING.groundAccel : TUNING.airAccel;
            var maxSpeed = TUNING.runSpeed * (p.crouching ? 0.32 : 1);
            if (moveDir !== 0) {
                p.vx += moveDir * accel * dt;
                if (p.vx > maxSpeed) p.vx = maxSpeed;
                if (p.vx < -maxSpeed) p.vx = -maxSpeed;
            } else if (p.grounded) {
                p.vx -= p.vx * (1 - Math.exp(-14 * dt));
                if (Math.abs(p.vx) < 4) p.vx = 0;
            } else {
                p.vx -= p.vx * (1 - Math.exp(-1.2 * dt));
            }
        }

        // dash (buffered)
        if (p.dashBuffer > 0 && !p.dashing && p.dashCooldown <= 0) {
            var dir = p.dashDir || p.facing;
            if (input.left && !input.right) dir = -1;
            if (input.right && !input.left) dir = 1;
            p.dashing = true;
            p.dashTimer = TUNING.dashTime;
            p.dashCooldown = TUNING.dashCooldown;
            p.dashDir = dir;
            p.facing = dir;
            p.vx = dir * TUNING.dashSpeed;
            if (p.vy < 0) p.vy *= 0.25;
            p.dashBuffer = 0;
        }

        // jump (buffered + coyote); variable height on release
        if (!p.crouching && p.jumpBuffer > 0 && (p.grounded || p.coyote > 0)) {
            p.vy = TUNING.jumpVel;
            p.grounded = false;
            p.coyote = 0;
            p.jumpBuffer = 0;
            p.jumpCutDone = false;
        }
        if (!input.jumpHeld && !p.jumpCutDone && p.vy < TUNING.jumpCutVel) {
            p.vy = TUNING.jumpCutVel;
            p.jumpCutDone = true;
        }

        // integrate X, clamp to level
        p.x += p.vx * dt;
        if (p.x < 0) p.x = 0;
        if (p.x > level.width - p.w) p.x = level.width - p.w;

        // integrate Y + one-way platform collision
        var prevFeet = p.y + p.h;
        var wasGrounded = p.grounded;
        p.vy += TUNING.gravity * dt * (p.dashing ? 0.35 : 1);
        if (p.vy > TUNING.maxFall) p.vy = TUNING.maxFall;
        if (p.dashing && p.vy > 60) p.vy = 60;
        p.y += p.vy * dt;

        p.grounded = false;
        if (p.vy >= 0) {
            var support = findSupport(level, p, prevFeet);
            var snap = wasGrounded ? 18 : 0;
            if (p.y + p.h >= support - snap && prevFeet <= support + 26) {
                p.y = support - p.h;
                p.vy = 0;
                p.grounded = true;
            }
        }
        if (p.grounded) {
            p.coyote = TUNING.coyoteTime;
            var s2 = findSupport(level, p, prevFeet);
            if (p.y + p.h > s2) p.y = s2 - p.h;
        }

        // animation the flame should play
        if (p.dashing) p.anim = "dash";
        else if (!p.grounded) p.anim = p.vy < -40 ? "jump" : "fall";
        else if (p.crouching) p.anim = "crouch";
        else if (Math.abs(p.vx) > TUNING.runAnimSpeed) p.anim = "run";
        else if (Math.abs(p.vx) > TUNING.walkAnimSpeed) p.anim = "walk";
        else p.anim = "idle";
    }

    /* ---------------- camera ------------------------------------------------ */

    function clampCam(level, cam, view) {
        var maxX = level.width - view.vw;
        cam.x = maxX <= 0 ? maxX / 2 : Math.min(Math.max(cam.x, 0), maxX);
        var minY = 740 - view.vh;
        var maxY = level.height - view.vh + 170;
        cam.y = minY > maxY ? (minY + maxY) / 2 : Math.min(Math.max(cam.y, minY), maxY);
        return cam;
    }

    /* ---------------- input: keyboard + touch buttons ----------------------- */
    // input.state: {left,right,crouch,jumpHeld,jumpPressed,dashPressed}
    // Buttons: any element with [data-action="left|right|crouch|jump|dash"].

    function createInput() {
        var state = { left: false, right: false, crouch: false, jumpHeld: false, jumpPressed: false, dashPressed: false };
        var keys = {};
        var touch = {};

        function sync() {
            state.left = !!(keys.KeyA || keys.ArrowLeft || touch.left);
            state.right = !!(keys.KeyD || keys.ArrowRight || touch.right);
            state.crouch = !!(keys.KeyS || keys.ArrowDown || touch.crouch);
            state.jumpHeld = !!(keys.KeyW || keys.ArrowUp || keys.Space || touch.jump);
        }
        function isGameKey(code) {
            return ["KeyA", "KeyD", "KeyW", "KeyS", "ArrowLeft", "ArrowRight", "ArrowUp",
                    "ArrowDown", "Space", "ShiftLeft", "ShiftRight", "KeyJ", "KeyK"].indexOf(code) >= 0;
        }
        function onKeyDown(e) {
            if (isGameKey(e.code)) e.preventDefault();
            if (e.repeat) return;
            keys[e.code] = true;
            if ((e.code === "Space" || e.code === "KeyW" || e.code === "ArrowUp") && !state.jumpHeld) {
                state.jumpPressed = true;
            }
            if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "KeyK" || e.code === "KeyJ") {
                state.dashPressed = true;
            }
            sync();
        }
        function onKeyUp(e) {
            if (e.code === "Space" || e.code === "ArrowUp" || e.code === "ArrowDown") e.preventDefault();
            keys[e.code] = false;
            sync();
        }
        function onBlur() { keys = {}; touch = {}; sync(); }

        global.addEventListener("keydown", onKeyDown);
        global.addEventListener("keyup", onKeyUp);
        global.addEventListener("blur", onBlur);

        return {
            state: state,
            clearEdge: function () { state.jumpPressed = false; state.dashPressed = false; },
            bindButtons: function (rootEl) {
                var els = (rootEl || document).querySelectorAll("[data-action]");
                Array.prototype.forEach.call(els, function (el) {
                    var action = el.getAttribute("data-action");
                    function down(e) {
                        e.preventDefault();
                        try { el.setPointerCapture(e.pointerId); } catch (err) { /* older Safari */ }
                        el.classList.add("is-down");
                        touch[action] = true;
                        if (action === "jump") state.jumpPressed = true;
                        if (action === "dash") state.dashPressed = true;
                        sync();
                    }
                    function up() {
                        el.classList.remove("is-down");
                        if (touch[action]) { touch[action] = false; sync(); }
                    }
                    el.addEventListener("pointerdown", down);
                    el.addEventListener("pointerup", up);
                    el.addEventListener("pointercancel", up);
                    el.addEventListener("lostpointercapture", up);
                    el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
                });
            }
        };
    }

    /* ---------------- plain renderer ---------------------------------------- */
    // Flat colours and rectangles only. Replace/extend here when art arrives;
    // the flame character is drawn by its WebGL shader above this canvas.

    function createRenderer(canvas) {
        var ctx = canvas.getContext("2d");
        var R = { w: 0, h: 0, dpr: 1, zoom: 1 };

        R.resize = function (cssW, cssH) {
            R.w = Math.max(280, cssW);
            R.h = Math.max(200, cssH);
            R.dpr = Math.min(global.devicePixelRatio || 1, 1.75);
            canvas.width = Math.round(R.w * R.dpr);
            canvas.height = Math.round(R.h * R.dpr);
            canvas.style.width = R.w + "px";
            canvas.style.height = R.h + "px";
            var z = Math.min(1.06, Math.max(0.64, R.w / 1250));
            if (R.h / z > 880) z = R.h / 880;
            R.zoom = z;
        };
        R.view = function () {
            return { w: R.w, h: R.h, zoom: R.zoom, vw: R.w / R.zoom, vh: R.h / R.zoom };
        };
        R.worldToScreen = function (cam, wx, wy) {
            return { x: (wx - cam.x) * R.zoom, y: (wy - cam.y) * R.zoom };
        };
        R.draw = function (level, player, cam) {
            var view = R.view();
            var g = ctx;
            // background: one flat colour
            g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
            g.fillStyle = "#161616";
            g.fillRect(0, 0, R.w, R.h);
            // world rectangles
            g.setTransform(R.dpr * R.zoom, 0, 0, R.dpr * R.zoom,
                -cam.x * R.dpr * R.zoom, -cam.y * R.dpr * R.zoom);
            var x0 = cam.x - 40, x1 = cam.x + view.vw + 40;
            for (var i = 0; i < level.platforms.length; i++) {
                var plat = level.platforms[i];
                if (plat.x + plat.w < x0 || plat.x > x1) continue;
                g.fillStyle = "#3c3c3c";
                g.fillRect(plat.x, plat.y, plat.w, plat.h);
                g.fillStyle = "#6a6a6a";
                g.fillRect(plat.x, plat.y, plat.w, 3);
            }
            // below-ground fill so tall screens never show void under the ground slab
            g.fillStyle = "#161616";
            g.fillRect(cam.x - 40, 700, view.vw + 80, view.vh + 200);
            // player hitbox outline (the flame itself is the WebGL layer above)
            g.strokeStyle = "rgba(255,255,255,0.4)";
            g.lineWidth = 1.5;
            g.strokeRect(player.x, player.y, player.w, player.h);
        };
        return R;
    }

    /* ---------------- fixed-timestep main loop ------------------------------- */

    function startLoop(update, render) {
        var last = 0, acc = 0;
        var FIXED = 1 / 60;
        function frame(now) {
            global.requestAnimationFrame(frame);
            if (!last) last = now;
            var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
            last = now;
            acc += dt;
            var n = 0;
            while (acc >= FIXED && n < 4) { update(FIXED); acc -= FIXED; n++; }
            if (n === 4) acc = 0; // drop time after a stall instead of spiralling
            render(dt);
        }
        global.requestAnimationFrame(frame);
    }

    var Engine = {
        TUNING: TUNING,
        createLevel: createLevel,
        createPlayer: createPlayer,
        stepPlayer: stepPlayer,
        clampCam: clampCam,
        createInput: createInput,
        createRenderer: createRenderer,
        startLoop: startLoop
    };
    if (typeof module !== "undefined" && module.exports) { module.exports = Engine; }
    global.RedEngine = Engine;
})(typeof window !== "undefined" ? window : this);
