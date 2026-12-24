/* RED base — engine tests (pure Node). Run: npm test
 * Covers the base only: movement, jump (incl. variable height + landing on
 * platforms), dash/cooldown, crouch, bounds, camera clamp, anim selection. */
"use strict";
const assert = require("assert");
const Engine = require("../js/engine.js");

let passed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log("  ok  " + name); }
    catch (e) { console.error("FAIL  " + name + "\n      " + e.message); process.exitCode = 1; }
}
const IDLE = () => ({ left: false, right: false, crouch: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
function fresh() { const l = Engine.createLevel(); return { level: l, p: Engine.createPlayer(l) }; }
function runFor(level, p, input, seconds, each) {
    for (let t = 0; t < seconds; t += 1 / 60) {
        Engine.stepPlayer(level, p, input, 1 / 60);
        input.jumpPressed = false; input.dashPressed = false;
        if (each) each(t);
    }
}

console.log("RED engine tests");

test("level: ground + platforms exist, spawn above ground", () => {
    const { level, p } = fresh();
    assert.ok(level.platforms.length >= 4);
    const ground = level.platforms[0];
    assert.ok(p.y + p.h < ground.y, "spawn is above the ground top");
    assert.ok(p.x >= 0 && p.x < level.width);
});

test("player falls and lands on the ground", () => {
    const { level, p } = fresh();
    runFor(level, p, IDLE(), 1.5);
    assert.ok(p.grounded, "landed");
    assert.strictEqual(p.y + p.h, level.platforms[0].y);
    assert.strictEqual(p.anim, "idle");
});

test("running right sets run anim + facing right; left flips", () => {
    const { level, p } = fresh();
    runFor(level, p, Object.assign(IDLE(), { right: true }), 1.0);
    assert.ok(p.x > 300, "moved right x=" + Math.round(p.x));
    assert.strictEqual(p.anim, "run");
    assert.strictEqual(p.facing, 1);
    runFor(level, p, Object.assign(IDLE(), { left: true }), 0.5);
    assert.strictEqual(p.facing, -1);
});

test("jump: rises (jump anim), falls (fall anim), lands", () => {
    const { level, p } = fresh();
    runFor(level, p, IDLE(), 0.8); // settle on ground
    const groundY = p.y;
    const input = Object.assign(IDLE(), { jumpHeld: true, jumpPressed: true });
    let sawJump = false, minY = p.y;
    runFor(level, p, input, 1.4, () => {
        if (!p.grounded && p.vy < -40) sawJump = true;
        if (p.y < minY) minY = p.y;
    });
    assert.ok(sawJump, "jump anim condition reached");
    assert.ok(minY < groundY - 80, "jump height " + Math.round(groundY - minY) + "px");
    assert.ok(p.grounded, "landed after jump");
});

test("short hop: releasing jump early jumps lower", () => {
    function hop(holdFull) {
        const { level, p } = fresh();
        runFor(level, p, IDLE(), 0.8);
        const input = Object.assign(IDLE(), { jumpHeld: true, jumpPressed: true });
        let minY = p.y;
        for (let t = 0; t < 1.2; t += 1 / 60) {
            if (!holdFull && t > 0.06) input.jumpHeld = false;
            Engine.stepPlayer(level, p, input, 1 / 60);
            input.jumpPressed = false;
            if (p.y < minY) minY = p.y;
        }
        return minY;
    }
    assert.ok(hop(false) > hop(true) + 25, "tap hop is lower than held jump");
});

test("lands on a one-way platform from above", () => {
    const { level, p } = fresh();
    const plat = level.platforms[1];
    p.x = plat.x + plat.w / 2 - p.w / 2;
    p.y = plat.y - 140; p.vy = 0; p.grounded = false;
    runFor(level, p, IDLE(), 1.2);
    assert.ok(p.grounded, "standing on platform");
    assert.strictEqual(p.y + p.h, plat.y);
});

test("dash: bursts with dash anim, then cooldown blocks a second dash", () => {
    const { level, p } = fresh();
    runFor(level, p, IDLE(), 0.8);
    const input = Object.assign(IDLE(), { right: true, dashPressed: true });
    Engine.stepPlayer(level, p, input, 1 / 60);
    assert.ok(p.dashing, "dashing");
    assert.strictEqual(p.anim, "dash");
    const xAfterDashStart = p.x;
    runFor(level, p, Object.assign(IDLE(), { right: true }), 0.3);
    assert.ok(p.x > xAfterDashStart + 100, "dash covered ground");
    assert.ok(!p.dashing, "dash ended");
    // immediate re-dash must fail (cooldown)
    const again = Object.assign(IDLE(), { dashPressed: true });
    Engine.stepPlayer(level, p, again, 1 / 60);
    assert.ok(!p.dashing, "cooldown blocks re-dash");
    runFor(level, p, IDLE(), 1.0);
    Engine.stepPlayer(level, p, Object.assign(IDLE(), { dashPressed: true }), 1 / 60);
    assert.ok(p.dashing, "dash available again after cooldown");
});

test("crouch: slows movement, crouch anim", () => {
    const { level, p } = fresh();
    runFor(level, p, { left: false, right: true, crouch: true, jumpHeld: false, jumpPressed: false, dashPressed: false }, 0.6);
    assert.strictEqual(p.anim, "crouch");
    assert.ok(Math.abs(p.vx) <= Engine.TUNING.runSpeed * 0.35 + 1, "crouch speed capped vx=" + Math.round(p.vx));
});

test("bounds: player clamped to level width", () => {
    const { level, p } = fresh();
    runFor(level, p, Object.assign(IDLE(), { left: true }), 4);
    assert.ok(p.x >= 0, "not past left edge, x=" + p.x);
    runFor(level, p, Object.assign(IDLE(), { right: true }), 14);
    assert.ok(p.x <= level.width - p.w, "not past right edge, x=" + Math.round(p.x));
});

test("camera clamp keeps the view inside the level", () => {
    const level = Engine.createLevel();
    const view = { vw: 1000, vh: 600 };
    const cam = Engine.clampCam(level, { x: -5000, y: -5000 }, view);
    assert.ok(cam.x >= 0 && cam.y >= 740 - 600 - 1, "clamped min x=" + cam.x + " y=" + cam.y);
    const cam2 = Engine.clampCam(level, { x: 99999, y: 99999 }, view);
    assert.ok(cam2.x <= level.width - view.vw, "clamped max x=" + cam2.x);
});

test("soak: 60s of random input stays finite and in-bounds", () => {
    const { level, p } = fresh();
    let seed = 7;
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const input = IDLE();
    for (let t = 0; t < 60; t += 1 / 60) {
        if (((t * 60) | 0) % 40 === 0) {
            input.left = rand() > 0.5; input.right = !input.left;
            input.jumpHeld = rand() > 0.5; input.jumpPressed = rand() > 0.6;
            input.dashPressed = rand() > 0.85; input.crouch = rand() > 0.8;
        }
        Engine.stepPlayer(level, p, input, 1 / 60);
        input.jumpPressed = false; input.dashPressed = false;
        assert.ok(isFinite(p.x) && isFinite(p.y) && isFinite(p.vx) && isFinite(p.vy), "finite at t=" + t.toFixed(1));
        assert.ok(p.x >= 0 && p.x <= level.width - p.w, "in level at t=" + t.toFixed(1));
    }
});

console.log("\n" + passed + " tests passed" + (process.exitCode ? " (with failures above)" : ""));
