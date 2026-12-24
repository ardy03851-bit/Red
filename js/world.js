/* ============================================================================
 * RED engine — world.js
 * The first (expandable) level: a rain-swept forest clearing, side-scrolling.
 *
 * Layout contract (keep this stable — sim + renderer + tests rely on it):
 *   world.width / world.height  logical world units (y grows downward)
 *   world.groundHeightAt(x)     terrain surface height at x
 *   world.platforms[]           one-way tops: {x,y,w,h,type}
 *   world.shelters[]            rain cover ranges: {x,w,roofY}
 *   world.campfires[]           {x,y} safe/warm spots
 *   world.puddles[]             {x,w} hazards on the ground
 *   world.pickups[]             {x,y,kind,value,respawn,active,timer}
 *   world.mothZones[]           patrol ranges for enemy moths
 *   world.decor                 seeded scatter for the painter (grass/rocks/…)
 *
 * To expand later: add a second builder (createWorld2) or parameterise the
 * control points below — nothing else needs to change.
 * ============================================================================ */
(function (global) {
    "use strict";

    var Util = (typeof module !== "undefined" && module.exports)
        ? require("./util.js") : global.RedUtil;

    var PICKUP_DEFS = {
        ember: { value: 14, respawn: 14, label: "Ember shard" },
        oil:   { value: 22, respawn: 20, label: "Oil vial" },
        log:   { value: 30, respawn: 26, label: "Dry log" }
    };

    function createWorld(seed) {
        var rand = Util.rng(seed == null ? 20261224 : seed);

        var world = {
            width: 4400,
            height: 720,
            platforms: [],
            shelters: [],
            campfires: [],
            puddles: [],
            pickups: [],
            mothZones: [],
            decor: { grass: [], rocks: [], roots: [], trunks: [], mushrooms: [] }
        };

        // Terrain control ribbon: gentle undulation, dips hold puddles.
        var groundPts = [
            [0, 618], [280, 606], [560, 626], [840, 600], [1120, 632],
            [1400, 612], [1680, 634], [1960, 604], [2240, 626], [2520, 608],
            [2800, 636], [3080, 614], [3360, 630], [3640, 606], [3920, 624],
            [4200, 612], [4400, 620]
        ];
        world.groundPts = groundPts;

        function groundHeightAt(x) {
            if (x <= groundPts[0][0]) return groundPts[0][1];
            for (var i = 1; i < groundPts.length; i++) {
                if (x <= groundPts[i][0]) {
                    var a = groundPts[i - 1], b = groundPts[i];
                    var t = (x - a[0]) / Math.max(1, b[0] - a[0]);
                    return Util.lerp(a[1], b[1], t);
                }
            }
            return groundPts[groundPts.length - 1][1];
        }
        world.groundHeightAt = groundHeightAt;

        function groundPickup(x, kind) {
            var def = PICKUP_DEFS[kind];
            return {
                x: x, y: groundHeightAt(x) - 16, kind: kind,
                value: def.value, respawn: def.respawn,
                active: true, timer: 0, baseY: groundHeightAt(x) - 16, phase: rand() * 6.28
            };
        }
        function platformPickup(x, y, kind) {
            var def = PICKUP_DEFS[kind];
            return {
                x: x, y: y - 16, kind: kind,
                value: def.value, respawn: def.respawn,
                active: true, timer: 0, baseY: y - 16, phase: rand() * 6.28
            };
        }

        // ---- Shelters (lean-to canopies): rain cannot reach underneath ----
        function shelter(x, w) {
            world.shelters.push({ x: x, w: w, roofY: groundHeightAt(x + w / 2) - 168 });
        }
        shelter(70, 560);      // spawn clearing
        shelter(1580, 600);    // mid-world refuge
        shelter(3020, 640);    // late-world refuge

        // ---- Campfires: stand close to regain heat ----
        [300, 1880, 3340].forEach(function (x) {
            world.campfires.push({ x: x, y: groundHeightAt(x) });
        });

        // ---- Puddles in the dips: cold + slippery ----
        [[980, 180], [2380, 220], [3720, 200]].forEach(function (p) {
            world.puddles.push({ x: p[0], w: p[1] });
        });

        // ---- One-way platforms: fallen logs, stone slabs, branch bridges ----
        var plats = [
            // x,    y,   w,   type
            [760, 512, 190, "log"], [1060, 470, 170, "stone"], [1290, 520, 200, "branch"],
            [2130, 505, 190, "log"], [2420, 462, 170, "stone"], [2660, 518, 200, "branch"],
            [3560, 508, 190, "log"], [3860, 466, 170, "stone"], [4080, 522, 190, "branch"],
            [1700, 470, 150, "branch"]
        ];
        plats.forEach(function (p) {
            world.platforms.push({ x: p[0], y: p[1], w: p[2], h: 16, type: p[3] });
            world.pickups.push(platformPickup(p[0] + p[2] / 2, p[1], p[3] === "stone" ? "oil" : "ember"));
        });

        // ---- Ground pickups: a generous first loop so v1 is teachable ----
        world.pickups.push(groundPickup(430, "ember"));
        world.pickups.push(groundPickup(680, "log"));
        world.pickups.push(groundPickup(1150, "ember"));
        world.pickups.push(groundPickup(1500, "oil"));
        world.pickups.push(groundPickup(2020, "ember"));
        world.pickups.push(groundPickup(2320, "log"));
        world.pickups.push(groundPickup(2950, "ember"));
        world.pickups.push(groundPickup(3220, "oil"));
        world.pickups.push(groundPickup(3560 + 95, "ember")); // above log platform route
        world.pickups.push(groundPickup(3980, "log"));
        world.pickups.push(groundPickup(4240, "ember"));

        // ---- Moth patrol zones (enemies are spawned by sim from these) ----
        world.mothZones.push({ x: 900, w: 700 });
        world.mothZones.push({ x: 2200, w: 700 });
        world.mothZones.push({ x: 3450, w: 700 });

        // ---- Seeded decor scatter (renderer paints from this; pure data) ----
        for (var x = 24; x < world.width - 24; x += Util.randRange(rand, 14, 44)) {
            world.decor.grass.push({
                x: x, y: groundHeightAt(x),
                h: Util.randRange(rand, 10, 30),
                lean: Util.randRange(rand, -0.35, 0.35),
                tone: rand()
            });
        }
        for (var rx = 120; rx < world.width; rx += Util.randRange(rand, 220, 520)) {
            world.decor.rocks.push({ x: rx, y: groundHeightAt(rx), s: Util.randRange(rand, 0.6, 1.6), tone: rand() });
        }
        for (var ux = 300; ux < world.width; ux += Util.randRange(rand, 380, 760)) {
            world.decor.roots.push({ x: ux, y: groundHeightAt(ux), dir: rand() > 0.5 ? 1 : -1, s: Util.randRange(rand, 0.7, 1.3) });
        }
        [140, 1080, 2050, 2980, 4100].forEach(function (tx) {
            world.decor.trunks.push({
                x: tx, y: groundHeightAt(tx),
                w: Util.randRange(rand, 34, 52), lean: Util.randRange(rand, -0.06, 0.06),
                tone: rand()
            });
        });
        for (var mx = 200; mx < world.width; mx += Util.randRange(rand, 300, 700)) {
            if (rand() > 0.45) {
                world.decor.mushrooms.push({ x: mx, y: groundHeightAt(mx), s: Util.randRange(rand, 0.7, 1.4) });
            }
        }

        world.spawn = { x: 300, y: groundHeightAt(300) - 60 };
        return world;
    }

    function inShelter(world, x) {
        for (var i = 0; i < world.shelters.length; i++) {
            var s = world.shelters[i];
            if (x >= s.x && x <= s.x + s.w) return s;
        }
        return null;
    }
    function inPuddle(world, x) {
        for (var i = 0; i < world.puddles.length; i++) {
            var p = world.puddles[i];
            if (x >= p.x && x <= p.x + p.w) return p;
        }
        return null;
    }
    function nearCampfire(world, x, y, radius) {
        for (var i = 0; i < world.campfires.length; i++) {
            var c = world.campfires[i];
            var dx = x - c.x, dy = y - c.y;
            if (dx * dx + dy * dy <= radius * radius) return c;
        }
        return null;
    }

    var World = {
        createWorld: createWorld,
        PICKUP_DEFS: PICKUP_DEFS,
        inShelter: inShelter,
        inPuddle: inPuddle,
        nearCampfire: nearCampfire
    };
    if (typeof module !== "undefined" && module.exports) { module.exports = World; }
    global.RedWorld = World;
})(typeof window !== "undefined" ? window : this);
