/* ============================================================================
 * RED engine — util.js
 * Small deterministic helpers shared by the simulation, renderer and tests.
 * No DOM, no rendering: everything here is pure and node-testable.
 * ============================================================================ */
(function (global) {
    "use strict";

    function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function sign(v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }
    function smoothstep(edge0, edge1, x) {
        var t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }
    /** Frame-rate independent exponential approach (used for camera/springs). */
    function damp(current, target, lambda, dt) {
        return lerp(current, target, 1 - Math.exp(-lambda * dt));
    }

    /** Seeded PRNG (mulberry32) so the painted world is identical every load. */
    function rng(seed) {
        var a = (seed >>> 0) || 1;
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    function randRange(rand, lo, hi) { return lo + rand() * (hi - lo); }
    function randInt(rand, lo, hi) { return Math.floor(randRange(rand, lo, hi + 1)); }
    function pick(rand, arr) { return arr[Math.floor(rand() * arr.length) % arr.length]; }

    function aabbOverlap(a, b) {
        return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    }
    function formatTime(seconds) {
        var s = Math.max(0, Math.floor(seconds));
        var m = Math.floor(s / 60);
        var r = s % 60;
        return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
    }

    var Util = {
        clamp: clamp, lerp: lerp, sign: sign, smoothstep: smoothstep, damp: damp,
        rng: rng, randRange: randRange, randInt: randInt, pick: pick,
        aabbOverlap: aabbOverlap, formatTime: formatTime,
        TAU: Math.PI * 2
    };

    if (typeof module !== "undefined" && module.exports) { module.exports = Util; }
    global.RedUtil = Util;
})(typeof window !== "undefined" ? window : this);
