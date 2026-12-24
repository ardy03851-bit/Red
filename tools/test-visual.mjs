/* =============================================================================
 * test-visual.mjs — renders every screen to PNG for eyeballing.
 * Run: npm run shots            (writes tools/shots/*.png)
 * ========================================================================== */

import fs from 'node:fs';
import path from 'node:path';
import { boot, wait, ROOT } from './harness.mjs';

const OUT = path.join(ROOT, 'tools', 'shots');
fs.mkdirSync(OUT, { recursive: true });

const { page, errors, close } = await boot({ reducedMotion: false });

const shot = async (name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`wrote tools/shots/${name}.png`);
};

await wait(2500);
await shot('01-title');

await page.evaluate(() => {
  const g = window.__emberwild.game;
  g.startRun();
  g.postOverride = null;
});
await wait(2600);
await shot('02-day');

await page.evaluate(() => {
  const g = window.__emberwild.game;
  g.phase = 'night';
  g.phaseTime = 18;
});
await wait(2600);
await shot('03-night');

await page.evaluate(() => {
  const g = window.__emberwild.game;
  const b = g.world.braziers.find((v) => Math.abs(v.x - g.player.x) < 900);
  if (b) {
    b.lit = true; b.heat = 1; b.litTimer = 4;
    g.player.x = b.x + 120;
    g.player.y = g.world.heightAt(g.player.x);
  }
});
await wait(2400);
await shot('04-waystone');

await page.evaluate(() => window.__emberwild.ui.setScreen('howto'));
await wait(800);
await shot('05-howto');
await page.evaluate(() => window.__emberwild.ui.setScreen('settings'));
await wait(800);
await shot('06-settings');
await page.evaluate(() => {
  const ui = window.__emberwild.ui;
  ui.showDeathStats({ nightReached: 3, nightsSurvived: 2, fuelCollected: 34, braziersLit: 5, wispsScattered: 7 });
  ui.setScreen('dead');
});
await wait(800);
await shot('07-dead');
await page.evaluate(() => {
  const ui = window.__emberwild.ui;
  ui.showVictoryStats({ nightsSurvived: 3, fuelCollected: 52, braziersLit: 8, wispsScattered: 11 });
  ui.setScreen('victory');
});
await wait(800);
await shot('08-victory');

// the supplied flame transition, mid-wipe
await page.evaluate(() => {
  const ui = window.__emberwild.ui;
  ui.setScreen('game');
  ui.transition.play(() => {}, { mode: 'sweep', duration: 4000, letterbox: true });
});
await wait(2200);
await shot('09-transition');

// atlas contact sheet
const atlas = await page.evaluate(() => {
  const a = window.__emberwild.renderer.atlas.canvas;
  const c = document.createElement('canvas');
  c.width = a.width; c.height = a.height;
  const x = c.getContext('2d');
  x.fillStyle = '#c8ccd2'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(a, 0, 0);
  return c.toDataURL('image/png');
});
fs.writeFileSync(path.join(OUT, '10-atlas.png'), Buffer.from(atlas.split(',')[1], 'base64'));
console.log('wrote tools/shots/10-atlas.png');

console.log(errors.length ? `errors: ${errors.slice(0, 4).join(' | ')}` : 'no console errors');
await close();
