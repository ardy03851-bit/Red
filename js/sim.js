/* ============================================================================
 * RED engine — sim.js  (pure gameplay simulation: NO DOM, NO rendering)
 *
 * Owns: player physics, survival heat/stamina, weather + wind gusts,
 * moth enemies, pickups. The renderer (renderer.js) and presentation layer
 * (main.js) read state and drain `state.events` each frame to drive the
 * flame-character animations, particles, audio and HUD.
 *
 * This split is deliberate: the whole game loop is unit-testable in Node
 * (`npm test`) and the sim can be stepped headlessly to verify balance.
 *
 * Input shape (built by input.js):
 *   { left, right, crouch, jumpHeld, jumpPressed, dashPressed }
 * `*Pressed` are edge-triggered; the sim buffers them (coyote time etc.).
 * ============================================================================ */
(function (global) {
    "use strict";

    var Util = (typeof module !== "undefined" && module.exports)
        ? require("./util.js") : global.RedUtil;
    var World = (typeof module !== "undefined" && module.exports)
        ? require("./world.js") : global.RedWorld;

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
        dashStaminaCost: 25,
        staminaRegen: 22,
        coyoteTime: 0.11,
        jumpBufferTime: 0.13,
        dashBufferTime: 0.13,
        baseDrain: 0.72,        // heat per second — the flame always burns down
        rainDrain: 1.75,        // extra heat/s at full downpour, unsheltered
        puddleDrain: 3.2,
        campfireRegen: 7.5,     // heat/s near a campfire
        campfireRadius: 100,
        mothHitDamage: 12,
        mothDousedReward: 4,
        invulnTime: 1.3
    };

    var WEATHER_CYCLE = [
        { name: "lull", duration: 9, intensity: 0.12 },
        { name: "drizzle", duration: 11, intensity: 0.55 },
        { name: "downpour", duration: 9, intensity: 1.0 }
    ];

    function createMoths(world, rand) {
        var moths = [];
        world.mothZones.forEach(function (zone, zi) {
            var count = 2;
            for (var i = 0; i < count; i++) {
                var homeX = zone.x + (i + 0.5) * (zone.w / count) + Util.randRange(rand, -60, 60);
                moths.push({
                    x: homeX, y: world.groundHeightAt(homeX) - 150 - i * 36,
                    vx: 0, vy: 0,
                    w: 34, h: 22,
                    zone: zone, homeX: homeX,
                    phase: rand() * Util.TAU,
                    speed: 125 + zi * 14,
                    alive: true, respawnTimer: 0,
                    flap: rand() * Util.TAU
                });
            }
        });
        return moths;
    }

    function createSim(world, seed) {
        var rand = Util.rng((seed == null ? 1 : seed) * 7919 + 13);
        var state = {
            world: world,
            seed: seed,
            rand: rand,
            time: 0,
            heat: 85,
            stamina: 100,
            over: false,
            events: [],
            player: null,
            weather: {
                phaseIndex: 0, name: "lull", intensity: 0.12, timer: WEATHER_CYCLE[0].duration
            },
            gust: { state: "idle", timer: 7 + rand() * 5, dir: 1, strength: 0 },
            moths: createMoths(world, rand),
            // Each campfire has a warmth budget: it fully restores you at
            // first, dims while you linger (no camping one fire forever),
            // and rekindles slowly while you're away questing.
            fires: world.campfires.map(function (f) { return { x: f.x, y: f.y, warmth: 1 }; }),
            stats: { fuel: 0, mothsDoused: 0, pickups: 0 },
            flags: { sheltered: false, inPuddle: false, nearFire: false }
        };
        state.player = {
            x: world.spawn.x - 15, y: world.spawn.y,
            w: 30, h: 46,
            vx: 0, vy: 0,
            facing: 1,
            grounded: false, // spawn drops in a few px and lands naturally
            crouching: false,
            dashing: false, dashTimer: 0, dashCooldown: 0, staminaDelay: 0,
            dashDir: 1,
            coyote: 0, jumpBuffer: 0, dashBuffer: 0, jumpCutDone: false,
            invuln: 0,
            splashTimer: 0,
            anim: "idle"
        };
        return state;
    }

    function emit(state, type, data) {
        var e = { type: type };
        if (data) { for (var k in data) { if (Object.prototype.hasOwnProperty.call(data, k)) e[k] = data[k]; } }
        state.events.push(e);
    }

    function findSupport(world, p, prevFeet) {
        var cx = p.x + p.w / 2;
        var best = world.groundHeightAt(cx);
        for (var i = 0; i < world.platforms.length; i++) {
            var plat = world.platforms[i];
            if (cx > plat.x - 4 && cx < plat.x + plat.w + 4 && plat.y < best) {
                // one-way: only land if we were above the top last step
                if (prevFeet <= plat.y + 12) best = plat.y;
            }
        }
        return best;
    }

    function tryJump(state, p) {
        p.vy = TUNING.jumpVel;
        p.grounded = false;
        p.coyote = 0;
        p.jumpBuffer = 0;
        p.jumpCutDone = false;
        emit(state, "jump", { x: p.x + p.w / 2, y: p.y + p.h });
    }

    function tryDash(state, p, input) {
        if (p.dashCooldown > 0 || state.stamina < TUNING.dashStaminaCost) return false;
        var dir = p.dashDir || p.facing || 1;
        if (input.left && !input.right) dir = -1;
        if (input.right && !input.left) dir = 1;
        p.dashing = true;
        p.dashTimer = TUNING.dashTime;
        p.dashCooldown = TUNING.dashCooldown;
        p.dashDir = dir;
        p.facing = dir;
        p.vx = dir * TUNING.dashSpeed;
        p.vy = Math.min(p.vy, 0) * 0.25;
        state.stamina = Math.max(0, state.stamina - TUNING.dashStaminaCost);
        p.staminaDelay = 0.45;
        emit(state, "dash", { x: p.x + p.w / 2, y: p.y + p.h / 2, dir: dir });
        return true;
    }

    function stepPlayer(state, input, dt) {
        var world = state.world;
        var p = state.player;

        // --- timers / buffers ---
        if (input.jumpPressed) p.jumpBuffer = TUNING.jumpBufferTime;
        else p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
        if (input.dashPressed) p.dashBuffer = TUNING.dashBufferTime;
        else p.dashBuffer = Math.max(0, p.dashBuffer - dt);
        p.coyote = p.grounded ? TUNING.coyoteTime : Math.max(0, p.coyote - dt);
        p.invuln = Math.max(0, p.invuln - dt);
        p.dashCooldown = Math.max(0, p.dashCooldown - dt);
        p.staminaDelay = Math.max(0, p.staminaDelay - dt);
        if (p.staminaDelay <= 0) {
            state.stamina = Util.clamp(state.stamina + TUNING.staminaRegen * dt * (p.grounded ? 1.25 : 1), 0, 100);
        }

        p.crouching = !!input.crouch && p.grounded && !p.dashing;
        var cx = p.x + p.w / 2;

        // --- flags from world queries ---
        var shelter = World.inShelter(world, cx);
        var puddle = (p.grounded && World.inPuddle(world, cx)) ? World.inPuddle(world, cx) : null;
        var fire = World.nearCampfire(world, cx, p.y + p.h, TUNING.campfireRadius);
        state.flags.sheltered = !!shelter;
        state.flags.inPuddle = !!puddle;
        state.flags.nearFire = !!fire;

        // --- horizontal movement ---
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
            var maxSpeed = TUNING.runSpeed * (p.crouching ? 0.32 : 1) * (puddle ? 0.55 : 1);
            if (moveDir !== 0) {
                p.vx += moveDir * accel * dt;
                p.vx = Util.clamp(p.vx, -maxSpeed, maxSpeed);
            } else if (p.grounded) {
                // while a gust blows, friction gives way — you slide
                var frRate = (state.gust.state === "active") ? 3.2 : 14;
                var fr = 1 - Math.exp(-frRate * dt);
                p.vx -= p.vx * fr;
                if (Math.abs(p.vx) < 4 && state.gust.state !== "active") p.vx = 0;
            } else {
                var fr2 = 1 - Math.exp(-1.2 * dt);
                p.vx -= p.vx * fr2;
            }
        }

        // --- gust push (shelter + crouch blunt it) ---
        var gust = state.gust;
        if (gust.state === "active" && !p.dashing) {
            var blunt = (shelter ? 0.2 : 1) * (p.crouching ? 0.3 : 1);
            p.vx += gust.dir * 1500 * gust.strength * blunt * dt;
            p.vx = Util.clamp(p.vx, -TUNING.runSpeed * 1.9, TUNING.runSpeed * 1.9);
        }

        // --- dash trigger (buffered) ---
        if (p.dashBuffer > 0 && !p.dashing) {
            if (tryDash(state, p, input)) p.dashBuffer = 0;
        }

        // --- jump (buffered + coyote) ---
        if (!p.crouching && p.jumpBuffer > 0 && (p.grounded || p.coyote > 0)) {
            tryJump(state, p);
        }
        // variable jump height: release early = short hop
        if (!input.jumpHeld && !p.jumpCutDone && p.vy < TUNING.jumpCutVel) {
            p.vy = TUNING.jumpCutVel;
            p.jumpCutDone = true;
        }

        // --- integrate X then resolve world bounds ---
        p.x += p.vx * dt;
        p.x = Util.clamp(p.x, 10, world.width - p.w - 10);

        // --- integrate Y + support collision ---
        var prevFeet = p.y + p.h;
        var wasGrounded = p.grounded;
        p.vy += TUNING.gravity * dt * (p.dashing ? 0.35 : 1);
        p.vy = Math.min(p.vy, TUNING.maxFall);
        if (p.dashing && p.vy > 60) p.vy = 60;
        p.y += p.vy * dt;

        var feet = p.y + p.h;
        var support = findSupport(world, p, prevFeet);
        p.grounded = false;
        if (p.vy >= 0) {
            var snap = wasGrounded ? 18 : 0;
            if (feet >= support - snap && prevFeet <= support + 26) {
                p.y = support - p.h;
                if (!wasGrounded && p.vy > 240) {
                    emit(state, "land", { x: cx, y: support, speed: p.vy });
                }
                p.vy = 0;
                p.grounded = true;
            }
        }
        if (p.grounded) {
            p.coyote = TUNING.coyoteTime;
            // walking uphill: ground (or platform) rises into us
            var s2 = findSupport(world, p, prevFeet);
            if (p.y + p.h > s2) p.y = s2 - p.h;
        }

        // splash feedback while running through a puddle
        if (p.grounded && puddle && Math.abs(p.vx) > 60) {
            p.splashTimer -= dt;
            if (p.splashTimer <= 0) {
                p.splashTimer = 0.09;
                emit(state, "splash", { x: cx, y: p.y + p.h, dir: p.facing });
            }
        }

        // --- animation state the flame character should play ---
        if (p.dashing) p.anim = "dash";
        else if (!p.grounded) p.anim = p.vy < -40 ? "jump" : "fall";
        else if (p.crouching) p.anim = "crouch";
        else if (Math.abs(p.vx) > 185) p.anim = "run";
        else if (Math.abs(p.vx) > 26) p.anim = "walk";
        else p.anim = "idle";
    }

    function stepWeather(state, dt) {
        var w = state.weather;
        w.timer -= dt;
        if (w.timer <= 0) {
            w.phaseIndex = (w.phaseIndex + 1) % WEATHER_CYCLE.length;
            var ph = WEATHER_CYCLE[w.phaseIndex];
            w.name = ph.name;
            w.intensity = ph.intensity;
            w.timer = ph.duration;
            emit(state, "weather", { name: ph.name, intensity: ph.intensity });
        } else {
            // ease intensity toward the phase target for soft transitions
            var target = WEATHER_CYCLE[w.phaseIndex].intensity;
            w.intensity = Util.damp(w.intensity, target, 0.8, dt);
        }

        var g = state.gust;
        g.timer -= dt;
        if (g.state === "idle" && g.timer <= 0) {
            g.state = "warn";
            g.timer = 1.15;
            g.dir = state.rand() > 0.5 ? 1 : -1;
            emit(state, "gustWarn", { dir: g.dir });
        } else if (g.state === "warn" && g.timer <= 0) {
            g.state = "active";
            g.timer = 1.45;
            g.strength = 1;
            emit(state, "gustStart", { dir: g.dir });
        } else if (g.state === "active") {
            g.strength = Util.clamp(g.timer / 1.45, 0, 1);
            if (g.timer <= 0) {
                g.state = "idle";
                g.strength = 0;
                g.timer = 8 + state.rand() * 7;
                emit(state, "gustEnd", {});
            }
        }
    }

    function stepHeat(state, dt) {
        if (state.over) return;
        var p = state.player;
        var difficulty = 1 + Math.min(0.45, state.time * 0.00075);
        var drain = TUNING.baseDrain * difficulty;
        if (Math.abs(p.vx) > 40 && p.grounded) drain *= 1.12;
        if (p.dashing) drain += 2.4;

        var rain = state.flags.sheltered ? 0 : state.weather.intensity;
        if (rain > 0.05) drain += rain * TUNING.rainDrain * (p.crouching ? 0.5 : 1) * difficulty;
        if (state.flags.inPuddle) drain += TUNING.puddleDrain;

        state.heat -= drain * dt;
        // campfires: warmth depletes while used, rekindles while away
        var nearIdx = -1;
        if (state.flags.nearFire) {
            var pNear = state.player;
            for (var fi = 0; fi < state.fires.length; fi++) {
                var f = state.fires[fi];
                var fdx = (pNear.x + pNear.w / 2) - f.x, fdy = (pNear.y + pNear.h) - f.y;
                if (fdx * fdx + fdy * fdy <= TUNING.campfireRadius * TUNING.campfireRadius) { nearIdx = fi; break; }
            }
        }
        for (var fj = 0; fj < state.fires.length; fj++) {
            var fire = state.fires[fj];
            if (fj === nearIdx) {
                fire.warmth = Util.clamp(fire.warmth - dt / 26, 0, 1);
                state.heat += TUNING.campfireRegen * fire.warmth * dt;
            } else {
                fire.warmth = Util.clamp(fire.warmth + dt / 55, 0, 1);
            }
        }

        state.heat = Util.clamp(state.heat, 0, 100);
        if (state.heat <= 0) {
            state.over = true;
            state.heat = 0;
            emit(state, "extinguished", { time: state.time });
        }
    }

    function stepMoths(state, input, dt) {
        var world = state.world;
        var p = state.player;
        var pcx = p.x + p.w / 2, pcy = p.y + p.h / 2;
        var speedScale = 1 + Math.min(0.35, state.time * 0.0004);

        state.moths.forEach(function (m) {
            if (!m.alive) {
                m.respawnTimer -= dt;
                if (m.respawnTimer <= 0) {
                    m.alive = true;
                    m.x = m.homeX;
                    m.y = world.groundHeightAt(m.homeX) - 150;
                    m.vx = 0; m.vy = 0;
                    emit(state, "mothRespawn", { x: m.x, y: m.y });
                }
                return;
            }
            m.flap += dt * 14;
            var dx = pcx - m.x, dy = pcy - m.y;
            var dist = Math.sqrt(dx * dx + dy * dy) + 0.001;
            var tx, ty, sp;
            if (dist < 285 && !state.over) {
                // chase the flame, with a fluttering sine offset
                tx = dx / dist; ty = dy / dist;
                sp = m.speed * speedScale * 1.25;
                m.vx = Util.damp(m.vx, tx * sp, 2.2, dt);
                m.vy = Util.damp(m.vy, ty * sp + Math.sin(m.flap * 0.7) * 55, 2.2, dt);
            } else {
                // patrol the zone around home
                var want = Math.sin(state.time * 0.55 + m.phase) * 130;
                m.vx = Util.damp(m.vx, want, 1.6, dt);
                m.vy = Util.damp(m.vy,
                    (world.groundHeightAt(m.x) - 150) - m.y + Math.sin(m.flap) * 26, 1.6, dt);
            }
            // gusts shove moths too
            if (state.gust.state === "active") m.vx += state.gust.dir * 160 * dt;

            m.x += m.vx * dt;
            m.y += m.vy * dt;
            m.x = Util.clamp(m.x, m.zone.x - 120, m.zone.x + m.zone.w + 120);
            var floorY = world.groundHeightAt(m.x) - 36;
            if (m.y > floorY) m.y = floorY;
            if (m.y < 70) m.y = 70;

            // collisions vs player
            var overlap = Math.abs(m.x - pcx) < (m.w + p.w) / 2 - 4 &&
                          Math.abs(m.y - pcy) < (m.h + p.h) / 2 - 2;
            if (overlap && !state.over) {
                if (p.dashing) {
                    m.alive = false;
                    m.respawnTimer = 13;
                    state.stats.mothsDoused++;
                    state.heat = Util.clamp(state.heat + TUNING.mothDousedReward, 0, 100);
                    emit(state, "mothDoused", { x: m.x, y: m.y });
                } else if (p.invuln <= 0) {
                    p.invuln = TUNING.invulnTime;
                    var dir = pcx >= m.x ? 1 : -1;
                    p.vx = dir * 430;
                    p.vy = -270;
                    p.grounded = false;
                    state.heat = Util.clamp(state.heat - TUNING.mothHitDamage, 0, 100);
                    emit(state, "playerHit", { x: m.x, y: m.y, dir: dir });
                    if (state.heat <= 0 && !state.over) {
                        state.over = true;
                        emit(state, "extinguished", { time: state.time });
                    }
                }
            }
        });
    }

    function stepPickups(state, dt) {
        var p = state.player;
        var pcx = p.x + p.w / 2, pcy = p.y + p.h / 2;
        state.world.pickups.forEach(function (pk) {
            if (!pk.active) {
                pk.timer -= dt;
                if (pk.timer <= 0) { pk.active = true; pk.timer = 0; }
                return;
            }
            var dx = pk.x - pcx, dy = pk.y - pcy;
            if (dx * dx + dy * dy < 38 * 38 && !state.over) {
                pk.active = false;
                pk.timer = pk.respawn;
                state.heat = Util.clamp(state.heat + pk.value, 0, 100);
                state.stats.fuel++;
                state.stats.pickups++;
                emit(state, "pickup", { kind: pk.kind, x: pk.x, y: pk.y, value: pk.value, label: pk.label });
            }
        });
    }

    /** Advance the simulation by dt (seconds). Sub-steps at 120Hz max for stability. */
    function step(state, input, dt) {
        if (!dt || dt <= 0) return;
        input = input || {};
        var steps = Math.max(1, Math.ceil(dt / (1 / 120)));
        var h = dt / steps;
        for (var i = 0; i < steps; i++) {
            if (state.over) break;
            state.time += h;
            stepPlayer(state, input, h);
            stepWeather(state, h);
            stepHeat(state, h);
            stepMoths(state, input, h);
            stepPickups(state, h);
            // edge-triggered presses fire once, on the first sub-step
            input = Object.assign({}, input, { jumpPressed: false, dashPressed: false });
        }
    }

    function drainEvents(state) {
        var ev = state.events;
        state.events = [];
        return ev;
    }

    var Sim = {
        TUNING: TUNING,
        WEATHER_CYCLE: WEATHER_CYCLE,
        createSim: createSim,
        step: step,
        drainEvents: drainEvents
    };
    if (typeof module !== "undefined" && module.exports) { module.exports = Sim; }
    global.RedSim = Sim;
})(typeof window !== "undefined" ? window : this);
