/* ============================================================================
 * [VENDORED into RED with small fit tweaks: host is decorative VFX only
 *  (aria-hidden, no focus/tabindex) — the game engine owns all input.]====
 * WebGLRealisticFireChar — Painterly Impasto 2D WebGL Red & Blue Flame VFX
 * Single-pass 2D shader blending realistic combustion structure (dim fuel
 * pocket, cerulean reaction shell, violet radical seam, soot wisps) with
 * flow-aligned oil-brushstroke dabs, bristle ridge relief, dry-brush tips,
 * directional hit smear, and velocity-oriented tapered ember flicks.
 * Usage:
 *   const fire = new WebGLRealisticFireChar(document.getElementById("host"), {
 *       initialAnim: "idle", // idle | walk | run | dash | jump | fall | crouch | hit
 *       facing: 1,           // +1 right | -1 left
 *       clickToHit: true,
 *       onAnimationChange: (name) => {},
 *       onHit: () => {}
 *   });
 *   fire.setAnimation("run");
 *   fire.triggerHit(); // directional wind gust + soot + ballistic embers
 * ============================================================================ */
(function (global) {
    "use strict";

    function ensureStyles() {
        if (typeof document === "undefined" || document.getElementById("fl-fire-styles")) return;
        const style = document.createElement("style");
        style.id = "fl-fire-styles";
        style.textContent = ".fl-fire-host{position:relative;width:100%;height:100%;cursor:pointer;touch-action:manipulation;}.fl-fire-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;}";
        document.head.appendChild(style);
    }

    // Divided modular realistic flame character animations registry
    const ANIMATIONS = {
        idle: function (t) {
                    const breath = Math.sin(t * 2.1);
                    const sway = Math.sin(t * 1.15) * 0.045 + Math.sin(t * 2.7) * 0.018;
                    return {
                        posX: 0.0,
                        posY: 0.015 * Math.sin(t * 1.7),
                        windX: sway,
                        windY: 0.06 * breath,
                        turbAmp: 0.94 + 0.06 * breath,
                        turbSpeed: 0.96,
                        swirl: 0.55 + 0.15 * Math.sin(t * 0.9),
                        compaction: 0.04 * (0.5 - 0.5 * breath),
                        coreBoost: 0.08 + 0.05 * Math.sin(t * 2.9),
                        wake: 0.0,
                        jet: 0.0,
                        baseVapor: 0.18 + 0.06 * Math.sin(t * 1.4),
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: 0.92
                    };
                },

        walk: function (t) {
                    const step = Math.sin(t * 5.6);
                    return {
                        posX: 0.04,
                        posY: 0.018 * Math.abs(step),
                        windX: -0.32 - 0.05 * Math.sin(t * 2.8),
                        windY: 0.04 * Math.cos(t * 5.6),
                        turbAmp: 1.02 + 0.05 * Math.abs(step),
                        turbSpeed: 1.18,
                        swirl: 0.72,
                        compaction: 0.04,
                        coreBoost: 0.14,
                        wake: 0.28 + 0.06 * Math.abs(step),
                        jet: 0.0,
                        baseVapor: 0.12,
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: 1.05
                    };
                },

        run: function (t) {
                    const stride = Math.sin(t * 9.8);
                    return {
                        posX: 0.08,
                        posY: 0.025 * Math.abs(stride),
                        windX: -0.68 - 0.08 * Math.sin(t * 4.9),
                        windY: 0.06 * Math.cos(t * 9.8),
                        turbAmp: 1.18,
                        turbSpeed: 1.52,
                        swirl: 0.90,
                        compaction: 0.10,
                        coreBoost: 0.30,
                        wake: 0.68 + 0.10 * Math.abs(stride),
                        jet: 0.14,
                        baseVapor: 0.08,
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: 1.30
                    };
                },

        dash: function (t) {
                    const ct = t % 1.05;
                    let posX = 0.0;
                    let windX = -0.18;
                    let turbAmp = 1.0;
                    let turbSpeed = 1.35;
                    let compaction = 0.12;
                    let coreBoost = 0.30;
                    let wake = 0.12;
                    let jet = 0.0;
                    let baseVapor = 0.0;
                    let emberIntensity = 1.15;

                    if (ct < 0.18) {
                        // Phase 1: press & pressurize blue core
                        const k = ct / 0.18;
                        const s = k * k * (3.0 - 2.0 * k);
                        posX = -0.06 * s;
                        windX = -0.12 + 0.16 * s;
                        compaction = 0.12 + 0.50 * s;
                        coreBoost = 0.30 + 0.62 * s;
                        baseVapor = 0.40 * s;
                    } else if (ct < 0.60) {
                        // Phase 2: horizontal surge + laminar afterburner jet
                        const k = (ct - 0.18) / 0.42;
                        const env = Math.sin(Math.min(1.0, k * 1.15) * Math.PI);
                        posX = -0.06 + 0.28 * Math.sin(k * Math.PI * 0.5);
                        windX = -0.96 - 0.18 * env;
                        turbAmp = 1.24;
                        turbSpeed = 1.92;
                        compaction = 0.22;
                        coreBoost = 0.85;
                        wake = 0.92;
                        jet = 0.94 * Math.max(0.25, env);
                        emberIntensity = 1.45;
                    } else {
                        // Phase 3: smooth recovery glide
                        const k = (ct - 0.60) / 0.45;
                        const d = 1.0 - k * k * (3.0 - 2.0 * k);
                        posX = 0.22 * d;
                        windX = -0.14 - 0.82 * d;
                        turbAmp = 0.96 + 0.28 * d;
                        turbSpeed = 1.02 + 0.88 * d;
                        compaction = 0.06 + 0.16 * d;
                        coreBoost = 0.10 + 0.72 * d;
                        wake = 0.84 * d;
                        jet = 0.26 * d * d;
                        emberIntensity = 0.98 + 0.44 * d;
                    }

                    return {
                        posX: posX,
                        posY: 0.0,
                        windX: windX,
                        windY: 0.0,
                        turbAmp: turbAmp,
                        turbSpeed: turbSpeed,
                        swirl: 0.95,
                        compaction: compaction,
                        coreBoost: coreBoost,
                        wake: wake,
                        jet: jet,
                        baseVapor: baseVapor,
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: emberIntensity
                    };
                },

        jump: function (t) {
                    const ct = t % 1.50;
                    let posY = 0.0;
                    let windX = -0.04;
                    let windY = 0.0;
                    let turbAmp = 1.0;
                    let turbSpeed = 1.15;
                    let swirl = 0.65;
                    let compaction = 0.0;
                    let coreBoost = 0.14;
                    let wake = 0.0;
                    let jet = 0.0;
                    let baseVapor = 0.10;
                    let emberIntensity = 1.05;

                    if (ct < 0.22) {
                        // Phase 1: low coil & gather heat at base
                        const k = ct / 0.22;
                        const s = k * k * (3.0 - 2.0 * k);
                        posY = -0.04 * s;
                        compaction = 0.48 * s;
                        coreBoost = 0.14 + 0.56 * s;
                        baseVapor = 0.62 * s;
                    } else if (ct < 0.64) {
                        // Phase 2: upward ignition blast (keep |windX| < 0.35 for vertical jet)
                        const k = (ct - 0.22) / 0.42;
                        const s = 1.0 - (1.0 - k) * (1.0 - k);
                        posY = -0.04 + 0.44 * s;
                        windY = -0.58 * (1.0 - k * 0.45);
                        turbAmp = 1.14;
                        turbSpeed = 1.58;
                        compaction = 0.12;
                        coreBoost = 0.72 * (1.0 - k * 0.35);
                        wake = 0.58 * (1.0 - k * 0.35);
                        jet = 0.96 * Math.sin(Math.min(1.0, k * 1.1) * Math.PI);
                        baseVapor = 0.18 * (1.0 - k);
                        emberIntensity = 1.38;
                    } else if (ct < 0.94) {
                        // Phase 3: calm buoyant apex swirl
                        const k = (ct - 0.64) / 0.30;
                        posY = 0.40 + 0.04 * Math.sin(k * Math.PI);
                        windX = -0.06 * Math.sin(k * Math.PI);
                        windY = -0.10 * (1.0 - k) + 0.18 * k;
                        turbAmp = 0.96;
                        turbSpeed = 1.02;
                        swirl = 1.12;
                        coreBoost = 0.26;
                        wake = 0.12;
                        emberIntensity = 1.05;
                    } else if (ct < 1.28) {
                        // Phase 4: descent slipstream
                        const k = (ct - 0.94) / 0.34;
                        const s = k * k;
                        posY = 0.40 * (1.0 - s);
                        windY = -0.48 * s;
                        turbAmp = 1.16;
                        turbSpeed = 1.44;
                        swirl = 0.85;
                        wake = 0.48 * s;
                        emberIntensity = 1.20;
                    } else {
                        // Phase 5: soft landing heat-vapor settle
                        const k = (ct - 1.28) / 0.22;
                        const d = 1.0 - k;
                        compaction = 0.32 * d;
                        coreBoost = 0.12 + 0.26 * d;
                        baseVapor = 0.72 * d;
                        emberIntensity = 1.02 + 0.20 * d;
                    }

                    return {
                        posX: 0.0,
                        posY: posY,
                        windX: windX,
                        windY: windY,
                        turbAmp: turbAmp,
                        turbSpeed: turbSpeed,
                        swirl: swirl,
                        compaction: compaction,
                        coreBoost: coreBoost,
                        wake: wake,
                        jet: jet,
                        baseVapor: baseVapor,
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: emberIntensity
                    };
                },

        fall: function (t) {
                    const flutter = Math.sin(t * 7.6);
                    return {
                        posX: 0.0,
                        posY: 0.08 + 0.02 * Math.sin(t * 3.1),
                        windX: 0.09 * flutter,
                        windY: -0.82,
                        turbAmp: 1.20 + 0.08 * Math.abs(flutter),
                        turbSpeed: 1.56,
                        swirl: 1.04,
                        compaction: 0.04,
                        coreBoost: 0.22,
                        wake: 0.72,
                        jet: 0.0,
                        baseVapor: 0.0,
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: 1.26
                    };
                },

        crouch: function (t) {
                    const simmer = Math.sin(t * 3.2);
                    return {
                        posX: 0.0,
                        posY: -0.06 + 0.008 * simmer,
                        windX: 0.02 * Math.sin(t * 1.9),
                        windY: 0.02,
                        turbAmp: 0.78 + 0.04 * simmer,
                        turbSpeed: 0.86,
                        swirl: 0.48,
                        compaction: 0.72,
                        coreBoost: 0.56 + 0.08 * simmer,
                        wake: 0.0,
                        jet: 0.0,
                        baseVapor: 0.84 + 0.10 * simmer,
                        hitImpulse: 0.0,
                        hitSmoke: 0.0,
                        hitStrength: 0.0,
                        emberIntensity: 0.78
                    };
                },

        hit: function (t) {
                    const ct = t % 1.25;
                    const riseImp = Math.min(1.0, ct / 0.07);
                    const decayImp = Math.max(0.0, 1.0 - Math.max(0.0, ct - 0.06) / 0.52);
                    const hitImpulse = riseImp * decayImp * decayImp;

                    const riseSmk = Math.min(1.0, Math.max(0.0, ct - 0.03) / 0.22);
                    const decaySmk = Math.max(0.0, 1.0 - Math.max(0.0, ct - 0.24) / 0.90);
                    const hitSmoke = riseSmk * decaySmk * (3.0 - 2.0 * decaySmk);

                    const coreDip = ct < 0.22 ? -0.34 * (1.0 - ct / 0.22) : 0.44 * Math.sin(Math.min(1.0, (ct - 0.22) / 0.55) * Math.PI);

                    return {
                        posX: -0.10 * hitImpulse,
                        posY: 0.02 * hitImpulse,
                        windX: -0.58 * hitImpulse,
                        windY: 0.08 * hitSmoke,
                        turbAmp: 1.0 + 0.46 * hitImpulse,
                        turbSpeed: 1.0 + 0.78 * hitImpulse,
                        swirl: 0.62 + 0.48 * hitSmoke,
                        compaction: 0.26 * hitImpulse,
                        coreBoost: Math.max(-0.32, 0.12 + coreDip),
                        wake: 0.45 * hitImpulse,
                        jet: 0.0,
                        baseVapor: 0.24 * hitSmoke,
                        hitImpulse: hitImpulse,
                        hitSmoke: hitSmoke,
                        hitStrength: 1.0,
                        emberIntensity: 1.0 + 0.42 * hitImpulse
                    };
                }
    };

    const VERTEX_SHADER_SOURCE = "attribute vec2 a_pos;\nvoid main() {\n    gl_Position = vec4(a_pos, 0.0, 1.0);\n}";

    const FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform vec2  u_res;          // Drawing buffer px\nuniform float u_scale;        // Device px per logical unit\nuniform float u_time;         // Elapsed seconds\nuniform float u_facing;       // +1 right | -1 left\n\nuniform vec2  u_pos;          // Subtle center offset\nuniform vec2  u_wind;         // x: horizontal shear, y: vertical draft\nuniform vec4  u_flameCtrl;    // x:turbAmp, y:turbSpeed, z:swirl, w:compaction\nuniform vec4  u_vfxCtrl;      // x:coreBoost, y:wake, z:jet, w:baseVapor\nuniform vec4  u_hitCtrl;      // x:hitImpulse, y:hitSmoke, z:hitTime, w:hitStrength\nuniform float u_emberInt;\nuniform float u_hitSeed;\n\n// Spec-safe reversed smoothstep (avoids edge0 > edge1 UB on mobile/Safari WebGL1)\nfloat rstep(float lo, float hi, float x) {\n    return 1.0 - smoothstep(lo, hi, x);\n}\n\n// Subtle soft-stepped oil-paint value plane modulation (zero cartoon harshness)\nfloat paintBand(float v, float steps, float strength) {\n    float q = floor(v * steps + 0.35) / steps;\n    return mix(v, clamp(q, 0.0, 1.0), strength);\n}\n\n// Precision-safe 2D hash (Dave Hoskins — zero stripes in WebGL1)\nfloat hash21(vec2 p) {\n    vec3 p3 = fract(vec3(p.xyx) * 0.1031);\n    p3 += dot(p3, p3.yzx + 33.33);\n    return fract((p3.x + p3.y) * p3.z);\n}\n\n// Fast smooth cubic 2D value noise (4 hashes total)\nfloat vnoise2(vec2 p) {\n    vec2 i = floor(p);\n    vec2 f = fract(p);\n    vec2 u = f * f * (3.0 - 2.0 * f);\n    float a = hash21(i);\n    float b = hash21(i + vec2(1.0, 0.0));\n    float c = hash21(i + vec2(0.0, 1.0));\n    float d = hash21(i + vec2(1.0, 1.0));\n    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);\n}\n\n// Unrolled 3-octave 2D FBM for silky fluid curl & flame advection\nfloat fbm2_3(vec2 p) {\n    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);\n    float v = 0.52 * vnoise2(p);\n    p = m * p * 2.06 + vec2(1.9, 3.7);\n    v += 0.30 * vnoise2(p);\n    p = m * p * 2.08 + vec2(4.3, 1.4);\n    v += 0.18 * vnoise2(p);\n    return v;\n}\n\n// Unrolled 2-octave 2D FBM for secondary eddies & smeared smoke\nfloat fbm2_2(vec2 p) {\n    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);\n    float v = 0.62 * vnoise2(p);\n    p = m * p * 2.08 + vec2(3.1, 2.3);\n    v += 0.38 * vnoise2(p);\n    return v;\n}\n\n// Tapered velocity-aligned oil-brush ember fleck SDF\nfloat brushFleck(vec2 delta, vec2 vel, float lenBase, float widBase) {\n    float spd = max(length(vel), 0.001);\n    vec2 fwd = vel / spd;\n    vec2 side = vec2(-fwd.y, fwd.x);\n    float ax = dot(delta, fwd);\n    float ay = dot(delta, side);\n    // Slightly wider hot front nose tapering cleanly to a fine dry brush tail\n    float tailT = clamp((ax + lenBase * 1.45) / max(lenBase * 2.25, 0.001), 0.0, 1.0);\n    float w = widBase * mix(0.28, 1.18, smoothstep(0.0, 0.72, tailT)) * rstep(0.82, 1.0, tailT);\n    float nTail = ax < 0.0 ? ax / max(lenBase * 1.45, 0.001) : ax / max(lenBase * 0.75, 0.001);\n    float nSide = ay / max(w, 0.0014);\n    float d2 = nTail * nTail + nSide * nSide;\n    return exp(-d2 * 2.4) + exp(-sqrt(d2) * 2.2) * 0.16;\n}\n\n// 3D tumbling chiseled painted flake (no atan, spec-safe foreshortening)\nfloat tumbleFlake(vec2 delta, float ang, float lenBase, float widBase, float tilt, float softGlow) {\n    float ca = cos(ang);\n    float sa = sin(ang);\n    vec2 lp = vec2(ca * delta.x + sa * delta.y, -sa * delta.x + ca * delta.y);\n    float squash = mix(0.26, 1.0, abs(cos(tilt)));\n    float ax = abs(lp.x) / max(lenBase, 0.0012);\n    float ay = abs(lp.y) / max(widBase * squash, 0.0010);\n    float chip = ax * 0.72 + ay * 0.68 + max(ax, ay) * 0.32;\n    return rstep(0.52, 1.14, chip) + exp(-(ax * ax + ay * ay) * 2.2) * softGlow;\n}\n\n// Tiny fast-rising incandescent micro-spark aligned with convection flow\nfloat microSpark(vec2 delta, vec2 vel, float rad) {\n    float spd = max(length(vel), 0.001);\n    vec2 fwd = vel / spd;\n    vec2 side = vec2(-fwd.y, fwd.x);\n    float ax = dot(delta, fwd) / max(rad * 1.9, 0.0012);\n    float ay = dot(delta, side) / max(rad * 0.9, 0.0010);\n    float d2 = ax * ax + ay * ay;\n    return exp(-d2 * 2.8) + exp(-d2 * 0.65) * 0.24;\n}\n\nvoid main() {\n    vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / max(u_scale, 1.0);\n\n    // Ultra-fast outer reject for distant blank canvas pixels\n    if (abs(p.x - u_pos.x) > 1.88 || p.y - u_pos.y < -1.16 || p.y - u_pos.y > 1.38) {\n        gl_FragColor = vec4(0.0);\n        return;\n    }\n\n    float turbAmp     = u_flameCtrl.x;\n    float turbSpeed   = u_flameCtrl.y;\n    float swirl       = u_flameCtrl.z;\n    float compaction  = u_flameCtrl.w;\n\n    float coreBoost   = u_vfxCtrl.x;\n    float wake        = u_vfxCtrl.y;\n    float jet         = u_vfxCtrl.z;\n    float baseVapor   = u_vfxCtrl.w;\n\n    float hitImp      = u_hitCtrl.x;\n    float hitSmoke    = u_hitCtrl.y;\n    float hitTime     = u_hitCtrl.z;\n    float hitStrength = u_hitCtrl.w;\n\n    vec2 q = p - vec2(u_pos.x, u_pos.y - 0.44);\n    float hitDir = -u_facing;\n\n    vec3 light = vec3(0.0);\n    float fireAlpha = 0.0;\n\n    // Soft dual-tone atmospheric glaze around the combustion spine\n    vec2 dUp = (p - vec2(u_pos.x + u_wind.x * 0.14, u_pos.y + 0.10)) * vec2(1.20, 0.88);\n    vec2 dLo = (p - vec2(u_pos.x, u_pos.y - 0.25)) * vec2(1.18, 1.24);\n    float breath = 0.94 + 0.06 * sin(u_time * 3.4);\n    float haloDip = clamp(1.0 - hitImp * 0.28 + coreBoost * 0.14, 0.45, 1.35);\n    vec3 halo = (vec3(0.46, 0.038, 0.034) * exp(-dot(dUp, dUp) * 3.1)\n               + vec3(0.038, 0.20, 0.72) * exp(-dot(dLo, dLo) * 4.6) * (0.76 + coreBoost * 0.50)) * 0.36 * breath * haloDip;\n    light += halo;\n    fireAlpha = clamp(max(halo.r, max(halo.g, halo.b)) * 0.85, 0.0, 0.38);\n\n    // Tight bounding box: ONLY evaluate 2D FBM & bristle noise inside actual flame bounds\n    float boxW = 0.98 + abs(u_wind.x) * 0.68 + jet * 0.36 + hitImp * 0.58 + hitSmoke * 0.76;\n    float boxBot = -0.34 - jet * 0.54;\n    if (abs(q.x - u_wind.x * 0.24 - hitDir * hitImp * 0.18) < boxW && q.y > boxBot && q.y < 1.38) {\n        float maxH = 1.06 - compaction * 0.22 - hitImp * 0.14 + max(u_wind.y, 0.0) * 0.06;\n        float hPos = max(q.y / max(maxH, 0.45), 0.0);\n\n        // Smooth wind shear + hit gust lean (lever-arm-free curve space)\n        float shearC = min(hPos, 1.35);\n        shearC *= shearC;\n        float shearX = u_wind.x * 0.48 * shearC + hitImp * 0.46 * sin(min(hPos, 1.15) * 1.45) * hitDir;\n        vec2 sq = vec2(q.x - shearX, q.y + abs(u_wind.x) * 0.10 * shearC + hitImp * 0.06 * shearC);\n\n        // Helical convection curve + asymmetric shoulder drift\n        float ft = u_time * (1.72 * turbSpeed);\n        float twist = sin(hPos * 3.15 - u_time * (1.15 + swirl * 0.92)) * (0.048 + swirl * 0.032) * hPos;\n        float asymWave = sin(hPos * 3.4 - ft * 1.08) * (0.022 + 0.044 * hPos);\n\n        // Primary fluid FBM field (steady spatial wind offset prevents jitter)\n        vec2 uv = vec2((sq.x + twist + asymWave) * 2.85 - u_wind.x * 0.34 * hPos, sq.y * 1.98 - ft);\n        float n1 = fbm2_3(uv);\n        float n2 = fbm2_2(uv * 1.94 + vec2(n1 * 1.32 - 0.66, -ft * 0.58));\n        float detail = n1 * 0.42 + n2 * 0.58;\n\n        // =====================================================================\n        // FLOW-ALIGNED IMPASTO BRUSHSTROKE FIELD\n        // Lever-arm-free coordinates follow the un-sheared curved spine so\n        // brushstrokes sweep effortlessly along wind, dash, swirl & hit arcs.\n        // =====================================================================\n        float fan = 1.0 / (0.86 + 0.50 * smoothstep(0.0, 0.92, hPos));\n        float bAcross = (sq.x + twist * 0.72 + (n1 - 0.5) * (0.075 + 0.16 * hPos)) * fan;\n        float bAlong  = sq.y * 1.04;\n\n        // Chunky loaded brush dabs carving overlapping tongues\n        float macroDab = vnoise2(vec2(bAcross * 8.2 + (n1 - 0.5) * 1.15, bAlong * 1.95 - ft * 0.92));\n\n        // Fine flat-bristle grooves + 1-tap perpendicular slope for thick oil relief\n        vec2 bUV = vec2(bAcross * 25.0 + (n2 - 0.5) * 0.85, bAlong * 2.95 - ft * 1.38);\n        float br0   = vnoise2(bUV);\n        float brOff = vnoise2(bUV + vec2(0.36, 0.0));\n        float fineHair = vnoise2(vec2(bAcross * 48.0 + (n1 - 0.5) * 1.05, bAlong * 2.25 - ft * 1.72));\n\n        float bristle = smoothstep(0.16, 0.86, br0 * 0.58 + fineHair * 0.42);\n        // Subtle directional normal across each oil bristle ridge (upper-left warm graze)\n        float ridge = clamp((brOff - br0) * 3.8, -1.0, 1.0);\n\n        // Turbulent domain warp shaped by sweeping brush dabs\n        float warp = (0.036 + 0.255 * pow(max(hPos, 0.0001), 1.15)) * turbAmp;\n        float wx = sq.x + asymWave + (n1 - 0.5) * warp * 1.24 + (n2 - 0.5) * warp * 0.62 + (macroDab - 0.5) * warp * 0.34;\n        float wy = sq.y + (macroDab - 0.48) * warp * 0.34;\n\n        float hNorm = clamp((wy + 0.07) / max(maxH, 0.45), 0.0, 1.42);\n        float hLoc  = clamp(hNorm, 0.0, 1.0);\n\n        // Asymmetric Kelvin-Helmholtz shoulder licks breaking teardrop symmetry\n        float lickL = smoothstep(0.16, 0.56, hNorm) * rstep(0.36, 0.88, hNorm) * max(0.0, sin(ft * 1.24 - hPos * 3.9 + 0.9)) * 0.23;\n        float lickR = smoothstep(0.12, 0.50, hNorm) * rstep(0.32, 0.84, hNorm) * max(0.0, sin(ft * 1.42 - hPos * 3.5 + 3.7)) * 0.23;\n        wx += (lickR - lickL) * 0.42;\n\n        float belly = (0.60 + 0.52 * smoothstep(-0.04, 0.23, hNorm)) * (1.0 + (lickL + lickR) * 0.64);\n        float taper = pow(max(1.0 - clamp(hNorm * 0.89, 0.0, 0.999), 0.0001), 0.80);\n        // Volume-conserving compaction: crouching/coiling widens dome slightly instead of losing mass\n        float halfW = (0.315 + compaction * 0.068) * belly * taper;\n        float topFade = rstep(0.62, 1.13, hNorm + (n2 - 0.5) * 0.22 + (macroDab - 0.5) * 0.14);\n\n        float r = abs(wx) / max(halfW, 0.022);\n        // Scalloped bristle-aligned root tongues (zero extra noise fetches)\n        float rootScallop = (br0 - 0.5) * 0.065 + (macroDab - 0.5) * 0.045;\n        float baseCap = smoothstep(-0.17, 0.07, wy + rootScallop * (0.45 + 0.55 * r));\n        float dome = sqrt(max(0.0, 1.0 - min(r * r, 1.0)));\n\n        // Dry-brush break: rich loaded paint at root/core; separated hairs at tips & edges\n        float dryZone = smoothstep(0.38, 0.98, hNorm) * 0.68 + smoothstep(0.48, 1.06, r) * 0.58;\n        float dryCut  = smoothstep(0.08 + dryZone * 0.34, 0.54 + dryZone * 0.26, bristle * 0.68 + macroDab * 0.40);\n        float brushEdge = mix(1.0, dryCut, clamp(dryZone * 0.95, 0.18, 0.95));\n\n        // Hollow upper combustion sheet: translucent openings inside crimson veil\n        float hollow = mix(1.0, smoothstep(0.18, 0.72, n1 * 0.52 + macroDab * 0.48), smoothstep(0.32, 0.90, hNorm) * 0.62);\n\n        // Main crimson painted outer mantle + recessed back depth veil\n        float outerDens = rstep(0.14, 1.12, r + (0.48 - detail) * (0.28 + 0.46 * hNorm) + (0.45 - macroDab) * 0.20);\n        outerDens *= baseCap * topFade * brushEdge * hollow * mix(0.68, 1.24, smoothstep(0.22, 0.80, macroDab * 0.48 + n2 * 0.52));\n\n        float backR = abs(wx - sin(hPos * 3.85 - ft * 0.74) * 0.056 * hPos) / max(halfW * 1.18, 0.028);\n        float backVeil = rstep(0.20, 1.12, backR + (0.48 - n1) * (0.34 + 0.44 * hNorm));\n        backVeil *= baseCap * rstep(0.56, 1.16, hNorm) * mix(0.55, 1.0, bristle) * 0.56;\n\n        // Detached curling dry-brush flamelet rising off the upper crown\n        float detT = fract(ft * 0.34 + 0.28);\n        float detY = mix(0.75, 1.18, detT) * maxH;\n        float detHFrac = min(detY / max(maxH, 0.45), 1.35);\n        float detX = u_wind.x * 0.48 * detHFrac * detHFrac + sin(detT * 5.2 + u_time * 1.75) * 0.095;\n        vec2 dp = q - vec2(detX, detY);\n        float detLife = smoothstep(0.0, 0.20, detT) * rstep(0.32, 1.0, detT);\n        float detD = length(vec2(dp.x / mix(0.092, 0.024, detT), dp.y / (0.16 + 0.08 * detT)));\n        float detDens = rstep(0.20, 1.08, detD + (0.48 - macroDab) * 0.42) * detLife * dryCut * 0.88;\n        // Second smaller out-of-phase rising crown flamelet for organic rhythm\n        float detT2 = fract(ft * 0.43 + 0.76);\n        float detY2 = mix(0.68, 1.14, detT2) * maxH;\n        float detH2 = min(detY2 / max(maxH, 0.45), 1.35);\n        float detX2 = u_wind.x * 0.48 * detH2 * detH2 - sin(detT2 * 5.8 + u_time * 1.45) * 0.115 + 0.04;\n        vec2 dp2 = q - vec2(detX2, detY2);\n        float detLife2 = smoothstep(0.0, 0.22, detT2) * rstep(0.30, 1.0, detT2);\n        float detD2 = length(vec2(dp2.x / mix(0.066, 0.018, detT2), dp2.y / (0.12 + 0.06 * detT2)));\n        float detDens2 = rstep(0.22, 1.08, detD2 + (0.50 - n2) * 0.44) * detLife2 * dryCut * 0.78;\n        detDens = max(detDens, detDens2);\n\n        // Physical hit gust: directional palette-knife smear cavity carving the struck flank\n        float hitSmear = 0.0;\n        if (hitImp > 0.02) {\n            vec2 cav = (q - vec2(u_facing * 0.19, 0.32)) * vec2(0.88, 1.25);\n            float cd = length(cav);\n            float carve = rstep(0.07, 0.44, cd + (br0 - 0.5) * 0.18 + (n2 - 0.5) * 0.14) * hitImp;\n            outerDens *= (1.0 - carve * 0.84);\n            backVeil *= (1.0 - carve * 0.58);\n            detDens *= (1.0 - hitImp * 0.72);\n            // Bold dry-brush wind smear dragging warm crimson/soot downwind\n            vec2 smR = q - vec2(hitDir * (0.28 + (1.0 - hitImp) * 0.30), 0.34);\n            float smMask = exp(-(smR.x * smR.x * 2.2 + smR.y * smR.y * 12.5)) * smoothstep(-0.18, 0.10, smR.x * hitDir);\n            hitSmear = smMask * smoothstep(0.26, 0.82, br0 * 0.65 + fineHair * 0.35) * hitImp * 1.15;\n        }\n\n        // Realistic inner blue core: bright cerulean reaction shell around dim ultramarine pocket\n        // Subtle pilot re-ignition pulse right after the wind gust clears\n        float reignite = smoothstep(0.14, 0.30, hitTime) * rstep(0.32, 0.72, hitTime) * hitStrength;\n        float effCore = coreBoost + reignite * 0.24;\n        float bx = sq.x + (n1 - 0.5) * warp * 0.36 + twist * 0.32;\n        float coreHalfW = halfW * (0.55 + effCore * 0.13);\n        float coreTop = 0.59 + effCore * 0.15;\n        float coreR = abs(bx) / max(coreHalfW, 0.022);\n        float coreDome = sqrt(max(0.0, 1.0 - min(coreR * coreR, 1.0)));\n        float coreY = smoothstep(-0.14, 0.05, sq.y) * rstep(0.16, coreTop, hNorm);\n        float coreBristle = mix(0.76, 1.18, vnoise2(vec2(bx * 30.0, sq.y * 3.8 - ft * 1.48)));\n        float coreDens = rstep(0.16, 1.06, coreR + (n2 - 0.5) * 0.18 + (0.5 - macroDab) * 0.12) * coreY;\n        coreDens *= coreBristle * (0.92 + effCore * 0.42);\n        // Classic real premixed flame interior fuel pocket (slightly cooler dark indigo core center)\n        float fuelPocket = rstep(0.0, 0.72, coreR) * rstep(0.06, 0.38, hNorm) * baseCap;\n\n        // VFX: swept painterly wake ribbon (walk / run / dash / jump / fall)\n        if (wake > 0.02) {\n            vec2 wDir = normalize(vec2(u_wind.x - 0.001 * u_facing, u_wind.y < -0.25 ? 0.85 : 0.14));\n            vec2 rel = q - vec2(0.0, 0.22);\n            float along = dot(rel, wDir);\n            if (along > -0.05 && along < 1.14) {\n                float perp = abs(dot(rel, vec2(-wDir.y, wDir.x)));\n                float wWidth = 0.24 * rstep(0.0, 1.14, along) + 0.026;\n                if (perp < wWidth + 0.14) {\n                    // Stretched painterly drag lines along exact wake vector\n                    float wNoise = vnoise2(vec2(perp * 22.0, along * 3.1 - ft * 0.96));\n                    float wDens = rstep(0.01, wWidth, perp + (wNoise - 0.5) * 0.16);\n                    wDens *= smoothstep(-0.04, 0.16, along) * rstep(0.22, 1.12, along) * mix(0.45, 1.0, wNoise) * wake * 0.68;\n                    outerDens = max(outerDens, wDens * 0.90);\n                    coreDens = max(coreDens, wDens * 0.36 * rstep(0.10, 0.62, along));\n                }\n            }\n        }\n\n        // VFX: crisp laminar combustion jet cone (dash surge / jump ignition)\n        if (jet > 0.02) {\n            float isHoriz = smoothstep(0.35, 0.90, abs(u_wind.x));\n            vec2 jDir = normalize(mix(vec2(0.0, -1.0), vec2(-u_facing, -0.04), isHoriz));\n            vec2 jOrigin = mix(vec2(0.0, 0.04), vec2(-u_facing * 0.14, 0.22), isHoriz);\n            vec2 jr = q - jOrigin;\n            float ja = dot(jr, jDir);\n            if (ja > -0.02 && ja < 0.86) {\n                float jp = abs(dot(jr, vec2(-jDir.y, jDir.x)));\n                float jRad = mix(0.15, 0.02, clamp(ja / 0.86, 0.0, 1.0));\n                if (jp < jRad + 0.08) {\n                    float jNoise = vnoise2(vec2(jp * 24.0, ja * 3.6 - ft * 2.1));\n                    float jD = rstep(0.01, jRad, jp + (jNoise - 0.5) * 0.07) * (1.0 - ja / 0.86) * mix(0.65, 1.15, jNoise) * jet;\n                    coreDens = max(coreDens, jD * 0.88);\n                    outerDens = max(outerDens, jD * 0.44);\n                }\n            }\n        }\n\n        // VFX: subtle low brushed heat-vapor eddy hugging base (idle / crouch / landing)\n        float vaporSmoke = 0.0;\n        if (baseVapor > 0.02 && q.y > -0.18 && q.y < 0.18 && abs(q.x) < 0.68) {\n            float vR = (abs(q.x) - 0.28) / 0.24;\n            float vY = (q.y + 0.02) / 0.09;\n            float ringP = exp(-(vR * vR + vY * vY));\n            float vN = smoothstep(0.32, 0.80, vnoise2(vec2(q.x * 5.2, q.y * 12.0 - ft * 0.48)));\n            float vDens = ringP * vN * baseVapor * 0.48;\n            outerDens = max(outerDens, vDens * 0.52);\n            coreDens = max(coreDens, vDens * 0.36 * coreBoost);\n            vaporSmoke = vDens * 0.28;\n        }\n\n        // Natural dry-brushed soot wisps (tips + directional hit gust smoke)\n        float tipSoot = smoothstep(0.56, 1.06, hNorm) * smoothstep(0.28, 0.78, n1 * 0.55 + macroDab * 0.45) * dryCut * (1.0 - outerDens * 0.55) * topFade * 0.42;\n        float hitSoot = 0.0;\n        if (hitSmoke > 0.02) {\n            vec2 sqSmk = q - vec2(hitDir * (0.26 + hitSmoke * 0.28), 0.34 + (1.0 - hitSmoke) * 0.30);\n            float sD2 = dot(sqSmk, sqSmk);\n            if (sD2 < 0.74) {\n                float sBall = exp(-sD2 * 4.2) * rstep(0.22, 0.74, sD2);\n                float sTex = smoothstep(0.24, 0.78, fbm2_2(sqSmk * vec2(2.6, 5.2) - vec2(hitDir * u_time * 1.25, u_time * 1.55)));\n                hitSoot = sBall * sTex * hitSmoke * 1.24;\n            }\n        }\n        float smokeDens = tipSoot + vaporSmoke + hitSoot;\n\n        // 1) Recessed back crimson veil (matte blood-garnet swept paint underlayer)\n        vec3 veilCol = mix(vec3(0.20, 0.010, 0.018), vec3(0.84, 0.062, 0.036), smoothstep(0.08, 0.80, backVeil * 0.78 + macroDab * 0.36));\n        veilCol *= 0.86 + 0.24 * ridge;\n        float vA = clamp(backVeil * 0.78, 0.0, 1.0);\n        light = light * (1.0 - vA * 0.44) + veilCol * vA * 0.84;\n        fireAlpha = max(fireAlpha, vA);\n\n        // 2) Main sculpted crimson impasto mantle (rich cadmium/carmine/ochre oil strokes)\n        float combOuter = max(outerDens, detDens);\n        float detCool = detDens > outerDens ? 0.22 : 0.0;\n        float rHeatRaw = clamp(combOuter * (0.56 + 0.32 * dome) + detail * 0.30 + macroDab * 0.16 - hLoc * 0.24 - detCool, 0.0, 1.0);\n        float rHeat = paintBand(rHeatRaw, 5.5, 0.26);\n        vec3 rUmber  = vec3(0.14, 0.012, 0.018);\n        vec3 rGarnet = vec3(0.56, 0.022, 0.028);\n        vec3 rCadm   = vec3(1.02, 0.082, 0.038);\n        vec3 rScar   = vec3(1.58, 0.310, 0.055);\n        vec3 rOchre  = vec3(1.88, 0.840, 0.230);\n        vec3 redCol = mix(rUmber, rGarnet, smoothstep(0.04, 0.28, rHeat));\n        redCol = mix(redCol, rCadm, smoothstep(0.26, 0.56, rHeat));\n        redCol = mix(redCol, rScar, smoothstep(0.54, 0.80, rHeat));\n        redCol = mix(redCol, rOchre, smoothstep(0.78, 0.99, rHeat) * (1.0 - hLoc * 0.48));\n        // Physical oil-paint bristle relief lighting (raised edge glints, shadowed troughs)\n        redCol *= 0.82 + 0.30 * clamp(dome + (bristle - 0.45) * 0.42, 0.0, 1.0);\n        redCol += vec3(0.32, 0.10, 0.02) * max(ridge, 0.0) * smoothstep(0.22, 0.85, combOuter);\n        redCol *= 1.0 - max(-ridge, 0.0) * 0.20 * combOuter;\n        // Cerulean-to-crimson bounce lighting tying core & outer mantle into one volume\n        float blueBounce = exp(-(wx * wx * 5.8 + (hLoc - 0.26) * (hLoc - 0.26) * 16.0)) * rstep(0.06, 0.60, hLoc) * (0.72 + effCore * 0.45);\n        redCol += vec3(0.06, 0.22, 0.56) * blueBounce * 0.42 * combOuter;\n        // Windward impasto rim highlight along the oncoming flow edge\n        float flowX = u_wind.x + hitImp * hitDir * 0.78;\n        float windMag = smoothstep(0.12, 0.72, abs(flowX));\n        float windward = smoothstep(0.36, 0.88, r) * rstep(0.84, 1.08, r) * clamp(-wx * flowX * 3.8, 0.0, 1.0) * windMag;\n        redCol += mix(vec3(0.42, 0.14, 0.04), vec3(0.12, 0.44, 0.88), rstep(0.05, 0.42, hLoc)) * windward * combOuter * 0.85;\n        float mA = clamp(combOuter * 0.94, 0.0, 1.0);\n        light = light * (1.0 - mA * 0.60) + redCol * mA;\n        fireAlpha = max(fireAlpha, mA);\n\n        // 2b) Swept dry-brush crimson smear dragged downwind on hit gust\n        if (hitSmear > 0.01) {\n            vec3 smCol = mix(vec3(0.34, 0.024, 0.032), vec3(1.22, 0.18, 0.05), smoothstep(0.18, 0.85, hitSmear));\n            float smA = clamp(hitSmear * 0.72, 0.0, 0.82);\n            light = mix(light, smCol, smA * 0.85);\n            fireAlpha = max(fireAlpha, smA);\n        }\n\n        // 3) Subtle CH/C2 radical violet-indigo seam where blue core meets crimson mantle\n        float seam = clamp(coreDens * outerDens * 1.42, 0.0, 1.0);\n        light += vec3(0.30, 0.085, 0.68) * seam * (0.28 + 0.14 * bristle);\n\n        // 4) Realistic premixed sapphire/cerulean inner core with dim ultramarine fuel pocket\n        float bHeatRaw = clamp(coreDens * (0.64 + 0.30 * coreDome) + effCore * 0.22 - fuelPocket * 0.42, 0.0, 1.0);\n        float bHeat = paintBand(bHeatRaw, 4.5, 0.22);\n        vec3 bVoid   = vec3(0.028, 0.055, 0.30);\n        vec3 bPruss  = vec3(0.055, 0.230, 1.06);\n        vec3 bCerul  = vec3(0.190, 0.760, 1.62);\n        vec3 bIce    = vec3(1.260, 1.680, 2.26);\n        vec3 blueCol = mix(bVoid, bPruss, smoothstep(0.08, 0.38, bHeat));\n        blueCol = mix(blueCol, bCerul, smoothstep(0.36, 0.70, bHeat));\n        blueCol = mix(blueCol, bIce, smoothstep(0.68, 0.98, bHeat));\n        // Crisp painted bristle highlight on the glowing cerulean reaction edge\n        blueCol += vec3(0.06, 0.20, 0.34) * max(ridge, 0.0) * smoothstep(0.28, 0.85, coreDens);\n        float cA = clamp(coreDens * 0.96, 0.0, 1.0);\n        light = light * (1.0 - cA * 0.66) + blueCol * cA;\n        fireAlpha = max(fireAlpha, cA);\n\n        // 5) Painterly warm-umber charcoal cooling smoke strokes\n        float sA = clamp(smokeDens * 0.72, 0.0, 0.86);\n        vec3 smokeCol = mix(vec3(0.062, 0.044, 0.056), vec3(0.14, 0.068, 0.068), smoothstep(0.0, 0.55, tipSoot));\n        light = mix(light, smokeCol, sA);\n        fireAlpha = max(fireAlpha, sA * 0.82);\n    }\n\n    // =========================================================================\n    // AMBIENT PARTICLES: 5 Lit Charred Ash Specks + 18 3-Archetype Glowing Sparks\n    // Fixed perspective anchor (u_pos unscaled), gust coupling & blackbody cooling\n    // =========================================================================\n    float fireBodyA = fireAlpha;\n    vec2 drift = vec2(u_wind.x * 0.58, 0.64 - min(u_wind.y, 0.0) * 0.46);\n    float eScale = min(u_emberInt, 1.45);\n\n    // 5 matte charred soot/ash flakes drifting lazily above the tips (lit from below)\n    for (int a = 0; a < 5; a++) {\n        float fa = float(a);\n        float aSpd = 0.16 + mod(fa * 0.09, 0.14);\n        float aCyc = fract(u_time * aSpd + fa * 0.213);\n        float aAng = aCyc * 3.1 + fa * 2.47;\n        float aRad = (0.12 + mod(fa, 3.0) * 0.075) * (0.8 + 0.9 * aCyc);\n        float az = cos(aAng) * aRad;\n        float aPersp = 4.15 / (4.15 - az);\n        vec2 ap = u_pos + vec2(\n            sin(aAng) * aRad + drift.x * aCyc * 0.95 + hitDir * hitImp * 0.42 * aCyc,\n            0.42 + drift.y * aCyc * 0.86 + sin(fa * 3.1) * 0.10\n        ) * aPersp;\n        if (abs(p.x - ap.x) < 0.042 && abs(p.y - ap.y) < 0.042) {\n            float aLife = smoothstep(0.0, 0.22, aCyc) * rstep(0.38, 1.0, aCyc);\n            float gAsh = tumbleFlake(p - ap, u_time * (2.6 + fa * 0.7) + fa, (0.011 + mod(fa, 2.0) * 0.004) * aPersp, 0.0055 * aPersp, u_time * (3.8 + fa * 1.1) + fa * 1.9, 0.0);\n            float ashA = clamp(gAsh * aLife * 0.72, 0.0, 0.78);\n            float warmRim = rstep(-0.006, 0.014, p.y - ap.y) * (0.65 + 0.35 * sin(u_time * 3.8 + fa));\n            vec3 ashCol = mix(vec3(0.055, 0.042, 0.052), vec3(0.42, 0.11, 0.04), warmRim * 0.52);\n            light = mix(light, ashCol, ashA);\n            fireAlpha = max(fireAlpha, ashA * 0.85);\n        }\n    }\n\n    // 18 glowing convection particles: brush flicks, tumbling chips & micro-sparks\n    for (int i = 0; i < 18; i++) {\n        float fi = float(i);\n        float arch = mod(fi, 3.0);\n        float speed = (0.25 + mod(fi * 0.13, 0.34)) * (arch > 1.5 ? 1.38 : 1.0);\n        float cyc = fract(u_time * speed + fi * 0.0556);\n        float seedA = fi * 2.39 + 0.4;\n        float seedB = fi * 4.17 + 1.2;\n        float orbitAng = cyc * (arch > 1.5 ? 5.1 : 4.2) + seedB;\n        float radius = (0.13 + mod(fi, 4.0) * 0.056) * (0.7 + 0.8 * cyc);\n        float ez = cos(orbitAng) * radius;\n        float persp = 4.15 / (4.15 - ez);\n        float gustPush = hitDir * hitImp * 0.34 * smoothstep(0.0, 0.55, cyc);\n        vec2 ep2 = u_pos + vec2(\n            sin(orbitAng) * radius + drift.x * cyc * 0.88 + gustPush,\n            -0.38 + drift.y * cyc * (0.85 + 0.25 * u_emberInt) + sin(seedA) * 0.08\n        ) * persp;\n        if (abs(p.x - ep2.x) < 0.072 && abs(p.y - ep2.y) < 0.072) {\n            float life = smoothstep(0.0, 0.14, cyc) * rstep(0.32, 1.0, cyc);\n            vec2 vel = vec2(cos(orbitAng) * radius * 4.2 + drift.x * 0.88 + gustPush * 1.4, drift.y * (0.85 + 0.25 * u_emberInt));\n            float gE = 0.0;\n            if (arch < 0.5) {\n                float lenE = (0.011 + mod(fi, 3.0) * 0.0045) * persp * (0.55 + 0.50 * life);\n                float widE = (0.0038 + mod(fi, 3.0) * 0.0012) * persp * (0.60 + 0.40 * life);\n                gE = brushFleck(p - ep2, vel, lenE, widE);\n            } else if (arch < 1.5) {\n                float flLen = (0.0095 + mod(fi, 3.0) * 0.0032) * persp * (0.55 + 0.45 * life);\n                float flWid = (0.0052 + mod(fi, 2.0) * 0.0016) * persp * (0.60 + 0.40 * life);\n                gE = tumbleFlake(p - ep2, u_time * (3.2 + mod(fi, 4.0)) + seedA, flLen, flWid, u_time * (4.8 + mod(fi, 5.0)) + seedB, 0.18);\n            } else {\n                gE = microSpark(p - ep2, vel, (0.0034 + mod(fi, 2.0) * 0.0012) * persp * (0.65 + 0.35 * life));\n            }\n            float occ = mix(mix(0.22, 1.0, 1.0 - fireBodyA), 1.0, smoothstep(-0.08, 0.08, ez));\n            float flick = 0.46 + 0.54 * sin(u_time * (6.8 + mod(fi, 5.0)) + seedB);\n            float isBlue = step(0.66, fract(fi * 0.37));\n            vec3 rCool = mix(vec3(2.10, 1.50, 0.68), vec3(1.62, 0.42, 0.06), smoothstep(0.0, 0.42, cyc));\n            rCool = mix(rCool, vec3(0.68, 0.06, 0.03), smoothstep(0.38, 0.96, cyc));\n            vec3 bCool = mix(vec3(1.25, 1.65, 2.25), vec3(0.24, 0.72, 1.68), smoothstep(0.0, 0.45, cyc));\n            bCool = mix(bCool, vec3(0.08, 0.24, 0.96), smoothstep(0.42, 0.96, cyc));\n            vec3 eCol = mix(rCool, bCool, isBlue);\n            float eInt = gE * life * flick * occ * eScale;\n            light += eCol * eInt * 0.88;\n            fireAlpha = max(fireAlpha, clamp(eInt * 0.82, 0.0, 1.0));\n        }\n    }\n\n    // =========================================================================\n    // BALLISTIC HIT SCATTER (u_hitSeed randomized + analytic aerodynamic drag)\n    // =========================================================================\n    if (hitTime < 1.20 && hitStrength > 0.01) {\n        float ht = max(hitTime, 0.0);\n        float kDrag = 2.6;\n        float dragPos = (1.0 - exp(-kDrag * ht)) / kDrag;\n        float dragVel = exp(-kDrag * ht);\n        float gTerm = -0.42 * (ht - dragPos);\n        float gVel = -0.42 * (1.0 - dragVel);\n        float hFade = smoothstep(0.0, 0.035, ht) * rstep(0.14, 1.18, ht) * hitStrength;\n        float rScale = 1.0 - smoothstep(0.18, 1.16, ht);\n        for (int j = 0; j < 14; j++) {\n            float fj = float(j);\n            float s1 = hash21(vec2(fj * 3.17 + u_hitSeed, 4.71 + u_hitSeed * 0.37));\n            float s2 = hash21(vec2(fj * 5.31 + u_hitSeed * 0.61, 8.13 + u_hitSeed));\n            float s3 = hash21(vec2(fj * 7.19 + 1.9, u_hitSeed * 0.83 + fj));\n            vec2 v0 = vec2(hitDir * (0.62 + s1 * 1.18), 0.08 + s2 * 1.05);\n            vec2 startP = u_pos + vec2(u_facing * (0.04 + s1 * 0.20), -0.22 + s3 * 0.56);\n            vec2 hPos = startP + v0 * dragPos + vec2(0.0, gTerm);\n            if (abs(p.x - hPos.x) < 0.085 && abs(p.y - hPos.y) < 0.085) {\n                vec2 curVel = v0 * dragVel + vec2(0.0, gVel);\n                float gH = s3 >= 0.62\n                    ? tumbleFlake(p - hPos, ht * (6.0 + s1 * 6.0) + s2 * 6.28, (0.013 + s2 * 0.007) * rScale, (0.0068 + s1 * 0.003) * rScale, ht * (8.5 + s2 * 7.0), 0.16)\n                    : brushFleck(p - hPos, curVel, (0.016 + s2 * 0.009) * rScale, (0.0044 + s1 * 0.0020) * rScale);\n                vec3 hRed = mix(vec3(2.05, 1.38, 0.56), vec3(0.92, 0.10, 0.04), smoothstep(0.0, 0.92, ht));\n                vec3 hBlue = mix(vec3(1.15, 1.62, 2.20), vec3(0.14, 0.42, 1.32), smoothstep(0.0, 0.92, ht));\n                vec3 hCol = mix(hRed, hBlue, step(0.66, s1));\n                light += hCol * gH * hFade * 0.96;\n                fireAlpha = max(fireAlpha, clamp(gH * hFade * 0.86, 0.0, 1.0));\n            }\n        }\n    }\n\n    // Filmic exponential exposure keeps crimson velvety & deep ultramarine crisp\n    vec3 mapped = 1.0 - exp(-max(light, vec3(0.0)) * 1.12);\n    mapped = clamp(mapped, 0.0, 1.0);\n    // Premultiplied alpha invariant (rgb <= a) prevents dark fringe halos\n    float finalA = clamp(max(fireAlpha, max(mapped.r, max(mapped.g, mapped.b))), 0.0, 1.0);\n\n    gl_FragColor = vec4(mapped, finalA);\n}";

    ensureStyles();

    class WebGLRealisticFireChar {
                constructor(container, options = {}) {
                    if (!container) throw new Error('WebGLRealisticFireChar requires a host container.');
                    this.container = container;
                    this.options = Object.assign({
                        initialAnim: 'idle',
                        facing: 1,
                        clickToHit: true,
                        onAnimationChange: null,
                        onHit: null
                    }, options);

                    this._animName = ANIMATIONS[this.options.initialAnim] ? this.options.initialAnim : 'idle';
                    this._prevAnimName = this._animName;
                    this._animTime = 0;
                    this._prevAnimTime = 0;
                    this._blend = 1.0;
                    this._blendSpeed = 7.5;

                    this._returnAnim = null;
                    this._returnTimer = 0;
                    this._hitTimer = 9.9;
                    this._hitSeed = 1.73;

                    this._facingTarget = this.options.facing >= 0 ? 1 : -1;
                    this._facing = this._facingTarget;
                    this._time = 0;
                    this._lastFrame = 0;
                    this._rafId = 0;
                    this._destroyed = false;
                    this._hidden = false;

                    this._dpr = 1;
                    this._scale = 180;
                    this._pose = ANIMATIONS[this._animName](0);

                    this._buildDOM();
                    this._gl = null;
                    this._ctx2d = null;
                    this._program = null;
                    this._uniforms = {};
                    this._vbo = null;
                    this._initRenderer();
                    this._bindEvents();
                    this.resize();

                    this._lastFrame = performance.now();
                    this._tick = this._tick.bind(this);
                    this._rafId = requestAnimationFrame(this._tick);
                }

                _buildDOM() {
                    this.host = document.createElement('div');
                    this.host.className = 'fl-fire-host';
                    // RED fit: pure VFX layer — game engine owns input, so never focusable/clickable.
                    this.host.setAttribute('aria-hidden', 'true');

                    this.canvas = document.createElement('canvas');
                    this.canvas.className = 'fl-fire-canvas';
                    this.host.appendChild(this.canvas);
                    this.container.appendChild(this.host);
                }

                _initRenderer() {
                    try {
                        const attrs = {
                            alpha: true,
                            antialias: false,
                            depth: false,
                            stencil: false,
                            premultipliedAlpha: true,
                            preserveDrawingBuffer: false
                        };
                        const gl = this.canvas.getContext('webgl', attrs) ||
                                   this.canvas.getContext('experimental-webgl', attrs);
                        if (!gl) {
                            this._activateFallback2D();
                            return;
                        }

                        const vs = this._compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
                        const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
                        const prog = gl.createProgram();
                        gl.attachShader(prog, vs);
                        gl.attachShader(prog, fs);
                        gl.linkProgram(prog);
                        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
                            const info = gl.getProgramInfoLog(prog);
                            gl.deleteProgram(prog);
                            gl.deleteShader(vs);
                            gl.deleteShader(fs);
                            throw new Error('Shader link failed: ' + info);
                        }
                        gl.deleteShader(vs);
                        gl.deleteShader(fs);

                        const vbo = gl.createBuffer();
                        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
                        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

                        const posLoc = gl.getAttribLocation(prog, 'a_pos');
                        gl.useProgram(prog);
                        gl.enableVertexAttribArray(posLoc);
                        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

                        const names = [
                            'u_res', 'u_scale', 'u_time', 'u_facing',
                            'u_pos', 'u_wind',
                            'u_flameCtrl', 'u_vfxCtrl', 'u_hitCtrl',
                            'u_emberInt', 'u_hitSeed'
                        ];
                        const uniforms = {};
                        for (let i = 0; i < names.length; i++) {
                            uniforms[names[i]] = gl.getUniformLocation(prog, names[i]);
                        }

                        gl.clearColor(0, 0, 0, 0);
                        gl.disable(gl.DEPTH_TEST);
                        gl.disable(gl.BLEND);

                        this._gl = gl;
                        this._program = prog;
                        this._vbo = vbo;
                        this._uniforms = uniforms;
                    } catch (err) {
                        console.warn('WebGLRealisticFireChar: Using Canvas 2D fallback.', err);
                        this._activateFallback2D();
                    }
                }

                _compileShader(gl, type, src) {
                    const sh = gl.createShader(type);
                    gl.shaderSource(sh, src);
                    gl.compileShader(sh);
                    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
                        const info = gl.getShaderInfoLog(sh);
                        gl.deleteShader(sh);
                        throw new Error('Shader compile failed: ' + info);
                    }
                    return sh;
                }

                _activateFallback2D() {
                    this._gl = null;
                    const fresh = document.createElement('canvas');
                    fresh.className = 'fl-fire-canvas';
                    if (this.canvas.parentNode) {
                        this.canvas.parentNode.replaceChild(fresh, this.canvas);
                    }
                    this.canvas = fresh;
                    this._ctx2d = this.canvas.getContext('2d');
                    this.resize();
                }

                _bindEvents() {
                    this._onClick = () => {
                        if (this.options.clickToHit) this.triggerHit();
                    };
                    this._onKeyDown = (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (this.options.clickToHit) this.triggerHit();
                        }
                    };
                    this._onContextLost = (e) => {
                        e.preventDefault();
                        this._activateFallback2D();
                    };
                    this._onVisibility = () => {
                        this._hidden = document.hidden;
                        if (!this._hidden) this._lastFrame = performance.now();
                    };

                    this.host.addEventListener('click', this._onClick);
                    this.host.addEventListener('keydown', this._onKeyDown);
                    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
                    document.addEventListener('visibilitychange', this._onVisibility);

                    if (typeof ResizeObserver !== 'undefined') {
                        this._ro = new ResizeObserver(() => this.resize());
                        this._ro.observe(this.host);
                    } else {
                        this._onWinResize = () => this.resize();
                        window.addEventListener('resize', this._onWinResize);
                    }
                }

                resize() {
                    const rect = this.host.getBoundingClientRect();
                    const w = Math.max(180, rect.width);
                    const h = Math.max(180, rect.height);
                    // Cap DPR & pixel budget for locked 60+ FPS (smooth flames need zero excess oversampling)
                    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);
                    const maxPixels = 720000;
                    if (w * h * dpr * dpr > maxPixels) {
                        dpr = Math.max(0.75, Math.sqrt(maxPixels / (w * h)));
                    }
                    this._dpr = dpr;

                    const bw = Math.max(1, Math.round(w * dpr));
                    const bh = Math.max(1, Math.round(h * dpr));
                    if (this.canvas.width !== bw || this.canvas.height !== bh) {
                        this.canvas.width = bw;
                        this.canvas.height = bh;
                    }

                    // Generous framing for jump arc, dash flame wake, and rising sparks
                    this._scale = Math.min(w / 2.55, h / 1.98);
                }

                // =====================================================================
                // Public API
                // =====================================================================
                getAnimationNames() {
                    return Object.keys(ANIMATIONS);
                }

                getAnimation() {
                    return this._animName;
                }

                setAnimation(name, blendSpeed) {
                    if (!ANIMATIONS[name]) return;
                    this._returnAnim = null;
                    this._returnTimer = 0;
                    if (name === this._animName && name !== 'hit') return;

                    this._prevAnimName = this._animName;
                    this._prevAnimTime = this._animTime;
                    this._animName = name;
                    this._animTime = 0;
                    this._blend = 0.0;
                    this._blendSpeed = typeof blendSpeed === 'number' ? blendSpeed : (name === 'hit' ? 18.0 : 7.5);
                    if (name === 'hit') {
                        this._hitTimer = 0.0;
                        this._hitSeed = 1.0 + Math.random() * 97.0;
                    }

                    if (typeof this.options.onAnimationChange === 'function') {
                        this.options.onAnimationChange(name);
                    }
                }

                /**
                 * One-shot physical Hit gust VFX: shears the flame sideways into
                 * cooling soot smoke + scattered ballistic embers, then re-ignites.
                 */
                triggerHit() {
                    const backTo = this._animName === 'hit' ? (this._returnAnim || 'idle') : this._animName;
                    this.setAnimation('hit', 22.0);
                    this._hitTimer = 0.0;
                    this._returnAnim = backTo;
                    this._returnTimer = 1.05;
                    if (typeof this.options.onHit === 'function') {
                        this.options.onHit();
                    }
                }

                setFacing(dir) {
                    this._facingTarget = dir >= 0 ? 1 : -1;
                }

                flipFacing() {
                    this._facingTarget = -this._facingTarget;
                    return this._facingTarget;
                }

                _lerpPose(a, b, k) {
                    const mix = (x, y) => x + (y - x) * k;
                    return {
                        posX: mix(a.posX, b.posX),
                        posY: mix(a.posY, b.posY),
                        windX: mix(a.windX, b.windX),
                        windY: mix(a.windY, b.windY),
                        turbAmp: mix(a.turbAmp, b.turbAmp),
                        turbSpeed: mix(a.turbSpeed, b.turbSpeed),
                        swirl: mix(a.swirl, b.swirl),
                        compaction: mix(a.compaction, b.compaction),
                        coreBoost: mix(a.coreBoost, b.coreBoost),
                        wake: mix(a.wake, b.wake),
                        jet: mix(a.jet, b.jet),
                        baseVapor: mix(a.baseVapor, b.baseVapor),
                        hitImpulse: mix(a.hitImpulse, b.hitImpulse),
                        hitSmoke: mix(a.hitSmoke, b.hitSmoke),
                        hitStrength: mix(a.hitStrength, b.hitStrength),
                        emberIntensity: mix(a.emberIntensity, b.emberIntensity)
                    };
                }

                _stepSimulation(dt) {
                    const prevHitLoop = Math.floor(this._animTime / 1.25);
                    this._time += dt;
                    this._animTime += dt;
                    this._prevAnimTime += dt;
                    if (this._hitTimer < 9.0) this._hitTimer += dt;
                    if (this._animName === 'hit' && !this._returnAnim && Math.floor(this._animTime / 1.25) !== prevHitLoop) {
                        this._hitSeed = 1.0 + Math.random() * 97.0;
                    }

                    if (this._returnAnim) {
                        this._returnTimer -= dt;
                        if (this._returnTimer <= 0) {
                            const target = this._returnAnim;
                            this._returnAnim = null;
                            this.setAnimation(target, 6.2);
                        }
                    }

                    if (this._blend < 1.0) {
                        this._blend = Math.min(1.0, this._blend + dt * this._blendSpeed);
                    }
                    const smoothK = this._blend * this._blend * (3.0 - 2.0 * this._blend);

                    const curPose = ANIMATIONS[this._animName](this._animTime);
                    if (this._blend < 1.0) {
                        const prevPose = ANIMATIONS[this._prevAnimName](this._prevAnimTime);
                        this._pose = this._lerpPose(prevPose, curPose, smoothK);
                    } else {
                        this._pose = curPose;
                    }

                    this._facing += (this._facingTarget - this._facing) * (1 - Math.exp(-12.0 * dt));
                    const dir = this._facing >= 0 ? 1 : -1;

                    const p = this._pose;
                    const hitClock = (this._animName === 'hit' && !this._returnAnim)
                        ? (this._animTime % 1.25)
                        : this._hitTimer;

                    this._state = {
                        dir,
                        posX: p.posX * dir,
                        posY: p.posY,
                        windX: p.windX * dir,
                        windY: p.windY,
                        turbAmp: p.turbAmp,
                        turbSpeed: p.turbSpeed,
                        swirl: p.swirl,
                        compaction: p.compaction,
                        coreBoost: p.coreBoost,
                        wake: p.wake,
                        jet: p.jet,
                        baseVapor: p.baseVapor,
                        hitImpulse: p.hitImpulse,
                        hitSmoke: p.hitSmoke,
                        hitTime: hitClock,
                        hitStrength: p.hitStrength,
                        emberInt: p.emberIntensity,
                        hitSeed: this._hitSeed
                    };
                }

                _renderWebGL() {
                    const gl = this._gl;
                    const u = this._uniforms;
                    const r = this._state;
                    if (!r) return;

                    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
                    gl.useProgram(this._program);

                    gl.uniform2f(u.u_res, this.canvas.width, this.canvas.height);
                    gl.uniform1f(u.u_scale, this._scale * this._dpr);
                    gl.uniform1f(u.u_time, this._time);
                    gl.uniform1f(u.u_facing, r.dir);

                    gl.uniform2f(u.u_pos, r.posX, r.posY);
                    gl.uniform2f(u.u_wind, r.windX, r.windY);
                    gl.uniform4f(u.u_flameCtrl, r.turbAmp, r.turbSpeed, r.swirl, r.compaction);
                    gl.uniform4f(u.u_vfxCtrl, r.coreBoost, r.wake, r.jet, r.baseVapor);
                    gl.uniform4f(u.u_hitCtrl, r.hitImpulse, r.hitSmoke, r.hitTime, r.hitStrength);
                    gl.uniform1f(u.u_emberInt, r.emberInt);
                    gl.uniform1f(u.u_hitSeed, r.hitSeed);

                    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
                    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                }

                // Refined painterly face-free Red & Blue Canvas 2D fallback if WebGL is unavailable
                _renderFallback2D() {
                    const ctx = this._ctx2d;
                    if (!ctx || !this._state) return;
                    const r = this._state;
                    const w = this.canvas.width;
                    const h = this.canvas.height;
                    const s = this._scale * this._dpr;
                    const cx = w * 0.5 + r.posX * s;
                    const cy = h * 0.5 - (r.posY - 0.14) * s;

                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    ctx.clearRect(0, 0, w, h);

                    ctx.save();
                    ctx.translate(cx, cy);

                    const whip = Math.sin(this._time * 3.8 * r.turbSpeed) * 0.05 * r.turbAmp;
                    const tipX = (r.windX * 0.48 - r.hitImpulse * r.dir * 0.36 + whip) * s;
                    const baseY = 0.34 * s;
                    const topY = -(0.66 - r.compaction * 0.16) * s;

                    // Layered swept painterly crimson brush strokes
                    const strokes = [
                        { ox: -0.05, oy: 0.04, w: 0.34, h: 0.94, a: 0.58, c1: 'rgba(180, 16, 26, 0.0)', c2: 'rgba(155, 14, 24, 0.85)' },
                        { ox:  0.05, oy: 0.01, w: 0.30, h: 1.00, a: 0.86, c1: 'rgba(225, 32, 24, 0.0)', c2: 'rgba(218, 28, 26, 0.94)' },
                        { ox: -0.01, oy: 0.00, w: 0.21, h: 0.88, a: 0.92, c1: 'rgba(255, 108, 34, 0.0)', c2: 'rgba(235, 62, 28, 0.88)' }
                    ];
                    for (let i = 0; i < strokes.length; i++) {
                        const st = strokes[i];
                        const sx = st.ox * s;
                        const sy = st.oy * s;
                        const stTop = topY * st.h;
                        const stTip = tipX * st.h + Math.sin(this._time * 4.5 + i * 2.1) * 0.025 * s;
                        const g = ctx.createLinearGradient(stTip * 0.45, stTop, sx, baseY + sy);
                        g.addColorStop(0.0, st.c1);
                        g.addColorStop(0.35, st.c2);
                        g.addColorStop(0.84, 'rgba(110, 16, 48, 0.88)');
                        g.addColorStop(1.0, 'rgba(18, 52, 200, 0.0)');
                        ctx.globalAlpha = st.a;
                        ctx.fillStyle = g;
                        ctx.beginPath();
                        ctx.moveTo(stTip, stTop);
                        ctx.bezierCurveTo(sx + st.w * s + stTip * 0.2, -0.18 * s, sx + st.w * s, baseY + sy, sx, baseY + sy + 0.04 * s);
                        ctx.bezierCurveTo(sx - st.w * s, baseY + sy, sx - st.w * s + stTip * 0.2, -0.18 * s, stTip, stTop);
                        ctx.closePath();
                        ctx.fill();
                    }

                    // Inner cerulean reaction cone with slightly dimmer ultramarine pocket
                    ctx.globalAlpha = 1.0;
                    const gBlue = ctx.createRadialGradient(0, 0.14 * s, 0.015 * s, 0, 0.08 * s, 0.24 * s);
                    gBlue.addColorStop(0.0, 'rgba(16, 36, 138, 0.90)');
                    gBlue.addColorStop(0.36, 'rgba(56, 168, 255, 0.94)');
                    gBlue.addColorStop(0.68, 'rgba(204, 240, 255, 0.84)');
                    gBlue.addColorStop(1.0, 'rgba(18, 52, 200, 0.0)');
                    ctx.fillStyle = gBlue;
                    ctx.beginPath();
                    ctx.ellipse(0, 0.12 * s, 0.18 * s, 0.24 * s, 0, 0, Math.PI * 2);
                    ctx.fill();

                    // Painted ash specks + ambient sparks matching WebGL motion feel
                    const hitDir = -r.dir;
                    for (let a = 0; a < 5; a++) {
                        const cyc = (this._time * (0.16 + a * 0.03) + a * 0.213) % 1;
                        const ax = (Math.sin(cyc * 3.1 + a * 2.4) * 0.20 + r.windX * cyc * 0.55 + hitDir * r.hitImpulse * 0.4 * cyc) * s;
                        const ay = -(0.40 + cyc * 0.62) * s;
                        ctx.save();
                        ctx.translate(ax, ay);
                        ctx.rotate(this._time * 2.6 + a);
                        ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.65;
                        ctx.fillStyle = '#2a1a1c';
                        ctx.fillRect(-0.008 * s, -0.004 * s, 0.016 * s, 0.008 * s);
                        ctx.restore();
                    }
                    for (let i = 0; i < 14; i++) {
                        const cyc = (this._time * (0.28 + (i % 5) * 0.07) + i * 0.071) % 1;
                        const ang = cyc * 4.2 + i * 4.17;
                        const rad = (0.13 + (i % 4) * 0.055) * (0.7 + 0.8 * cyc);
                        const ex = (Math.sin(ang) * rad + r.windX * cyc * 0.52) * s;
                        const ey = (0.28 - cyc * 0.88) * s;
                        ctx.save();
                        ctx.translate(ex, ey);
                        ctx.rotate(-ang * 0.35);
                        ctx.globalAlpha = Math.sin(cyc * Math.PI) * 0.85;
                        ctx.fillStyle = (i % 3 === 0) ? '#5cc4ff' : (cyc < 0.4 ? '#ffbe5c' : '#ff3c24');
                        ctx.fillRect(-0.004 * s, -0.012 * s, 0.008 * s, 0.024 * s);
                        ctx.restore();
                    }
                    if (r.hitTime < 1.2 && r.hitStrength > 0.01) {
                        const dragPos = (1.0 - Math.exp(-2.6 * r.hitTime)) / 2.6;
                        const gTerm = -0.42 * (r.hitTime - dragPos);
                        const fade = Math.max(0, 1.0 - r.hitTime / 1.18) * r.hitStrength;
                        for (let j = 0; j < 10; j++) {
                            const s1 = Math.abs(Math.sin(j * 12.9898 + r.hitSeed));
                            const s2 = Math.abs(Math.sin(j * 78.233 + r.hitSeed * 0.7));
                            const hx = (r.dir * (0.06 + s1 * 0.16) + hitDir * (0.62 + s1 * 1.1) * dragPos) * s;
                            const hy = (0.12 - s2 * 0.42 - (0.08 + s2 * 1.0) * dragPos - gTerm) * s;
                            ctx.globalAlpha = fade * 0.9;
                            ctx.fillStyle = s1 > 0.66 ? '#7ad4ff' : '#ff9838';
                            ctx.beginPath();
                            ctx.ellipse(hx, hy, 0.012 * s, 0.006 * s, hitDir * 0.25, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }

                    ctx.restore();
                }

                _tick(now) {
                    if (this._destroyed) return;
                    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrame) * 0.001));
                    this._lastFrame = now;

                    if (!this._hidden) {
                        this._stepSimulation(dt);
                        if (this._gl) this._renderWebGL();
                        else this._renderFallback2D();
                    }
                    this._rafId = requestAnimationFrame(this._tick);
                }

                destroy() {
                    this._destroyed = true;
                    if (this._rafId) cancelAnimationFrame(this._rafId);

                    this.host.removeEventListener('click', this._onClick);
                    this.host.removeEventListener('keydown', this._onKeyDown);
                    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
                    document.removeEventListener('visibilitychange', this._onVisibility);

                    if (this._ro) this._ro.disconnect();
                    else if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);

                    if (this._gl) {
                        try {
                            if (this._vbo) this._gl.deleteBuffer(this._vbo);
                            if (this._program) this._gl.deleteProgram(this._program);
                        } catch (e) { /* ignore cleanup errors */ }
                    }
                    if (this.host.parentNode) {
                        this.host.parentNode.removeChild(this.host);
                    }
                }
            }

    WebGLRealisticFireChar.ANIMATIONS = ANIMATIONS;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = WebGLRealisticFireChar;
    }
    global.WebGLRealisticFireChar = WebGLRealisticFireChar;
})(typeof window !== "undefined" ? window : this);
