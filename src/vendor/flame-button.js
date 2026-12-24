(function (global) {
    "use strict";
    var STYLE_ID = "fl-painterly-btn-styles";
    if (typeof document !== "undefined" && !document.getElementById(STYLE_ID)) {
        var styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        styleEl.textContent = ".fl-btn-stage{position:relative;display:inline-flex;align-items:center;justify-content:center;padding:120px 140px;max-width:100%;box-sizing:border-box;user-select:none;-webkit-user-select:none;}@media(max-width:520px){.fl-btn-stage{padding:96px 56px;}}.fl-btn-fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;display:block;}.fl-btn-shadow{position:absolute;z-index:1;pointer-events:none;border-radius:14px;background:rgba(2,3,7,0.56);filter:blur(14px);transform-origin:center center;will-change:transform,opacity;}.fl-btn-core{position:relative;z-index:2;appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;min-width:152px;height:48px;padding:0 30px;border-radius:14px;border:1px solid rgba(238,245,255,0.11);background-color:#131620;color:#f0f4fc;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;font-size:15px;font-weight:500;letter-spacing:0.015em;line-height:1;cursor:pointer;outline:none;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background-color 220ms ease;box-shadow:0 6px 20px rgba(0,0,0,0.36),0 0 var(--fl-glow,0px) rgba(255,68,48,var(--fl-glow-r,0)),0 0 calc(var(--fl-glow,0px)*0.85) rgba(64,168,255,var(--fl-glow-b,0));will-change:transform,box-shadow,border-color;}.fl-btn-core:hover{background-color:#171b27;}.fl-btn-core:focus-visible{border-color:rgba(112,198,255,0.58);box-shadow:0 6px 20px rgba(0,0,0,0.36),0 0 0 3px rgba(56,168,255,0.18);}.fl-btn-core::after{content:\"\";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--fl-inner-flash,0);background:radial-gradient(circle at var(--fl-cx,50%) var(--fl-cy,50%),rgba(155,215,255,0.24) 0%,rgba(72,148,255,0.14) 26%,rgba(255,78,56,0.10) 56%,rgba(0,0,0,0) 80%);}.fl-btn-label{position:relative;z-index:2;pointer-events:none;}";
        document.head.appendChild(styleEl);
    }
    var VERTEX_SHADER_SOURCE = "attribute vec2 a_pos;\nvoid main() {\n    gl_Position = vec4(a_pos, 0.0, 1.0);\n}";
    var FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nuniform vec2  u_stageSize;\nuniform float u_dpr;\nuniform vec2  u_btnOffset;\nuniform vec2  u_btnHalf;\nuniform float u_btnRad;\nuniform float u_time;\nuniform float u_hover;\nuniform float u_press;\nuniform float u_heat;\nuniform vec4  u_bPos[4];\nuniform vec2  u_bSeed[4];\n\n// Spec-safe reversed smoothstep (requires edge0 < edge1)\nfloat rstep(float edge0, float edge1, float x) {\n    return 1.0 - smoothstep(edge0, edge1, x);\n}\n\n// Lightweight deterministic 2D hash for procedural noise & sparks\nfloat hash21(vec2 p) {\n    p = fract(p * vec2(123.34, 456.21));\n    p += dot(p, p + 45.32);\n    return fract(p.x * p.y);\n}\n\n// Smooth value noise\nfloat vnoise2(vec2 p) {\n    vec2 i = floor(p);\n    vec2 f = fract(p);\n    vec2 u = f * f * (3.0 - 2.0 * f);\n    float a = hash21(i);\n    float b = hash21(i + vec2(1.0, 0.0));\n    float c = hash21(i + vec2(0.0, 1.0));\n    float d = hash21(i + vec2(1.0, 1.0));\n    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);\n}\n\n// Unrolled 2-octave and 3-octave FBM (fast single-pass)\nfloat fbm2_2(vec2 p) {\n    float v = 0.0;\n    v += 0.62 * vnoise2(p);\n    p = p * 2.07 + vec2(17.1, 31.7);\n    v += 0.38 * vnoise2(p);\n    return v;\n}\n\nfloat fbm2_3(vec2 p) {\n    float v = 0.0;\n    v += 0.54 * vnoise2(p);\n    p = p * 2.03 + vec2(11.3, 27.1);\n    v += 0.30 * vnoise2(p);\n    p = p * 2.09 + vec2(23.7, 9.4);\n    v += 0.16 * vnoise2(p);\n    return v;\n}\n\n// Soft oil-paint value banding (subtle brush-tier transitions)\nfloat paintBand(float v, float steps, float softness) {\n    float s = v * steps;\n    float f = fract(s);\n    float lo = max(0.01, 0.5 - softness);\n    float hi = min(0.99, 0.5 + softness);\n    return (floor(s) + smoothstep(lo, hi, f)) / steps;\n}\n\n// Exact rounded rectangle SDF (negative inside, positive outside)\nfloat sdRoundBox(vec2 p, vec2 b, float r) {\n    vec2 q = abs(p) - b + vec2(r);\n    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;\n}\n\n// NaN-safe analytic outward unit normal for rounded rectangle SDF\nvec2 sdRoundBoxNormal(vec2 p, vec2 b, float r) {\n    vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);\n    vec2 q = abs(p) - b + vec2(r);\n    vec2 m = max(q, 0.0);\n    float lm = length(m);\n    if (lm > 0.00001) {\n        return (m / lm) * s;\n    }\n    return (q.x > q.y) ? vec2(s.x, 0.0) : vec2(0.0, s.y);\n}\n\n// Dual-zone impasto combustion color ramp (silky oil-paint value structure)\nvec3 redRamp(float h, float hLoc, float bristle, float ridge) {\n    float rH = paintBand(clamp(h, 0.0, 1.0), 6.0, 0.13);\n    vec3 rUmber  = vec3(0.13, 0.014, 0.020);\n    vec3 rGarnet = vec3(0.52, 0.028, 0.036);\n    vec3 rCadm   = vec3(0.96, 0.095, 0.048);\n    vec3 rScar   = vec3(1.42, 0.310, 0.072);\n    vec3 rOchre  = vec3(1.66, 0.780, 0.270);\n    vec3 col = mix(rUmber, rGarnet, smoothstep(0.04, 0.28, rH));\n    col = mix(col, rCadm, smoothstep(0.26, 0.56, rH));\n    col = mix(col, rScar, smoothstep(0.54, 0.80, rH));\n    col = mix(col, rOchre, smoothstep(0.78, 0.99, rH) * (1.0 - hLoc * 0.46));\n    col *= 0.88 + 0.20 * bristle;\n    col += vec3(0.22, 0.08, 0.02) * max(ridge, 0.0) * smoothstep(0.18, 0.85, h);\n    col *= 1.0 - max(-ridge, 0.0) * 0.13;\n    return col;\n}\n\nvec3 blueRamp(float h, float ridge) {\n    float bH = paintBand(clamp(h, 0.0, 1.0), 5.0, 0.12);\n    vec3 bVoid  = vec3(0.028, 0.060, 0.30);\n    vec3 bPruss = vec3(0.058, 0.235, 1.02);\n    vec3 bCerul = vec3(0.195, 0.720, 1.48);\n    vec3 bIce   = vec3(1.060, 1.440, 1.94);\n    vec3 col = mix(bVoid, bPruss, smoothstep(0.08, 0.38, bH));\n    col = mix(col, bCerul, smoothstep(0.36, 0.70, bH));\n    col = mix(col, bIce, smoothstep(0.68, 0.98, bH));\n    col += vec3(0.05, 0.17, 0.28) * max(ridge, 0.0) * smoothstep(0.22, 0.85, h);\n    return col;\n}\n\n// Painted particle archetypes: tapered flick, tumbling chip, micro-spark\nfloat brushFleck(vec2 d, vec2 vel, float len, float wid) {\n    float vl = length(vel);\n    vec2 dir = vl > 0.0001 ? (vel / vl) : vec2(0.0, 1.0);\n    vec2 perp = vec2(-dir.y, dir.x);\n    float along = dot(d, dir);\n    float across = dot(d, perp);\n    float safeLen = max(len, 0.001);\n    float u = along / safeLen;\n    float taper = max(0.20, 1.0 - max(-u, 0.0) * 0.72 - max(u, 0.0) * 0.35);\n    float w = max(wid * taper, 0.0006);\n    float dist = length(vec2(u, across / w));\n    return rstep(0.30, 1.08, dist);\n}\n\nfloat tumbleFlake(vec2 d, float rot, float rx, float ry, float phase, float soft) {\n    float cs = cos(rot);\n    float sn = sin(rot);\n    vec2 r = vec2(d.x * cs + d.y * sn, -d.x * sn + d.y * cs);\n    float foreshorten = max(abs(cos(phase)), 0.26);\n    float sx = abs(r.x) / max(rx * foreshorten, 0.0008);\n    float sy = abs(r.y) / max(ry, 0.0008);\n    float chip = max(sx + sy * 0.72, max(sx * 0.82, sy));\n    return rstep(0.45 - soft * 0.3, 1.05 + soft * 0.4, chip);\n}\n\nfloat microSpark(vec2 d, vec2 vel, float rad) {\n    float vl = length(vel);\n    vec2 dir = vl > 0.0001 ? (vel / vl) : vec2(0.0, 1.0);\n    vec2 perp = vec2(-dir.y, dir.x);\n    float safeR = max(rad, 0.0006);\n    float along = dot(d, dir) / (safeR * 1.9);\n    float across = dot(d, perp) / safeR;\n    return rstep(0.15, 1.10, length(vec2(along, across)));\n}\n\nvoid main() {\n    vec2 cssPos = gl_FragCoord.xy / max(u_dpr, 0.01);\n    vec2 centerCss = u_stageSize * 0.5 + u_btnOffset;\n    vec2 lp = (cssPos - centerCss) * 0.01;\n\n    float sd = sdRoundBox(lp, u_btnHalf, u_btnRad);\n    if (sd > 1.75) {\n        gl_FragColor = vec4(0.0);\n        return;\n    }\n\n    vec2 outN = sdRoundBoxNormal(lp, u_btnHalf, u_btnRad);\n    float outsideMask = smoothstep(-0.014, 0.008, sd);\n    float lipBand = exp(-abs(sd) * 32.0);\n\n    float hover = clamp(u_hover, 0.0, 1.0);\n    float press = clamp(u_press, 0.0, 1.1);\n    float heat = clamp(u_heat, 0.0, 1.0);\n    float breath = 0.72 + 0.28 * sin(u_time * 1.45);\n\n    vec3 light = vec3(0.0);\n    float fireAlpha = 0.0;\n\n    // =========================================================================\n    // 1. CONTINUOUS PERIMETER PAINTED FLAME (calm idle -> silk hover -> hold)\n    // =========================================================================\n    float energy = clamp(0.15 * breath + hover * 0.48 + press * 0.42 + heat * 0.44, 0.0, 1.18);\n    float reachMax = 0.12 + hover * 0.20 + press * 0.12 + heat * 0.26;\n\n    // Soft ambient dual-tone glaze behind the button\n    float haloFall = exp(-max(sd, 0.0) * mix(5.6, 3.6, clamp(hover * 0.48 + heat * 0.58, 0.0, 1.0))) * outsideMask;\n    float topBias = smoothstep(-0.35, 0.32, lp.y);\n    vec3 haloCol = mix(vec3(0.04, 0.24, 0.78), vec3(0.70, 0.065, 0.048), 0.30 + 0.64 * topBias);\n    vec3 halo = haloCol * haloFall * (0.12 + hover * 0.18 + press * 0.12 + heat * 0.24);\n    light += halo;\n    fireAlpha = max(fireAlpha, clamp(max(halo.r, max(halo.g, halo.b)) * 0.68, 0.0, 0.36));\n\n    // Calm silk-bristle noise around the border (evaluated only near button)\n    float ft = u_time * (1.15 + press * 0.35 + heat * 0.32);\n    float n1 = 0.5;\n    float n2 = 0.5;\n    float br0 = 0.5;\n    float ridge = 0.0;\n    float bristle = 0.6;\n\n    if (sd > -0.14 && sd < reachMax + 0.52) {\n        vec2 flowUV = vec2(lp.x * 2.8 + outN.x * 0.32, lp.y * 2.2 - ft * 0.78);\n        n1 = fbm2_3(flowUV);\n        n2 = fbm2_2(flowUV * 1.82 + vec2(n1 * 1.05 - 0.52, -ft * 0.46));\n\n        float bAcross = lp.x * 12.5 + (n1 - 0.5) * 0.78 + outN.y * 0.18;\n        float bAlong  = lp.y * 2.7 - ft * 1.08;\n        vec2 bUV = vec2(bAcross, bAlong);\n        br0 = vnoise2(bUV);\n        float brOff = vnoise2(bUV + vec2(0.36, 0.0));\n        float fineHair = vnoise2(vec2(lp.x * 24.0 + (n2 - 0.5) * 0.7, lp.y * 2.3 - ft * 1.32));\n        bristle = smoothstep(0.10, 0.88, br0 * 0.62 + fineHair * 0.38);\n        ridge = clamp((brOff - br0) * 2.9, -1.0, 1.0);\n\n        float upFactor = 0.48 + 0.66 * smoothstep(-0.28, 0.36, outN.y);\n        float coilSide = mix(1.0, 0.82 + 0.42 * abs(outN.x), press * 0.58);\n        float lickH = (0.035 + hover * 0.18 + heat * 0.21 + press * 0.075) * upFactor * coilSide;\n        float warpOut = (n1 * 0.48 + n2 * 0.52 - 0.36) * (0.11 + hover * 0.18 + heat * 0.21);\n        float shoulder = 0.88 + 0.16 * sin(lp.x * 3.8 - u_time * 1.15) * cos(lp.x * 2.0 + u_time * 0.65);\n        float dNorm = max(sd, 0.0) / max(lickH * shoulder, 0.030);\n        float dryBreak = smoothstep(0.08 + clamp(dNorm, 0.0, 1.0) * 0.34, 0.68 + clamp(dNorm, 0.0, 1.0) * 0.20, bristle * 0.66 + n2 * 0.42);\n\n        float outerRim = rstep(0.06, 1.08, dNorm - warpOut * 1.02);\n        outerRim *= mix(1.0, dryBreak, smoothstep(0.30, 0.94, dNorm));\n        outerRim *= smoothstep(0.05, 0.44, energy) * outsideMask;\n\n        float coreRim = exp(-max(sd, 0.0) * mix(26.0, 14.0, clamp(press * 0.68 + heat * 0.45 + hover * 0.28, 0.0, 1.0)));\n        coreRim *= (0.24 + hover * 0.34 + press * 0.58 + heat * 0.40) * mix(0.84, 1.10, bristle);\n\n        float rA = clamp(outerRim * (0.42 + hover * 0.36 + heat * 0.38), 0.0, 0.88);\n        if (rA > 0.005) {\n            vec3 rCol = redRamp(0.30 + (1.0 - clamp(dNorm, 0.0, 1.0)) * 0.54 + (n2 - 0.5) * 0.20, clamp(dNorm, 0.0, 1.0), bristle, ridge);\n            light = light * (1.0 - rA * 0.54) + rCol * rA;\n            fireAlpha = max(fireAlpha, rA);\n        }\n\n        float seam = clamp(coreRim * outerRim * 1.35, 0.0, 1.0);\n        light += vec3(0.28, 0.08, 0.64) * seam * (0.28 + 0.12 * bristle);\n\n        float bA = clamp(coreRim * (0.48 + press * 0.36) * (outsideMask * 0.80 + lipBand * 0.48), 0.0, 0.90);\n        if (bA > 0.005) {\n            vec3 bCol = blueRamp(0.26 + coreRim * 0.56 + press * 0.16, ridge);\n            light = light * (1.0 - bA * 0.58) + bCol * bA;\n            fireAlpha = max(fireAlpha, bA);\n        }\n    }\n\n    // =========================================================================\n    // 2. CONCURRENT CLICK BLOOMS (4 slots — soft overlapping oil-brush swells)\n    // =========================================================================\n    float fireBodyA = fireAlpha;\n    for (int b = 0; b < 4; b++) {\n        float age = u_bPos[b].z;\n        float bStr = u_bPos[b].w;\n        if (bStr > 0.005 && age >= 0.0 && age <= 1.36) {\n            vec2 origin = u_bPos[b].xy;\n            float seed = u_bSeed[b].x;\n            float relShim = u_bSeed[b].y;\n\n            float life = smoothstep(0.0, 0.09, age) * rstep(0.28, 1.24, age) * bStr;\n            float lifePlume = smoothstep(0.0, 0.11, age) * rstep(0.24, 1.08, age) * bStr;\n\n            // A) Gentle perimeter silk wave gliding outward from the click origin\n            float dClick = length(lp - origin);\n            float waveR = age * 1.65;\n            float wd = (dClick - waveR) / (0.20 + age * 0.30);\n            float waveBand = exp(-wd * wd);\n            float waveMask = waveBand * smoothstep(0.0, 0.075, age) * rstep(0.14, 0.82, age) * bStr;\n\n            if (waveMask > 0.01 && sd > -0.06 && sd < 0.64) {\n                float wNoise = vnoise2(vec2(lp.x * 7.8 + seed, lp.y * 5.2 - age * 5.0));\n                float wReach = (0.12 + 0.24 * smoothstep(0.0, 0.30, age)) * (0.72 + 0.56 * wNoise) * rstep(0.18, 0.82, age);\n                float wDist = max(sd, 0.0) / max(wReach, 0.028);\n                float wDens = rstep(0.05, 1.08, wDist - (wNoise - 0.5) * 0.36) * waveMask * outsideMask;\n                float wDry = smoothstep(0.08 + clamp(wDist, 0.0, 1.0) * 0.34, 0.66, bristle * 0.64 + wNoise * 0.44);\n                wDens *= mix(1.0, wDry, smoothstep(0.24, 0.90, wDist));\n\n                float coolT = smoothstep(0.0, 0.48, age);\n                vec3 wCol = mix(blueRamp(0.58 + relShim * 0.16, ridge), redRamp(0.74 - wDist * 0.42, clamp(wDist, 0.0, 1.0), bristle, ridge), coolT);\n                float wA = clamp(wDens * 0.78, 0.0, 0.88);\n                light = light * (1.0 - wA * 0.52) + wCol * wA;\n                fireAlpha = max(fireAlpha, wA);\n\n                float lipFlash = lipBand * waveMask * (1.0 - coolT * 0.65);\n                light += mix(vec3(0.32, 0.78, 1.48), vec3(1.10, 0.28, 0.12), coolT) * lipFlash * 0.48;\n                fireAlpha = max(fireAlpha, clamp(lipFlash * 0.48, 0.0, 0.72));\n            }\n\n            // B) Soft blossoming painterly flame plume rising gently from click X\n            if (lifePlume > 0.01) {\n                float pxBase = clamp(origin.x, -u_btnHalf.x * 0.84, u_btnHalf.x * 0.84);\n                vec2 plumeBase = vec2(pxBase, u_btnHalf.y - 0.02);\n                vec2 pq = lp - plumeBase;\n                if (abs(pq.x) < 0.66 && pq.y > -0.10 && pq.y < 0.98) {\n                    float maxH = (0.22 + 0.42 * (1.0 - exp(-age * 4.8))) * (0.94 + 0.10 * sin(seed * 3.1));\n                    float hPos = max(pq.y / max(maxH, 0.12), 0.0);\n                    float sway = sin(hPos * 3.0 - age * 5.2 + seed * 4.1) * 0.048 * hPos;\n                    vec2 puv = vec2((pq.x + sway) * 3.6 + seed * 1.7, pq.y * 2.4 - age * 4.4);\n                    float pn1 = fbm2_2(puv);\n                    float pn2 = vnoise2(puv * 1.95 + vec2(pn1 * 0.95, -age * 2.8));\n                    float pH = clamp(pq.y / max(maxH, 0.12), 0.0, 1.35);\n                    float halfW = (0.26 + 0.12 * smoothstep(0.0, 0.28, pH)) * pow(max(1.0 - clamp(pH * 0.86, 0.0, 0.999), 0.0001), 0.78);\n                    float pr = abs(pq.x + sway + (pn1 - 0.5) * 0.15 * hPos) / max(halfW, 0.026);\n                    float pDry = smoothstep(0.08 + clamp(pH, 0.0, 1.0) * 0.34, 0.66, bristle * 0.62 + pn2 * 0.46);\n                    float pDens = rstep(0.10, 1.12, pr + (0.48 - pn1) * 0.30) * smoothstep(-0.08, 0.08, pq.y) * rstep(0.54, 1.14, pH + (pn2 - 0.5) * 0.18);\n                    pDens *= pDry * lifePlume * outsideMask;\n\n                    float pSoot = smoothstep(0.52, 1.02, pH) * pn1 * pDry * rstep(0.24, 1.18, age) * outsideMask * (1.0 - pDens * 0.5) * 0.24 * bStr;\n                    if (pDens > 0.005) {\n                        float pBlueCore = rstep(0.10, 0.76, pr) * rstep(0.05, 0.52, pH) * rstep(0.12, 0.62, age);\n                        vec3 pRed = redRamp(0.36 + (1.0 - pr) * 0.44 + pn2 * 0.18 - pH * 0.28, clamp(pH, 0.0, 1.0), bristle, ridge);\n                        vec3 pCol = mix(pRed, blueRamp(0.46 + (1.0 - pr) * 0.36, ridge), pBlueCore * 0.78);\n                        float pA = clamp(pDens * 0.78, 0.0, 0.90);\n                        light = light * (1.0 - pA * 0.56) + pCol * pA;\n                        fireAlpha = max(fireAlpha, pA);\n                    }\n                    if (pSoot > 0.005) {\n                        light = mix(light, vec3(0.072, 0.050, 0.062), clamp(pSoot * 0.62, 0.0, 0.55));\n                        fireAlpha = max(fireAlpha, clamp(pSoot * 0.58, 0.0, 0.62));\n                    }\n                }\n            }\n\n            // C) 9 calm buoyant painted sparks drifting gently outward & upward\n            if (life > 0.008) {\n                float kDrag = 2.6;\n                float dragPos = (1.0 - exp(-kDrag * age)) / kDrag;\n                float dragVel = exp(-kDrag * age);\n                float upAcc = 0.48 * (age - dragPos);\n                float upVel = 0.48 * (1.0 - dragVel);\n                float rScale = 1.0 - smoothstep(0.28, 1.24, age);\n                for (int j = 0; j < 9; j++) {\n                    float fj = float(j);\n                    float s1 = hash21(vec2(fj * 3.17 + seed, 4.71 + seed * 0.41));\n                    float s2 = hash21(vec2(fj * 5.31 + seed * 0.59, 8.13 + seed));\n                    float s3 = hash21(vec2(fj * 7.19 + 1.3, seed * 0.77 + fj));\n                    float ang = (s1 - 0.5) * 6.28318;\n                    float spd0 = 0.42 + s2 * 0.78;\n                    vec2 v0 = vec2(cos(ang) * spd0 * 1.08, sin(ang) * spd0 * 0.62 + 0.52);\n                    vec2 spStart = origin + vec2(cos(ang) * (u_btnHalf.x * 0.42 + s3 * 0.14), sin(ang) * (u_btnHalf.y * 0.52));\n                    vec2 sp = spStart + v0 * dragPos + vec2(0.0, upAcc);\n                    if (abs(lp.x - sp.x) < 0.068 && abs(lp.y - sp.y) < 0.068) {\n                        vec2 vel = v0 * dragVel + vec2(0.0, upVel);\n                        float gE = 0.0;\n                        if (s3 < 0.46) {\n                            gE = brushFleck(lp - sp, vel, (0.013 + s2 * 0.006) * rScale, (0.0038 + s1 * 0.0014) * rScale);\n                        } else if (s3 < 0.78) {\n                            gE = tumbleFlake(lp - sp, age * (4.2 + s1 * 3.8) + s2 * 6.28, (0.009 + s2 * 0.005) * rScale, (0.0048 + s1 * 0.0020) * rScale, age * (5.6 + s2 * 4.2), 0.14);\n                        } else {\n                            gE = microSpark(lp - sp, vel, (0.0036 + s2 * 0.0012) * rScale);\n                        }\n                        float isBlue = step(0.60, s1);\n                        vec3 cRed  = mix(vec3(1.75, 1.18, 0.48), vec3(0.86, 0.11, 0.05), smoothstep(0.0, 1.05, age));\n                        vec3 cBlue = mix(vec3(1.02, 1.44, 1.98), vec3(0.14, 0.38, 1.24), smoothstep(0.0, 1.05, age));\n                        vec3 eCol = mix(cRed, cBlue, isBlue);\n                        float vis = mix(0.42, 1.0, smoothstep(-0.03, 0.03, sd));\n                        float eInt = gE * life * vis;\n                        light += eCol * eInt * 0.80;\n                        fireAlpha = max(fireAlpha, clamp(eInt * 0.78, 0.0, 1.0));\n                    }\n                }\n            }\n\n            // D) 3 delicate under-lit matte ash flakes drifting slowly upward\n            if (age > 0.12 && age < 1.32 && bStr > 0.05) {\n                for (int a = 0; a < 3; a++) {\n                    float fa = float(a);\n                    float sA = hash21(vec2(fa * 4.9 + seed, 9.2 + seed * 0.3));\n                    float aT = clamp((age - 0.12) / 1.20, 0.0, 1.0);\n                    vec2 ap = vec2(\n                        origin.x * 0.58 + (sA - 0.5) * 0.56 + sin(age * 2.8 + fa * 2.3) * 0.065,\n                        u_btnHalf.y + 0.06 + aT * (0.48 + sA * 0.30)\n                    );\n                    if (abs(lp.x - ap.x) < 0.036 && abs(lp.y - ap.y) < 0.036) {\n                        float aLife = smoothstep(0.0, 0.24, aT) * rstep(0.46, 1.0, aT) * bStr;\n                        float gAsh = tumbleFlake(lp - ap, age * (2.6 + fa * 0.9) + sA * 6.0, 0.010 + sA * 0.003, 0.0046, age * 4.2 + fa * 1.4, 0.0);\n                        float ashA = clamp(gAsh * aLife * 0.54, 0.0, 0.60);\n                        float warmRim = rstep(-0.006, 0.012, lp.y - ap.y);\n                        vec3 ashCol = mix(vec3(0.058, 0.044, 0.054), vec3(0.40, 0.12, 0.045), warmRim * 0.48);\n                        light = mix(light, ashCol, ashA);\n                        fireAlpha = max(fireAlpha, ashA * 0.72);\n                    }\n                }\n            }\n        }\n    }\n\n    // =========================================================================\n    // 3. SUBTLE AMBIENT HOVER CONVECTION SPARKS (5 calm rising embers)\n    // =========================================================================\n    float ambVis = smoothstep(0.06, 0.92, hover + heat * 0.72);\n    if (ambVis > 0.02) {\n        for (int i = 0; i < 5; i++) {\n            float fi = float(i);\n            float cyc = fract(u_time * (0.22 + mod(fi * 0.07, 0.16)) + fi * 0.197);\n            float xBase = (fract(fi * 0.371) - 0.5) * (u_btnHalf.x * 1.66);\n            vec2 ep = vec2(xBase + sin(cyc * 4.2 + fi * 2.1) * 0.05, u_btnHalf.y + 0.02 + cyc * 0.48);\n            if (abs(lp.x - ep.x) < 0.048 && abs(lp.y - ep.y) < 0.048) {\n                float life = smoothstep(0.0, 0.20, cyc) * rstep(0.36, 1.0, cyc) * ambVis;\n                vec2 vel = vec2(cos(cyc * 4.2 + fi * 2.1) * 0.22, 0.46);\n                float gE = mod(fi, 2.0) < 0.5\n                    ? brushFleck(lp - ep, vel, 0.0095 * (0.65 + 0.35 * life), 0.0030)\n                    : microSpark(lp - ep, vel, 0.0028 * (0.7 + 0.3 * life));\n                float flick = 0.62 + 0.38 * sin(u_time * (4.1 + fi * 0.8) + fi * 3.3);\n                vec3 eCol = mix(vec3(1.55, 0.64, 0.20), vec3(0.34, 0.94, 1.72), step(0.60, fract(fi * 0.43)));\n                float eInt = gE * life * flick * (0.72 + fireBodyA * 0.28);\n                light += eCol * eInt * 0.58;\n                fireAlpha = max(fireAlpha, clamp(eInt * 0.64, 0.0, 1.0));\n            }\n        }\n    }\n\n    // Smooth filmic roll-off + premultiplied alpha invariant (zero dark fringe)\n    vec3 mapped = 1.0 - exp(-max(light, vec3(0.0)) * 0.98);\n    mapped = clamp(mapped, 0.0, 1.0);\n    float finalA = clamp(max(fireAlpha, max(mapped.r, max(mapped.g, mapped.b))), 0.0, 1.0);\n\n    gl_FragColor = vec4(mapped, finalA);\n}";
    class WebGLPainterlyFlameButton {
                constructor(container, options) {
                    this.container = typeof container === 'string'
                        ? document.querySelector(container)
                        : container;
                    if (!this.container) {
                        throw new Error('WebGLPainterlyFlameButton: container not found.');
                    }

                    this.options = Object.assign(
                        {
                            label: 'Ignite',
                            onClick: null,
                            onModeChange: null
                        },
                        options || {}
                    );

                    // Layout metrics (CSS px)
                    this._stageW = 432;
                    this._stageH = 288;
                    this._dpr = 1;
                    this._btnW = 152;
                    this._btnH = 48;
                    this._btnRad = 14;

                    // Spring & animation state
                    this._time = 0;
                    this._lastTs = 0;
                    this._rafId = 0;
                    this._destroyed = false;

                    this._isDown = false;
                    this._isFocused = false;
                    this._pointerActive = false;
                    this._hoverTarget = 0;
                    this._hover = 0;

                    this._pressTarget = 0;
                    this._press = 0;
                    this._pressVel = 0;

                    this._scaleSpring = 1;
                    this._scaleVel = 0;

                    this._livePressY = 0;
                    this._liveScale = 1;

                    this._heat = 0;
                    this._innerFlash = 0;
                    this._clickCount = 0;

                    // 4 concurrent click bloom ring buffer
                    this._bursts = [
                        { x: 0, y: 0, age: 99, str: 0, seed: 1.7, rel: 0.4 },
                        { x: 0, y: 0, age: 99, str: 0, seed: 4.3, rel: 0.6 },
                        { x: 0, y: 0, age: 99, str: 0, seed: 8.9, rel: 0.2 },
                        { x: 0, y: 0, age: 99, str: 0, seed: 13.5, rel: 0.8 }
                    ];
                    this._nextBurst = 0;
                    this._bPosData = new Float32Array(16);
                    this._bSeedData = new Float32Array(8);

                    // Rendering handles
                    this._gl = null;
                    this._program = null;
                    this._quadBuf = null;
                    this._uniforms = null;
                    this._ctx2d = null;
                    this._mode = 'none';

                    this._buildDOM();
                    this._initRenderer();
                    this._bindEvents();
                    this._resize();
                    this._startLoop();
                }

                // Construct stage, soft ambient shadow, flat button, and overlay canvas
                _buildDOM() {
                    this.stage = document.createElement('div');
                    this.stage.className = 'fl-btn-stage';

                    this.shadowEl = document.createElement('div');
                    this.shadowEl.className = 'fl-btn-shadow';
                    this.shadowEl.setAttribute('aria-hidden', 'true');

                    this.button = document.createElement('button');
                    this.button.type = 'button';
                    this.button.className = 'fl-btn-core';

                    this.labelEl = document.createElement('span');
                    this.labelEl.className = 'fl-btn-label';
                    this.labelEl.textContent = String(this.options.label);
                    this.button.appendChild(this.labelEl);

                    this.canvas = document.createElement('canvas');
                    this.canvas.className = 'fl-btn-fx';
                    this.canvas.setAttribute('aria-hidden', 'true');

                    this.stage.appendChild(this.shadowEl);
                    this.stage.appendChild(this.button);
                    this.stage.appendChild(this.canvas);
                    this.container.appendChild(this.stage);
                }

                // Attempt WebGL1 setup; fall back cleanly to Canvas 2D on any failure
                _initRenderer() {
                    try {
                        const attrs = {
                            alpha: true,
                            premultipliedAlpha: true,
                            antialias: false,
                            depth: false,
                            stencil: false,
                            preserveDrawingBuffer: false
                        };
                        const gl =
                            this.canvas.getContext('webgl', attrs) ||
                            this.canvas.getContext('experimental-webgl', attrs);
                        if (!gl) {
                            throw new Error('WebGL unavailable');
                        }

                        const vs = this._compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
                        const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
                        const prog = gl.createProgram();
                        gl.attachShader(prog, vs);
                        gl.attachShader(prog, fs);
                        gl.linkProgram(prog);
                        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
                            const err = gl.getProgramInfoLog(prog) || 'Program link failed';
                            gl.deleteShader(vs);
                            gl.deleteShader(fs);
                            gl.deleteProgram(prog);
                            throw new Error(err);
                        }
                        gl.deleteShader(vs);
                        gl.deleteShader(fs);

                        const buf = gl.createBuffer();
                        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
                        gl.bufferData(
                            gl.ARRAY_BUFFER,
                            new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
                            gl.STATIC_DRAW
                        );

                        const aPos = gl.getAttribLocation(prog, 'a_pos');
                        gl.enableVertexAttribArray(aPos);
                        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

                        this._uniforms = {
                            stageSize: gl.getUniformLocation(prog, 'u_stageSize'),
                            dpr: gl.getUniformLocation(prog, 'u_dpr'),
                            btnOffset: gl.getUniformLocation(prog, 'u_btnOffset'),
                            btnHalf: gl.getUniformLocation(prog, 'u_btnHalf'),
                            btnRad: gl.getUniformLocation(prog, 'u_btnRad'),
                            time: gl.getUniformLocation(prog, 'u_time'),
                            hover: gl.getUniformLocation(prog, 'u_hover'),
                            press: gl.getUniformLocation(prog, 'u_press'),
                            heat: gl.getUniformLocation(prog, 'u_heat'),
                            bPos: gl.getUniformLocation(prog, 'u_bPos[0]'),
                            bSeed: gl.getUniformLocation(prog, 'u_bSeed[0]')
                        };

                        gl.useProgram(prog);
                        gl.clearColor(0, 0, 0, 0);
                        gl.disable(gl.DEPTH_TEST);
                        gl.disable(gl.BLEND);

                        this._gl = gl;
                        this._program = prog;
                        this._quadBuf = buf;
                        this._ctx2d = null;
                        this._mode = 'webgl';
                    } catch (err) {
                        this._gl = null;
                        this._program = null;
                        this._quadBuf = null;
                        this._uniforms = null;
                        this._ctx2d = this.canvas.getContext('2d');
                        this._mode = '2d';
                    }

                    if (typeof this.options.onModeChange === 'function') {
                        this.options.onModeChange(this._mode);
                    }
                }

                _compileShader(gl, type, source) {
                    const shader = gl.createShader(type);
                    gl.shaderSource(shader, source);
                    gl.compileShader(shader);
                    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                        const info = gl.getShaderInfoLog(shader) || 'Shader compile error';
                        gl.deleteShader(shader);
                        throw new Error(info);
                    }
                    return shader;
                }

                _spawnBurst(localCssX, localCssY, heatBoost) {
                    const b = this._bursts[this._nextBurst];
                    this._nextBurst = (this._nextBurst + 1) % 4;
                    b.x = localCssX * 0.01;
                    b.y = localCssY * 0.01;
                    b.age = 0.0;
                    b.str = 1.0;
                    b.seed = Math.random() * 97.3 + 1.1;
                    b.rel = Math.random();

                    this._heat = Math.min(1.0, this._heat + heatBoost);
                    this._innerFlash = 0.55;

                    // Align satin inner wash to pointer click position inside the button
                    const pctX = Math.max(0, Math.min(100, ((localCssX + this._btnW * 0.5) / Math.max(1, this._btnW)) * 100));
                    const pctY = Math.max(0, Math.min(100, ((this._btnH * 0.5 - localCssY) / Math.max(1, this._btnH)) * 100));
                    this.button.style.setProperty('--fl-cx', pctX.toFixed(1) + '%');
                    this.button.style.setProperty('--fl-cy', pctY.toFixed(1) + '%');
                }

                _bindEvents() {
                    this._onPointerEnter = (e) => {
                        if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
                            this._hoverTarget = 1.0;
                        }
                    };

                    this._onPointerLeave = () => {
                        this._hoverTarget = 0.0;
                    };

                    this._onPointerDown = (e) => {
                        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
                        this._pointerActive = true;
                        this._isDown = true;
                        this._pressTarget = 1.0;
                        this._hoverTarget = 1.0;
                        // Gentle tactile nudge so rapid taps dip gracefully without slamming
                        this._pressVel = Math.max(this._pressVel, 1.8);
                        this._scaleVel = Math.min(this._scaleVel, -0.22);

                        const rect = this.button.getBoundingClientRect();
                        const lx = Math.max(-rect.width * 0.5, Math.min(rect.width * 0.5, e.clientX - rect.left - rect.width * 0.5));
                        const ly = Math.max(-rect.height * 0.5, Math.min(rect.height * 0.5, rect.top + rect.height * 0.5 - e.clientY));
                        this._spawnBurst(lx, ly, 0.18);
                    };

                    this._onPointerUp = () => {
                        if (!this._isDown) return;
                        this._isDown = false;
                        this._pressTarget = 0.0;
                        // Smooth calm release (zero sharp snap-back)
                        this._scaleVel = Math.max(this._scaleVel, 0.14);
                    };

                    this._onFocus = () => {
                        this._isFocused = true;
                    };

                    this._onBlur = () => {
                        this._isFocused = false;
                        if (this._isDown) {
                            this._isDown = false;
                            this._pressTarget = 0.0;
                        }
                    };

                    this._onKeyDown = (e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                            this._isDown = true;
                            this._pressTarget = 1.0;
                            this._pressVel = Math.max(this._pressVel, 1.8);
                            this._scaleVel = Math.min(this._scaleVel, -0.22);
                            this._spawnBurst(0, 0, 0.22);
                        }
                    };

                    this._onKeyUp = (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            this._isDown = false;
                            this._pressTarget = 0.0;
                            this._scaleVel = Math.max(this._scaleVel, 0.14);
                        }
                    };

                    this._onClick = () => {
                        this._clickCount += 1;
                        if (!this._pointerActive) {
                            this._pressVel = Math.max(this._pressVel, 1.6);
                            this._scaleVel = Math.min(this._scaleVel, -0.20);
                            this._spawnBurst(0, 0, 0.18);
                        }
                        this._pointerActive = false;
                        if (typeof this.options.onClick === 'function') {
                            this.options.onClick({ count: this._clickCount });
                        }
                    };

                    this._onResize = () => this._resize();

                    this._onContextLost = (e) => {
                        e.preventDefault();
                        this._gl = null;
                        this._program = null;
                        this._quadBuf = null;
                        this._uniforms = null;
                        this._ctx2d = this.canvas.getContext('2d');
                        this._mode = '2d';
                        if (typeof this.options.onModeChange === 'function') {
                            this.options.onModeChange(this._mode);
                        }
                    };

                    this._onContextRestored = () => {
                        this._initRenderer();
                        this._resize();
                    };

                    this.button.addEventListener('pointerenter', this._onPointerEnter);
                    this.button.addEventListener('pointerleave', this._onPointerLeave);
                    this.button.addEventListener('pointerdown', this._onPointerDown);
                    this.button.addEventListener('focus', this._onFocus);
                    this.button.addEventListener('blur', this._onBlur);
                    this.button.addEventListener('keydown', this._onKeyDown);
                    this.button.addEventListener('keyup', this._onKeyUp);
                    this.button.addEventListener('click', this._onClick);

                    window.addEventListener('pointerup', this._onPointerUp);
                    window.addEventListener('pointercancel', this._onPointerUp);
                    window.addEventListener('blur', this._onBlur);
                    window.addEventListener('resize', this._onResize);

                    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
                    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

                    if (typeof ResizeObserver === 'function') {
                        this._resizeObserver = new ResizeObserver(() => this._resize());
                        this._resizeObserver.observe(this.stage);
                    } else {
                        this._resizeObserver = null;
                    }
                }

                // Match backing canvas size to stage layout with capped DPR for fast smooth rendering
                _resize() {
                    if (this._destroyed) return;
                    const sw = Math.max(220, this.stage.clientWidth || 432);
                    const sh = Math.max(180, this.stage.clientHeight || 288);
                    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
                    const cw = Math.max(1, Math.round(sw * dpr));
                    const ch = Math.max(1, Math.round(sh * dpr));

                    this._stageW = sw;
                    this._stageH = sh;
                    this._dpr = cw / sw;

                    if (this.canvas.width !== cw || this.canvas.height !== ch) {
                        this.canvas.width = cw;
                        this.canvas.height = ch;
                    }

                    const bw = this.button.offsetWidth || 152;
                    const bh = this.button.offsetHeight || 48;
                    this._btnW = bw;
                    this._btnH = bh;

                    this.shadowEl.style.width = Math.max(40, bw - 4) + 'px';
                    this.shadowEl.style.height = Math.max(20, bh - 4) + 'px';

                    if (this._gl) {
                        this._gl.viewport(0, 0, cw, ch);
                    }
                }

                triggerBurst(localCssX, localCssY) {
                    const lx = typeof localCssX === 'number' ? localCssX : 0;
                    const ly = typeof localCssY === 'number' ? localCssY : 0;
                    this._pressVel = Math.max(this._pressVel, 1.8);
                    this._scaleVel = Math.min(this._scaleVel, -0.22);
                    this._spawnBurst(lx, ly, 0.20);
                }

                _stepSimulation(dt) {
                    this._time += dt;

                    // Sub-stepped critically damped springs for silky, non-bouncy press motion
                    const steps = 2;
                    const sdt = dt / steps;
                    const scaleTarget = this._isDown ? 0.972 : (this._hoverTarget > 0.5 ? 1.008 : 1.0);
                    for (let s = 0; s < steps; s++) {
                        const pAcc = (this._pressTarget - this._press) * 260.0 - this._pressVel * 32.0;
                        this._pressVel += pAcc * sdt;
                        this._press += this._pressVel * sdt;

                        const scAcc = (scaleTarget - this._scaleSpring) * 230.0 - this._scaleVel * 30.0;
                        this._scaleVel += scAcc * sdt;
                        this._scaleSpring += this._scaleVel * sdt;
                    }

                    const pClamped = Math.max(-0.02, Math.min(1.04, this._press));
                    const scClamped = Math.max(0.94, Math.min(1.03, this._scaleSpring));

                    this._hover += (this._hoverTarget - this._hover) * (1 - Math.exp(-9.5 * dt));
                    this._heat *= Math.exp(-2.1 * dt);
                    this._innerFlash *= Math.exp(-3.8 * dt);

                    // Advance concurrent click bloom slots
                    for (let i = 0; i < 4; i++) {
                        const b = this._bursts[i];
                        if (b.str > 0.0) {
                            b.age += dt;
                            if (b.age > 1.38) b.str = 0.0;
                        }
                        this._bPosData[i * 4 + 0] = b.x;
                        this._bPosData[i * 4 + 1] = b.y;
                        this._bPosData[i * 4 + 2] = b.age;
                        this._bPosData[i * 4 + 3] = b.str;
                        this._bSeedData[i * 2 + 0] = b.seed;
                        this._bSeedData[i * 2 + 1] = b.rel;
                    }

                    // Sync flat micro-press transform to both DOM and WebGL SDF
                    const pressY = pClamped * 1.4;
                    this._livePressY = pressY;
                    this._liveScale = scClamped;

                    this.button.style.transform =
                        'translate3d(0, ' + pressY.toFixed(2) + 'px, 0) scale(' + scClamped.toFixed(4) + ')';
                    this.button.style.setProperty('--fl-inner-flash', this._innerFlash.toFixed(3));
                    this.button.style.setProperty('--fl-glow', (this._hover * 12 + this._heat * 20).toFixed(1) + 'px');
                    this.button.style.setProperty('--fl-glow-r', (this._hover * 0.11 + this._heat * 0.16).toFixed(3));
                    this.button.style.setProperty('--fl-glow-b', (this._hover * 0.09 + pClamped * 0.16 + this._heat * 0.14).toFixed(3));

                    // Subtle calm hairline border shift
                    const borderMix = Math.min(1, this._hover * 0.45 + pClamped * 0.45 + this._heat * 0.55);
                    const br = Math.round(238 - borderMix * 32 + this._heat * 28);
                    const bg = Math.round(245 - borderMix * 28 - this._heat * 18);
                    const bb = Math.round(255 - this._heat * 26);
                    const ba = 0.11 + borderMix * 0.18;
                    if (!this._isFocused) {
                        this.button.style.borderColor =
                            'rgba(' + Math.min(255, br) + ',' + Math.max(150, bg) + ',' + Math.max(175, bb) + ',' + ba.toFixed(3) + ')';
                    } else {
                        this.button.style.borderColor = '';
                    }

                    // Soft ambient shadow stays subtle & grounded
                    this.shadowEl.style.transform =
                        'translate3d(0, ' + (4.0 - pClamped * 1.2).toFixed(2) + 'px, 0) scale(' + scClamped.toFixed(4) + ')';
                    this.shadowEl.style.opacity = (0.58 - pClamped * 0.18).toFixed(3);
                }

                _renderWebGL() {
                    const gl = this._gl;
                    const u = this._uniforms;
                    if (!gl || !u || !this._program) return;

                    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.useProgram(this._program);

                    gl.uniform2f(u.stageSize, this._stageW, this._stageH);
                    gl.uniform1f(u.dpr, this._dpr);
                    gl.uniform2f(u.btnOffset, 0.0, -this._livePressY);
                    gl.uniform2f(u.btnHalf, (this._btnW * 0.5 * this._liveScale) * 0.01, (this._btnH * 0.5 * this._liveScale) * 0.01);
                    gl.uniform1f(u.btnRad, (this._btnRad * this._liveScale) * 0.01);
                    gl.uniform1f(u.time, this._time);
                    gl.uniform1f(u.hover, this._hover);
                    gl.uniform1f(u.press, Math.max(0.0, this._press));
                    gl.uniform1f(u.heat, this._heat);
                    gl.uniform4fv(u.bPos, this._bPosData);
                    gl.uniform2fv(u.bSeed, this._bSeedData);

                    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                }

                _drawRoundedRect(ctx, x, y, w, h, r) {
                    const rad = Math.min(r, w * 0.5, h * 0.5);
                    ctx.beginPath();
                    ctx.moveTo(x + rad, y);
                    ctx.lineTo(x + w - rad, y);
                    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
                    ctx.lineTo(x + w, y + h - rad);
                    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
                    ctx.lineTo(x + rad, y + h);
                    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
                    ctx.lineTo(x, y + rad);
                    ctx.quadraticCurveTo(x, y, x + rad, y);
                    ctx.closePath();
                }

                _renderFallback2D() {
                    const ctx = this._ctx2d;
                    if (!ctx) return;
                    const cw = this.canvas.width;
                    const ch = this.canvas.height;
                    const dpr = this._dpr;

                    ctx.clearRect(0, 0, cw, ch);
                    const cx = cw * 0.5;
                    const cy = ch * 0.5 + this._livePressY * dpr;
                    const bw = this._btnW * this._liveScale * dpr;
                    const bh = this._btnH * this._liveScale * dpr;
                    const rad = this._btnRad * this._liveScale * dpr;

                    // Soft dual-tone rim sheen mirroring the WebGL flame
                    const energy = Math.min(1, 0.25 + this._hover * 0.4 + this._heat * 0.55);
                    ctx.save();
                    const grad = ctx.createLinearGradient(cx, cy + bh * 0.6, cx, cy - bh * 0.9);
                    grad.addColorStop(0, 'rgba(64, 175, 255, ' + (0.35 + energy * 0.35).toFixed(3) + ')');
                    grad.addColorStop(0.55, 'rgba(130, 62, 195, ' + (0.20 + energy * 0.25).toFixed(3) + ')');
                    grad.addColorStop(1, 'rgba(235, 68, 44, ' + (0.28 + energy * 0.38).toFixed(3) + ')');
                    ctx.strokeStyle = grad;
                    ctx.lineWidth = (1.5 + energy * 2.2) * dpr;
                    this._drawRoundedRect(ctx, cx - bw * 0.5, cy - bh * 0.5, bw, bh, rad);
                    ctx.stroke();

                    // Active gentle click blooms (Canvas 2D fallback)
                    for (let i = 0; i < 4; i++) {
                        const b = this._bursts[i];
                        if (b.str <= 0.01 || b.age > 1.25) continue;
                        const fade = Math.max(0, 1 - b.age / 1.25) * b.str * Math.min(1, b.age / 0.09);
                        const bx = cx + b.x * 100 * dpr;
                        const by = cy - b.y * 100 * dpr;
                        const drag = (1 - Math.exp(-2.6 * b.age)) / 2.6;
                        for (let j = 0; j < 8; j++) {
                            const s1 = Math.abs(Math.sin(j * 12.9898 + b.seed));
                            const s2 = Math.abs(Math.sin(j * 78.233 + b.seed * 0.7));
                            const ang = (s1 - 0.5) * Math.PI * 2;
                            const spd = (0.45 + s2 * 0.78) * 100 * dpr;
                            const px = bx + Math.cos(ang) * spd * drag;
                            const py = by + Math.sin(ang) * spd * 0.62 * drag - (0.52 * b.age * 100 * dpr);
                            ctx.globalAlpha = fade * 0.72;
                            ctx.fillStyle = s1 > 0.6 ? '#60c0ff' : (b.age < 0.35 ? '#ffb964' : '#e63b2a');
                            ctx.beginPath();
                            ctx.ellipse(px, py, 5 * dpr * fade, 2.2 * dpr * fade, ang, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                    ctx.globalAlpha = 1;
                    ctx.restore();
                }

                _startLoop() {
                    const tick = (ts) => {
                        if (this._destroyed) return;
                        if (!this._lastTs) this._lastTs = ts;
                        const dt = Math.min(0.05, Math.max(0.001, (ts - this._lastTs) * 0.001));
                        this._lastTs = ts;

                        this._stepSimulation(dt);
                        if (this._gl) {
                            this._renderWebGL();
                        } else {
                            this._renderFallback2D();
                        }
                        this._rafId = window.requestAnimationFrame(tick);
                    };
                    this._rafId = window.requestAnimationFrame(tick);
                }

                destroy() {
                    this._destroyed = true;
                    if (this._rafId) window.cancelAnimationFrame(this._rafId);
                    if (this._resizeObserver) this._resizeObserver.disconnect();

                    this.button.removeEventListener('pointerenter', this._onPointerEnter);
                    this.button.removeEventListener('pointerleave', this._onPointerLeave);
                    this.button.removeEventListener('pointerdown', this._onPointerDown);
                    this.button.removeEventListener('focus', this._onFocus);
                    this.button.removeEventListener('blur', this._onBlur);
                    this.button.removeEventListener('keydown', this._onKeyDown);
                    this.button.removeEventListener('keyup', this._onKeyUp);
                    this.button.removeEventListener('click', this._onClick);

                    window.removeEventListener('pointerup', this._onPointerUp);
                    window.removeEventListener('pointercancel', this._onPointerUp);
                    window.removeEventListener('blur', this._onBlur);
                    window.removeEventListener('resize', this._onResize);

                    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
                    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);

                    if (this._gl) {
                        if (this._quadBuf) this._gl.deleteBuffer(this._quadBuf);
                        if (this._program) this._gl.deleteProgram(this._program);
                    }
                    if (this._gl) {
                        var lose = this._gl.getExtension('WEBGL_lose_context');
                        if (lose) { try { lose.loseContext(); } catch (e) { /* ignore */ } }
                    }
                    if (this.stage && this.stage.parentNode) {
                        this.stage.parentNode.removeChild(this.stage);
                    }
                }
            }
    global.WebGLPainterlyFlameButton = WebGLPainterlyFlameButton;
})(typeof window !== "undefined" ? window : this);