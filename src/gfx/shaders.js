/* =============================================================================
 * shaders.js — every GLSL program used by the game renderer.
 *
 * Design notes
 *  - One shared "world" uniform block (camera, time, ambient, point lights, fog)
 *    so props, terrain and particles agree on the lighting model.
 *  - Lighting is a small forward loop over up to 8 point lights (the player's
 *    flame is always light #0). Warm falloff + cool ambient reads as oil paint.
 *  - The painterly quality comes from value-noise "brush" modulation applied in
 *    object space, never from a screen-space filter alone.
 * ========================================================================== */

export const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform vec2  u_res;        // render target size, px
uniform float u_time;       // seconds
uniform vec2  u_cam;        // world position at screen centre
uniform vec2  u_view;       // visible world size
uniform float u_night;      // 0 = day, 1 = deep night
uniform vec3  u_ambient;    // ambient sky light
uniform vec3  u_fogCol;     // atmospheric colour
uniform float u_fogAmt;     // 0..1
uniform float u_wind;       // 0..1 global wind energy
uniform int   u_lightCount;
uniform vec3  u_lightPos[8];
uniform vec3  u_lightCol[8];
uniform float u_lightRad[8];
uniform float u_lod;        // 1 = high quality, 0 = reduced

const float PI = 3.14159265359;

float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
    float v = 0.58 * vnoise(p);
    p = p * 2.03 + vec2(13.7, 7.1);
    v += 0.28 * vnoise(p);
    p = p * 2.07 + vec2(3.3, 19.4);
    v += 0.14 * vnoise(p);
    return v;
}

float fbm3(vec2 p) {
    float v = 0.5 * vnoise(p);
    p = p * 2.02 + vec2(11.3, 27.1);
    v += 0.27 * vnoise(p);
    p = p * 2.09 + vec2(23.7, 9.4);
    v += 0.15 * vnoise(p);
    p = p * 2.05 + vec2(5.1, 41.7);
    v += 0.08 * vnoise(p);
    return v;
}

// Soft oil-paint value banding: keeps gradients from looking digital.
float paintBand(float v, float steps, float soft) {
    float s = v * steps;
    float lo = max(0.005, 0.5 - soft);
    float hi = min(0.995, 0.5 + soft);
    return (floor(s) + smoothstep(lo, hi, fract(s))) / steps;
}

vec2 worldFromUv(vec2 uv) {
    return u_cam + (uv - 0.5) * u_view;
}

vec2 uvFromWorld(vec2 w) {
    return (w - u_cam) / u_view + 0.5;
}

// Shared point-light accumulation. \`ao\` darkens the response in crevices.
vec3 gatherLights(vec2 w, float ao) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) {
        if (i >= u_lightCount) break;
        vec2 d = u_lightPos[i].xy - w;
        float dist = length(d);
        float rad = max(u_lightRad[i], 1.0);
        float att = clamp(1.0 - dist / rad, 0.0, 1.0);
        att = att * att * (3.0 - 2.0 * att);       // smooth, painterly falloff
        att *= 1.0 / (1.0 + (dist * dist) / (rad * rad * 0.55));
        sum += u_lightCol[i] * att * ao;
    }
    return sum;
}

vec3 ambientAt(vec2 w) {
    // Slightly brighter near the top of the frame (open sky) and cooler low down.
    float up = clamp((w.y - (u_cam.y - u_view.y * 0.5)) / max(u_view.y, 1.0), 0.0, 1.0);
    return u_ambient * (0.72 + 0.42 * up);
}

