/* ============================================================================
 * RED engine — particles.js
 * A tiny pooled particle system in world space. Pure update logic (node-
 * testable); drawing uses a 2D context supplied by the renderer.
 *
 * Types: ember (rising spark), smoke (dark puff), sparkle (pickup/glow),
 * splash (puddle/rain), leaf (wind), burst (flame-button style bloom),
 * ash (slow dark flake), rain (ambient streak, recycled by position).
 * The burst/ember looks intentionally echo the painterly flame-button FX.
 * ============================================================================ */
(function (global) {
    "use strict";

    var Util = (typeof module !== "undefined" && module.exports)
        ? require("./util.js") : global.RedUtil;

    var MAX = 700;

    function createParticles(seed) {
        return {
            rand: Util.rng(seed == null ? 7 : seed),
            list: [],
            rainDrops: []
        };
    }

    function spawn(sys, p) {
        if (sys.list.length >= MAX) sys.list.shift();
        sys.list.push(p);
        return p;
    }

    function base(sys, type, x, y) {
        return {
            type: type, x: x, y: y, vx: 0, vy: 0,
            life: 0, maxLife: 1, size: 3,
            rot: sys.rand() * Util.TAU, vr: 0,
            seed: sys.rand() * 100, tone: sys.rand()
        };
    }

    // --- emitters (called by main.js from sim events / ambient timers) ---

    function emberTrail(sys, x, y, vx, vy, strength) {
        var p = base(sys, "ember", x + Util.randRange(sys.rand, -6, 6), y + Util.randRange(sys.rand, -4, 8));
        p.vx = vx * -0.12 + Util.randRange(sys.rand, -22, 22);
        p.vy = vy * -0.08 + Util.randRange(sys.rand, -70, -30);
        p.maxLife = Util.randRange(sys.rand, 0.45, 1.1) * (strength || 1);
        p.size = Util.randRange(sys.rand, 1.6, 3.6);
        p.blue = sys.rand() > 0.72;
        spawn(sys, p);
    }

    function burst(sys, x, y, dir, count) {
        // Flame-button bloom: painted flecks + flakes + micro-sparks in red/blue.
        var n = count || 22;
        for (var i = 0; i < n; i++) {
            var a = sys.rand() * Util.TAU;
            var sp = Util.randRange(sys.rand, 60, 330);
            var p = base(sys, sys.rand() < 0.5 ? "burst" : "ember",
                x + Math.cos(a) * Util.randRange(sys.rand, 0, 18),
                y + Math.sin(a) * Util.randRange(sys.rand, 0, 12));
            p.vx = Math.cos(a) * sp + (dir || 0) * 60;
            p.vy = Math.sin(a) * sp * 0.7 - Util.randRange(sys.rand, 30, 130);
            p.maxLife = Util.randRange(sys.rand, 0.55, 1.35);
            p.size = Util.randRange(sys.rand, 2, 5.5);
            p.vr = Util.randRange(sys.rand, -7, 7);
            p.blue = sys.rand() > 0.62;
            spawn(sys, p);
        }
        for (var j = 0; j < 4; j++) {
            var s = base(sys, "smoke", x + Util.randRange(sys.rand, -8, 8), y - 6);
            s.vx = Util.randRange(sys.rand, -25, 25);
            s.vy = Util.randRange(sys.rand, -55, -25);
            s.maxLife = Util.randRange(sys.rand, 0.8, 1.5);
            s.size = Util.randRange(sys.rand, 7, 13);
            spawn(sys, s);
        }
    }

    function splash(sys, x, y, dir, big) {
        var n = big ? 7 : 3;
        for (var i = 0; i < n; i++) {
            var p = base(sys, "splash", x + Util.randRange(sys.rand, -8, 8), y);
            p.vx = (dir || 1) * Util.randRange(sys.rand, 20, 130) * (sys.rand() > 0.5 ? 1 : -1);
            p.vy = Util.randRange(sys.rand, -190, -70);
            p.maxLife = Util.randRange(sys.rand, 0.3, 0.6);
            p.size = Util.randRange(sys.rand, 1.4, 3);
            spawn(sys, p);
        }
    }

    function pickupSparkle(sys, x, y, kind) {
        var n = kind === "log" ? 20 : 13;
        for (var i = 0; i < n; i++) {
            var p = base(sys, "sparkle", x + Util.randRange(sys.rand, -14, 14), y + Util.randRange(sys.rand, -10, 10));
            p.vx = Util.randRange(sys.rand, -45, 45);
            p.vy = Util.randRange(sys.rand, -95, -25);
            p.maxLife = Util.randRange(sys.rand, 0.5, 1.1);
            p.size = Util.randRange(sys.rand, 1.8, 4);
            p.blue = kind === "oil" ? sys.rand() > 0.45 : sys.rand() > 0.8;
            spawn(sys, p);
        }
    }

    function leaf(sys, x, y, dir) {
        var p = base(sys, "leaf", x, y);
        p.vx = dir * Util.randRange(sys.rand, 180, 420);
        p.vy = Util.randRange(sys.rand, -50, 30);
        p.maxLife = Util.randRange(sys.rand, 0.7, 1.4);
        p.size = Util.randRange(sys.rand, 4, 9);
        p.vr = Util.randRange(sys.rand, -6, 6);
        spawn(sys, p);
    }

    function ashPuff(sys, x, y) {
        var p = base(sys, "smoke", x + Util.randRange(sys.rand, -10, 10), y + Util.randRange(sys.rand, -14, 4));
        p.vx = Util.randRange(sys.rand, -30, 30);
        p.vy = Util.randRange(sys.rand, -60, -20);
        p.maxLife = Util.randRange(sys.rand, 0.7, 1.4);
        p.size = Util.randRange(sys.rand, 6, 13);
        spawn(sys, p);
    }

    function puffLanding(sys, x, y, strength) {
        var n = Math.round(Util.clamp(strength / 55, 3, 10));
        for (var i = 0; i < n; i++) {
            var p = base(sys, "smoke", x + Util.randRange(sys.rand, -14, 14), y - 2);
            p.vx = Util.randRange(sys.rand, -60, 60);
            p.vy = Util.randRange(sys.rand, -34, -8);
            p.maxLife = Util.randRange(sys.rand, 0.4, 0.9);
            p.size = Util.randRange(sys.rand, 4, 9);
            spawn(sys, p);
        }
    }

    // --- rain: a recycled screen-space-ish set kept in world coords ---
    function seedRain(sys, world, count) {
        sys.rainDrops = [];
        for (var i = 0; i < count; i++) {
            sys.rainDrops.push({
                x: sys.rand() * world.width,
                y: sys.rand() * world.height,
                speed: Util.randRange(sys.rand, 620, 980),
                len: Util.randRange(sys.rand, 10, 22),
                depth: sys.rand()
            });
        }
    }

    function update(sys, dt, weather, cam) {
        var windX = weather && weather.gustStrength ? weather.gustDir * 300 * weather.gustStrength : 0;
        var i, p;
        for (i = sys.list.length - 1; i >= 0; i--) {
            p = sys.list[i];
            p.life += dt;
            if (p.life >= p.maxLife) { sys.list.splice(i, 1); continue; }
            p.rot += p.vr * dt;
            switch (p.type) {
                case "ember":
                case "burst":
                case "sparkle":
                    p.vy -= 130 * dt;                    // buoyant rise
                    p.vx *= (1 - 1.8 * dt); p.vy *= (1 - 0.7 * dt);
                    break;
                case "smoke":
                    p.vy -= 34 * dt;
                    p.vx *= (1 - 1.5 * dt);
                    p.size += 7 * dt;
                    break;
                case "splash":
                    p.vy += 760 * dt;
                    break;
                case "leaf":
                    p.vy += Math.sin(p.life * 9 + p.seed) * 160 * dt;
                    break;
            }
            p.x += p.vx * dt + windX * dt * (p.type === "smoke" || p.type === "leaf" ? 0.5 : 0.08);
            p.y += p.vy * dt;
        }
        // rain recycle around the camera window
        if (cam) {
            var drops = sys.rainDrops;
            for (i = 0; i < drops.length; i++) {
                var d = drops[i];
                d.y += d.speed * dt;
                d.x += (windX * 0.35 + (1 - d.depth) * 28) * dt;
                if (d.y > cam.y + cam.h + 30) {
                    d.y = cam.y - 30;
                    d.x = cam.x + sys.rand() * (cam.w + 200) - 100;
                }
                if (d.x > cam.x + cam.w + 60) d.x -= cam.w + 120;
                if (d.x < cam.x - 60) d.x += cam.w + 120;
            }
        }
    }

    // --- drawing (world-space ctx, already translated by camera) ---
    function draw(ctx, sys, weather) {
        var rainI = weather ? weather.intensity : 0;
        var i, p, t, a;
        // rain behind world actors
        if (rainI > 0.03 && sys.rainDrops.length) {
            ctx.save();
            ctx.lineWidth = 1;
            var slant = (weather.gustDir || 1) * (weather.gustStrength || 0) * 7;
            for (i = 0; i < sys.rainDrops.length; i++) {
                var d = sys.rainDrops[i];
                // only draw a fraction proportional to intensity, two depth layers
                if ((d.depth > 0.35 && rainI < 0.4) || (d.depth > rainI && d.depth > 0.55)) continue;
                ctx.globalAlpha = 0.10 + d.depth * 0.20;
                ctx.strokeStyle = d.depth > 0.6 ? "#bcd6f2" : "#8fa8c4";
                ctx.beginPath();
                ctx.moveTo(d.x, d.y);
                ctx.lineTo(d.x - slant - d.depth * 3, d.y + d.len);
                ctx.stroke();
            }
            ctx.restore();
        }

        for (i = 0; i < sys.list.length; i++) {
            p = sys.list[i];
            t = p.life / p.maxLife;
            a = 1 - t;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            if (p.type === "ember" || p.type === "burst" || p.type === "sparkle") {
                var s = p.size * (p.type === "burst" ? (1 - t * 0.6) : 1);
                ctx.globalAlpha = a;
                ctx.fillStyle = p.blue ? "#6fc3ff" : (t < 0.35 ? "#ffc36b" : "#ff5a2e");
                // tapered fleck, echoing the brush-fleck direction of the flame shaders
                ctx.beginPath();
                ctx.moveTo(-s * 1.6, 0);
                ctx.quadraticCurveTo(0, -s * 0.55, s * 1.6, 0);
                ctx.quadraticCurveTo(0, s * 0.55, -s * 1.6, 0);
                ctx.fill();
            } else if (p.type === "smoke") {
                ctx.globalAlpha = a * 0.32;
                ctx.fillStyle = "#241d26";
                ctx.beginPath();
                ctx.ellipse(0, 0, p.size, p.size * 0.72, 0, 0, Util.TAU);
                ctx.fill();
            } else if (p.type === "splash") {
                ctx.globalAlpha = a * 0.85;
                ctx.fillStyle = "#cfe4f7";
                ctx.beginPath();
                ctx.arc(0, 0, p.size * (1 - t * 0.4), 0, Util.TAU);
                ctx.fill();
            } else if (p.type === "leaf") {
                ctx.globalAlpha = a * 0.9;
                ctx.fillStyle = p.tone > 0.5 ? "#7a4a22" : "#4c3a20";
                ctx.beginPath();
                ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Util.TAU);
                ctx.fill();
            }
            ctx.restore();
        }
        ctx.globalAlpha = 1;
    }

    var Particles = {
        createParticles: createParticles,
        emberTrail: emberTrail,
        burst: burst,
        splash: splash,
        pickupSparkle: pickupSparkle,
        leaf: leaf,
        ashPuff: ashPuff,
        puffLanding: puffLanding,
        seedRain: seedRain,
        update: update,
        draw: draw,
        MAX: MAX
    };
    if (typeof module !== "undefined" && module.exports) { module.exports = Particles; }
    global.RedParticles = Particles;
})(typeof window !== "undefined" ? window : this);
