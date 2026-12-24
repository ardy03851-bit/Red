/* =============================================================================
 * palette.js — the art direction for the sky: an elevation-driven palette.
 *
 * dayT: 0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset.
 * Weather is layered on top (rain desaturates, thickens clouds and fog).
 * ========================================================================== */

import { clamp01, lerp, smoothstep } from '../engine/math.js';

const P = {
  nightTop: [0.014, 0.020, 0.046],
  nightMid: [0.030, 0.048, 0.092],
  nightHorizon: [0.070, 0.098, 0.152],
  nightGlow: [0.230, 0.100, 0.066],
  nightAmbient: [0.140, 0.163, 0.232],

  goldTop: [0.120, 0.150, 0.260],
  goldMid: [0.390, 0.255, 0.300],
  goldHorizon: [0.820, 0.430, 0.220],
  goldGlow: [1.120, 0.560, 0.220],
  goldAmbient: [0.520, 0.400, 0.330],

  dayTop: [0.135, 0.275, 0.430],
  dayMid: [0.365, 0.490, 0.570],
  dayHorizon: [0.700, 0.680, 0.610],
  dayGlow: [0.900, 0.760, 0.520],
  dayAmbient: [0.840, 0.860, 0.900]
};

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const add3 = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

function blendPalette(weights, key) {
  const [wn, wg, wd] = weights;
  const n = P['night' + key] || P.nightTop;
  const g = P['gold' + key] || P.goldTop;
  const d = P['day' + key] || P.dayTop;
  return [
    n[0] * wn + g[0] * wg + d[0] * wd,
    n[1] * wn + g[1] * wg + d[1] * wd,
    n[2] * wn + g[2] * wg + d[2] * wd
  ];
}

/**
 * @param {number} dayT 0..1
 * @param {{rain?: number, wind?: number}} [weather]
 */
export function computeSky(dayT, weather = {}) {
  const rain = clamp01(weather.rain || 0);
  const wind = clamp01(weather.wind || 0);

  const sunAngle = (dayT - 0.25) * Math.PI * 2;
  const elevation = Math.sin(sunAngle);

  const dayW = smoothstep(0.10, 0.42, elevation);
  const nightW = smoothstep(0.04, -0.20, elevation);
  const goldW = clamp01(1 - dayW - nightW);
  const weights = [nightW, goldW, dayW];

  const skyTop = blendPalette(weights, 'Top');
  const skyMid = blendPalette(weights, 'Mid');
  const skyHorizon = blendPalette(weights, 'Horizon');
  const skyGlow = blendPalette(weights, 'Glow');
  let ambient = blendPalette(weights, 'Ambient');

  // rain drains colour and light
  const rainDim = 1 - rain * 0.42;
  ambient = scale3(ambient, rainDim);

  const night = clamp01(smoothstep(0.10, -0.16, elevation) + rain * 0.12);

  const sunX = -Math.cos(sunAngle) * 0.62;
  const sunY = elevation * 0.40 + 0.02;
  const sunVis = smoothstep(-0.10, 0.06, elevation) * (1 - rain * 0.75);

  const moonElev = -elevation;
  const moonX = Math.cos(sunAngle) * 0.55;
  const moonY = moonElev * 0.38 + 0.06;
  const moonVis = smoothstep(-0.05, 0.10, moonElev) * (0.65 + 0.35 * night) * (1 - rain * 0.8);

  const starVis = clamp01(smoothstep(0.02, -0.20, elevation)) * (1 - rain * 0.9);
  const aurora = clamp01(smoothstep(-0.05, -0.30, elevation)) * (1 - rain) * 0.8;

  const fogCol = mix3(mix3(skyHorizon, skyMid, 0.35), [0.02, 0.03, 0.05], night * 0.72);
  const fogAmt = clamp01(0.45 + rain * 0.5 + night * 0.18);

  const cloud = clamp01(0.55 + rain * 0.85);
  const exposure = lerp(1.0, 1.34, night) * (1 - rain * 0.05);

  return {
    dayT,
    elevation,
    night,
    weights,
    skyTop,
    skyMid,
    skyHorizon,
    skyGlow,
    ambient,
    fogCol,
    fogAmt,
    sunPos: [sunX, sunY],
    sunCol: mix3(P.goldGlow, [1.0, 0.94, 0.82], dayW),
    sunVis,
    moonPos: [moonX, moonY],
    moonVis,
    starVis,
    aurora,
    cloud,
    exposure,
    rain,
    wind
  };
}

/** Faint colour the flame casts on nearby geometry, used for tinting dust. */
export const FLAME_LIGHT = [1.0, 0.52, 0.20];
export const EMBER_LIGHT = [1.0, 0.38, 0.12];
export const WISP_LIGHT = [0.32, 0.62, 1.0];