float fogFactor(vec2 w) {
    float dz = abs(w.x - u_cam.x) / max(u_view.x * 0.62, 1.0);
    float dy = clamp((u_cam.y - w.y) / max(u_view.y, 1.0), 0.0, 1.0);
    return clamp((smoothstep(0.35, 1.25, dz) * 0.75 + dy * 0.3) * u_fogAmt, 0.0, 0.92);
}
`;

/* -------------------------------------------------------------------------- */
/* SKY                                                                        */
/* -------------------------------------------------------------------------- */

export const SKY_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;

uniform vec3  u_skyTop;
uniform vec3  u_skyMid;
uniform vec3  u_skyHorizon;
uniform vec3  u_skyGlow;     // warm haze colour near the horizon
uniform vec3  u_sunCol;
uniform vec2  u_sunPos;      // in aspect-corrected sky space (-0.5..0.5)
uniform vec2  u_moonPos;
uniform float u_sunVis;      // 0..1 sun above horizon
uniform float u_moonVis;     // 0..1 moon visibility
uniform float u_starVis;
uniform float u_aurora;      // 0..1
uniform float u_cloud;       // 0..1 cloud coverage multiplier
uniform float u_aspect;
uniform vec2  u_cam;         // world camera (parallax only)
uniform float u_lod;         // 1 = high quality
uniform float u_time;        // seconds
uniform float u_wind;        // 0..1 wind energy
uniform vec3  u_fogCol;      // horizon haze colour

// ---- shared helpers (duplicated small subset keeps the sky self-contained) --
float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.52 * vnoise(p);
    p = p * 2.03 + vec2(17.3, 5.1);
    v += 0.29 * vnoise(p);
    p = p * 2.07 + vec2(2.7, 31.9);
    v += 0.13 * vnoise(p);
    if (u_lod > 0.5) {
        p = p * 2.04 + vec2(9.1, 13.7);
        v += 0.06 * vnoise(p);
    }
    return v;
}

// A painted mountain / treeline ridge. Returns coverage 0..1 for a screen row.
float ridge(float x, float freq, float seed, float sharp, float tooth) {
    float base = fbm(vec2(x * freq + seed * 7.3, seed * 3.1));
    base = smoothstep(0.28, 0.82, base);
    float detail = 0.0;
    if (u_lod > 0.5) {
        detail = (vnoise(vec2(x * freq * 3.6 + seed, seed * 2.0)) - 0.5) * sharp;
        detail += (vnoise(vec2(x * freq * 12.0, seed * 5.0)) - 0.5) * tooth;
    }
    return clamp(base * 0.62 + detail, 0.0, 1.0);
}

void main() {
    float aspect = u_aspect;
    vec2 sp = vec2((v_uv.x - 0.5) * aspect, v_uv.y - 0.5);

    // ------------------------------- sky gradient
    float h = clamp(v_uv.y, 0.0, 1.0);
    vec3 col = mix(u_skyHorizon, u_skyMid, smoothstep(0.02, 0.55, h));
    col = mix(col, u_skyTop, smoothstep(0.42, 1.05, h));

    // Warm horizon band that survives into night (distant fires, last light)
    float horizonBand = exp(-pow((h - 0.10) * 5.2, 2.0));
    col += u_skyGlow * horizonBand * 0.55;

    // Canvas tooth in the sky: very low contrast, keeps it from looking flat.
    float toothTex = fbm(sp * vec2(9.0, 22.0) + 4.0);
    col *= 0.965 + 0.07 * toothTex;

    // ------------------------------- stars
    if (u_starVis > 0.01 && h > 0.28) {
        vec2 gp = sp * vec2(120.0, 210.0);
        vec2 cell = floor(gp);
        vec2 f = fract(gp) - 0.5;
        float rnd = hash21(cell);
        float star = smoothstep(0.035, 0.0, length(f)) * step(0.972, rnd);
        float twinkle = 0.55 + 0.45 * sin(u_time * (1.4 + rnd * 3.1) + rnd * 40.0);
        vec3 starCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.72), fract(rnd * 7.7));
        col += starCol * star * twinkle * u_starVis * smoothstep(0.26, 0.55, h) * 1.35;
    }

    // ------------------------------- moon
    vec2 md = sp - u_moonPos;
    float moonD = length(md);
    float moonDisc = smoothstep(0.034, 0.0305, moonD);
    float moonHalo = exp(-moonD * 34.0) * 0.20 + exp(-moonD * 10.0) * 0.055;
    // painted moon: soft terminator + craters, never a flat white circle
    float litSide = smoothstep(-0.055, 0.02, md.x + md.y * 0.6);
    vec3 moonCol = mix(vec3(0.62, 0.69, 0.82), vec3(0.95, 0.93, 0.88), litSide);
    float moonCraters = 0.86 + 0.14 * fbm(md * 260.0);
    col += moonCol * (moonDisc * 0.72 * moonCraters + moonHalo * 0.5) * u_moonVis;

    // ------------------------------- sun
    vec2 sd = sp - u_sunPos;
    float sunD = length(sd);
    float sunDisc = smoothstep(0.036, 0.026, sunD);
    float sunGlow = exp(-sunD * 13.0) * 0.34 + exp(-sunD * 4.0) * 0.11;
    col += u_sunCol * (sunDisc * 1.15 + sunGlow) * u_sunVis;
    col += u_skyGlow * sunGlow * 0.45 * u_sunVis;

    // ------------------------------- aurora (night only, high quality)
    if (u_aurora > 0.01 && u_lod > 0.5) {
        float ax = sp.x * 1.5 + u_time * 0.012;
        float ribbon = fbm(vec2(ax * 1.7, sp.y * 3.4 - u_time * 0.03));
        float band = exp(-pow((sp.y - (0.26 + 0.10 * sin(ax * 2.1) + 0.05 * sin(ax * 5.3))) * 5.5, 2.0));
        float curtain = band * smoothstep(0.42, 0.78, ribbon);
        vec3 auroraCol = mix(vec3(0.10, 0.55, 0.42), vec3(0.16, 0.42, 0.85), smoothstep(0.0, 0.7, ribbon));
        col += auroraCol * curtain * u_aurora * 0.55;
    }

    // ------------------------------- painted clouds
    {
        float drift = u_time * (0.004 + u_wind * 0.010);
        vec2 cp = vec2(sp.x * 1.05 + drift, sp.y * 2.15 - drift * 0.35);
        // domain-warped fbm gives soft, hand-mixed cloud masses
        vec2 warp = vec2(fbm(cp * 1.6 + 3.1), fbm(cp * 1.6 + 11.7));
        float c1 = fbm(cp * 1.35 + warp * 1.1);
        float c2 = fbm(cp * 3.1 + warp * 0.6 + 5.0);
        float mass = smoothstep(0.54, 0.80, c1) * 0.78 + smoothstep(0.64, 0.86, c2) * 0.30;
        mass *= smoothstep(-0.02, 0.34, sp.y) * u_cloud * 0.85;
        // vertical "dry brush" striations
        mass *= 0.88 + 0.18 * vnoise(vec2(sp.x * 42.0, sp.y * 9.0));
        float sunward = clamp(1.0 - sunD * 2.2, 0.0, 1.0);
        vec3 cloudLit = mix(u_skyHorizon, u_sunCol, 0.35 + 0.45 * sunward);
        vec3 cloudShade = mix(u_skyMid, u_skyTop, 0.55);
        vec3 cloudCol = mix(cloudShade, cloudLit, smoothstep(0.32, 0.95, c1) * 0.85 + 0.15);
        col = mix(col, cloudCol, clamp(mass, 0.0, 0.72));
    }

    // ------------------------------- painted ridge layers (parallax)
    // Layer 0: distant mountains, 1: mid hills with pines, 2: near treeline
    vec3 farCol  = mix(u_skyHorizon, u_skyMid, 0.62) * 0.62;
    vec3 midCol  = mix(mix(u_skyHorizon, u_skyMid, 0.4) * 0.30, vec3(0.05, 0.06, 0.075), 0.35);
    vec3 nearCol = mix(vec3(0.055, 0.060, 0.070), vec3(0.012, 0.016, 0.024), 0.65);

    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        if (i == 2 && u_lod < 0.5) continue;
        float par = 0.00006 * pow(3.1, fi);
        float x = (v_uv.x - 0.5) * 3.4 + u_cam.x * par + fi * 13.0;
        float freq = i == 0 ? 0.55 : (i == 1 ? 0.95 : 1.45);
        float seed = 3.0 + fi * 5.7;
        float r = ridge(x, freq, seed, i == 0 ? 0.05 : 0.09, i == 2 ? 0.05 : 0.02);
        float baseY = i == 0 ? 0.30 : (i == 1 ? 0.235 : 0.185);
        float top = baseY + r * (i == 0 ? 0.26 : 0.17);
        // soft painted edge
        float aa = 0.006 + 0.004 * fi;
        float cover = smoothstep(top + aa, top - aa, v_uv.y);
        vec3 layerCol = i == 0 ? farCol : (i == 1 ? midCol : nearCol);
        // atmospheric light on ridge tops
        float rim = smoothstep(top - 0.035, top + 0.004, v_uv.y) * cover;
        layerCol += u_skyGlow * rim * (i == 0 ? 0.30 : 0.16);
        layerCol += u_sunCol * rim * 0.10 * u_sunVis;
        // vertical brush texturing within the mass
        float brush = vnoise(vec2(x * 26.0, v_uv.y * 120.0));
        layerCol *= 0.92 + 0.14 * brush;
        col = mix(col, layerCol, cover * (i == 0 ? 0.90 : (i == 1 ? 0.96 : 1.0)));
    }

    // ------------------------------- low ground haze
    float haze = smoothstep(0.26, 0.0, v_uv.y) * 0.42;
    col = mix(col, u_fogCol, haze * 0.5);

    // Very subtle vignette in the sky keeps focus at the horizon
    col *= 1.0 - 0.10 * smoothstep(0.4, 1.2, length(sp * vec2(0.8, 1.4)));

    fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/* TERRAIN                                                                    */
/* -------------------------------------------------------------------------- */

export const TERRAIN_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_world;
layout(location = 1) in float a_surf;

uniform vec2 u_cam;
uniform vec2 u_view;

out vec2 v_world;
out float v_surf;

void main() {
    v_world = a_world;
    v_surf = a_surf;
    vec2 uv = (a_world - u_cam) / u_view + 0.5;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const TERRAIN_FS = COMMON + /* glsl */ `
