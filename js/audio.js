/* ============================================================================
 * RED engine — audio.js
 * Procedural WebAudio soundscape: no audio assets to ship/load.
 *   - looping filtered-noise beds for rain and wind (gains follow weather)
 *   - a soft constant fire bed + randomised crackle pops (the flame itself)
 *   - small synthesised one-shots: pickup, hit, dash, doused moth, gutter-out
 * Everything is created lazily on the first user gesture (autoplay policy)
 * and every entry point is guarded so audio can never break the game.
 * ============================================================================ */
(function (global) {
    "use strict";

    function createAudio() {
        var ctx = null;
        var master = null;
        var rainGain = null, windGain = null, fireGain = null;
        var noiseBuf = null;
        var muted = false;
        var crackleTimer = 0.2;
        var weatherIntensity = 0;
        var gustStrength = 0;
        var fireProximity = 0.4;

        function makeNoiseBuffer(c) {
            var len = c.sampleRate * 2;
            var buf = c.createBuffer(1, len, c.sampleRate);
            var data = buf.getChannelData(0);
            var last = 0;
            for (var i = 0; i < len; i++) {
                var white = Math.random() * 2 - 1;
                // lightly browned noise sits better under a painted scene
                last = (last + 0.02 * white) / 1.02;
                data[i] = (white * 0.55 + last * 3.2) * 0.7;
            }
            return buf;
        }

        function loopNoise(filterType, freq, q) {
            var src = ctx.createBufferSource();
            src.buffer = noiseBuf;
            src.loop = true;
            var filter = ctx.createBiquadFilter();
            filter.type = filterType;
            filter.frequency.value = freq;
            filter.Q.value = q || 0.6;
            var gain = ctx.createGain();
            gain.gain.value = 0;
            src.connect(filter); filter.connect(gain); gain.connect(master);
            src.start();
            return gain;
        }

        function unlock() {
            try {
                if (!ctx) {
                    var AC = global.AudioContext || global.webkitAudioContext;
                    if (!AC) return false;
                    ctx = new AC();
                    master = ctx.createGain();
                    master.gain.value = muted ? 0 : 0.85;
                    master.connect(ctx.destination);
                    noiseBuf = makeNoiseBuffer(ctx);
                    rainGain = loopNoise("bandpass", 1100, 0.45);
                    windGain = loopNoise("lowpass", 380, 0.4);
                    fireGain = loopNoise("lowpass", 620, 0.5);
                }
                if (ctx.state === "suspended") ctx.resume();
                return true;
            } catch (e) {
                return false;
            }
        }

        function noiseBurst(duration, filterType, freqFrom, freqTo, peak, when) {
            if (!ctx) return;
            try {
                var t0 = ctx.currentTime + (when || 0);
                var src = ctx.createBufferSource();
                src.buffer = noiseBuf;
                src.playbackRate.value = 0.8 + Math.random() * 0.5;
                var filter = ctx.createBiquadFilter();
                filter.type = filterType;
                filter.frequency.setValueAtTime(freqFrom, t0);
                filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), t0 + duration);
                var gain = ctx.createGain();
                gain.gain.setValueAtTime(0, t0);
                gain.gain.linearRampToValueAtTime(peak, t0 + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
                src.connect(filter); filter.connect(gain); gain.connect(master);
                src.start(t0);
                src.stop(t0 + duration + 0.05);
            } catch (e) { /* audio must never break gameplay */ }
        }

        function tone(freqFrom, freqTo, duration, type, peak, delay) {
            if (!ctx) return;
            try {
                var t0 = ctx.currentTime + (delay || 0);
                var osc = ctx.createOscillator();
                osc.type = type || "sine";
                osc.frequency.setValueAtTime(freqFrom, t0);
                osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t0 + duration);
                var gain = ctx.createGain();
                gain.gain.setValueAtTime(0, t0);
                gain.gain.linearRampToValueAtTime(peak, t0 + 0.012);
                gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
                osc.connect(gain); gain.connect(master);
                osc.start(t0);
                osc.stop(t0 + duration + 0.05);
            } catch (e) { /* ignore */ }
        }

        function crackle(dt) {
            if (!ctx || muted) return;
            crackleTimer -= dt;
            if (crackleTimer <= 0) {
                crackleTimer = 0.05 + Math.random() * 0.35;
                var heat = 0.25 + fireProximity * 0.75;
                noiseBurst(0.03 + Math.random() * 0.05, "bandpass",
                    1400 + Math.random() * 2600, 900, (0.04 + Math.random() * 0.1) * heat);
            }
        }

        function update(dt) {
            if (!ctx) return;
            try {
                var t = ctx.currentTime;
                rainGain.gain.setTargetAtTime(weatherIntensity * 0.16, t, 0.4);
                windGain.gain.setTargetAtTime(0.015 + gustStrength * 0.22 + weatherIntensity * 0.02, t, 0.3);
                fireGain.gain.setTargetAtTime(0.02 + fireProximity * 0.05, t, 0.5);
                crackle(dt);
            } catch (e) { /* ignore */ }
        }

        return {
            unlock: unlock,
            update: update,
            setWeather: function (intensity, gust) {
                weatherIntensity = Math.max(0, Math.min(1, intensity || 0));
                gustStrength = Math.max(0, Math.min(1, gust || 0));
            },
            setFireProximity: function (v) { fireProximity = Math.max(0, Math.min(1, v)); },
            setMuted: function (m) {
                muted = !!m;
                if (master) {
                    try { master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.05); } catch (e) { /* ignore */ }
                }
            },
            isMuted: function () { return muted; },
            pickup: function () {
                tone(620, 940, 0.16, "triangle", 0.12);
                tone(1240, 1560, 0.22, "sine", 0.07, 0.06);
            },
            hit: function () {
                noiseBurst(0.28, "lowpass", 900, 160, 0.32);
                tone(160, 70, 0.25, "sine", 0.22);
            },
            dash: function () {
                noiseBurst(0.22, "bandpass", 500, 2400, 0.16);
            },
            mothDoused: function () {
                noiseBurst(0.35, "lowpass", 1200, 220, 0.22);
                tone(480, 140, 0.3, "triangle", 0.14);
            },
            gustWarn: function () {
                noiseBurst(0.9, "bandpass", 300, 700, 0.10);
            },
            extinguish: function () {
                noiseBurst(1.4, "highpass", 800, 2400, 0.2);
                tone(320, 48, 1.1, "sine", 0.18);
            },
            ignite: function () {
                noiseBurst(0.5, "bandpass", 300, 1800, 0.22);
                tone(220, 440, 0.4, "triangle", 0.1);
            }
        };
    }

    var AudioEngine = { createAudio: createAudio };
    global.RedAudio = AudioEngine;
})(typeof window !== "undefined" ? window : this);
