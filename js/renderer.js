/* ============================================================================
 * RED engine — renderer.js
 * The custom painted renderer. Everything except the flame character (which
 * is the vendored WebGL shader, composited by main.js as a DOM layer above
 * this canvas) is painted here with Canvas 2D:
 *
 *   - prerendered screen-space sky (dusk gradient, brush streaks, moon)
 *   - two parallax ridge tiles (periodic silhouettes, seamless wrap)
 *   - a prerendered full-world ground texture (thousands of brush dabs)
 *   - dynamic actors: shelters, campfires, platforms, pickups, moths, rain
 *   - player light pool, fog bands, vignette, low-heat cold wash
 *
 * Style brief: painted, near-realistic, muted charcoal/indigo/umber world so
 * the red+blue flame reads as the single bright living thing in it.
 * ============================================================================ */
(function (global) {
    "use strict";

    var Util = global.RedUtil;

    function makeCanvas(w, h) {
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w));
        c.height = Math.max(1, Math.round(h));
        return c;
    }

    function createRenderer(canvas) {
        var ctx = canvas.getContext("2d");
        var R = {
            canvas: canvas,
            ctx: ctx,
            w: 0, h: 0,          // css-pixel viewport size
            dpr: 1,
            zoom: 1,
            sky: null,
            vignette: null,
            farTile: null,
            midTile: null,
            groundTex: null,
            groundOriginY: 450,
            groundTexH: 320,
            world: null
        };

        // ---------------- prerendered layers ----------------

        function buildSky() {
            var w = R.w, h = R.h;
            var scale = Math.min(R.dpr, 1.5);
            var c = makeCanvas(w * scale, h * scale);
            var g = c.getContext("2d");
            g.scale(scale, scale);
            var grad = g.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, "#0b1020");
            grad.addColorStop(0.38, "#16203a");
            grad.addColorStop(0.62, "#2b2b44");
            grad.addColorStop(0.8, "#4a3040");
            grad.addColorStop(0.94, "#6e3a34");
            grad.addColorStop(1, "#59302c");
            g.fillStyle = grad;
            g.fillRect(0, 0, w, h);

            // horizontal painted cloud streaks, denser toward the horizon
            var rand = Util.rng(4242);
            for (var i = 0; i < 220; i++) {
                var y = Math.pow(rand(), 1.4) * h * 0.85;
                var len = Util.randRange(rand, 90, 560);
                var x = rand() * w - len * 0.3;
                var warm = y > h * 0.55;
                g.strokeStyle = warm
                    ? "rgba(255,150,110," + Util.randRange(rand, 0.02, 0.07) + ")"
                    : "rgba(140,170,220," + Util.randRange(rand, 0.02, 0.06) + ")";
                g.lineWidth = Util.randRange(rand, 2, 9);
                g.lineCap = "round";
                g.beginPath();
                g.moveTo(x, y);
                g.lineTo(x + len, y + Util.randRange(rand, -4, 4));
                g.stroke();
            }
            // pale moon, upper right, with halo
            var mx = w * 0.78, my = h * 0.17, mr = Math.min(44, w * 0.035);
            var halo = g.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 4.2);
            halo.addColorStop(0, "rgba(214,226,245,0.34)");
            halo.addColorStop(1, "rgba(214,226,245,0)");
            g.fillStyle = halo;
            g.beginPath(); g.arc(mx, my, mr * 4.2, 0, Util.TAU); g.fill();
            g.fillStyle = "#d9e2f0";
            g.beginPath(); g.arc(mx, my, mr, 0, Util.TAU); g.fill();
            g.fillStyle = "rgba(150,165,190,0.55)";
            g.beginPath(); g.arc(mx - mr * 0.3, my - mr * 0.15, mr * 0.18, 0, Util.TAU); g.fill();
            g.beginPath(); g.arc(mx + mr * 0.28, my + mr * 0.32, mr * 0.13, 0, Util.TAU); g.fill();
            // a few cold stars in the upper sky
            for (var s = 0; s < 90; s++) {
                var sx = rand() * w, sy = rand() * h * 0.4;
                g.globalAlpha = Util.randRange(rand, 0.15, 0.7) * (1 - sy / (h * 0.45));
                g.fillStyle = "#cfe0f7";
                g.fillRect(sx, sy, 1.6, 1.6);
            }
            g.globalAlpha = 1;
            R.sky = c;
        }

        function ridgePath(g, W, H, base, a1, a2, a3, seedPhase) {
            g.beginPath();
            g.moveTo(0, H);
            for (var x = 0; x <= W; x += 8) {
                var y = base
                    + Math.sin(x / W * Util.TAU * 3 + seedPhase) * a1
                    + Math.sin(x / W * Util.TAU * 7 + seedPhase * 1.7) * a2
                    + Math.sin(x / W * Util.TAU * 13 + seedPhase * 0.6) * a3;
                g.lineTo(x, y);
            }
            g.lineTo(W, H);
            g.closePath();
        }

        function pine(g, x, y, s, tone) {
            g.fillStyle = tone;
            for (var tier = 0; tier < 3; tier++) {
                var ty = y - tier * s * 0.55;
                var tw = s * (1.5 - tier * 0.32);
                g.beginPath();
                g.moveTo(x - tw / 2, ty);
                g.lineTo(x + tw / 2, ty);
                g.lineTo(x, ty - s * 0.85);
                g.closePath();
                g.fill();
            }
            g.fillRect(x - s * 0.05, y - s * 1.9, s * 0.1, s * 0.5);
        }

        function buildTile(w, h, base, amps, color, mistColor, treeScale, seed) {
            var c = makeCanvas(w, h);
            var g = c.getContext("2d");
            var rand = Util.rng(seed);
            ridgePath(g, w, h, base, amps[0], amps[1], amps[2], seed * 0.37);
            var grad = g.createLinearGradient(0, base - 60, 0, h);
            grad.addColorStop(0, color);
            grad.addColorStop(1, mistColor);
            g.fillStyle = grad;
            g.fill();
            // pines along the ridge (drawn wrapped for seamless tiling)
            for (var i = 0; i < 46; i++) {
                var x = rand() * w;
                var y = base
                    + Math.sin(x / w * Util.TAU * 3 + seed * 0.37) * amps[0]
                    + Math.sin(x / w * Util.TAU * 7 + seed * 0.629) * amps[1]
                    + 14;
                var s = treeScale * Util.randRange(rand, 0.7, 1.5);
                pine(g, x, y, s, color);
                if (x < 90) pine(g, x + w, y, s, color);
                if (x > w - 90) pine(g, x - w, y, s, color);
            }
            return c;
        }

        function buildVignette() {
            var scale = Math.min(R.dpr, 1.25);
            var c = makeCanvas(R.w * scale, R.h * scale);
            var g = c.getContext("2d");
            g.scale(scale, scale);
            var rad = Math.max(R.w, R.h) * 0.72;
            var grad = g.createRadialGradient(R.w / 2, R.h * 0.46, rad * 0.42, R.w / 2, R.h * 0.5, rad);
            grad.addColorStop(0, "rgba(3,5,10,0)");
            grad.addColorStop(0.62, "rgba(3,5,10,0.28)");
            grad.addColorStop(1, "rgba(2,3,7,0.62)");
            g.fillStyle = grad;
            g.fillRect(0, 0, R.w, R.h);
            R.vignette = c;
        }

        function buildGroundTexture(world) {
            R.world = world;
            var W = world.width, H = R.groundTexH, oy = R.groundOriginY;
            var c = makeCanvas(W, H);
            var g = c.getContext("2d");
            var rand = Util.rng(90210);

            // body of the earth
            g.beginPath();
            g.moveTo(0, H);
            for (var x = 0; x <= W; x += 14) g.lineTo(x, world.groundHeightAt(x) - oy);
            g.lineTo(W, H);
            g.closePath();
            var grad = g.createLinearGradient(0, 0, 0, H);
            grad.addColorStop(0, "#4a3524");
            grad.addColorStop(0.28, "#38271a");
            grad.addColorStop(1, "#150e0a");
            g.fillStyle = grad;
            g.fill();

            // thousands of short painterly dabs clipped to the ground body
            g.save();
            g.clip();
            var palette = ["#5d4430", "#6d5138", "#2e2015", "#75603f", "#3d4a2c", "#54402a", "#241812", "#86704a"];
            g.lineCap = "round";
            for (var i = 0; i < 3200; i++) {
                var sx = rand() * W;
                var topY = world.groundHeightAt(sx) - oy;
                var sy = topY + Math.pow(rand(), 1.6) * (H - topY);
                var len = Util.randRange(rand, 6, 26);
                var ang = Util.randRange(rand, -0.5, 0.5) + (rand() > 0.82 ? 0.9 : 0);
                g.strokeStyle = Util.pick(rand, palette);
                g.globalAlpha = Util.randRange(rand, 0.1, 0.34);
                g.lineWidth = Util.randRange(rand, 1.6, 4.6);
                g.beginPath();
                g.moveTo(sx, sy);
                g.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len * 0.5);
                g.stroke();
            }
            // mossy patches
            for (var m = 0; m < 150; m++) {
                var mx2 = rand() * W;
                var my2 = world.groundHeightAt(mx2) - oy + Util.randRange(rand, 2, 26);
                g.globalAlpha = Util.randRange(rand, 0.08, 0.2);
                g.fillStyle = "#46543a";
                g.beginPath();
                g.ellipse(mx2, my2, Util.randRange(rand, 10, 42), Util.randRange(rand, 3, 8), 0, 0, Util.TAU);
                g.fill();
            }
            g.restore();
            g.globalAlpha = 1;

            // lit top edge — a worn, ember-kissed rim of earth
            g.strokeStyle = "rgba(166,124,82,0.85)";
            g.lineWidth = 3;
            g.beginPath();
            for (var x2 = 0; x2 <= W; x2 += 14) {
                var y2 = world.groundHeightAt(x2) - oy + 1;
                if (x2 === 0) g.moveTo(x2, y2); else g.lineTo(x2, y2);
            }
            g.stroke();
            g.strokeStyle = "rgba(90,104,66,0.5)";
            g.lineWidth = 1.4;
            g.beginPath();
            for (var x3 = 0; x3 <= W; x3 += 14) {
                var y3 = world.groundHeightAt(x3) - oy + 4;
                if (x3 === 0) g.moveTo(x3, y3); else g.lineTo(x3, y3);
            }
            g.stroke();
            R.groundTex = c;
        }

        // ---------------- dynamic world pieces ----------------

        function drawTrunk(g, t, camX) {
            // dark foreground trunk with two stub branches (painted blocks)
            var sway = Math.sin(t.x * 0.01) * 0.02;
            g.save();
            g.translate(t.x, t.y);
            g.rotate(t.lean + sway);
            var w = t.w, hgt = 460;
            var grad = g.createLinearGradient(-w / 2, 0, w / 2, 0);
            grad.addColorStop(0, "#1c1410");
            grad.addColorStop(0.45, "#34251b");
            grad.addColorStop(1, "#17100c");
            g.fillStyle = grad;
            g.beginPath();
            g.moveTo(-w / 2, 0);
            g.quadraticCurveTo(-w * 0.28, -hgt * 0.55, -w * 0.16, -hgt);
            g.lineTo(w * 0.18, -hgt);
            g.quadraticCurveTo(w * 0.3, -hgt * 0.5, w / 2, 0);
            g.closePath();
            g.fill();
            // bark strokes
            g.lineCap = "round";
            for (var i = 0; i < 9; i++) {
                var bx = -w * 0.3 + (t.tone * 7 + i * 5.1) % (w * 0.6);
                g.strokeStyle = i % 2 ? "rgba(120,92,64,0.35)" : "rgba(0,0,0,0.4)";
                g.lineWidth = 2.4;
                g.beginPath();
                g.moveTo(bx, -6);
                g.quadraticCurveTo(bx + 3, -hgt * 0.4, bx - 2, -hgt * 0.82);
                g.stroke();
            }
            // stub branches
            g.strokeStyle = "#241811";
            g.lineWidth = 9;
            g.beginPath(); g.moveTo(0, -hgt * 0.62); g.lineTo(w * 1.5, -hgt * 0.8); g.stroke();
            g.lineWidth = 6;
            g.beginPath(); g.moveTo(0, -hgt * 0.78); g.lineTo(-w * 1.3, -hgt * 0.95); g.stroke();
            g.restore();
        }

        function drawPlatform(g, plat, time) {
            var x = plat.x, y = plat.y, w = plat.w, h = plat.h;
            g.save();
            if (plat.type === "log") {
                var grad = g.createLinearGradient(0, y, 0, y + h + 8);
                grad.addColorStop(0, "#6b4c30");
                grad.addColorStop(0.5, "#4c3520");
                grad.addColorStop(1, "#2a1c10");
                g.fillStyle = grad;
                g.beginPath();
                g.roundRect ? g.roundRect(x, y, w, h + 7, 9) : g.rect(x, y, w, h + 7);
                g.fill();
                // bark strokes
                g.lineCap = "round";
                for (var i = 0; i < w / 16; i++) {
                    var bx = x + 8 + (i * 23.7) % (w - 16);
                    g.strokeStyle = i % 2 ? "rgba(30,18,8,0.5)" : "rgba(160,120,80,0.4)";
                    g.lineWidth = 2;
                    g.beginPath();
                    g.moveTo(bx, y + 4);
                    g.lineTo(bx + 14, y + h - 1);
                    g.stroke();
                }
                // cut ends with rings
                [x + 2, x + w - 16].forEach(function (ex) {
                    g.fillStyle = "#9a7850";
                    g.beginPath(); g.ellipse(ex + 7, y + (h + 7) / 2, 7, (h + 7) / 2 - 1, 0, 0, Util.TAU); g.fill();
                    g.strokeStyle = "rgba(90,58,30,0.8)";
                    g.lineWidth = 1.4;
                    g.beginPath(); g.ellipse(ex + 7, y + (h + 7) / 2, 3.4, (h + 7) / 4, 0, 0, Util.TAU); g.stroke();
                });
            } else if (plat.type === "stone") {
                g.fillStyle = "#4b4a4c";
                g.beginPath();
                g.moveTo(x, y + h + 6);
                g.lineTo(x + 6, y + 2);
                g.lineTo(x + w * 0.3, y - 4);
                g.lineTo(x + w * 0.7, y - 2);
                g.lineTo(x + w - 5, y + 3);
                g.lineTo(x + w, y + h + 6);
                g.closePath();
                g.fill();
                g.strokeStyle = "rgba(190,190,195,0.35)";
                g.lineWidth = 2;
                g.beginPath(); g.moveTo(x + 8, y + 2); g.lineTo(x + w - 10, y + 1); g.stroke();
                g.strokeStyle = "rgba(20,20,22,0.6)";
                g.lineWidth = 1.4;
                g.beginPath();
                g.moveTo(x + w * 0.4, y + 2); g.lineTo(x + w * 0.46, y + h - 2);
                g.moveTo(x + w * 0.68, y + 1); g.lineTo(x + w * 0.62, y + h - 3);
                g.stroke();
                // moss lip
                g.fillStyle = "rgba(86,104,66,0.75)";
                g.beginPath();
                g.ellipse(x + w * 0.24, y + 1, w * 0.16, 4.5, 0, 0, Util.TAU);
                g.fill();
            } else { // branch bridge
                g.strokeStyle = "#3b2917";
                g.lineWidth = 11;
                g.lineCap = "round";
                g.beginPath();
                g.moveTo(x, y + 10);
                g.quadraticCurveTo(x + w / 2, y - 5, x + w, y + 10);
                g.stroke();
                g.strokeStyle = "rgba(146,110,72,0.55)";
                g.lineWidth = 3;
                g.beginPath();
                g.moveTo(x + 4, y + 7);
                g.quadraticCurveTo(x + w / 2, y - 7, x + w - 4, y + 7);
                g.stroke();
                // leaf blobs
                var rand = Util.rng(Math.round(x));
                for (var li = 0; li < 7; li++) {
                    var lx = x + 16 + rand() * (w - 32);
                    var ly = y - 6 + Math.sin(lx * 0.05 + time * 1.4) * 2;
                    g.fillStyle = li % 2 ? "rgba(70,88,52,0.9)" : "rgba(94,108,64,0.9)";
                    g.beginPath();
                    g.ellipse(lx, ly, 13, 6.5, rand() * 1.2 - 0.6, 0, Util.TAU);
                    g.fill();
                }
            }
            g.restore();
        }

        function drawShelter(g, s, world, time, weatherIntensity) {
            var gyL = world.groundHeightAt(s.x + 14);
            var gyR = world.groundHeightAt(s.x + s.w - 14);
            var topL = s.roofY - 26, topR = s.roofY + 16;
            // poles
            g.strokeStyle = "#332416";
            g.lineWidth = 8;
            g.lineCap = "round";
            g.beginPath();
            g.moveTo(s.x + 16, gyL + 4); g.lineTo(s.x + 16, topL + 6);
            g.moveTo(s.x + s.w - 16, gyR + 4); g.lineTo(s.x + s.w - 16, topR + 8);
            g.stroke();
            g.strokeStyle = "rgba(150,114,78,0.5)";
            g.lineWidth = 2.4;
            g.beginPath();
            g.moveTo(s.x + 13, gyL - 30); g.lineTo(s.x + 13, topL + 14);
            g.moveTo(s.x + s.w - 19, gyR - 30); g.lineTo(s.x + s.w - 19, topR + 16);
            g.stroke();
            // slanted canvas/leaf canopy (painted slab with patches)
            var grad = g.createLinearGradient(s.x, topL - 10, s.x, topR + 30);
            grad.addColorStop(0, "#5d6b52");
            grad.addColorStop(0.55, "#4a5842");
            grad.addColorStop(1, "#37422f");
            g.save();
            g.translate(s.x + s.w / 2, (topL + topR) / 2);
            g.rotate(Math.atan2(topR - topL, s.w));
            var cw = s.w + 46, ch = 17;
            g.fillStyle = grad;
            g.beginPath();
            g.roundRect ? g.roundRect(-cw / 2, -ch / 2, cw, ch, 8) : g.rect(-cw / 2, -ch / 2, cw, ch);
            g.fill();
            // patch + seams
            g.fillStyle = "rgba(122,110,78,0.55)";
            g.fillRect(-cw * 0.18, -ch / 2, cw * 0.16, ch);
            g.fillStyle = "rgba(30,38,26,0.5)";
            g.fillRect(cw * 0.22, -ch / 2, cw * 0.05, ch);
            g.strokeStyle = "rgba(20,26,18,0.45)";
            g.lineWidth = 1.6;
            for (var i = -2; i <= 2; i++) {
                g.beginPath();
                g.moveTo(i * cw * 0.2, -ch / 2 + 1);
                g.lineTo(i * cw * 0.2, ch / 2 - 1);
                g.stroke();
            }
            // wet sheen along the low edge
            g.fillStyle = "rgba(190,215,240,0.18)";
            g.fillRect(-cw / 2 + 4, ch / 2 - 3.4, cw - 8, 2.2);
            g.restore();
            // drips falling from the low edge while it rains
            if (weatherIntensity > 0.2) {
                var n = 5;
                for (var d = 0; d < n; d++) {
                    var fx = s.x + 30 + ((d * 137.5 + Math.floor(time * 1.7 + d) * 61) % (s.w - 50));
                    var fall = ((time * (120 + d * 37)) + d * 173) % 150;
                    var baseY = topL + (topR - topL) * ((fx - s.x) / s.w) + 12;
                    g.strokeStyle = "rgba(180,208,235,0.5)";
                    g.lineWidth = 1.6;
                    g.beginPath();
                    g.moveTo(fx, baseY + fall * 0.55);
                    g.lineTo(fx, baseY + fall * 0.55 + 9);
                    g.stroke();
                }
            }
        }

        function drawCampfire(g, fire, time, warmth) {
            var x = fire.x, y = fire.y;
            var wk = (warmth == null ? 1 : warmth); // dimmed fire = small flames
            // warm glow
            var flick = (0.85 + Math.sin(time * 11 + x) * 0.08 + Math.sin(time * 23 + x * 2) * 0.07) * (0.35 + wk * 0.65);
            var glow = g.createRadialGradient(x, y - 22, 8, x, y - 22, 150 * flick);
            glow.addColorStop(0, "rgba(255,160,70,0.34)");
            glow.addColorStop(0.5, "rgba(255,96,40,0.13)");
            glow.addColorStop(1, "rgba(255,80,30,0)");
            g.save();
            g.globalCompositeOperation = "lighter";
            g.fillStyle = glow;
            g.beginPath(); g.arc(x, y - 22, 150 * flick, 0, Util.TAU); g.fill();
            g.restore();
            // stone ring
            for (var i = 0; i < 8; i++) {
                var a = (i / 8) * Util.TAU + 0.2;
                var sx2 = x + Math.cos(a) * 30, sy2 = y - 3 + Math.sin(a) * 6;
                g.fillStyle = i % 2 ? "#55534f" : "#3e3c3a";
                g.beginPath();
                g.ellipse(sx2, sy2, 8.5, 6, a, 0, Util.TAU);
                g.fill();
            }
            // logs
            g.strokeStyle = "#2e1d10";
            g.lineWidth = 8;
            g.lineCap = "round";
            g.beginPath();
            g.moveTo(x - 24, y - 3); g.lineTo(x + 20, y - 12);
            g.moveTo(x + 24, y - 3); g.lineTo(x - 18, y - 11);
            g.moveTo(x - 4, y - 2); g.lineTo(x + 2, y - 20);
            g.stroke();
            // painted flame tongues (the campfire is set dressing only —
            // the hero flame character is the WebGL shader's job)
            var tongues = [
                { dx: 0, h: 56, w: 17, c0: "#ff9a3c", c1: "#e83a1e", ph: 0 },
                { dx: -11, h: 40, w: 12, c0: "#ffb35c", c1: "#f06024", ph: 2.1 },
                { dx: 11, h: 44, w: 12, c0: "#ffb35c", c1: "#e84c1e", ph: 4.2 }
            ];
            tongues.forEach(function (tg) {
                var sway = Math.sin(time * 9 + tg.ph + x) * 6;
                var hh = tg.h * (0.25 + wk * 0.75) * (0.9 + Math.sin(time * 13 + tg.ph) * 0.12);
                var grad2 = g.createLinearGradient(x, y, x, y - hh);
                grad2.addColorStop(0, "#4e7fe8");
                grad2.addColorStop(0.3, tg.c1);
                grad2.addColorStop(1, tg.c0);
                g.fillStyle = grad2;
                g.beginPath();
                g.moveTo(x + tg.dx - tg.w, y - 6);
                g.quadraticCurveTo(x + tg.dx - tg.w * 0.4, y - hh * 0.6, x + tg.dx + sway, y - hh);
                g.quadraticCurveTo(x + tg.dx + tg.w * 0.55, y - hh * 0.55, x + tg.dx + tg.w, y - 6);
                g.closePath();
                g.fill();
            });
            // ground light pool
            var pool = g.createRadialGradient(x, y + 2, 4, x, y + 2, 92);
            pool.addColorStop(0, "rgba(255,150,66,0.28)");
            pool.addColorStop(1, "rgba(255,150,66,0)");
            g.fillStyle = pool;
            g.beginPath();
            g.ellipse(x, y + 3, 92, 20, 0, 0, Util.TAU);
            g.fill();
        }

        function drawPickup(g, pk, time) {
            if (!pk.active) return;
            var bob = Math.sin(time * 2.2 + pk.phase) * 4;
            var y = pk.y + bob;
            var pulse = 0.75 + Math.sin(time * 3.1 + pk.phase) * 0.25;
            // shadow
            g.fillStyle = "rgba(0,0,0,0.35)";
            g.beginPath();
            g.ellipse(pk.x, pk.baseY + 20, 15, 4.5, 0, 0, Util.TAU);
            g.fill();
            // glow
            var glowR = (pk.kind === "log" ? 44 : 34) * pulse;
            var glow = g.createRadialGradient(pk.x, y, 2, pk.x, y, glowR);
            glow.addColorStop(0, pk.kind === "oil" ? "rgba(110,190,255,0.30)" : "rgba(255,150,60,0.32)");
            glow.addColorStop(1, "rgba(255,150,60,0)");
            g.fillStyle = glow;
            g.beginPath(); g.arc(pk.x, y, glowR, 0, Util.TAU); g.fill();

            g.save();
            g.translate(pk.x, y);
            if (pk.kind === "ember") {
                g.rotate(Math.sin(time * 1.7 + pk.phase) * 0.18);
                var grad = g.createLinearGradient(-9, -12, 9, 10);
                grad.addColorStop(0, "#ffd08a");
                grad.addColorStop(0.5, "#ff7a34");
                grad.addColorStop(1, "#d63a1c");
                g.fillStyle = grad;
                g.beginPath();
                g.moveTo(0, -13); g.lineTo(9, -2); g.lineTo(5, 11); g.lineTo(-6, 10); g.lineTo(-9, -3);
                g.closePath(); g.fill();
                g.fillStyle = "rgba(255,240,210,0.9)";
                g.beginPath();
                g.moveTo(0, -8); g.lineTo(4, 0); g.lineTo(-3, 2);
                g.closePath(); g.fill();
            } else if (pk.kind === "oil") {
                g.fillStyle = "rgba(150,200,240,0.35)";
                g.beginPath();
                g.roundRect ? g.roundRect(-8, -11, 16, 22, 6) : g.rect(-8, -11, 16, 22);
                g.fill();
                g.fillStyle = "rgba(255,170,70,0.85)";
                g.beginPath();
                g.roundRect ? g.roundRect(-6, -2, 12, 11, 4) : g.rect(-6, -2, 12, 11);
                g.fill();
                g.fillStyle = "#8a6a44";
                g.fillRect(-4, -15, 8, 6);
                g.fillStyle = "rgba(255,255,255,0.65)";
                g.fillRect(-5, -8, 3, 12);
            } else { // log
                var lgrad = g.createLinearGradient(0, -8, 0, 9);
                lgrad.addColorStop(0, "#7a5636");
                lgrad.addColorStop(1, "#3c2814");
                g.fillStyle = lgrad;
                g.beginPath();
                g.roundRect ? g.roundRect(-17, -8, 34, 16, 8) : g.rect(-17, -8, 34, 16);
                g.fill();
                g.fillStyle = "#a37f56";
                g.beginPath(); g.ellipse(-16, 0, 5, 7.6, 0, 0, Util.TAU); g.fill();
                g.beginPath(); g.ellipse(16, 0, 5, 7.6, 0, 0, Util.TAU); g.fill();
                g.strokeStyle = "rgba(60,36,16,0.8)";
                g.lineWidth = 1.3;
                g.beginPath(); g.ellipse(-16, 0, 2.2, 4, 0, 0, Util.TAU); g.stroke();
                g.beginPath(); g.ellipse(16, 0, 2.2, 4, 0, 0, Util.TAU); g.stroke();
            }
            g.restore();
        }

        function drawMoth(g, m, time, world) {
            if (!m.alive) return;
            // ground shadow
            var gy = world.groundHeightAt(m.x);
            g.fillStyle = "rgba(0,0,0,0.30)";
            g.beginPath();
            g.ellipse(m.x, gy + 3, 20, 5, 0, 0, Util.TAU);
            g.fill();
            g.save();
            g.translate(m.x, m.y);
            var dir = m.vx >= 0 ? 1 : -1;
            g.scale(dir, 1);
            var flap = Math.sin(m.flap) * 0.85;
            // wings (far, then near)
            [[-1, 0.5], [1, 1]].forEach(function (pair) {
                var side = pair[0], k = pair[1];
                g.save();
                g.rotate(side * flap * k - side * 0.25);
                var wg = g.createLinearGradient(0, 0, side * 30, -16);
                wg.addColorStop(0, "rgba(196,188,214,0.75)");
                wg.addColorStop(1, "rgba(120,112,150,0.28)");
                g.fillStyle = wg;
                g.beginPath();
                g.ellipse(side * 17, -6, 19, 9.5, side * -0.5, 0, Util.TAU);
                g.fill();
                g.fillStyle = "rgba(70,62,96,0.5)";
                g.beginPath(); g.arc(side * 20, -8, 3.2, 0, Util.TAU); g.fill();
                g.restore();
            });
            // body
            var bg = g.createLinearGradient(-8, 0, 10, 0);
            bg.addColorStop(0, "#2c2438");
            bg.addColorStop(0.6, "#463c58");
            bg.addColorStop(1, "#241c30");
            g.fillStyle = bg;
            g.beginPath();
            g.ellipse(0, 0, 15, 8, 0.12, 0, Util.TAU);
            g.fill();
            // fuzzy head + pale eyes (drawn toward the light: the flame)
            g.fillStyle = "#57506e";
            g.beginPath(); g.arc(12, -2, 6.5, 0, Util.TAU); g.fill();
            g.fillStyle = "#ffd9a0";
            g.beginPath(); g.arc(14.5, -4, 1.7, 0, Util.TAU); g.fill();
            g.beginPath(); g.arc(15.5, 0.5, 1.4, 0, Util.TAU); g.fill();
            // antennae
            g.strokeStyle = "rgba(190,180,210,0.7)";
            g.lineWidth = 1.3;
            g.beginPath();
            g.moveTo(14, -6); g.quadraticCurveTo(20, -11, 24, -10 + Math.sin(time * 7 + m.phase) * 2);
            g.moveTo(13, -3); g.quadraticCurveTo(21, -4, 25, -1 + Math.cos(time * 6 + m.phase) * 2);
            g.stroke();
            void time;
            g.restore();
        }

        function drawDecorNear(g, world, cam, vw) {
            var x0 = cam.x - 60, x1 = cam.x + vw + 60;
            var i, d;
            // roots
            g.strokeStyle = "#2c1e12";
            g.lineCap = "round";
            for (i = 0; i < world.decor.roots.length; i++) {
                d = world.decor.roots[i];
                if (d.x < x0 || d.x > x1) continue;
                g.lineWidth = 5 * d.s;
                g.beginPath();
                g.moveTo(d.x, d.y - 2);
                g.quadraticCurveTo(d.x + d.dir * 26 * d.s, d.y + 4, d.x + d.dir * 44 * d.s, d.y + 10);
                g.stroke();
            }
            // rocks
            for (i = 0; i < world.decor.rocks.length; i++) {
                d = world.decor.rocks[i];
                if (d.x < x0 || d.x > x1) continue;
                var s = d.s;
                g.fillStyle = "#4a4642";
                g.beginPath();
                g.moveTo(d.x - 16 * s, d.y + 2);
                g.lineTo(d.x - 8 * s, d.y - 11 * s);
                g.lineTo(d.x + 7 * s, d.y - 13 * s);
                g.lineTo(d.x + 16 * s, d.y + 2);
                g.closePath(); g.fill();
                g.fillStyle = "rgba(200,198,190,0.22)";
                g.beginPath();
                g.moveTo(d.x - 8 * s, d.y - 11 * s);
                g.lineTo(d.x + 7 * s, d.y - 13 * s);
                g.lineTo(d.x + 3 * s, d.y - 6 * s);
                g.closePath(); g.fill();
            }
            // mushrooms (tiny painted accents)
            for (i = 0; i < world.decor.mushrooms.length; i++) {
                d = world.decor.mushrooms[i];
                if (d.x < x0 || d.x > x1) continue;
                g.fillStyle = "#cbb99a";
                g.fillRect(d.x - 1.6 * d.s, d.y - 7 * d.s, 3.2 * d.s, 7 * d.s);
                g.fillStyle = "#9a4a34";
                g.beginPath();
                g.ellipse(d.x, d.y - 7 * d.s, 6.5 * d.s, 4 * d.s, 0, Math.PI, Util.TAU);
                g.fill();
            }
            // grass tufts swaying with wind/weather
            g.lineCap = "round";
            for (i = 0; i < world.decor.grass.length; i++) {
                d = world.decor.grass[i];
                if (d.x < x0 || d.x > x1) continue;
                var sway = d.lean * 6 + Math.sin(d.x * 0.05) * 2;
                g.strokeStyle = d.tone > 0.6 ? "rgba(106,122,76,0.85)" : "rgba(74,88,54,0.85)";
                g.lineWidth = 1.7;
                for (var b = -1; b <= 1; b++) {
                    g.beginPath();
                    g.moveTo(d.x + b * 3, d.y + 2);
                    g.quadraticCurveTo(
                        d.x + b * 4 + sway * 0.4, d.y - d.h * 0.6,
                        d.x + b * 6 + sway, d.y - d.h * (0.8 + (b === 0 ? 0.25 : 0)));
                    g.stroke();
                }
            }
        }

        function drawPuddles(g, world, time) {
            world.puddles.forEach(function (p) {
                var cx = p.x + p.w / 2;
                var gy = world.groundHeightAt(cx) + 5;
                var grad = g.createRadialGradient(cx, gy, 6, cx, gy, p.w / 2);
                grad.addColorStop(0, "rgba(150,180,215,0.5)");
                grad.addColorStop(0.6, "rgba(92,120,160,0.38)");
                grad.addColorStop(1, "rgba(60,80,115,0.26)");
                g.fillStyle = grad;
                g.beginPath();
                g.ellipse(cx, gy, p.w / 2, 11, 0, 0, Util.TAU);
                g.fill();
                // expanding rain rings
                for (var i = 0; i < 3; i++) {
                    var ph = (time * 0.9 + i * 0.37 + p.x * 0.001) % 1;
                    var rx = cx + Math.sin(p.x + i * 41) * p.w * 0.26;
                    g.strokeStyle = "rgba(200,222,245," + (0.4 * (1 - ph)) + ")";
                    g.lineWidth = 1.4;
                    g.beginPath();
                    g.ellipse(rx, gy, 4 + ph * 26, 2 + ph * 6, 0, 0, Util.TAU);
                    g.stroke();
                }
                // moon glint streak
                g.strokeStyle = "rgba(220,232,248,0.35)";
                g.lineWidth = 2.4;
                g.beginPath();
                g.moveTo(cx - p.w * 0.15, gy - 2);
                g.lineTo(cx + p.w * 0.1, gy - 1);
                g.stroke();
            });
        }

        // ---------------- public ----------------

        R.resize = function (cssW, cssH) {
            R.w = Math.max(280, cssW);
            R.h = Math.max(200, cssH);
            var dpr = Math.min(global.devicePixelRatio || 1, 1.75);
            R.dpr = dpr;
            canvas.width = Math.round(R.w * dpr);
            canvas.height = Math.round(R.h * dpr);
            canvas.style.width = R.w + "px";
            canvas.style.height = R.h + "px";
            // gentle responsive zoom: phone-width shows less world, iPad/desktop more
            var z = Util.clamp(R.w / 1250, 0.64, 1.06);
            if (R.h / z > 880) z = R.h / 880;
            R.zoom = z;
            buildSky();
            buildVignette();
        };

        R.view = function () {
            return { w: R.w, h: R.h, zoom: R.zoom, vw: R.w / R.zoom, vh: R.h / R.zoom };
        };
        R.worldToScreen = function (cam, wx, wy) {
            return { x: (wx - cam.x) * R.zoom, y: (wy - cam.y) * R.zoom };
        };

        R.ensureWorld = function (world) {
            if (R.world !== world) buildGroundTexture(world);
            if (!R.farTile) {
                R.farTile = buildTile(1600, 430, 210, [26, 13, 6], "#2c3850", "#3d4a68", 42, 11);
                R.midTile = buildTile(1600, 380, 190, [22, 11, 5], "#1a2233", "#27334c", 58, 23);
            }
        };

        R.draw = function (state, cam, particles, ParticlesLib, time) {
            var world = state.world;
            R.ensureWorld(world);
            var g = ctx;
            var vw = R.view().vw, vh = R.view().vh;
            var weather = state.weather;
            var gust = state.gust;

            // --- screen space: sky ---
            g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
            g.drawImage(R.sky, 0, 0, R.w, R.h);

            // --- parallax ridges (screen space, offset by camera) ---
            function drawTile(tile, factor, bottomAt) {
                var tileW = tile.width, tileH = tile.height;
                var off = -(((cam.x * factor) % tileW) + tileW) % tileW;
                var y = bottomAt - tileH;
                for (var x = off - tileW; x < R.w + tileW; x += tileW) {
                    g.drawImage(tile, x, y);
                }
                return y;
            }
            var farBottom = R.h * 0.9 - cam.y * R.zoom * 0.12 + 90;
            var midBottom = R.h * 0.99 - cam.y * R.zoom * 0.22 + 120;
            drawTile(R.farTile, 0.16, farBottom);
            drawTile(R.midTile, 0.34, midBottom);

            // rain dims the distance before the world is drawn
            if (weather.intensity > 0.03) {
                g.fillStyle = "rgba(10,15,26," + (weather.intensity * 0.16) + ")";
                g.fillRect(0, 0, R.w, R.h);
            }

            // --- world space ---
            g.setTransform(R.dpr * R.zoom, 0, 0, R.dpr * R.zoom, -cam.x * R.dpr * R.zoom, -cam.y * R.dpr * R.zoom);

            var x0 = cam.x - 80, x1 = cam.x + vw + 80;
            var i;

            // foreground trunks (behind the playfield)
            for (i = 0; i < world.decor.trunks.length; i++) {
                var t = world.decor.trunks[i];
                if (t.x > x0 && t.x < x1) drawTrunk(g, t, time);
            }

            // ground texture (source-clipped to the visible world window)
            var sx = Math.max(0, Math.floor(x0));
            var sw = Math.min(world.width - sx, Math.ceil(vw + 160));
            if (sw > 0) {
                g.drawImage(R.groundTex, sx, 0, sw, R.groundTexH, sx, R.groundOriginY, sw, R.groundTexH);
            }
            // extend earth below the texture so tall screens never see void
            var extTop = world.groundHeightAt(Util.clamp(cam.x + vw / 2, 0, world.width));
            g.fillStyle = "#120b08";
            g.fillRect(cam.x - 60, Math.max(extTop + 200, R.groundOriginY + R.groundTexH - 4), vw + 120, vh + 400);

            drawPuddles(g, world, time);
            for (i = 0; i < world.platforms.length; i++) {
                var plat = world.platforms[i];
                if (plat.x + plat.w > x0 && plat.x < x1) drawPlatform(g, plat, time);
            }
            drawDecorNear(g, world, cam, vw);

            for (i = 0; i < world.shelters.length; i++) {
                var s = world.shelters[i];
                if (s.x + s.w > x0 && s.x < x1) drawShelter(g, s, world, time, weather.intensity);
            }
            for (i = 0; i < world.campfires.length; i++) {
                var f = world.campfires[i];
                var fw = (state.fires && state.fires[i]) ? state.fires[i].warmth : 1;
                if (f.x > x0 && f.x < x1) drawCampfire(g, f, time, fw);
            }
            for (i = 0; i < world.pickups.length; i++) {
                var pk = world.pickups[i];
                if (pk.x > x0 && pk.x < x1) drawPickup(g, pk, time);
            }

            // rain behind actors (its own soft layer), then the moths
            if (particles && ParticlesLib) {
                ParticlesLib.draw(g, particles, {
                    intensity: weather.intensity,
                    gustDir: gust.dir, gustStrength: gust.state === "active" ? gust.strength : 0
                });
            }
            for (i = 0; i < state.moths.length; i++) {
                if (state.moths[i].x > x0 - 60 && state.moths[i].x < x1 + 60) {
                    drawMoth(g, state.moths[i], time, world);
                }
            }

            // --- player light: the flame is the light source of the world ---
            var p = state.player;
            var pcx = p.x + p.w / 2, pcy = p.y + p.h - 26;
            var heatK = 0.45 + (state.heat / 100) * 0.65;
            var flick = 1 + Math.sin(time * 12 + pcx * 0.1) * 0.05;
            g.save();
            g.globalCompositeOperation = "lighter";
            var pl = g.createRadialGradient(pcx, pcy, 6, pcx, pcy, 230 * heatK * flick);
            pl.addColorStop(0, "rgba(255,140,64," + (0.20 * heatK) + ")");
            pl.addColorStop(0.45, "rgba(230,70,40," + (0.08 * heatK) + ")");
            pl.addColorStop(0.75, "rgba(60,110,255," + (0.045 * heatK) + ")");
            pl.addColorStop(1, "rgba(40,80,220,0)");
            g.fillStyle = pl;
            g.beginPath(); g.arc(pcx, pcy, 230 * heatK * flick, 0, Util.TAU); g.fill();
            // warm pool on the ground under the flame
            var pool = g.createRadialGradient(pcx, p.y + p.h + 4, 4, pcx, p.y + p.h + 4, 105 * flick);
            pool.addColorStop(0, "rgba(255,166,80," + (0.26 * heatK) + ")");
            pool.addColorStop(1, "rgba(255,166,80,0)");
            g.fillStyle = pool;
            g.beginPath();
            g.ellipse(pcx, p.y + p.h + 4, 105 * flick, 24, 0, 0, Util.TAU);
            g.fill();
            g.restore();

            // --- back to screen space: fog, cold wash, vignette ---
            g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
            for (var fb = 0; fb < 2; fb++) {
                var fogY = R.h * (0.58 + fb * 0.16) - cam.y * R.zoom * 0.05;
                var fogX = -((time * (8 + fb * 5) + cam.x * 0.08) % (R.w * 1.4));
                var fog = g.createLinearGradient(0, fogY - 30, 0, fogY + 70);
                fog.addColorStop(0, "rgba(150,168,196,0)");
                fog.addColorStop(0.5, "rgba(150,168,196," + (0.05 + fb * 0.02 + weather.intensity * 0.03) + ")");
                fog.addColorStop(1, "rgba(150,168,196,0)");
                g.fillStyle = fog;
                g.fillRect(fogX, fogY - 30, R.w * 1.4, 100);
            }
            if (state.heat < 38 && !state.over) {
                var cold = (38 - state.heat) / 38;
                g.fillStyle = "rgba(34,50,88," + (cold * 0.20) + ")";
                g.fillRect(0, 0, R.w, R.h);
            }
            g.drawImage(R.vignette, 0, 0, R.w, R.h);
        };

        return R;
    }

    var Renderer = { createRenderer: createRenderer };
    global.RedRenderer = Renderer;
})(typeof window !== "undefined" ? window : this);