in vec2 v_world;
in float v_surf;
out vec4 fragColor;

uniform vec3 u_mossDark;
uniform vec3 u_mossLight;
uniform vec3 u_soil;
uniform vec3 u_rock;
uniform vec3 u_deep;
uniform float u_edgeSoft; // world units per pixel near the silhouette

void main() {
    float x = v_world.x;
    float surface = v_surf;

    // Distance below the surface (0 at the very top edge).
    float d = surface - v_world.y;
    if (d < 0.0) discard;

    // Hand-painted silhouette: tiny irregularity so the edge never looks vector.
    float edgeN = fbm3(vec2(x * 0.055, 3.7)) - 0.5;
    float edgeJitter = edgeN * 2.6 + (vnoise(vec2(x * 0.9, 11.0)) - 0.5) * 0.9;
    float dd = d + edgeJitter;
    if (dd < 0.0) discard;

    // ---------------- painterly material fields
    float strata = fbm3(vec2(x * 0.006, v_world.y * 0.020));
    float clumps = fbm2(vec2(x * 0.021, v_world.y * 0.055) + strata * 1.4);
    float bristle = vnoise(vec2(x * 0.085, v_world.y * 0.32 + strata * 6.0));
    float fine = vnoise(vec2(x * 0.42, v_world.y * 1.15));
    float moisture = fbm2(vec2(x * 0.0025, 17.3));

    // ---------------- depth-driven material blend
    float mossBand = smoothstep(24.0, 2.0, dd);
    float soilBand = smoothstep(96.0, 18.0, dd);
    float rockBand = smoothstep(260.0, 120.0, dd);

    vec3 col = u_rock;
    col = mix(col, u_soil, soilBand);
    col = mix(col, u_mossDark, mossBand * 0.95);

    // painted tonal variation
    col *= 0.80 + 0.34 * clumps;
    col *= 0.92 + 0.15 * bristle;
    col = mix(col, col * vec3(1.06, 1.03, 0.94), fine * 0.4);

    // strata bands in the rock, like layered sediment in a painting
    float bandWobble = sin(x * 0.0032 + 1.7) * 26.0 + sin(x * 0.011 + 0.4) * 9.0;
    float band = sin((v_world.y + strata * 40.0 + bandWobble) * 0.075) * 0.5 + 0.5;
    band = pow(band, 1.6);
    col = mix(col, col * vec3(1.07, 0.99, 0.92), band * (0.055 + 0.09 * rockBand));

    // moss / grass mat on the very top with dry-brush fringe
    float grassMask = mossBand * (0.55 + 0.45 * smoothstep(0.25, 0.75, fine));
    col = mix(col, u_mossLight, grassMask * 0.55 * smoothstep(0.3, 0.9, clumps));
    // a few vertical grass bristles hanging over the edge
    float fringe = vnoise(vec2(x * 2.3, 0.0));
    float fringeDepth = smoothstep(9.0, 0.0, dd) * (0.35 + 0.65 * fringe);
    col = mix(col, u_mossLight * (0.72 + 0.5 * fringe), fringeDepth * 0.35);

    // pebbles and brush dabs catching the light near the surface
    float pebble = smoothstep(0.86, 0.98, vnoise(vec2(x * 0.55, v_world.y * 0.55)));
    col = mix(col, col * 1.45 + vec3(0.05, 0.045, 0.038), pebble * smoothstep(90.0, 20.0, dd) * 0.7);
    // broad painted value patches (a painter's hand, not a texture map)
    float paintPatch = fbm2(vec2(x * 0.0011, v_world.y * 0.0030) + 7.0);
    col *= 0.80 + 0.42 * paintPatch;

    // buried stones: dark pebbles with a lit crown, scattered through the soil
    vec2 sp = vec2(x * 0.020, v_world.y * 0.026);
    float stoneField = vnoise(sp * 3.1 + 4.7);
    float stoneMask = smoothstep(0.76, 0.90, stoneField) * smoothstep(320.0, 30.0, dd);
    if (stoneMask > 0.001) {
        float stoneShade = smoothstep(0.62, 0.95, vnoise(sp * 9.0));
        vec3 stoneCol = mix(u_rock * 0.72, u_rock * 1.5 + vec3(0.05, 0.042, 0.03), stoneShade);
        col = mix(col, stoneCol, stoneMask * 0.6);
    }
    // root / bristle strokes running down from the grass mat
    float roots = vnoise(vec2(x * 0.09, v_world.y * 0.012 + 3.3));
    col *= 1.0 - smoothstep(0.62, 0.92, roots) * smoothstep(120.0, 10.0, dd) * 0.22;

    // damp patches: cooler, slightly glossy sheen
    float wet = smoothstep(0.56, 0.78, moisture) * smoothstep(30.0, 4.0, dd);
    col = mix(col, col * vec3(0.72, 0.86, 0.95), wet * 0.55);

    // ---------------- occlusion: deeper ground goes to dark mass
    float depthAO = mix(1.0, 0.46, smoothstep(60.0, 620.0, dd));
    depthAO *= mix(1.0, 0.78, smoothstep(0.35, 0.9, strata));
    float ao = mix(0.62, 1.0, depthAO);

    // ---------------- lighting
    vec3 lit = col * (ambientAt(v_world) + gatherLights(v_world, ao) * ao);

    // warm rim on the crest when a light sits below/behind the silhouette
    float rimMask = smoothstep(7.0, 0.0, dd);
    vec3 rimLight = gatherLights(v_world + vec2(0.0, 6.0), 1.0);
    lit += col * rimLight * rimMask * 0.22;
    // cool "sky" edge on the top rim, always visible even at night
    lit += vec3(0.05, 0.07, 0.10) * rimMask * (0.35 + 0.65 * u_night) * (0.4 + 0.6 * fine);

    // ---------------- deep mass fades to the fog / night colour
    float deepFade = smoothstep(420.0, 1150.0, dd);
    lit = mix(lit, u_deep, deepFade * 0.9);

    // distance haze towards the fog colour
    lit = mix(lit, u_fogCol, fogFactor(v_world) * 0.36);

    // dither to kill banding on the large gradients
    float dither = (hash21(v_world.xy * 0.71) - 0.5) * 0.012;
    fragColor = vec4(lit + dither, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/* SPRITES (instanced, lit)                                                   */
/* -------------------------------------------------------------------------- */

export const SPRITE_VS = COMMON + /* glsl */ `
layout(location = 0) in vec2 a_corner;   // 0..1 quad
layout(location = 1) in vec2 a_pos;      // world anchor
layout(location = 2) in vec2 a_size;     // world size
layout(location = 3) in vec4 a_uv;       // atlas rect
layout(location = 4) in vec4 a_tint;     // rgb + alpha
layout(location = 5) in float a_rot;
layout(location = 6) in float a_light;   // lighting influence
layout(location = 7) in float a_glow;    // emissive add
layout(location = 8) in vec2 a_pivot;    // anchor inside quad (0..1)

out vec2 v_uv;
out vec2 v_world;
out vec4 v_tint;
out float v_light;
out float v_glow;
out float v_alphaShape;
out vec2 v_local;

void main() {
    v_local = a_corner;
    vec2 local = (a_corner - a_pivot) * a_size;
    float c = cos(a_rot);
    float s = sin(a_rot);
    vec2 rotated = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
    vec2 world = a_pos + rotated;

    vec2 uv = (world - u_cam) / u_view + 0.5;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);

    v_uv = mix(a_uv.xy, a_uv.zw, a_corner);
    v_world = world;
    v_tint = a_tint;
    v_light = a_light;
    v_glow = a_glow;
    v_alphaShape = 1.0;
}
`;

export const SPRITE_FS = COMMON + /* glsl */ `
in vec2 v_uv;
in vec2 v_world;
in vec4 v_tint;
in float v_light;
in float v_glow;
in vec2 v_local;
out vec4 fragColor;

uniform sampler2D u_atlas;
uniform float u_sunAmt;
uniform float u_moonAmt;

void main() {
    vec4 tex = texture(u_atlas, v_uv);
    if (tex.a < 0.015) discard;

    vec3 albedo = tex.rgb;
    // gently tint with the instance colour (season / wetness / night)
    albedo *= v_tint.rgb;

    float ao = 0.72 + 0.28 * tex.a;

    // Lighting: props are lit by the same point lights as the terrain.
    // A cheap local-space gradient fakes form shading so flat painted sprites
    // still catch light from above.
    float formShade = 0.78 + 0.34 * v_local.y - 0.10 * v_local.x;
    vec3 ambient = ambientAt(v_world) * mix(1.0, 0.5, v_light) * formShade;
    vec3 direct = gatherLights(v_world, ao) * v_light * (0.8 + 0.4 * v_local.y);
    vec3 lit = albedo * (ambient + direct);

    // Distant/background sprites sit back into the haze.
    lit = mix(lit, u_fogCol, fogFactor(v_world) * 0.42);

    // Emissive pass (hot coals, brazier flames, wisps, pickups in the dark)
    lit += albedo * v_glow;

    // Painterly canvas grain, stable in object space
    lit *= 0.97 + 0.06 * hash21(floor(v_world * 1.7));

    fragColor = vec4(lit, tex.a * v_tint.a);
}
`;

/* -------------------------------------------------------------------------- */
/* ADDITIVE GLOW / PARTICLES                                                  */
/* -------------------------------------------------------------------------- */

export const ADDITIVE_VS = COMMON + /* glsl */ `
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec2 a_pos;
layout(location = 2) in vec2 a_size;
layout(location = 3) in vec4 a_uv;
layout(location = 4) in vec4 a_tint;
layout(location = 5) in float a_rot;
layout(location = 6) in float a_light;
layout(location = 7) in float a_glow;
layout(location = 8) in vec2 a_pivot;

out vec2 v_uv;
out vec4 v_tint;
out vec2 v_world;

void main() {
    vec2 local = (a_corner - a_pivot) * a_size;
    float c = cos(a_rot);
    float s = sin(a_rot);
    vec2 rotated = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
    vec2 world = a_pos + rotated;
    vec2 uv = (world - u_cam) / u_view + 0.5;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    v_uv = mix(a_uv.xy, a_uv.zw, a_corner);
    v_tint = a_tint;
    v_world = world;
}
`;

export const ADDITIVE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
in vec4 v_tint;
in vec2 v_world;
out vec4 fragColor;
uniform sampler2D u_atlas;

void main() {
    vec4 tex = texture(u_atlas, v_uv);
    float a = tex.a * v_tint.a;
    if (a <= 0.002) discard;
    vec3 c = tex.rgb * v_tint.rgb;
    fragColor = vec4(c * a, a);
}
`;

/* -------------------------------------------------------------------------- */
/* FLAME COMPOSITE                                                            */
/* -------------------------------------------------------------------------- */

export const FLAME_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
uniform vec2 u_origin;   // world position of the flame anchor
uniform vec2 u_size;     // world size of the flame quad
uniform vec2 u_cam;
uniform vec2 u_view;
out vec2 v_uv;
void main() {
    vec2 world = u_origin + (a_corner - vec2(0.5, 0.0)) * u_size;
    vec2 uv = (world - u_cam) / u_view + 0.5;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    v_uv = a_corner;
}
`;

export const FLAME_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_flame;
uniform float u_alpha;
uniform vec3  u_tintAdd;
uniform float u_time;
uniform float u_distort;

void main() {
    // gentle heat wobble on the sampled flame
    vec2 uv = v_uv;
    uv.x += sin(uv.y * 14.0 + u_time * 3.7) * 0.0016 * u_distort;
    vec4 c = texture(u_flame, uv);
    // unpremultiply, push the pigment, then re-premultiply so the flame keeps
    // its crimson/ice separation instead of washing into the glow around it
    vec3 straight = c.a > 0.0015 ? c.rgb / c.a : vec3(0.0);
    float lum = dot(straight, vec3(0.299, 0.587, 0.114));
    straight = mix(vec3(lum), straight, 1.26);
    straight = clamp(max(straight, vec3(0.0)) * 0.98, 0.0, 1.55);
    vec3 rgb = straight * c.a * u_alpha + u_tintAdd * c.a * u_alpha;
    float a = c.a * u_alpha;
    fragColor = vec4(rgb, a);
}
`;

/* -------------------------------------------------------------------------- */
/* POST                                                                       */
/* -------------------------------------------------------------------------- */

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_scene;
uniform float u_threshold;
uniform float u_knee;

void main() {
    vec3 c = texture(u_scene, v_uv).rgb;
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float soft = clamp(lum - u_threshold + u_knee, 0.0, 2.0 * u_knee);
    soft = soft * soft / (4.0 * u_knee + 0.0001);
    float contrib = max(soft, lum - u_threshold) / max(lum, 0.0001);
    fragColor = vec4(min(c * contrib, vec3(8.0)), 1.0);
}
`;

export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_src;
uniform vec2 u_dir;      // texel-space direction
uniform float u_radius;

void main() {
    // 9-tap gaussian, painterly soft (no ringing)
    float w[5];
    w[0] = 0.2270270270;
    w[1] = 0.1945945946;
    w[2] = 0.1216216216;
    w[3] = 0.0540540541;
    w[4] = 0.0162162162;
    vec2 stepv = u_dir * u_radius;
    vec3 c = texture(u_src, v_uv).rgb * w[0];
    for (int i = 1; i < 5; i++) {
        vec2 o = stepv * float(i);
        c += texture(u_src, v_uv + o).rgb * w[i];
        c += texture(u_src, v_uv - o).rgb * w[i];
    }
    fragColor = vec4(c, 1.0);
}
`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_scene;
uniform sampler2D u_bloomTex;
uniform sampler2D u_flameHeat;
uniform vec2  u_res;
uniform float u_time;
uniform float u_bloom;
uniform float u_exposure;
uniform float u_grain;
uniform float u_vignette;
uniform float u_painterly;
uniform float u_night;
uniform vec2  u_flameScreen;  // uv of the flame centre
uniform float u_flameHeatAmt;
uniform float u_flash;        // white/heat flash on ignite / hit
uniform vec3  u_flashCol;
uniform float u_saturation;

float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec3 sampleScene(vec2 uv) {
    return texture(u_scene, uv).rgb;
}

vec3 aces(vec3 x) {
    const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
    vec2 uv = v_uv;
    vec2 px = 1.0 / u_res;

    // ------------------------- heat shimmer around the flame
    if (u_flameHeatAmt > 0.001) {
        vec2 d = (uv - u_flameScreen) * u_res;
        float dist = length(d);
        float radius = u_res.y * 0.42;
        float infl = smoothstep(radius, radius * 0.15, dist);
        vec2 dir = d / max(dist, 1.0);
        float wob = sin(uv.y * 130.0 + u_time * 6.0) * cos(uv.x * 90.0 - u_time * 3.4);
        uv += dir * wob * infl * 0.0038 * u_flameHeatAmt;
        // rising distortion above the flame
        uv.y -= infl * 0.0;
    }

    vec3 scene = sampleScene(uv);

    // ------------------------- painterly edge work
    // A light 4-tap "brush" average weighted by a stable noise field: softens
    // hard-edged geometry into something that reads as painted canvas.
    if (u_painterly > 0.001) {
        vec2 b = px * 1.35;
        float rot = hash21(floor(uv * u_res * 0.5)) * 6.2831;
        vec2 o1 = vec2(cos(rot), sin(rot)) * b;
        vec2 o2 = vec2(-o1.y, o1.x) * b;
        vec3 s1 = sampleScene(uv + o1);
        vec3 s2 = sampleScene(uv - o1);
        vec3 s3 = sampleScene(uv + o2);
        vec3 s4 = sampleScene(uv - o2);
        vec3 avg = (scene * 2.0 + s1 + s2 + s3 + s4) / 6.0;
        // only blend where local contrast is low, keep silhouettes crisp
        float lumC = dot(scene, vec3(0.333));
        float lumA = dot(avg, vec3(0.333));
        float keep = smoothstep(0.03, 0.16, abs(lumC - lumA));
        scene = mix(avg, scene, keep * 0.75 + 0.25);
        scene *= (1.0 - u_painterly) + u_painterly * 1.0;
    }

    // ------------------------- bloom
    vec3 bloom = texture(u_bloomTex, uv).rgb;
    scene += bloom * u_bloom;

    // ------------------------- exposure + tonemap
    scene *= u_exposure;
    vec3 color = aces(scene);

    // ------------------------- grading: teal shadows, warm highlights
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    vec3 shadowTint = vec3(0.86, 0.95, 1.12);
    vec3 highTint = vec3(1.06, 1.01, 0.94);
    color *= mix(shadowTint, highTint, smoothstep(0.08, 0.65, lum));
    color = mix(vec3(lum), color, u_saturation);

    // ignite / damage flash
    color += u_flashCol * u_flash * (0.35 + 0.65 * smoothstep(0.9, 0.0, length(v_uv - vec2(0.5))));

    // ------------------------- vignette
    vec2 vd = (v_uv - 0.5) * vec2(1.0, 1.12);
    float vig = smoothstep(1.18, 0.34, length(vd));
    color *= mix(1.0, vig, u_vignette);

    // ------------------------- canvas grain + fine dither
    float grain = hash21(v_uv * u_res + fract(u_time) * 91.7) - 0.5;
    float weave = sin(v_uv.x * u_res.x * 0.55) * sin(v_uv.y * u_res.y * 0.55);
    color += grain * u_grain * (0.7 + 0.3 * weave);
    color += (hash21(v_uv * u_res * 1.7) - 0.5) * (1.6 / 255.0);

    fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;
