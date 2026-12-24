/* ============================================================================
 * RED — main.js  (glue only)
 * Wires: engine loop -> player physics -> flame character animations,
 * camera, and the plain layout UI (animation tester + touch buttons).
 * The painterly flame-button effect is used for the single "Hit" tester.
 * ============================================================================ */
(function (global) {
    "use strict";

    var Engine = global.RedEngine;

    // ---------------- setup ----------------
    var root = document.getElementById("game-root");
    var canvas = document.getElementById("game-canvas");
    var flameHost = document.getElementById("flame-host");
    var readout = document.getElementById("state-readout");

    var level = Engine.createLevel();
    var player = Engine.createPlayer(level);
    var renderer = Engine.createRenderer(canvas);
    var input = Engine.createInput();
    input.bindButtons(document);

    var cam = { x: 0, y: 0 };
    var manualAnim = null;   // set by the animation tester buttons; movement clears it
    var hitLock = 0;         // while >0, don't fight the flame's own hit return
    var readoutCache = "";

    function resize() {
        renderer.resize(root.clientWidth || global.innerWidth, root.clientHeight || global.innerHeight);
    }
    resize();
    if (typeof global.ResizeObserver === "function") {
        new global.ResizeObserver(resize).observe(root);
    } else {
        global.addEventListener("resize", resize);
    }
    global.addEventListener("orientationchange", function () { global.setTimeout(resize, 60); });

    // touch UI on coarse pointers (iPad), or ?touch=1
    if (/[?&]touch=1\b/.test(global.location.search || "") ||
        (global.matchMedia && global.matchMedia("(pointer: coarse)").matches) ||
        "ontouchstart" in global) {
        document.body.classList.add("touch");
    }

    // ---------------- flame character (your WebGL asset) ----------------
    var flame = null;
    var flameAnim = null;
    var flameFacing = 1;
    if (typeof global.WebGLRealisticFireChar === "function") {
        try {
            flame = new global.WebGLRealisticFireChar(flameHost, {
                initialAnim: "idle",
                facing: 1,
                clickToHit: false
            });
            flameAnim = flame.getAnimation();
        } catch (e) {
            if (global.console) console.warn("RED: flame character unavailable.", e);
            flame = null;
        }
    }

    function triggerHit() {
        if (!flame) return;
        flame.triggerHit();          // shader plays hit, then returns by itself
        flameAnim = "hit";
        hitLock = 1.1;
    }

    function driveFlame(dt) {
        if (!flame) return;
        hitLock = Math.max(0, hitLock - dt);
        if (hitLock <= 0) {
            var want = manualAnim || player.anim;
            if (want !== flameAnim) {
                flame.setAnimation(want);
                flameAnim = flame.getAnimation();
            }
        }
        if (player.facing !== flameFacing) {
            flameFacing = player.facing;
            flame.setFacing(player.facing);
        }
    }

    function positionFlame() {
        if (!flame) return;
        var view = renderer.view();
        var size = 142 * view.zoom;
        var feet = renderer.worldToScreen(cam, player.x + player.w / 2, player.y + player.h);
        flameHost.style.width = size + "px";
        flameHost.style.height = size + "px";
        flameHost.style.left = (feet.x - size / 2) + "px";
        flameHost.style.top = (feet.y - size * 0.72) + "px";
    }

    // ---------------- animation tester buttons ----------------
    // Plain buttons that force an animation so each one can be inspected.
    // Moving (keys or touch) hands control back to gameplay ("auto").
    var animButtons = document.querySelectorAll("[data-anim]");
    Array.prototype.forEach.call(animButtons, function (btn) {
        btn.addEventListener("click", function () {
            var name = btn.getAttribute("data-anim");
            if (name === "hit") { triggerHit(); }
            else if (name === "auto") { manualAnim = null; }
            else { manualAnim = name; }
            if (document.activeElement) document.activeElement.blur();
        });
    });

    // The one painterly flame button (your button asset — effect only):
    // a big friendly "Hit" tester using its press/burst fire.
    var hitBtn = null;
    (function makeHitButton() {
        var host = document.getElementById("hit-btn-host");
        if (!host) return;
        if (typeof global.WebGLPainterlyFlameButton === "function") {
            try {
                hitBtn = new global.WebGLPainterlyFlameButton(host, {
                    label: "Hit",
                    onClick: function () { triggerHit(); }
                });
                return;
            } catch (e) { /* fall through to plain button */ }
        }
        var b = document.createElement("button");
        b.type = "button";
        b.className = "plain-btn";
        b.textContent = "Hit";
        b.addEventListener("click", triggerHit);
        host.appendChild(b);
    })();

    // ---------------- camera ----------------
    function updateCamera(dt) {
        var view = renderer.view();
        var tx = (player.x + player.w / 2) - view.vw * 0.5 + player.facing * 46 + player.vx * 0.14;
        var ty = (player.y + player.h / 2) - view.vh * 0.58;
        var kx = 1 - Math.exp(-4.2 * dt), ky = 1 - Math.exp(-3.4 * dt);
        cam.x += (tx - cam.x) * kx;
        cam.y += (ty - cam.y) * ky;
        Engine.clampCam(level, cam, view);
    }
    (function snapCamera() {
        var view = renderer.view();
        cam.x = (player.x + player.w / 2) - view.vw * 0.5;
        cam.y = (player.y + player.h / 2) - view.vh * 0.58;
        Engine.clampCam(level, cam, view);
    })();

    // ---------------- loop ----------------
    Engine.startLoop(
        function update(dt) {
            var inp = input.state;
            if (inp.left || inp.right || inp.crouch || inp.jumpPressed || inp.dashPressed) {
                manualAnim = null; // gameplay input takes over from the tester
            }
            Engine.stepPlayer(level, player, inp, dt);
            input.clearEdge();
        },
        function render(dt) {
            updateCamera(dt);
            driveFlame(dt);
            renderer.draw(level, player, cam);
            positionFlame();
            var text = "anim: " + (manualAnim ? manualAnim + " (tester)" : player.anim) +
                "   x: " + Math.round(player.x) + " y: " + Math.round(player.y) +
                "   vx: " + Math.round(player.vx) + " vy: " + Math.round(player.vy) +
                "   grounded: " + player.grounded;
            if (text !== readoutCache) { readoutCache = text; readout.textContent = text; }
        }
    );

    // small handle for poking at in devtools
    global.__RED__ = { player: player, level: level, input: input.state, flame: flame };
})(typeof window !== "undefined" ? window : this);
