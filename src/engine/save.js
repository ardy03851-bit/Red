/* =============================================================================
 * save.js — tiny resilient localStorage wrapper.
 * ========================================================================== */

const KEY = 'emberwild.save.v1';

const DEFAULTS = {
  bestNights: 0,
  lastNight: 1,
  runs: 0,
  tutorialSeen: false,
  settings: {
    quality: 'auto',
    volume: 0.8,
    music: 0.5,
    showTouch: 'auto'
  }
};

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULTS),
      ...parsed,
      settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) }
    };
  } catch (e) {
    return structuredClone(DEFAULTS);
  }
}

export function writeSave(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (e) {
    /* private mode / quota — the game is perfectly playable without saving */
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch (e) { /* ignore */ }
}

export const SAVE_DEFAULTS = DEFAULTS;
