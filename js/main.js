/* ============================================================================
 * RED — main.js  (presentation layer / engine glue)
 *
 * Owns: the game loop (fixed-timestep), camera, HUD, overlays, and driving
 * the vendored WebGL flame character from sim state:
 *
 *   sim player.anim ──► flame.setAnimation(...)   idle/walk/run/dash/
 *                                                  jump/fall/crouch
 *   sim "playerHit" ──► flame.triggerHit()        (hit lock: we don't fight
 *                                                  the shader's own return)
 *   sim player.facing ► flame.setFacing(...)
 *   painterly flame-button FX on the primary CTAs (Ignite / Reignite);
 *   in-world dash/jump button presses echo the same burst via particles.
 *
 * The simulation itself is pure (sim.js) — this file only presents it.
 * ============================================================================ */
(function (global) {
    "use strict";

    var Util = global.RedUtil;
    var WorldLib = global.RedWorld;
    var Sim = global.RedSim;
    var ParticlesLib = global.RedParticles;
    var RendererLib = global.RedRenderer;

    var SEED = 20261224;
    var FIXED = 1 / 60;
    var BEST_KEY = "red-best-survive-v1";

    // ---------------- DOM ----------------
    function $(id) { return document.getElementById(id); }
    var root = $("game-root");
    var canvas = $("game-canvas");
    var flameHost = $("flame-host");
    var hud = $("hud");
    var heatFill = $("heat-fill"), heatVal = $("heat-val");
    var staminaFill = $("stamina-fill"), staminaVal = $("stamina-val");
    var hudTime = $("hud-time"), hudWeather = $("hud-weather"), hudFuel = $("hud-fuel");
    var hudShelter = $("hud-shelter"), hudFire = $("hud-fire");
    var windIndicator = $("wind-indicator");
    var toastEl = $("toast");
    var menuOverlay = $("menu-overlay");
    var pauseOverlay = $("pause-overlay");
    var overOverlay = $("over-overlay");
    var muteBtn = $("mute-btn");

    var WEATHER_LABELS = { lull: "Lull", drizzle: "Drizzle", downpour: "Downpour" };

    // touch UI on coarse pointers (iPad) or via ?touch=1 for testing/preview
    var forceTouch = /[?&]touch=1\b/.test(global.location.search || "");
    if (forceTouch || (global.matchMedia && global.matchMedia("(pointer: coarse)").matches) || "ontouchstart" in global) {
        document.body.classList.add("touch");
    }

    // ---------------- best time (localStorage, guarded) ----------------
    function loadBest() {
        try {
            var v = parseFloat(global.localStorage.getItem(BEST_KEY));
            return (isFinite(v) && v > 0) ? v : 0;
        } catch (e) { return 0; }
    }
    function saveBest(v) {
        try { global.localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* private mode */ }
    }
    var best = loadBest();
    function refreshBestLabels() {
        var el = $("menu-best");
        if (el) el.textContent = best > 0 ? "Best survival so far: " + Util.formatTime(best) : "";
        var b = $("stat-best");
        if (b) b.textContent = Util.formatTime(best);
    }
    refreshBestLabels();

    // ---------------- engine pieces ----------------
    var world = WorldLib.createWorld(SEED);
    var state = Sim.createSim(world, 1);
    var particles = ParticlesLib.createParticles(SEED);
    var renderer = RendererLib.createRenderer(canvas);
    var audio = global.RedAudio ? global.RedAudio.createAudio() : null;

    var mode = "menu";           // menu | playing | paused | dying | over
    var cam = { x: 0, y: 0 };
    var shake = 0;
    var hitLock = 0;
    var dyingTimer = 0;
    var startTimer = null;
    var toastTimer = null;
    var trailTimer = 0;
    var fireEmberTimer = 0;
    var leafTimer = 0;
    var rainSplashTimer = 0;
    var elapsed = 0;

    renderer.resize(root.clientWidth || global.innerWidth, root.clientHeight || global.innerHeight);
    renderer.ensureWorld(world);
    ParticlesLib.seedRain(particles, world, 240);
    snapCamera(true);

    // ---------------- flame character (vendored WebGL) ----------------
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
            if (global.console) console.warn("RED: flame character unavailable, using glow only.", e);
            flame = null;
        }
    }

    function driveFlame(dt) {
        if (!flame) return;
        var p = state.player;
        hitLock = Math.max(0, hitLock - dt);
        if (hitLock <= 0 && mode !== "dying") {
            var want = (mode === "menu") ? "idle" : p.anim;
            if (want !== flameAnim) {
                flame.setAnimation(want);
                flameAnim = flame.getAnimation();
            }
        }
        if (p.facing !== flameFacing) {
            flameFacing = p.facing;
            flame.setFacing(p.facing);
        }
    }

    function positionFlame(renderCam) {
        if (!flame) return;
        var view = renderer.view();
        var p = state.player;
        var size = 142 * view.zoom;
        var feet = renderer.worldToScreen(renderCam, p.x + p.w / 2, p.y + p.h);
        flameHost.style.width = size + "px";
        flameHost.style.height = size + "px";
        flameHost.style.left = (feet.x - size / 2) + "px";
        flameHost.style.top = (feet.y - size * 0.72) + "px";
        // low heat = the flame visibly thins out; invulnerability blinks
        var hk = state.heat / 100;
        flameHost.style.filter = "saturate(" + (0.55 + hk * 0.55).toFixed(2) + ") brightness(" + (0.72 + hk * 0.38).toFixed(2) + ")";
        if (p.invuln > 0 && mode === "playing") {
            flameHost.style.opacity = (0.55 + 0.45 * Math.abs(Math.sin(elapsed * 22))).toFixed(2);
        } else if (mode !== "dying") {
            flameHost.style.opacity = "1";
        }
    }

    // ---------------- camera ----------------
    function clampCamera() {
        var view = renderer.view();
        var maxX = world.width - view.vw;
        if (maxX <= 0) cam.x = maxX / 2;
        else cam.x = Util.clamp(cam.x, 0, maxX);
        var minY = 740 - view.vh;
        var maxY = 720 - view.vh + 170;
        if (minY > maxY) cam.y = (minY + maxY) / 2;
        else cam.y = Util.clamp(cam.y, minY, maxY);
    }
    function snapCamera(instant) {
        var view = renderer.view();
        var p = state.player;
        var bias = (mode === "menu") ? 0.70 : 0.5; // menu: flame sits right of panel
        cam.x = (p.x + p.w / 2) - view.vw * bias;
        cam.y = (p.y + p.h / 2) - view.vh * 0.58;
        clampCamera();
        if (!instant) { /* damp handles it from here */ }
    }
    function updateCamera(dt) {
        var view = renderer.view();
        var p = state.player;
        var bias = (mode === "menu") ? 0.70 : 0.5;
        var tx = (p.x + p.w / 2) - view.vw * bias + p.facing * 46 + p.vx * 0.14;
        var ty = (p.y + p.h / 2) - view.vh * 0.58;
        cam.x = Util.damp(cam.x, tx, 4.2, dt);
        cam.y = Util.damp(cam.y, ty, 3.4, dt);
        clampCamera();
    }

    // ---------------- HUD / toast ----------------
    var hudCache = {};
    function setText(el, key, val) {
        if (hudCache[key] !== val) { hudCache[key] = val; el.textContent = val; }
    }
    function updateHUD() {
        var heat = Math.round(state.heat);
        heatFill.style.width = heat + "%";
        heatFill.classList.toggle("low", state.heat < 30 && !state.over);
        setText(heatVal, "heat", String(heat));
        var stam = Math.round(state.stamina);
        staminaFill.style.width = stam + "%";
        setText(staminaVal, "stam", String(stam));
        setText(hudTime, "time", Util.formatTime(state.time));
        setText(hudWeather, "weather", WEATHER_LABELS[state.weather.name] || state.weather.name);
        setText(hudFuel, "fuel", String(state.stats.fuel));
        hudShelter.hidden = !(state.flags.sheltered && state.weather.intensity > 0.1 && mode === "playing");
        hudFire.hidden = !state.flags.nearFire || mode !== "playing";
        var g = state.gust;
        if (mode === "playing" && (g.state === "warn" || g.state === "active")) {
            windIndicator.hidden = false;
            var arrow = g.dir > 0 ? "→" : "←";
            var label = g.state === "warn" ? (arrow + " wind rising…") : (arrow + " gust!");
            setText(windIndicator, "wind", label);
        } else {
            windIndicator.hidden = true;
        }
    }

    function showToast(msg, warn, dur) {
        toastEl.textContent = msg;
        toastEl.classList.toggle("warn", !!warn);
        toastEl.classList.add("show");
        if (toastTimer) global.clearTimeout(toastTimer);
        toastTimer = global.setTimeout(function () {
            toastEl.classList.remove("show");
        }, dur || 2400);
    }

    // ---------------- run control ----------------
    function resetRun() {
        state = Sim.createSim(world, 1);
        particles = ParticlesLib.createParticles(SEED);
        ParticlesLib.seedRain(particles, world, 240);
        hitLock = 0;
        shake = 0;
        flameHost.classList.remove("out");
        flameHost.style.opacity = "1";
        if (flame) {
            flameAnim = flame.getAnimation();
            flame.setFacing(1);
            flameFacing = 1;
            if (flameAnim !== "idle") { flame.setAnimation("idle"); flameAnim = "idle"; }
        }
        snapCamera(true);
        updateHUD();
    }

    function startRun(withDelay) {
        if (mode === "playing") return;
        function begin() {
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            resetRun();
            menuOverlay.classList.remove("leaving");
            menuOverlay.hidden = true;
            overOverlay.hidden = true;
            pauseOverlay.hidden = true;
            hud.classList.remove("hidden-until-play");
            mode = "playing";
            if (audio) { audio.unlock(); audio.ignite(); }
            showToast("Stay warm · stay dry · keep moving", false, 2600);
        }
        if (withDelay) {
            menuOverlay.classList.add("leaving");
            overOverlay.classList.add("leaving");
            startTimer = global.setTimeout(function () {
                startTimer = null;
                menuOverlay.classList.remove("leaving");
                overOverlay.classList.remove("leaving");
                begin();
            }, 520);
        } else {
            begin();
        }
    }

    function togglePause() {
        if (mode === "playing") {
            mode = "paused";
            pauseOverlay.hidden = false;
        } else if (mode === "paused") {
            mode = "playing";
            pauseOverlay.hidden = true;
        }
    }

    function showGameOver() {
        mode = "over";
        var t = state.time;
        if (t > best) { best = t; saveBest(best); }
        $("stat-time").textContent = Util.formatTime(t);
        $("stat-fuel").textContent = String(state.stats.fuel);
        $("stat-moths").textContent = String(state.stats.mothsDoused);
        refreshBestLabels();
        overOverlay.classList.remove("leaving");
        overOverlay.hidden = false;
        if (againBtn) {
            try { againBtn.triggerBurst(0, 0); } catch (e) { /* FX only */ }
        }
    }

    // ---------------- sim events → presentation ----------------
    function handleEvents(events) {
        var p = state.player;
        events.forEach(function (e) {
            switch (e.type) {
                case "jump":
                    ParticlesLib.puffLanding(particles, e.x, e.y, 60);
                    break;
                case "land":
                    ParticlesLib.puffLanding(particles, e.x, e.y, e.speed);
                    if (state.flags.inPuddle) ParticlesLib.splash(particles, e.x, e.y, 1, true);
                    break;
                case "dash":
                    if (audio) audio.dash();
                    ParticlesLib.burst(particles, p.x + p.w / 2, p.y + p.h / 2, e.dir, 16);
                    break;
                case "splash":
                    ParticlesLib.splash(particles, e.x, e.y, e.dir, false);
                    break;
                case "pickup":
                    ParticlesLib.pickupSparkle(particles, e.x, e.y, e.kind);
                    if (audio) audio.pickup();
                    showToast("+" + e.value + " heat — " + (e.label || "fuel"), false, 1400);
                    break;
                case "playerHit":
                    if (flame) { flame.triggerHit(); flameAnim = "hit"; }
                    hitLock = 1.1;
                    shake = Math.max(shake, 7);
                    ParticlesLib.burst(particles, e.x, e.y, e.dir, 20);
                    if (audio) audio.hit();
                    break;
                case "mothDoused":
                    ParticlesLib.burst(particles, e.x, e.y, 0, 24);
                    if (audio) audio.mothDoused();
                    showToast("Moth doused · +4 heat", false, 1300);
                    break;
                case "weather":
                    if (mode === "playing") {
                        if (e.name === "downpour") showToast("Downpour — find shelter!", true, 2400);
                        else if (e.name === "drizzle") showToast("Drizzle settling in…", false, 1800);
                        else showToast("A lull in the rain", false, 1500);
                    }
                    break;
                case "gustWarn":
                    if (mode === "playing") showToast("Wind rising — crouch or shelter!", true, 2000);
                    if (audio) audio.gustWarn();
                    break;
                case "gustStart":
                    shake = Math.max(shake, 3);
                    break;
                case "extinguished":
                    mode = "dying";
                    dyingTimer = 1.0;
                    flameHost.classList.add("out");
                    ParticlesLib.burst(particles, p.x + p.w / 2, p.y + p.h / 2, 0, 10);
                    for (var i = 0; i < 5; i++) ParticlesLib.ashPuff(particles, p.x + p.w / 2, p.y + p.h / 2);
                    if (audio) audio.extinguish();
                    break;
            }
        });
    }

    // ---------------- ambient particles ----------------
    function updateAmbient(dt) {
        var p = state.player;
        var view = renderer.view();
        // flame trail
        trailTimer -= dt;
        if (trailTimer <= 0 && mode !== "dying" && mode !== "over") {
            var speed = Math.abs(p.vx) + Math.abs(p.vy) * 0.5;
            trailTimer = Util.clamp(0.05 - speed * 0.00008, 0.012, 0.05);
            var strength = 0.5 + (state.heat / 100) * 0.7 + (p.dashing ? 0.7 : 0);
            ParticlesLib.emberTrail(particles,
                p.x + p.w / 2 - p.facing * 8, p.y + p.h - 12,
                p.vx, p.vy, strength);
            if (state.rand() > 0.86) {
                ParticlesLib.ashPuff(particles, p.x + p.w / 2, p.y + 14);
            }
        }
        // campfire embers
        fireEmberTimer -= dt;
        if (fireEmberTimer <= 0) {
            fireEmberTimer = 0.09;
            world.campfires.forEach(function (f) {
                if (f.x > cam.x - 60 && f.x < cam.x + view.vw + 60) {
                    ParticlesLib.emberTrail(particles, f.x, f.y - 16, 0, -40, 0.9);
                }
            });
        }
        // wind leaves during warn/active gusts
        leafTimer -= dt;
        var g = state.gust;
        if (leafTimer <= 0 && (g.state === "warn" || g.state === "active")) {
            leafTimer = g.state === "active" ? 0.05 : 0.16;
            var lx = g.dir > 0 ? cam.x - 20 : cam.x + view.vw + 20;
            var ly = cam.y + state.rand() * view.vh * 0.8;
            ParticlesLib.leaf(particles, lx, ly, g.dir);
        }
        // rain splashes on the ground in view
        rainSplashTimer -= dt;
        if (rainSplashTimer <= 0 && state.weather.intensity > 0.25) {
            rainSplashTimer = 0.06;
            var rx = cam.x + state.rand() * view.vw;
            ParticlesLib.splash(particles, rx, world.groundHeightAt(rx) + 2, 1, false);
        }
    }

    // ---------------- input ----------------
    var input = global.RedInput.createInput({
        onPause: function () {
            audioUnlock();
            if (mode === "playing" || mode === "paused") togglePause();
        },
        onRestart: function () {
            if (mode === "playing" || mode === "paused" || mode === "over" || mode === "dying") {
                if (startTimer) { global.clearTimeout(startTimer); startTimer = null; }
                startRun(false);
            }
        },
        onMute: function () { toggleMute(); },
        onAnyAction: function () { audioUnlock(); },
        onPress: function (action) {
            // echo the flame-button burst in-world when touch buttons are hit
            if (action === "jump" || action === "dash") {
                var p = state.player;
                ParticlesLib.burst(particles, p.x + p.w / 2, p.y + p.h - 8, p.facing, action === "dash" ? 14 : 8);
            }
        }
    });
    input.bindButtons(document);

    function audioUnlock() { if (audio) audio.unlock(); }
    function toggleMute() {
        if (!audio) return;
        audioUnlock();
        var m = !audio.isMuted();
        audio.setMuted(m);
        muteBtn.classList.toggle("muted", m);
        muteBtn.textContent = m ? "✕" : "♪";
    }
    muteBtn.addEventListener("click", function () { toggleMute(); if (document.activeElement) document.activeElement.blur(); });
    $("resume-btn").addEventListener("click", function () { togglePause(); if (document.activeElement) document.activeElement.blur(); });
    $("restart-btn").addEventListener("click", function () { startRun(false); });

    document.addEventListener("visibilitychange", function () {
        if (document.hidden && mode === "playing") togglePause();
    });
    global.addEventListener("pointerdown", audioUnlock, { passive: true });

    // ---------------- painterly flame buttons (primary CTAs) ----------------
    var startBtn = null, againBtn = null;
    function makeFlameButton(hostId, label, onClick) {
        var host = $(hostId);
        if (!host) return null;
        if (typeof global.WebGLPainterlyFlameButton === "function") {
            try {
                return new global.WebGLPainterlyFlameButton(host, { label: label, onClick: onClick });
            } catch (e) {
                if (global.console) console.warn("RED: flame button unavailable.", e);
            }
        }
        // graceful fallback: plain DOM button with the same label
        var b = document.createElement("button");
        b.type = "button";
        b.className = "fire-btn";
        b.textContent = label;
        b.addEventListener("click", onClick);
        host.appendChild(b);
        return { triggerBurst: function () {} };
    }
    startBtn = makeFlameButton("btn-start-host", "Ignite the flame", function () { startRun(true); });
    againBtn = makeFlameButton("btn-again-host", "Reignite", function () { startRun(true); });

    // ---------------- resize ----------------
    function onResize() {
        var w = root.clientWidth || global.innerWidth;
        var h = root.clientHeight || global.innerHeight;
        renderer.resize(w, h);
        var view = renderer.view();
        var count = Math.round(Util.clamp((view.vw * view.vh) / 8500, 140, 340));
        ParticlesLib.seedRain(particles, world, count);
        clampCamera();
    }
    if (typeof global.ResizeObserver === "function") {
        new global.ResizeObserver(onResize).observe(root);
    } else {
        global.addEventListener("resize", onResize);
    }
    global.addEventListener("orientationchange", function () {
        global.setTimeout(onResize, 60);
    });

    // ---------------- main loop (fixed timestep) ----------------
    var lastNow = 0;
    var accumulator = 0;

    function frame(now) {
        global.requestAnimationFrame(frame);
        if (!lastNow) lastNow = now;
        var dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
        lastNow = now;
        elapsed += dt;

        if (mode === "playing") {
            accumulator += dt;
            var steps = 0;
            while (accumulator >= FIXED && steps < 4) {
                Sim.step(state, input.state, FIXED);
                handleEvents(Sim.drainEvents(state));
                input.clearEdge();
                accumulator -= FIXED;
                steps++;
                if (mode !== "playing") break;
            }
            if (steps === 4) accumulator = 0; // avoid death spiral after a stall
        } else if (mode === "menu" || mode === "over") {
            // keep the world breathing behind panels: moth wings, embers
            state.moths.forEach(function (m) { if (m.alive) m.flap += dt * 14; });
            handleEvents(Sim.drainEvents(state));
        } else if (mode === "dying") {
            dyingTimer -= dt;
            handleEvents(Sim.drainEvents(state));
            if (dyingTimer <= 0) showGameOver();
        }

        // particles & ambient life run in every mode except pause
        if (mode !== "paused") {
            ParticlesLib.update(particles, dt, {
                intensity: state.weather.intensity,
                gustDir: state.gust.dir,
                gustStrength: state.gust.state === "active" ? state.gust.strength : 0
            }, { x: cam.x, y: cam.y, w: renderer.view().vw, h: renderer.view().vh });
            updateAmbient(dt);
        }

        updateCamera(dt);
        shake *= Math.exp(-6 * dt);
        if (shake < 0.05) shake = 0;
        var renderCam = {
            x: cam.x + (shake ? (Math.random() - 0.5) * shake : 0),
            y: cam.y + (shake ? (Math.random() - 0.5) * shake : 0)
        };

        driveFlame(dt);
        renderer.draw(state, renderCam, particles, ParticlesLib, elapsed);
        positionFlame(renderCam);
        if (mode !== "menu") updateHUD();

        if (audio && mode !== "paused") {
            audio.setWeather(state.weather.intensity, state.gust.state === "active" ? state.gust.strength : 0);
            audio.setFireProximity(state.flags.nearFire ? 1 : 0.45);
            audio.update(dt);
        }
    }

    updateHUD();
    global.requestAnimationFrame(frame);

    // small test/debug handle (also handy from devtools in the preview)
    global.__RED__ = {
        get state() { return state; },
        get mode() { return mode; },
        start: function () { startRun(false); },
        input: input.state,
        world: world
    };
})(typeof window !== "undefined" ? window : this);
