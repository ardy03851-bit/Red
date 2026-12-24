/* RED — DOM smoke test (jsdom + stubbed canvas/WebGL).
 *
 * This sandbox has no real browser, so this harness boots the *actual*
 * index.html + every game script inside jsdom, stubs Canvas2D (recording
 * draw calls) and returns null for WebGL (exercising both vendored
 * effects' Canvas2D fallbacks), then plays the game with synthetic
 * keyboard events: menu -> Ignite -> run right -> jump -> dash -> pause.
 *
 * On a machine with a real browser this is superseded by just opening the
 * game, but it catches wiring errors (null refs, bad ids, dead loops)
 * before you ever ship it. jsdom is a dev-only dependency:
 *     npm i -D jsdom && node tests/dom-smoke.test.js
 * If jsdom isn't installed the test skips cleanly (exit 0).
 *
 * Run: node tests/dom-smoke.test.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

let JSDOM;
try { ({ JSDOM } = require("jsdom")); }
catch (e) {
    console.log("  skip  dom-smoke (jsdom not installed — run: npm i -D jsdom)");
    process.exit(0);
}

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8")
    .replace(/<script[^>]*><\/script>/g, ""); // scripts are injected manually below

const calls = {};
let totalCalls = 0;
function makeFakeCtx(canvas) {
    const target = { canvas: canvas };
    return new Proxy(target, {
        get(t, k) {
            if (k in t) return t[k];
            if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createConicGradient") {
                return function () { return { addColorStop: function () {} }; };
            }
            if (k === "getImageData") return function () { return { data: new Uint8ClampedArray(4) }; };
            if (k === "measureText") return function () { return { width: 10 }; };
            return function () { calls[k] = (calls[k] || 0) + 1; totalCalls++; };
        },
        set(t, k, v) { t[k] = v; return true; }
    });
}

const dom = new JSDOM(html, {
    url: "http://localhost/?touch=1",
    runScripts: "dangerously",
    pretendToBeVisual: true
});
const { window } = dom;
const { document } = window;

// stub canvas 2d (record calls) + no WebGL (forces vendor 2D fallbacks)
const ctxCache = new Map();
window.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type === "2d") {
        if (!ctxCache.has(this)) ctxCache.set(this, makeFakeCtx(this));
        return ctxCache.get(this);
    }
    return null; // webgl unavailable -> fallbacks must engage, not crash
};
window.HTMLCanvasElement.prototype.toDataURL = function () { return "data:,"; };

const SCRIPTS = [
    "js/util.js", "js/world.js", "js/sim.js", "js/particles.js", "js/renderer.js",
    "js/input.js", "js/audio.js", "vendor/flame-character.js", "vendor/flame-button.js", "js/main.js"
];
for (const f of SCRIPTS) {
    const code = fs.readFileSync(path.join(ROOT, f), "utf8");
    window.eval(code + "\n//# sourceURL=" + f);
}

const wait = ms => new Promise(r => setTimeout(r, ms));
function key(code, type) {
    window.dispatchEvent(new window.KeyboardEvent(type, { code: code, bubbles: true, cancelable: true }));
}

(async function () {
    console.log("RED dom-smoke (jsdom, canvas stubbed, WebGL fallback path)");
    const errors = [];
    window.addEventListener("error", e => errors.push(e.message));

    await wait(700);
    const RED = window.__RED__;
    assert.ok(RED, "__RED__ handle exposed by main.js");
    assert.strictEqual(RED.mode, "menu", "boots into menu");
    assert.ok(document.body.classList.contains("touch"), "?touch=1 shows touch controls");
    assert.ok(document.querySelector("#btn-start-host button"), "Ignite button created (painterly or fallback)");
    assert.ok(document.querySelector("#btn-again-host button"), "Reignite button created");
    assert.ok(document.querySelector("#flame-host canvas"), "flame character canvas mounted");
    assert.ok(window.WebGLRealisticFireChar && window.WebGLPainterlyFlameButton, "vendor classes loaded");
    assert.ok(totalCalls > 500, "renderer painting behind menu (calls=" + totalCalls + ")");
    console.log("  ok  boot: menu up, flame + buttons mounted, world painting (calls=" + totalCalls + ")");

    // Ignite (click the real button element; burst + 520ms fade, then play)
    document.querySelector("#btn-start-host button")
        .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(1000);
    assert.strictEqual(RED.mode, "playing", "Ignite starts the run");
    assert.ok(document.querySelector("#hud") && !document.querySelector("#hud").classList.contains("hidden-until-play"), "HUD visible");
    console.log("  ok  Ignite -> playing, HUD shown");

    const x0 = RED.state.player.x;
    key("KeyD", "keydown");
    await wait(1300);
    const x1 = RED.state.player.x;
    assert.ok(x1 > x0 + 120, "holding D runs right (dx=" + Math.round(x1 - x0) + ")");
    assert.ok(["run", "walk"].includes(RED.state.player.anim), "run anim driven, got " + RED.state.player.anim);
    const heat1 = RED.state.heat;
    assert.ok(isFinite(heat1) && heat1 > 0 && heat1 <= 100, "heat finite in range: " + heat1.toFixed(1));
    const flameStyle = document.querySelector("#flame-host").style;
    assert.ok(flameStyle.left && flameStyle.top, "flame layer positioned over player: left=" + flameStyle.left);
    console.log("  ok  movement + flame follows player (left=" + flameStyle.left + ")");

    key("KeyW", "keydown");
    await wait(180);
    const roseY = RED.state.player.y;
    key("KeyW", "keyup");
    await wait(300);
    assert.ok(roseY < RED.state.player.y || !RED.state.player.grounded || RED.state.player.y < 560, "jump left the ground");
    key("KeyD", "keyup");
    console.log("  ok  jump fired without errors");

    // pause via P, resume via P
    key("KeyP", "keydown"); key("KeyP", "keyup");
    await wait(250);
    assert.strictEqual(RED.mode, "paused", "P pauses");
    assert.ok(!document.querySelector("#pause-overlay").hidden, "pause overlay visible");
    key("KeyP", "keydown"); key("KeyP", "keyup");
    await wait(250);
    assert.strictEqual(RED.mode, "playing", "P resumes");
    console.log("  ok  pause/resume");

    // touch-style dash press via the on-screen button element
    const dashBtn = document.querySelector('[data-action="dash"]');
    assert.ok(dashBtn, "dash touch button exists");
    dashBtn.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    await wait(400);
    dashBtn.dispatchEvent(new window.MouseEvent("pointerup", { bubbles: true, cancelable: true }));
    assert.ok(isFinite(RED.state.player.x), "player finite after touch dash");
    console.log("  ok  touch dash button wired");

    await wait(600);
    assert.ok(totalCalls > 3000, "steady draw calls over time (total=" + totalCalls + ")");
    assert.deepStrictEqual(errors, [], "no uncaught window errors: " + errors.join(" | "));
    console.log("  ok  no window errors; total canvas calls=" + totalCalls +
        " top=" + Object.entries(calls).sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e.join(":")).join(" "));

    console.log("\ndom-smoke passed");
    window.close();
    process.exit(0);
})().catch(e => {
    console.error("FAIL dom-smoke: " + e.message);
    process.exit(1);
});
