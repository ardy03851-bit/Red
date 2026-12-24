/* =============================================================================
 * test-touch.mjs — iPad portrait: layout, touch HUD, stick + buttons.
 * Run: npm run test:touch
 * ========================================================================== */

import { boot, checker, wait } from './harness.mjs';

const { page, errors, close } = await boot({ width: 820, height: 1180, dpr: 2, touch: true, timeout: 240000 });
const t = checker();

await t.check('portrait layout has no overflow', () => page.evaluate(() => ({
  ok: document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight,
  info: `${document.documentElement.scrollWidth}x${document.documentElement.scrollHeight}`
})));

await t.check('touch controls are enabled on a touch device', () => page.evaluate(() => ({
  ok: document.body.dataset.touch === 'true' && getComputedStyle(document.getElementById('touch-ui')).display !== 'none',
  info: `touch=${document.body.dataset.touch}`
})));

await t.check('the canvas is retina-scaled but capped', () => page.evaluate(() => {
  const c = document.getElementById('game-canvas');
  return { ok: c.width >= window.innerWidth && c.width <= window.innerWidth * 2, info: `${c.width}x${c.height}` };
}));

await t.check('no console errors on the title screen', () => ({ ok: errors.length === 0, info: errors.slice(0, 2).join(' | ') || 'none' }));

await page.evaluate(() => window.__emberwild.game.startRun());
await wait(3000);

await t.check('start reaches gameplay', () => page.evaluate(() => ({
  ok: window.__emberwild.game.state === 'playing',
  info: window.__emberwild.game.state
})));

await t.check('virtual stick moves the flame', async () => {
  const st = await page.evaluate(() => {
    const r = document.getElementById('stick').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
  });
  await page.touchscreen.touchStart(st.x, st.y);
  await page.touchscreen.touchMove(st.x + st.w * 0.4, st.y);
  await wait(1200);
  const state = await page.evaluate(() => ({
    move: window.__emberwild.input.move,
    anim: window.__emberwild.game.player.anim
  }));
  await page.touchscreen.touchEnd();
  return { ok: state.move > 0.4, info: `move ${state.move.toFixed(2)} anim ${state.anim}` };
});

await t.check('jump button leaps', async () => {
  const p = await page.evaluate(() => {
    const r = document.getElementById('btn-jump').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.touchscreen.tap(p.x, p.y);
  await wait(250);
  const vy = await page.evaluate(() => window.__emberwild.game.player.vy);
  return { ok: vy > 50, info: `vy ${vy.toFixed(0)}` };
});

await t.check('pause button opens the pause menu', async () => {
  const p = await page.evaluate(() => {
    const r = document.getElementById('pause-btn').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.touchscreen.tap(p.x, p.y);
  await wait(1800);
  const s = await page.evaluate(() => ({ state: window.__emberwild.game.state, screen: window.__emberwild.ui.screen }));
  return { ok: s.state === 'paused' && s.screen === 'pause', info: JSON.stringify(s) };
});

const ok = t.summary();
await close();
process.exit(ok ? 0 : 1);
