/* RED — vendored shader asset tests.
 * Loads the two WebGL effect files in a VM sandbox (no DOM needed — both
 * guard on `typeof document`) and verifies the APIs the engine relies on:
 *   flame:  WebGLRealisticFireChar + ANIMATIONS {idle,walk,run,dash,jump,
 *           fall,crouch,hit}, every pose returning finite numbers.
 *   button: WebGLPainterlyFlameButton constructor surface.
 * Run: node tests/vendor.test.js */
"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

function loadVendor(file) {
    const code = fs.readFileSync(path.join(__dirname, "..", "vendor", file), "utf8");
    const sandbox = { console, Math, Float32Array };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: file });
    return sandbox;
}

const flameSandbox = loadVendor("flame-character.js");
const Fire = flameSandbox.WebGLRealisticFireChar;
assert.strictEqual(typeof Fire, "function", "WebGLRealisticFireChar must be a constructor");

const names = Object.keys(Fire.ANIMATIONS).sort();
assert.deepStrictEqual(names, ["crouch", "dash", "fall", "hit", "idle", "jump", "run", "walk"],
    "all 8 flame animations present, got: " + names.join(","));

const POSE_KEYS = ["posX", "posY", "windX", "windY", "turbAmp", "turbSpeed", "swirl",
    "compaction", "coreBoost", "wake", "jet", "baseVapor", "hitImpulse", "hitSmoke",
    "hitStrength", "emberIntensity"];
for (const name of names) {
    const fn = Fire.ANIMATIONS[name];
    assert.strictEqual(typeof fn, "function", name + " is a function");
    for (const t of [0, 0.13, 0.57, 1.21, 3.9]) {
        const pose = fn(t);
        for (const k of POSE_KEYS) {
            assert.ok(isFinite(pose[k]), name + "(" + t + ")." + k + " must be finite, got " + pose[k]);
        }
    }
}
console.log("  ok  flame character: 8 animations x pose keys all finite");

const buttonSandbox = loadVendor("flame-button.js");
const Btn = buttonSandbox.WebGLPainterlyFlameButton;
assert.strictEqual(typeof Btn, "function", "WebGLPainterlyFlameButton must be a constructor");
assert.ok(Btn.prototype, "button prototype exists");
assert.strictEqual(typeof Btn.prototype.triggerBurst, "function", "triggerBurst() exists (used on game-over)");
assert.strictEqual(typeof Btn.prototype.destroy, "function", "destroy() exists");
console.log("  ok  flame button: constructor + triggerBurst present");

console.log("\nvendor tests passed");
