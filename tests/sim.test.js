/* RED — simulation tests (pure Node, no DOM).
 * Run: npm test   (or: node tests/sim.test.js)
 * Covers: movement/jump/dash physics, survival heat balance
 * (shelter vs rain vs puddle vs campfire), pickups, moth hit/dash-kill,
 * wind gusts, weather cycling, and the extinguished game-over path. */
"use strict";
const assert = require("assert");
const Util = require("../js/util.js");
const World = require("../js/world.js");
const Sim = require("../js/sim.js");
const Particles = require("../js/particles.js");

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log("  ok  " + name); }
    catch (e) { console.error("FAIL  " + name + "\n      " + e.message); process.exitCode = 1; }
}
function fresh() { return Sim.createSim(World.createWorld(20261224), 1); }
function stepFor(state, input, seconds) {
    const h = 1 / 60;
    let ev = [];
    for (let t = 0; t < seconds; t += h) {
        Sim.step(state, input, h);
        ev = ev.concat(Sim.drainEvents(state));
        if (input.jumpPressed || input.dashPressed) { input.jumpPressed = false; input.dashPressed = false; }
    }
    return ev;
}
const IDLE = () => ({ left: false, right: false, crouch: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
function freezeMoths(s) { s.moths.forEach(m => { m.alive = false; m.respawnTimer = 1e9; }); }
function freezePickups(s) { s.world.pickups.forEach(pk => { pk.active = false; pk.timer = 1e9; }); }

console.log("RED sim tests");

test("world: terrain + placements are sane", () => {
    const w = World.createWorld(20261224);
    assert.strictEqual(w.width, 4400);
    for (let x = 0; x <= w.width; x += 137) {
        const y = w.groundHeightAt(x);
        assert.ok(y > 520 && y < 700, "ground height in range at " + x + " got " + y);
    }
    assert.ok(w.shelters.length >= 3, "shelters exist");
    assert.ok(w.campfires.length >= 3, "campfires exist");
    assert.ok(w.puddles.length >= 3, "puddles exist");
    assert.ok(w.pickups.length >= 10, "pickups exist");
    assert.ok(w.mothZones.length >= 3, "moth zones exist");
    // deterministic generation
    const w2 = World.createWorld(20261224);
    assert.strictEqual(w2.groundHeightAt(1234), w.groundHeightAt(1234));
    assert.strictEqual(w2.pickups.length, w.pickups.length);
    // spawn sits on the ground at a campfire
    assert.ok(Math.abs(w.spawn.y - (w.groundHeightAt(w.spawn.x) - 60)) < 1);
    assert.ok(World.nearCampfire(w, w.spawn.x, w.groundHeightAt(w.spawn.x), 100));
    assert.ok(World.inShelter(w, w.spawn.x), "spawn is sheltered");
});

test("player: runs right and animates to run", () => {
    const s = fresh();
    const input = Object.assign(IDLE(), { right: true });
    stepFor(s, input, 1.2);
    assert.ok(s.player.x > 400, "moved right, x=" + s.player.x);
    assert.strictEqual(s.player.anim, "run");
    assert.strictEqual(s.player.facing, 1);
});

test("player: jump rises then lands (jump/fall anims)", () => {
    const s = fresh();
    const startY = s.player.y;
    const input = Object.assign(IDLE(), { jumpHeld: true, jumpPressed: true });
    const anims = new Set();
    stepFor(s, input, 0.25);
    anims.add(s.player.anim);
    const apexY = s.player.y;
    assert.ok(apexY < startY - 60, "rose, apex delta=" + (startY - apexY));
    assert.ok(anims.has("jump") || s.player.vy < 0 || !s.player.grounded, "airborne anim");
    stepFor(s, input, 1.2);
    assert.ok(s.player.grounded, "landed again");
    assert.strictEqual(s.player.y + s.player.h, s.world.groundHeightAt(s.player.x + 15));
});

test("player: variable jump — releasing early makes a short hop", () => {
    function hopHeight(releaseEarly) {
        const s = fresh();
        const input = Object.assign(IDLE(), { jumpHeld: true, jumpPressed: true });
        let minY = s.player.y;
        for (let t = 0; t < 1.0; t += 1 / 60) {
            if (releaseEarly && t > 0.06) input.jumpHeld = false;
            Sim.step(s, input, 1 / 60);
            Sim.drainEvents(s);
            input.jumpPressed = false;
            if (s.player.y < minY) minY = s.player.y;
        }
        return minY;
    }
    const full = hopHeight(false), short = hopHeight(true);
    assert.ok(short > full + 25, "short hop (" + short.toFixed(0) + ") lower than full (" + full.toFixed(0) + ")");
});

test("player: crouch slows movement and sets crouch anim", () => {
    const s = fresh();
    stepFor(s, { left: false, right: true, crouch: true, jumpHeld: false, jumpPressed: false, dashPressed: false }, 0.6);
    assert.strictEqual(s.player.anim, "crouch");
    assert.ok(Math.abs(s.player.vx) <= Sim.TUNING.runSpeed * 0.35, "crouch speed capped, vx=" + s.player.vx);
});

test("dash: bursts, costs stamina, respects cooldown", () => {
    const s = fresh();
    const input = Object.assign(IDLE(), { right: true, dashPressed: true });
    Sim.step(s, input, 1 / 60);
    const ev = Sim.drainEvents(s);
    assert.ok(s.player.dashing, "dashing after Shift");
    assert.ok(ev.some(e => e.type === "dash"), "dash event emitted");
    assert.ok(s.stamina < 100, "stamina spent");
    // immediate second press should NOT re-dash (cooldown)
    const input2 = Object.assign(IDLE(), { dashPressed: true });
    Sim.step(s, input2, 1 / 60);
    Sim.drainEvents(s);
    assert.strictEqual(s.player.dashTimer <= Sim.TUNING.dashTime, true); // still first dash
    stepFor(s, IDLE(), 1.2);
    assert.ok(!s.player.dashing, "dash ended");
    assert.ok(s.stamina > 60, "stamina regenerated, got " + s.stamina);
});

test("heat: burns down slowly when idle and dry", () => {
    const s = fresh();
    const p0 = s.player;
    freezeMoths(s); // isolate heat from moth damage
    p0.x = 1200; p0.y = s.world.groundHeightAt(1200) - p0.h; p0.grounded = true; // open ground, no fire
    const before = s.heat;
    stepFor(s, IDLE(), 5);
    assert.ok(s.heat < before, "heat drained");
    assert.ok(s.heat > before - 8, "drain is gentle, lost " + (before - s.heat).toFixed(2));
    assert.ok(!s.over);
});

test("heat: downpour drains much faster unsheltered than sheltered", () => {
    function drainAt(x, shelteredX) {
        const s = fresh();
        s.weather.name = "downpour"; s.weather.intensity = 1; s.weather.phaseIndex = 2; s.weather.timer = 999;
        const p = s.player;
        p.x = x; p.y = s.world.groundHeightAt(x) - p.h; p.vx = 0; p.vy = 0; p.grounded = true;
        const before = s.heat;
        stepFor(s, IDLE(), 4);
        return before - s.heat;
    }
    const dry = drainAt(300);        // inside spawn shelter
    const wet = drainAt(1200);       // open ground mid-world
    assert.ok(wet > dry * 2.2, "rain drain " + wet.toFixed(1) + " >> sheltered " + dry.toFixed(1));
});

test("heat: campfire restores heat; puddle drains extra", () => {
    const s = fresh();
    s.weather.name = "downpour"; s.weather.intensity = 1; s.weather.phaseIndex = 2; s.weather.timer = 999;
    const p = s.player;
    p.x = 1880 - 15; p.y = s.world.groundHeightAt(1880) - p.h;
    const before = s.heat;
    stepFor(s, IDLE(), 3);
    assert.strictEqual(s.heat, 100, "campfire topped heat up (was " + before + ")");
    assert.ok(s.flags.nearFire);

    const s2 = fresh();
    const p2 = s2.player;
    const puddleX = s2.world.puddles[0].x + s2.world.puddles[0].w / 2;
    p2.x = puddleX - 15; p2.y = s2.world.groundHeightAt(puddleX) - p2.h;
    const b2 = s2.heat;
    stepFor(s2, IDLE(), 3);
    assert.ok(s2.flags.inPuddle, "in puddle flag");
    assert.ok(b2 - s2.heat > 9, "puddle drains hard, lost " + (b2 - s2.heat).toFixed(1));
});

test("heat: a campfire's warmth dims while you linger (no infinite camping)", () => {
    const s = fresh();
    freezeMoths(s);
    s.heat = 90;
    stepFor(s, IDLE(), 30); // spawn fire, standing in it the whole time
    assert.ok(s.fires[0].warmth < 0.25, "warmth depleted, got " + s.fires[0].warmth.toFixed(2));
    assert.ok(s.heat < 100, "heat no longer pinned at max, got " + s.heat.toFixed(1));
    // walk away: the fire rekindles
    const p = s.player; p.x = 1200; p.y = s.world.groundHeightAt(1200) - p.h;
    stepFor(s, IDLE(), 20);
    assert.ok(s.fires[0].warmth > 0.3, "warmth rekindled, got " + s.fires[0].warmth.toFixed(2));
});

test("pickup: walking over fuel restores heat and deactivates it", () => {
    const s = fresh();
    s.heat = 40;
    const pk = s.world.pickups.find(p => p.kind === "ember");
    const p = s.player;
    p.x = pk.x - 15; p.y = pk.y - p.h / 2;
    const ev = stepFor(s, IDLE(), 0.3);
    assert.ok(ev.some(e => e.type === "pickup"), "pickup event");
    assert.ok(s.heat > 40, "heat restored to " + s.heat);
    assert.ok(!pk.active, "pickup consumed");
    assert.strictEqual(s.stats.fuel, 1);
    // respawn timer eventually reactivates
    stepFor(s, IDLE(), pk.respawn + 1);
    assert.ok(pk.active, "pickup respawned");
});

test("moth: touching the flame hits (damage + knockback + invuln)", () => {
    const s = fresh();
    freezePickups(s); // knockback shouldn't scoop up a pickup and mask the damage
    const m = s.moths[0];
    const p = s.player;
    // bring the PLAYER to the moth (moths are bound to their patrol zones)
    p.x = m.x - p.w / 2; p.y = m.y - p.h / 2; p.vx = 0; p.vy = 0; p.grounded = false;
    const before = s.heat;
    const ev = stepFor(s, IDLE(), 0.2);
    assert.ok(ev.some(e => e.type === "playerHit"), "hit event");
    assert.ok(s.heat < before - 5, "heat lost");
    assert.ok(p.invuln > 0.8, "invulnerable briefly");
    assert.ok(Math.abs(p.vx) > 200, "knocked back");
});

test("moth: dashing through a moth douses it", () => {
    const s = fresh();
    const m = s.moths[0];
    const p = s.player;
    p.x = m.x - 130; p.y = m.y - p.h / 2; p.vx = 0; p.vy = 0; p.grounded = false;
    const input = Object.assign(IDLE(), { right: true, dashPressed: true });
    const ev = stepFor(s, input, 0.4);
    assert.ok(ev.some(e => e.type === "mothDoused"), "doused event");
    assert.ok(!m.alive, "moth dead");
    assert.strictEqual(s.stats.mothsDoused, 1);
});

test("weather: cycles lull -> drizzle -> downpour", () => {
    const s = fresh();
    s.weather.timer = 0.01;
    stepFor(s, IDLE(), 0.2);
    assert.strictEqual(s.weather.name, "drizzle");
    s.weather.timer = 0.01;
    stepFor(s, IDLE(), 0.2);
    assert.strictEqual(s.weather.name, "downpour");
});

test("gust: warns then pushes the player (crouch resists)", () => {
    function gustPush(crouch) {
        const s = fresh();
        const pg = s.player;
        pg.x = 1200; pg.y = s.world.groundHeightAt(1200) - pg.h; pg.grounded = true; // open ground, unsheltered
        s.gust.state = "active"; s.gust.dir = 1; s.gust.strength = 1;
        s.gust.timer = 5; // stay active during the test (timer>0 keeps state)
        const x0 = s.player.x;
        const input = { left: false, right: false, crouch: crouch, jumpHeld: false, jumpPressed: false, dashPressed: false };
        for (let t = 0; t < 0.8; t += 1 / 60) { Sim.step(s, input, 1 / 60); Sim.drainEvents(s); }
        return s.player.x - x0;
    }
    const standing = gustPush(false);
    const crouched = gustPush(true);
    assert.ok(standing > 120, "gust shoves standing player: " + standing.toFixed(0));
    assert.ok(crouched < standing * 0.5, "crouch resists: " + crouched.toFixed(0) + " vs " + standing.toFixed(0));
});

test("game over: heat hitting zero extinguishes the flame", () => {
    const s = fresh();
    s.heat = 0.05;
    s.weather.name = "downpour"; s.weather.intensity = 1; s.weather.phaseIndex = 2; s.weather.timer = 999;
    const p = s.player;
    p.x = 1200; p.y = s.world.groundHeightAt(1200) - p.h; // out in the rain
    const ev = stepFor(s, IDLE(), 2);
    assert.ok(s.over, "sim over");
    assert.strictEqual(s.heat, 0);
    assert.ok(ev.some(e => e.type === "extinguished"), "extinguished event");
});

test("particles: emitters spawn and update cleans up dead ones", () => {
    const sys = Particles.createParticles(5);
    Particles.burst(sys, 100, 100, 1, 20);
    Particles.splash(sys, 50, 60, 1, false);
    Particles.pickupSparkle(sys, 0, 0, "ember");
    assert.ok(sys.list.length >= 30, "spawned " + sys.list.length);
    for (let i = 0; i < 300; i++) Particles.update(sys, 1 / 60, null, null);
    assert.strictEqual(sys.list.length, 0, "all particles expired");
    assert.ok(sys.list.length <= Particles.MAX);
});

test("util: rng is deterministic; formatTime pads", () => {
    const a = Util.rng(42), b = Util.rng(42);
    for (let i = 0; i < 5; i++) assert.strictEqual(a(), b());
    assert.strictEqual(Util.formatTime(65), "01:05");
    assert.strictEqual(Util.formatTime(600), "10:00");
    assert.strictEqual(Util.formatTime(0), "00:00");
});

// long soak: 3 simulated minutes of mixed running must stay finite + playable
test("soak: 3 minutes of chaotic play never NaNs and the flame can live", () => {
    const s = fresh();
    const rand = Util.rng(99);
    const input = IDLE();
    for (let t = 0; t < 180; t += 1 / 60) {
        if (s.over) break;
        if (((t * 60) | 0) % 50 === 0) {
            input.left = rand() > 0.5; input.right = !input.left;
            input.jumpHeld = rand() > 0.5; input.jumpPressed = rand() > 0.6;
            input.dashPressed = rand() > 0.85;
            input.crouch = rand() > 0.8;
        }
        Sim.step(s, input, 1 / 60);
        Sim.drainEvents(s);
        input.jumpPressed = false; input.dashPressed = false;
        assert.ok(isFinite(s.player.x) && isFinite(s.player.y) && isFinite(s.heat), "finite at t=" + t.toFixed(1));
        assert.ok(s.player.x >= 0 && s.player.x <= s.world.width, "in world at t=" + t.toFixed(1));
        assert.ok(s.heat >= 0 && s.heat <= 100, "heat clamped");
        assert.ok(s.stamina >= 0 && s.stamina <= 100, "stamina clamped");
    }
    console.log("      soak finished at t=" + s.time.toFixed(0) + "s heat=" + s.heat.toFixed(0) + " over=" + s.over);
});

console.log("\n" + passed + " tests passed" + (process.exitCode ? " (with failures above)" : ""));
