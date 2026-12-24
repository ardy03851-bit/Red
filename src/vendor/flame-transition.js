(function (global) {
    "use strict";
    var STYLE_ID = "fl-painterly-trans-styles";
    if (typeof document !== "undefined" && !document.getElementById(STYLE_ID)) {
        var styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        styleEl.textContent = ".fl-trans-root{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40;overflow:hidden;display:none;}.fl-trans-root.is-running{display:block;pointer-events:auto;cursor:default;}.fl-trans-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;}.fl-trans-bar{position:absolute;left:0;right:0;height:clamp(28px,6.2vh,56px);background:#060609;pointer-events:none;will-change:transform;}.fl-trans-bar--top{top:0;transform:translate3d(0,-102%,0);border-bottom:1px solid rgba(118,186,255,0.14);}.fl-trans-bar--bottom{bottom:0;transform:translate3d(0,102%,0);border-top:1px solid rgba(255,118,72,0.14);}";
        document.head.appendChild(styleEl);
    }
    var VERTEX_SHADER_SOURCE = "attribute vec2 a_pos;\nvarying vec2 v_uv;\nvoid main() {\n    v_uv = a_pos * 0.5 + 0.5;\n    gl_Position = vec4(a_pos, 0.0, 1.0);\n}";
    var FRAGMENT_SHADER_SOURCE = "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n\nvarying vec2 v_uv;\n\nuniform float u_aspect;\nuniform float u_progress;\nuniform float u_mode;\nuniform float u_time;\nuniform float u_seed;\nuniform vec2  u_origin;\nuniform float u_maxR;\n\n// Spec-safe reversed smoothstep (requires edge0 < edge1)\nfloat rstep(float edge0, float edge1, float x) {\n    return 1.0 - smoothstep(edge0, edge1, x);\n}\n\n// Cinematic asymmetric ease-in-out curve\nfloat cineEase(float t) {\n    float x = clamp(t, 0.0, 1.0);\n    float s3 = x * x * (3.0 - 2.0 * x);\n    float s5 = x * x * x * (x * (x * 6.0 - 15.0) + 10.0);\n    return mix(s3, s5, 0.55);\n}\n\n// Deterministic 2D hash\nfloat hash21(vec2 p) {\n    p = fract(p * vec2(123.34, 456.21));\n    p += dot(p, p + 45.32);\n    return fract(p.x * p.y);\n}\n\n// Smooth value noise\nfloat vnoise2(vec2 p) {\n    vec2 i = floor(p);\n    vec2 f = fract(p);\n    vec2 u = f * f * (3.0 - 2.0 * f);\n    float a = hash21(i);\n    float b = hash21(i + vec2(1.0, 0.0));\n    float c = hash21(i + vec2(0.0, 1.0));\n    float d = hash21(i + vec2(1.0, 1.0));\n    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);\n}\n\n// Unrolled 2-octave and 3-octave FBM (kept lean for smooth 60fps)\nfloat fbm2_2(vec2 p) {\n    float v = 0.0;\n    v += 0.62 * vnoise2(p);\n    p = p * 2.07 + vec2(17.1, 31.7);\n    v += 0.38 * vnoise2(p);\n    return v;\n}\n\nfloat fbm2_3(vec2 p) {\n    float v = 0.0;\n    v += 0.54 * vnoise2(p);\n    p = p * 2.03 + vec2(11.3, 27.1);\n    v += 0.30 * vnoise2(p);\n    p = p * 2.09 + vec2(23.7, 9.4);\n    v += 0.16 * vnoise2(p);\n    return v;\n}\n\n// Soft oil-paint value banding for painterly impasto depth\nfloat paintBand(float v, float steps, float softness) {\n    float s = v * steps;\n    float f = fract(s);\n    float lo = max(0.01, 0.5 - softness);\n    float hi = min(0.99, 0.5 + softness);\n    return (floor(s) + smoothstep(lo, hi, f)) / steps;\n}\n\n// Impasto red-and-ochre combustion palette\nvec3 redRamp(float h, float bristle, float ridge) {\n    float rH = paintBand(clamp(h, 0.0, 1.0), 6.0, 0.13);\n    vec3 rUmber  = vec3(0.095, 0.016, 0.022);\n    vec3 rGarnet = vec3(0.420, 0.028, 0.036);\n    vec3 rCadm   = vec3(0.920, 0.092, 0.046);\n    vec3 rScar   = vec3(1.380, 0.305, 0.072);\n    vec3 rOchre  = vec3(1.660, 0.790, 0.290);\n    vec3 col = mix(rUmber, rGarnet, smoothstep(0.04, 0.26, rH));\n    col = mix(col, rCadm, smoothstep(0.24, 0.54, rH));\n    col = mix(col, rScar, smoothstep(0.52, 0.78, rH));\n    col = mix(col, rOchre, smoothstep(0.76, 0.99, rH));\n    col *= 0.86 + 0.22 * bristle;\n    col += vec3(0.20, 0.075, 0.022) * max(ridge, 0.0) * smoothstep(0.18, 0.85, h);\n    col *= 1.0 - max(-ridge, 0.0) * 0.14;\n    return col;\n}\n\n// Impasto cerulean-and-ice-blue oxygen reaction palette\nvec3 blueRamp(float h, float ridge) {\n    float bH = paintBand(clamp(h, 0.0, 1.0), 5.0, 0.12);\n    vec3 bVoid  = vec3(0.024, 0.056, 0.28);\n    vec3 bPruss = vec3(0.058, 0.240, 1.00);\n    vec3 bCerul = vec3(0.195, 0.720, 1.48);\n    vec3 bIce   = vec3(1.100, 1.460, 1.96);\n    vec3 col = mix(bVoid, bPruss, smoothstep(0.08, 0.36, bH));\n    col = mix(col, bCerul, smoothstep(0.34, 0.68, bH));\n    col = mix(col, bIce, smoothstep(0.66, 0.98, bH));\n    col += vec3(0.05, 0.16, 0.26) * max(ridge, 0.0) * smoothstep(0.20, 0.85, h);\n    return col;\n}\n\n// Three painted ember archetypes: tapered flick, tumbling chip, micro-spark\nfloat brushFleck(vec2 d, vec2 vel, float len, float wid) {\n    float vl = length(vel);\n    vec2 dir = vl > 0.0001 ? (vel / vl) : vec2(1.0, 0.0);\n    vec2 perp = vec2(-dir.y, dir.x);\n    float along = dot(d, dir);\n    float across = dot(d, perp);\n    float u = along / max(len, 0.001);\n    float taper = max(0.20, 1.0 - max(-u, 0.0) * 0.72 - max(u, 0.0) * 0.36);\n    float w = max(wid * taper, 0.0008);\n    return rstep(0.28, 1.08, length(vec2(u, across / w)));\n}\n\nfloat tumbleFlake(vec2 d, float rot, float rx, float ry, float phase, float soft) {\n    float cs = cos(rot);\n    float sn = sin(rot);\n    vec2 r = vec2(d.x * cs + d.y * sn, -d.x * sn + d.y * cs);\n    float fs = max(abs(cos(phase)), 0.24);\n    float sx = abs(r.x) / max(rx * fs, 0.0009);\n    float sy = abs(r.y) / max(ry, 0.0009);\n    float chip = max(sx + sy * 0.72, max(sx * 0.82, sy));\n    return rstep(0.42 - soft * 0.25, 1.05 + soft * 0.38, chip);\n}\n\nfloat microSpark(vec2 d, vec2 vel, float rad) {\n    float vl = length(vel);\n    vec2 dir = vl > 0.0001 ? (vel / vl) : vec2(0.0, 1.0);\n    vec2 perp = vec2(-dir.y, dir.x);\n    float safeR = max(rad, 0.0008);\n    return rstep(0.16, 1.12, length(vec2(dot(d, dir) / (safeR * 1.95), dot(d, perp) / safeR)));\n}\n\nvoid main() {\n    float phase = clamp(u_progress, 0.0, 1.0);\n    if (phase <= 0.0 || phase >= 1.0) {\n        gl_FragColor = vec4(0.0);\n        return;\n    }\n\n    vec2 p = (v_uv - 0.5) * vec2(u_aspect, 1.0);\n    float isOut = step(0.5, phase);\n    float pIn = cineEase(clamp(phase / 0.45, 0.0, 1.0));\n    float pOut = cineEase(clamp((phase - 0.55) / 0.45, 0.0, 1.0));\n    float midHold = smoothstep(0.36, 0.50, phase) * rstep(0.50, 0.64, phase);\n    float edgeFadeIn = smoothstep(0.0, 0.05, phase);\n    float edgeFadeOut = rstep(0.92, 1.0, phase);\n    float globalEnv = edgeFadeIn * edgeFadeOut;\n\n    // Unified signed distance: negative = veiled curtain, positive = open scene\n    float dRaw = 0.0;\n    float activeFront = 0.0;\n    vec2 brushUV = vec2(0.0);\n    vec2 flowDir = vec2(1.0, 0.0);\n    float perpCoord = 0.0;\n    float halfSpan = 0.5 * u_aspect;\n\n    if (u_mode < 0.5) {\n        // MODE 0: SWEEP — angled diagonal oil-brush fire curtain\n        vec2 dir = normalize(vec2(0.955, -0.295));\n        vec2 perp = vec2(-dir.y, dir.x);\n        float span = 0.5 * u_aspect * abs(dir.x) + 0.5 * abs(dir.y);\n        float sCoord = dot(p, dir);\n        perpCoord = dot(p, perp);\n        float pad = 0.58;\n        float frontIn = mix(-span - pad, span + pad, pIn);\n        float frontOut = mix(-span - pad, span + pad, pOut);\n        dRaw = isOut < 0.5 ? (sCoord - frontIn) : (frontOut - sCoord);\n        activeFront = isOut < 0.5 ? frontIn : frontOut;\n        flowDir = dir;\n        brushUV = vec2(perpCoord * 2.9 + u_seed * 0.37, sCoord * 1.45);\n    } else if (u_mode < 1.5) {\n        // MODE 1: IRIS — seamless 360-degree painterly flame eclipse\n        vec2 dp = p - u_origin;\n        float r = length(dp);\n        vec2 radDir = r > 0.0001 ? (dp / r) : vec2(1.0, 0.0);\n        float pad = 0.58;\n        float frontIn = mix(u_maxR + pad, -pad, pIn);\n        float frontOut = mix(-pad, u_maxR + pad, pOut);\n        dRaw = isOut < 0.5 ? (frontIn - r) : (r - frontOut);\n        activeFront = isOut < 0.5 ? frontIn : frontOut;\n        flowDir = isOut < 0.5 ? -radDir : radDir;\n        // Polar-seam-free swirl coordinates on unit circle\n        float sw = r * 1.65 - u_time * 0.32;\n        vec2 swirlDir = vec2(radDir.x * cos(sw) - radDir.y * sin(sw), radDir.x * sin(sw) + radDir.y * cos(sw));\n        brushUV = swirlDir * 2.65 + vec2(r * 1.2 + u_seed * 0.21, u_seed * 0.13);\n    } else {\n        // MODE 2: SPLIT — opposing cinema horizon curtains with hand-painted bow\n        float side = p.y >= 0.0 ? 1.0 : -1.0;\n        float ay = abs(p.y);\n        float bow = (p.x * p.x) / max(u_aspect * u_aspect * 0.25, 0.20) * 0.045;\n        float pad = 0.56;\n        float frontIn = mix(0.56 + pad, -pad, pIn);\n        float frontOut = mix(-pad, 0.56 + pad, pOut);\n        dRaw = isOut < 0.5 ? (frontIn - (ay - bow)) : ((ay - bow) - frontOut);\n        activeFront = isOut < 0.5 ? frontIn : frontOut;\n        flowDir = vec2(0.0, isOut < 0.5 ? -side : side);\n        perpCoord = p.x;\n        brushUV = vec2(p.x * 2.8 + side * 3.1 + u_seed * 0.31, (ay + side * 0.4) * 1.75);\n    }\n\n    // Soft global viewport guard near exact midpoint (zero pixel leak guaranteed)\n    float sealGuard = smoothstep(0.455, 0.485, phase) * rstep(0.515, 0.545, phase);\n\n    // Base oil-painted nocturnal soot curtain color\n    vec3 light = vec3(0.0);\n    float alpha = 0.0;\n\n    // Evaluate brushwork noise only where needed (deep inside & flame band)\n    if (dRaw < 0.62 || sealGuard > 0.001) {\n        float flowAnim = u_time * 1.25;\n        vec2 warpUV = brushUV + vec2(0.0, -flowAnim * 0.58 * (isOut < 0.5 ? 1.0 : 0.72));\n        float n1 = fbm2_3(warpUV);\n        float n2 = fbm2_2(warpUV * 1.92 + vec2(n1 * 1.15 - 0.56, -flowAnim * 0.44));\n\n        // Directional bristle grooves + 1-tap perpendicular impasto relief normal\n        vec2 bUV = vec2(brushUV.x * 5.2 + (n1 - 0.5) * 1.35, brushUV.y * 1.35 - flowAnim * 0.72);\n        float br0 = vnoise2(bUV);\n        float brOff = vnoise2(bUV + vec2(0.36, 0.0));\n        float fineHair = vnoise2(vec2(brushUV.x * 11.4 + (n2 - 0.5) * 0.9, brushUV.y * 1.25 - flowAnim * 0.95));\n        float bristle = smoothstep(0.10, 0.88, br0 * 0.62 + fineHair * 0.38);\n        float ridge = clamp((brOff - br0) * 3.1, -1.0, 1.0);\n\n        // Organic flame-lick edge displacement (slightly softer on receding tail)\n        float amp = mix(0.24, 0.21, isOut);\n        float lick = (n1 * 0.54 + n2 * 0.46 - 0.48) * amp;\n        float feather = (bristle - 0.5) * 0.095;\n        float d = dRaw + lick + feather;\n\n        // Deep opaque curtain mask behind the brush front\n        float curtainEdge = smoothstep(0.05, -0.09, d);\n        float dryTail = smoothstep(0.06, 0.68, bristle * 0.62 + n2 * 0.46);\n        float curtainMask = max(curtainEdge * mix(0.76, 1.0, smoothstep(-0.02, -0.22, d)), sealGuard);\n\n        if (curtainMask > 0.002) {\n            // Subtle nocturnal oil-canvas texture with warm garnet & prussian undertones\n            float cGrad = smoothstep(-0.18, -0.95, d);\n            vec3 baseSoot = mix(vec3(0.072, 0.024, 0.036), vec3(0.020, 0.020, 0.032), cGrad);\n            baseSoot += vec3(0.022, 0.012, 0.020) * (n2 - 0.5);\n            baseSoot *= 0.90 + 0.16 * bristle;\n            baseSoot += vec3(0.016, 0.010, 0.018) * max(ridge, 0.0);\n\n            // Faint breathing internal ember veins visible across the veiled canvas\n            float vein = smoothstep(0.64, 0.88, n1 * 0.58 + n2 * 0.42) * smoothstep(-0.10, -0.35, d);\n            float pulse = 0.45 + 0.55 * midHold;\n            vec3 veinCol = mix(vec3(0.045, 0.15, 0.44), vec3(0.42, 0.055, 0.036), smoothstep(0.32, 0.72, n2));\n            baseSoot += veinCol * vein * (0.28 + 0.42 * pulse);\n\n            // Subtle hushed breath glow right at midpoint scene swap\n            float centerBreath = exp(-dot(p, p) * 2.4) * midHold;\n            baseSoot += mix(vec3(0.03, 0.12, 0.34), vec3(0.24, 0.045, 0.042), smoothstep(-0.3, 0.3, p.y)) * centerBreath * 0.45;\n\n            light = baseSoot * curtainMask;\n            alpha = curtainMask;\n        }\n\n        // Active painted fire ribbon straddling the wipe edge\n        if (d > -0.46 && d < 0.42) {\n            float dBand = (d + 0.04) / 0.28;\n            float reachIn = rstep(-0.42, -0.02, d);\n            float outerLick = rstep(-0.04, 0.28, d);\n            float dryEdge = mix(1.0, dryTail, smoothstep(-0.05, 0.24, d));\n\n            // Broad crimson-to-ochre impasto flame body\n            float bodyShape = smoothstep(-0.44, -0.06, d) * outerLick * dryEdge;\n            float redHeat = clamp(0.18 + (1.0 - abs(dBand)) * 0.78 + (n2 - 0.5) * 0.28, 0.0, 1.0);\n            float rA = clamp(bodyShape * mix(0.95, 0.88, isOut), 0.0, 0.96);\n            if (rA > 0.004) {\n                vec3 rCol = redRamp(redHeat, bristle, ridge);\n                light = light * (1.0 - rA * 0.68) + rCol * rA;\n                alpha = max(alpha, rA);\n            }\n\n            // Iridescent violet CH transition seam nestled between red & blue zones\n            float seamPos = isOut < 0.5 ? (d - 0.055) : (d + 0.030);\n            float seam = exp(-(seamPos * seamPos) / 0.0052) * dryEdge;\n            light += vec3(0.32, 0.075, 0.68) * seam * mix(0.46, 0.28, isOut);\n            alpha = max(alpha, clamp(seam * 0.42, 0.0, 0.85));\n\n            // Razor-fine cerulean / ice-blue oxygen reaction front\n            float blueCenter = isOut < 0.5 ? 0.115 : 0.055;\n            float blueWid = isOut < 0.5 ? 0.0046 : 0.0038;\n            float blueEdge = exp(-((d - blueCenter) * (d - blueCenter)) / blueWid) * dryEdge;\n            float bStrength = mix(1.0, 0.58, isOut) * (0.82 + 0.28 * bristle);\n            float bA = clamp(blueEdge * bStrength, 0.0, 0.95);\n            if (bA > 0.004) {\n                vec3 bCol = blueRamp(0.32 + blueEdge * 0.66 + (n1 - 0.5) * 0.14, ridge);\n                light = light * (1.0 - bA * 0.52) + bCol * bA;\n                alpha = max(alpha, bA);\n            }\n\n            // Soft warm-and-cool leading atmospheric glaze spilling onto exposed scene\n            float spill = exp(-max(d, 0.0) * 6.8) * smoothstep(-0.08, 0.06, d);\n            vec3 spillCol = mix(vec3(0.06, 0.28, 0.88), vec3(0.84, 0.14, 0.07), isOut * 0.72 + 0.16);\n            vec3 spillRGB = spillCol * spill * 0.30;\n            light += spillRGB;\n            alpha = max(alpha, clamp(max(spillRGB.r, max(spillRGB.g, spillRGB.b)) * 0.85, 0.0, 0.42));\n\n            // Subtle dark charred dry-brush stroke wisps tucked inside the advancing body\n            float sootWisp = smoothstep(-0.32, -0.10, d) * rstep(-0.10, 0.02, d) * (1.0 - bristle) * n2 * 0.40;\n            if (sootWisp > 0.01) {\n                light = mix(light, vec3(0.036, 0.022, 0.028), sootWisp * (1.0 - reachIn * 0.25));\n            }\n        }\n    }\n\n    // =========================================================================\n    // 2. TRAILING PAINTED EMBERS (16 particles locked parametrically to front)\n    // =========================================================================\n    float pVis = smoothstep(0.03, 0.12, phase) * rstep(0.84, 0.99, phase) * (1.0 - midHold * 0.85);\n    if (pVis > 0.01) {\n        for (int i = 0; i < 16; i++) {\n            float fi = float(i);\n            float s1 = hash21(vec2(fi * 3.17 + u_seed, 5.13));\n            float s2 = hash21(vec2(fi * 7.41 + 2.3, u_seed * 0.61 + fi));\n            float s3 = hash21(vec2(fi * 11.13 + u_seed * 0.37, 8.71));\n            float cyc = fract(phase * (2.6 + s2 * 1.4) + s1);\n            float drift = (0.04 + cyc * 0.38) * (isOut < 0.5 ? 1.0 : -1.0);\n\n            vec2 ep = vec2(0.0);\n            vec2 vel = vec2(0.0);\n            if (u_mode < 0.5) {\n                vec2 dir = normalize(vec2(0.955, -0.295));\n                vec2 perp = vec2(-dir.y, dir.x);\n                float along = activeFront + drift * (isOut < 0.5 ? 0.85 : -0.95) + (s2 - 0.5) * 0.16;\n                float across = (s1 - 0.5) * (1.18 * u_aspect * 0.72 + 0.42) + sin(u_time * 3.2 + fi * 2.3) * 0.045;\n                ep = dir * along + perp * across;\n                vel = dir * (isOut < 0.5 ? 0.75 : -0.45) + vec2(0.0, 0.38 + s3 * 0.25);\n            } else if (u_mode < 1.5) {\n                float ang = (fi / 16.0) * 6.28318 + s1 * 0.6 + u_time * 0.35 * (s2 > 0.5 ? 1.0 : -1.0);\n                float rad = max(0.02, activeFront + drift * (isOut < 0.5 ? -0.75 : 0.75) + (s2 - 0.5) * 0.08);\n                vec2 rDir = vec2(cos(ang), sin(ang));\n                ep = u_origin + rDir * rad;\n                vel = vec2(-rDir.y, rDir.x) * 0.42 + rDir * (isOut < 0.5 ? -0.45 : 0.55);\n            } else {\n                float side = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;\n                float px = (s1 - 0.5) * (u_aspect * 0.96) + sin(u_time * 2.8 + fi * 1.9) * 0.05;\n                float py = side * max(0.01, activeFront + drift * (isOut < 0.5 ? 0.82 : -0.82));\n                ep = vec2(px, py);\n                vel = vec2(cos(fi * 3.1) * 0.16, side * (isOut < 0.5 ? -0.58 : 0.58));\n            }\n\n            // Tight early-exit check keeps particle pass practically free\n            if (abs(p.x - ep.x) < 0.060 && abs(p.y - ep.y) < 0.060) {\n                float life = smoothstep(0.0, 0.18, cyc) * rstep(0.45, 1.0, cyc) * pVis;\n                float sc = 0.65 + 0.55 * (1.0 - cyc);\n                float gE = 0.0;\n                if (s3 < 0.44) {\n                    gE = brushFleck(p - ep, vel, (0.022 + s2 * 0.014) * sc, (0.0050 + s1 * 0.0020) * sc);\n                } else if (s3 < 0.78) {\n                    gE = tumbleFlake(p - ep, u_time * (3.6 + s1 * 3.0) + s2 * 6.28, (0.014 + s2 * 0.006) * sc, (0.007 + s1 * 0.0028) * sc, u_time * (4.8 + s2 * 3.2), 0.16);\n                } else {\n                    gE = microSpark(p - ep, vel, (0.0052 + s2 * 0.0022) * sc);\n                }\n                float isBlue = step(0.62, s1) * mix(1.0, 0.55, isOut);\n                vec3 cRed = mix(vec3(1.78, 1.24, 0.52), vec3(0.92, 0.12, 0.05), cyc);\n                vec3 cBlue = mix(vec3(1.08, 1.48, 2.02), vec3(0.14, 0.42, 1.28), cyc);\n                vec3 eCol = mix(cRed, cBlue, isBlue);\n                float flick = 0.72 + 0.28 * sin(u_time * (5.2 + s2 * 4.2) + fi * 2.7);\n                float eInt = gE * life * flick;\n                light += eCol * eInt * 0.90;\n                alpha = max(alpha, clamp(eInt * 0.85, 0.0, 1.0));\n            }\n        }\n\n        // 6 matte charred ash specks trailing gracefully in the wake\n        for (int a = 0; a < 6; a++) {\n            float fa = float(a);\n            float sA = hash21(vec2(fa * 6.73 + u_seed, 11.4));\n            float sB = hash21(vec2(fa * 4.21 + 1.9, u_seed * 0.44));\n            float cycA = fract(phase * 1.9 + sA);\n            vec2 ap = vec2((sA - 0.5) * u_aspect * 0.92 + sin(u_time * 1.9 + fa * 2.4) * 0.06, (sB - 0.5) * 0.82 + cycA * 0.24 - 0.08);\n            if (abs(p.x - ap.x) < 0.036 && abs(p.y - ap.y) < 0.036) {\n                float aLife = smoothstep(0.0, 0.22, cycA) * rstep(0.45, 1.0, cycA) * pVis;\n                float gAsh = tumbleFlake(p - ap, u_time * (2.2 + fa * 0.6) + sA * 6.0, 0.013 + sB * 0.005, 0.0062, u_time * 3.8 + fa * 1.5, 0.0);\n                float ashA = clamp(gAsh * aLife * 0.62, 0.0, 0.68);\n                float warmEdge = rstep(-0.008, 0.014, p.y - ap.y);\n                vec3 ashCol = mix(vec3(0.052, 0.038, 0.048), vec3(0.44, 0.13, 0.045), warmEdge * 0.52);\n                light = light * (1.0 - ashA) + ashCol * ashA;\n                alpha = alpha * (1.0 - ashA) + ashA;\n            }\n        }\n    }\n\n    // Smooth filmic roll-off + premultiplied alpha invariant (zero fringe halos)\n    vec3 mapped = 1.0 - exp(-max(light, vec3(0.0)) * 1.02);\n    mapped = clamp(mapped, 0.0, 1.0);\n    float finalA = clamp(max(alpha, max(mapped.r, max(mapped.g, mapped.b))), 0.0, 1.0) * globalEnv;\n    mapped *= globalEnv;\n    finalA = max(finalA, sealGuard);\n    gl_FragColor = vec4(clamp(mapped, 0.0, finalA), finalA);\n}";
    class WebGLPainterlyFlameTransition {
                constructor(options) {
                    this.options = Object.assign(
                        {
                            mount: typeof document !== 'undefined' ? document.body : null,
                            duration: 2150,
                            mode: 'sweep',
                            letterbox: true,
                            onModeChange: null
                        },
                        options || {}
                    );

                    this._width = 1280;
                    this._height = 720;
                    this._dpr = 1;
                    this._aspect = 16 / 9;

                    this._running = false;
                    this._swapped = false;
                    this._progress = 0;
                    this._time = 0;
                    this._seed = 3.7;
                    this._durationMs = this.options.duration;
                    this._mode = this._normalizeMode(this.options.mode);
                    this._originX = 0;
                    this._originY = 0;
                    this._maxR = 1.2;
                    this._onSwap = null;
                    this._onComplete = null;
                    this._resolvePromise = null;
                    this._lastTs = 0;
                    this._rafId = 0;
                    this._destroyed = false;

                    this._gl = null;
                    this._program = null;
                    this._quadBuf = null;
                    this._uniforms = null;
                    this._ctx2d = null;
                    this._rendererMode = 'none';

                    this._buildDOM();
                    this._initRenderer();
                    this._bindEvents();
                    this._resize();
                }

                _normalizeMode(m) {
                    if (m === 'iris' || m === 'split' || m === 'sweep') return m;
                    return 'sweep';
                }

                _modeToFloat(m) {
                    if (m === 'iris') return 1.0;
                    if (m === 'split') return 2.0;
                    return 0.0;
                }

                _buildDOM() {
                    this.root = document.createElement('div');
                    this.root.className = 'fl-trans-root';
                    this.root.setAttribute('aria-hidden', 'true');

                    this.canvas = document.createElement('canvas');
                    this.canvas.className = 'fl-trans-canvas';
                    this.root.appendChild(this.canvas);

                    this.topBar = document.createElement('div');
                    this.topBar.className = 'fl-trans-bar fl-trans-bar--top';
                    this.bottomBar = document.createElement('div');
                    this.bottomBar.className = 'fl-trans-bar fl-trans-bar--bottom';
                    this.root.appendChild(this.topBar);
                    this.root.appendChild(this.bottomBar);

                    const parent = this.options.mount || document.body;
                    parent.appendChild(this.root);
                }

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
                        if (!gl) throw new Error('WebGL unavailable');

                        const vs = this._compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
                        const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
                        const prog = gl.createProgram();
                        gl.attachShader(prog, vs);
                        gl.attachShader(prog, fs);
                        gl.linkProgram(prog);
                        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
                            const info = gl.getProgramInfoLog(prog) || 'Program link failed';
                            gl.deleteShader(vs);
                            gl.deleteShader(fs);
                            gl.deleteProgram(prog);
                            throw new Error(info);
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
                            aspect: gl.getUniformLocation(prog, 'u_aspect'),
                            progress: gl.getUniformLocation(prog, 'u_progress'),
                            mode: gl.getUniformLocation(prog, 'u_mode'),
                            time: gl.getUniformLocation(prog, 'u_time'),
                            seed: gl.getUniformLocation(prog, 'u_seed'),
                            origin: gl.getUniformLocation(prog, 'u_origin'),
                            maxR: gl.getUniformLocation(prog, 'u_maxR')
                        };

                        gl.useProgram(prog);
                        gl.clearColor(0, 0, 0, 0);
                        gl.disable(gl.DEPTH_TEST);
                        gl.disable(gl.BLEND);

                        this._gl = gl;
                        this._program = prog;
                        this._quadBuf = buf;
                        this._ctx2d = null;
                        this._rendererMode = 'webgl';
                    } catch (err) {
                        this._gl = null;
                        this._program = null;
                        this._quadBuf = null;
                        this._uniforms = null;
                        this._ctx2d = this.canvas.getContext('2d');
                        this._rendererMode = '2d';
                    }

                    if (typeof this.options.onModeChange === 'function') {
                        this.options.onModeChange(this._rendererMode);
                    }
                }

                _compileShader(gl, type, source) {
                    const shader = gl.createShader(type);
                    gl.shaderSource(shader, source);
                    gl.compileShader(shader);
                    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                        const msg = gl.getShaderInfoLog(shader) || 'Shader compile error';
                        gl.deleteShader(shader);
                        throw new Error(msg);
                    }
                    return shader;
                }

                _bindEvents() {
                    this._onResize = () => this._resize();
                    this._onContextLost = (e) => {
                        e.preventDefault();
                        this._gl = null;
                        this._program = null;
                        this._quadBuf = null;
                        this._uniforms = null;
                        this._ctx2d = this.canvas.getContext('2d');
                        this._rendererMode = '2d';
                        if (typeof this.options.onModeChange === 'function') {
                            this.options.onModeChange(this._rendererMode);
                        }
                    };
                    this._onContextRestored = () => {
                        this._initRenderer();
                        this._resize();
                    };

                    window.addEventListener('resize', this._onResize);
                    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
                    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
                }

                // Cap backing resolution so fullscreen wipes remain silky at 60fps everywhere
                _resize() {
                    if (this._destroyed) return;
                    const vw = Math.max(320, window.innerWidth || 1280);
                    const vh = Math.max(240, window.innerHeight || 720);
                    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
                    const maxPixels = 1050000;
                    if (vw * vh * dpr * dpr > maxPixels) {
                        dpr = Math.max(0.75, Math.sqrt(maxPixels / (vw * vh)));
                    }

                    const cw = Math.max(1, Math.round(vw * dpr));
                    const ch = Math.max(1, Math.round(vh * dpr));

                    this._width = vw;
                    this._height = vh;
                    this._dpr = cw / vw;
                    this._aspect = vw / vh;

                    if (this.canvas.width !== cw || this.canvas.height !== ch) {
                        this.canvas.width = cw;
                        this.canvas.height = ch;
                    }

                    if (this._gl) {
                        this._gl.viewport(0, 0, cw, ch);
                    }
                }

                isPlaying() {
                    return this._running;
                }

                /**
                 * Plays the fullscreen painterly flame transition.
                 * Calls `onSwap()` cleanly at exact midpoint (progress = 0.50) while veiled.
                 * @param {Function} onSwap Callback invoked once behind 100% opaque curtain.
                 * @param {Object} opts Optional { mode, duration, originX, originY, letterbox, onComplete }
                 * @returns {Promise<void>}
                 */
                play(onSwap, opts) {
                    if (this._destroyed || this._running) {
                        return Promise.resolve();
                    }

                    const cfg = opts || {};
                    this._resize();

                    this._mode = this._normalizeMode(cfg.mode || this.options.mode);
                    this._durationMs = Math.max(700, Number(cfg.duration || this.options.duration) || 2150);
                    this._useLetterbox = typeof cfg.letterbox === 'boolean' ? cfg.letterbox : this.options.letterbox;

                    // Convert click coordinates (0..1 screen ratio) into aspect-corrected origin
                    const nx = typeof cfg.originX === 'number' ? Math.max(0.05, Math.min(0.95, cfg.originX)) : 0.5;
                    const ny = typeof cfg.originY === 'number' ? Math.max(0.05, Math.min(0.95, cfg.originY)) : 0.5;
                    this._originX = (nx - 0.5) * this._aspect;
                    this._originY = (0.5 - ny);

                    // Compute exact max corner distance from origin so Iris guarantees full seal
                    const hw = 0.5 * this._aspect;
                    const hh = 0.5;
                    const d1 = Math.hypot(-hw - this._originX, -hh - this._originY);
                    const d2 = Math.hypot(hw - this._originX, -hh - this._originY);
                    const d3 = Math.hypot(-hw - this._originX, hh - this._originY);
                    const d4 = Math.hypot(hw - this._originX, hh - this._originY);
                    this._maxR = Math.max(d1, d2, d3, d4);

                    this._seed = Math.random() * 83.7 + 1.4;
                    this._progress = 0;
                    this._swapped = false;
                    this._onSwap = typeof onSwap === 'function' ? onSwap : null;
                    this._onComplete = typeof cfg.onComplete === 'function' ? cfg.onComplete : null;
                    this._running = true;
                    this._lastTs = 0;

                    this.root.classList.add('is-running');
                    this._updateLetterbox(0);

                    return new Promise((resolve) => {
                        this._resolvePromise = resolve;
                        this._rafId = window.requestAnimationFrame((ts) => this._tick(ts));
                    });
                }

                _updateLetterbox(progress) {
                    if (!this._useLetterbox) {
                        this.topBar.style.transform = 'translate3d(0, -102%, 0)';
                        this.bottomBar.style.transform = 'translate3d(0, 102%, 0)';
                        return;
                    }
                    // Smooth trapezoid cinema bars entering early, holding across midpoint, retracting late
                    const enter = Math.min(1, progress / 0.24);
                    const exit = Math.min(1, (1 - progress) / 0.28);
                    const raw = Math.min(enter, exit);
                    const eased = raw * raw * (3 - 2 * raw);
                    const shift = (1 - eased) * 102;
                    this.topBar.style.transform = 'translate3d(0, -' + shift.toFixed(2) + '%, 0)';
                    this.bottomBar.style.transform = 'translate3d(0, ' + shift.toFixed(2) + '%, 0)';
                }

                _tick(ts) {
                    if (this._destroyed || !this._running) return;
                    if (!this._lastTs) this._lastTs = ts;
                    const dt = Math.min(0.05, Math.max(0.001, (ts - this._lastTs) * 0.001));
                    this._lastTs = ts;

                    this._time += dt;
                    this._progress = Math.min(1.0, this._progress + (dt * 1000) / this._durationMs);

                    // Guaranteed midpoint callback behind 100% opaque painted veil
                    if (!this._swapped && this._progress >= 0.5) {
                        this._swapped = true;
                        if (this._onSwap) {
                            try {
                                this._onSwap();
                            } catch (err) {
                                if (window.console && typeof window.console.error === 'function') {
                                    window.console.error(err);
                                }
                            }
                        }
                    }

                    this._updateLetterbox(this._progress);

                    if (this._gl) {
                        this._renderWebGL();
                    } else {
                        this._renderFallback2D();
                    }

                    if (this._progress >= 1.0) {
                        this._finish();
                        return;
                    }

                    this._rafId = window.requestAnimationFrame((nextTs) => this._tick(nextTs));
                }

                _renderWebGL() {
                    const gl = this._gl;
                    const u = this._uniforms;
                    if (!gl || !u || !this._program) return;

                    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
                    gl.clear(gl.COLOR_BUFFER_BIT);
                    gl.useProgram(this._program);

                    gl.uniform1f(u.aspect, this._aspect);
                    gl.uniform1f(u.progress, this._progress);
                    gl.uniform1f(u.mode, this._modeToFloat(this._mode));
                    gl.uniform1f(u.time, this._time);
                    gl.uniform1f(u.seed, this._seed);
                    gl.uniform2f(u.origin, this._originX, this._originY);
                    gl.uniform1f(u.maxR, this._maxR);

                    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                }

                _renderFallback2D() {
                    const ctx = this._ctx2d;
                    if (!ctx) return;
                    const w = this.canvas.width;
                    const h = this.canvas.height;
                    ctx.clearRect(0, 0, w, h);

                    const p = this._progress;
                    const isOut = p >= 0.5;
                    const local = isOut ? (p - 0.55) / 0.45 : p / 0.45;
                    const clamped = Math.max(0, Math.min(1, local));
                    const ease = clamped * clamped * (3 - 2 * clamped);
                    const cover = p >= 0.45 && p <= 0.55 ? 1 : (isOut ? 1 - ease : ease);

                    ctx.save();
                    if (this._mode === 'iris') {
                        ctx.fillStyle = '#0c080f';
                        ctx.globalAlpha = 1;
                        if (cover >= 0.999) {
                            ctx.fillRect(0, 0, w, h);
                        } else {
                            const maxR = Math.hypot(w, h) * 0.65;
                            const holeR = maxR * (1 - cover);
                            ctx.beginPath();
                            ctx.rect(0, 0, w, h);
                            ctx.arc(w * 0.5, h * 0.5, Math.max(1, holeR), 0, Math.PI * 2, true);
                            ctx.fill();
                            ctx.strokeStyle = isOut ? '#f2572b' : '#40b4ff';
                            ctx.lineWidth = Math.max(4, h * 0.028);
                            ctx.beginPath();
                            ctx.arc(w * 0.5, h * 0.5, Math.max(1, holeR), 0, Math.PI * 2);
                            ctx.stroke();
                        }
                    } else if (this._mode === 'split') {
                        const barH = h * 0.52 * cover;
                        ctx.fillStyle = '#0c080f';
                        ctx.fillRect(0, 0, w, barH);
                        ctx.fillRect(0, h - barH, w, barH);
                        const edgeCol = isOut ? '#f2572b' : '#40b4ff';
                        ctx.fillStyle = edgeCol;
                        ctx.globalAlpha = 0.72 * Math.sin(p * Math.PI);
                        ctx.fillRect(0, Math.max(0, barH - 6), w, 6);
                        ctx.fillRect(0, Math.min(h - 6, h - barH), w, 6);
                    } else {
                        const sx = isOut ? w * ease : 0;
                        const sw = isOut ? w * (1 - ease) : w * ease;
                        ctx.fillStyle = '#0c080f';
                        ctx.fillRect(sx, 0, sw, h);
                        const edgeX = isOut ? sx : sw;
                        const grad = ctx.createLinearGradient(edgeX - 48, 0, edgeX + 48, 0);
                        grad.addColorStop(0, 'rgba(220, 56, 36, 0.0)');
                        grad.addColorStop(0.5, isOut ? 'rgba(244, 108, 48, 0.85)' : 'rgba(66, 178, 255, 0.88)');
                        grad.addColorStop(1, 'rgba(66, 178, 255, 0.0)');
                        ctx.fillStyle = grad;
                        ctx.fillRect(edgeX - 48, 0, 96, h);
                    }
                    ctx.restore();
                }

                _finish() {
                    if (this._rafId) {
                        window.cancelAnimationFrame(this._rafId);
                        this._rafId = 0;
                    }
                    if (this._gl) {
                        this._gl.clear(this._gl.COLOR_BUFFER_BIT);
                    } else if (this._ctx2d) {
                        this._ctx2d.clearRect(0, 0, this.canvas.width, this.canvas.height);
                    }

                    this._running = false;
                    this._progress = 0;
                    this._updateLetterbox(0);
                    this.root.classList.remove('is-running');

                    const doneCb = this._onComplete;
                    const resolver = this._resolvePromise;
                    this._onSwap = null;
                    this._onComplete = null;
                    this._resolvePromise = null;

                    if (doneCb) doneCb();
                    if (resolver) resolver();
                }

                destroy() {
                    this._destroyed = true;
                    if (this._rafId) window.cancelAnimationFrame(this._rafId);
                    window.removeEventListener('resize', this._onResize);
                    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
                    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);

                    if (this._gl) {
                        if (this._quadBuf) this._gl.deleteBuffer(this._quadBuf);
                        if (this._program) this._gl.deleteProgram(this._program);
                    }
                    if (this.root && this.root.parentNode) {
                        this.root.parentNode.removeChild(this.root);
                    }
                }
            }
    global.WebGLPainterlyFlameTransition = WebGLPainterlyFlameTransition;
})(typeof window !== "undefined" ? window : this);