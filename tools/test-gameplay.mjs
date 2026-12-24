/* =============================================================================
 * test-gameplay.mjs — deterministic checks of the simulation.
 * Run: npm run test:gameplay   (from tools/)
 * ========================================================================== */

import { boot, step, checker, wait } from './harness.mjs';

const { page, errors, close } = await boot();
const t = checker();

await t.check('boots to the title screen', async () => {
  const s = await page.evaluate(() => ({ state: window.__emberwild.game.state, screen: window.__emberwild.ui.screen }));
  return { ok: s.state === 'title' && s.screen === 'title', info: JSON.stringify(s) };
});

await t.check('flame buttons are mounted and sized', () => page.evaluate(() => {
  const slot = document.querySelector('[class*="screen"][data-screen="title"] [data-action="start"]');
  const r = slot.getBoundingClientRect();
  return { ok: r.width > 100 && !!slot.querySelector('.fl-btn-core'), info: `${Math.round(r.width)}x${Math.round(r.height)}` };
}));

await t.check('clicking Begin starts a run', async () => {
  const p = await page.evaluate(() => {
    const r = document.querySelector('[class*="screen"][data-screen="title"] [data-action="start"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(p.x, p.y);
  await wait(900);
  const s = await page.evaluate(() => ({ state: window.__emberwild.game.state, screen: window.__emberwild.ui.screen }));
  return { ok: s.state === 'playing' && s.screen === 'game', info: JSON.stringify(s) };
});

await page.evaluate(() => window.__emberwild.loop.stop()); // deterministic stepping from here on

await t.check('walks both directions', async () => {
  const x0 = await page.evaluate(() => window.__emberwild.game.player.x);
  await step(page, 60, ['arrowright']);
  const x1 = await page.evaluate(() => window.__emberwild.game.player.x);
  await step(page, 60, ['arrowleft']);
  const x2 = await page.evaluate(() => window.__emberwild.game.player.x);
  return { ok: x1 > x0 + 100 && x2 < x1 - 60, info: `${x0.toFixed(0)} → ${x1.toFixed(0)} → ${x2.toFixed(0)}` };
});

await t.check('running is faster than walking', async () => {
  const measure = (run) => page.evaluate((run) => {
    const { game, input } = window.__emberwild;
    const x0 = game.player.x;
    for (let i = 0; i < 40; i++) {
      input.keys.add('arrowright');
      if (run) input.keys.add('shift');
      game.update(1 / 60);
      input.endFrame();
    }
    input.keys.delete('arrowright');
    input.keys.delete('shift');
    return game.player.x - x0;
  }, run);
  const walk = await measure(false);
  const run = await measure(true);
  return { ok: run > walk * 1.15, info: `walk ${walk.toFixed(1)} · run ${run.toFixed(1)}` };
});

await t.check('jumps and lands', () => page.evaluate(() => {
  const { game, input } = window.__emberwild;
  const p = game.player;
  const y0 = p.y;
  input._pressed.add(' '); input.keys.add(' ');
  game.update(1 / 60); input.endFrame();
  let peak = p.y;
  for (let i = 0; i < 20; i++) { game.update(1 / 60); input.endFrame(); peak = Math.max(peak, p.y); }
  input.keys.delete(' ');
  for (let i = 0; i < 120; i++) { game.update(1 / 60); input.endFrame(); }
  return { ok: peak > y0 + 60 && p.onGround, info: `rise ${(peak - y0).toFixed(0)}` };
}));

await t.check('dash bursts forward', () => page.evaluate(() => {
  const { game, input } = window.__emberwild;
  const p = game.player;
  input._pressed.add('j'); input.keys.add('j');
  game.update(1 / 60); input.endFrame(); input.keys.delete('j');
  let maxV = 0;
  for (let i = 0; i < 18; i++) { game.update(1 / 60); input.endFrame(); maxV = Math.max(maxV, Math.abs(p.vx)); }
  return { ok: maxV > 420, info: `peak speed ${maxV.toFixed(0)}` };
}));

await t.check('crouch animation', () => page.evaluate(() => {
  const { game, input } = window.__emberwild;
  for (let i = 0; i < 20; i++) { input.keys.add('arrowdown'); game.update(1 / 60); input.endFrame(); }
  const anim = game.player.anim;
  input.keys.delete('arrowdown');
  for (let i = 0; i < 10; i++) { game.update(1 / 60); input.endFrame(); }
  return { ok: anim === 'crouch', info: anim };
}));

await t.check('ember drains while burning', () => page.evaluate(() => {
  const { game } = window.__emberwild;
  const f0 = game.player.fuel;
  for (let i = 0; i < 120; i++) { game.update(1 / 60); game.input.endFrame(); }
  return { ok: game.player.fuel < f0, info: `${f0.toFixed(1)} → ${game.player.fuel.toFixed(1)}` };
}));

await t.check('ember pickups refuel', () => page.evaluate(() => {
  const { game } = window.__emberwild;
  const pk = game.world.pickups[0];
  if (!pk) return { ok: false, info: 'no pickups in world' };
  game.player.fuel = 40; game.player.x = pk.x; game.player.y = pk.y;
  const f0 = game.player.fuel;
  for (let i = 0; i < 6; i++) { game.update(1 / 60); game.input.endFrame(); }
  return { ok: game.player.fuel > f0, info: `${f0.toFixed(0)} → ${game.player.fuel.toFixed(1)}` };
}));

await t.check('kindling a waystone lights it and costs ember', () => page.evaluate(() => {
  const { game, input } = window.__emberwild;
  const b = game.world.braziers.find((b) => !b.lit);
  game.player.fuel = 90; game.player.x = b.x; game.player.y = b.y;
  const f0 = game.player.fuel;
  input._pressed.add('e'); input.keys.add('e');
  game.update(1 / 60); input.endFrame(); input.keys.delete('e');
  return { ok: b.lit && game.player.fuel < f0, info: `ember ${f0.toFixed(0)} → ${game.player.fuel.toFixed(0)}` };
}));

await t.check('night falls and wisps hunt', () => page.evaluate(() => {
  const { game } = window.__emberwild;
  game.phase = 'day'; game.phaseTime = 81.5;
  for (let i = 0; i < 40; i++) { game.update(1 / 60); game.input.endFrame(); }
  const phase = game.phase;
  for (let i = 0; i < 12 * 60; i++) { game.update(1 / 60); game.input.endFrame(); }
  return { ok: phase === 'night' && game._env.night > 0.4, info: `phase ${phase} · night ${game._env.night.toFixed(2)} · wisps ${game.wisps.length}` };
}));

await t.check('wisps burn the flame on contact', () => page.evaluate(() => {
  const { game } = window.__emberwild;
  game.player.fuel = 90; game.player.invuln = 0;
  if (!game.wisps.length) game.spawnWisp?.();
  const w = game.wisps[0];
  if (!w) return { ok: false, info: 'no wisp' };
  w.x = game.player.x; w.y = game.player.y + 40;
  const f0 = game.player.fuel;
  for (let i = 0; i < 10; i++) { game.update(1 / 60); game.input.endFrame(); }
  return { ok: game.player.fuel < f0 - 1, info: `${f0.toFixed(1)} → ${game.player.fuel.toFixed(1)}` };
}));

await t.check('running dry ends the run', async () => {
  await page.evaluate(() => {
    const g = window.__emberwild.game;
    g.player.x = g.world.bounds.minX + 300;
    g.player.y = g.world.heightAt(g.player.x);
    g.player.warmth = 0; g.player.invuln = 0; g.player.fuel = 0;
    for (let i = 0; i < 10; i++) { g.update(1 / 60); g.input.endFrame(); }
  });
  await page.evaluate(() => window.__emberwild.loop.start());
  await wait(6000);
  const s = await page.evaluate(() => ({ state: window.__emberwild.game.state, screen: window.__emberwild.ui.screen }));
  await page.evaluate(() => window.__emberwild.loop.stop());
  return { ok: s.state === 'dead' && s.screen === 'dead', info: JSON.stringify(s) };
});

await t.check('Try again starts a fresh run at full ember', async () => {
  const p = await page.evaluate(() => {
    const r = document.querySelector('[class*="screen"][data-screen="dead"] [data-action="restart"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
  });
  if (p.w < 40) return { ok: false, info: `slot ${p.w}px` };
  await page.mouse.click(p.x, p.y);
  await wait(900);
  const s = await page.evaluate(() => ({ state: window.__emberwild.game.state, fuel: window.__emberwild.game.player.fuel }));
  return { ok: s.state === 'playing' && s.fuel > 80, info: JSON.stringify(s) };
});

await t.check('pause menu + resume', async () => {
  await page.evaluate(() => window.__emberwild.game.pause());
  await wait(600);
  const paused = await page.evaluate(() => ({ state: window.__emberwild.game.state, screen: window.__emberwild.ui.screen }));
  const p = await page.evaluate(() => {
    const r = document.querySelector('[class*="screen"][data-screen="pause"] [data-action="resume"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(p.x, p.y);
  await wait(700);
  const resumed = await page.evaluate(() => window.__emberwild.game.state);
  return { ok: paused.state === 'paused' && paused.screen === 'pause' && resumed === 'playing', info: `${JSON.stringify(paused)} → ${resumed}` };
});

await t.check('surviving the third night wins', async () => {
  await page.evaluate(() => {
    const g = window.__emberwild.game;
    g.nightsSurvived = 2;
    g.phase = 'night'; g.phaseTime = 63.5;
    for (let i = 0; i < 120; i++) { g.update(1 / 60); g.input.endFrame(); }
  });
  await page.evaluate(() => window.__emberwild.loop.start());
  await wait(7000);
  const s = await page.evaluate(() => ({ state: window.__emberwild.game.state, screen: window.__emberwild.ui.screen }));
  await page.evaluate(() => window.__emberwild.loop.stop());
  return { ok: s.state === 'victory' && s.screen === 'victory', info: JSON.stringify(s) };
});

await t.check('howto + settings panels', async () => {
  await page.evaluate(() => window.__emberwild.game.enterTitle());
  await wait(600);
  const p = await page.evaluate(() => {
    const r = document.querySelector('[class*="screen"][data-screen="title"] [data-action="howto"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(p.x, p.y);
  await wait(700);
  const howto = await page.evaluate(() => window.__emberwild.ui.screen);
  await page.evaluate(() => window.__emberwild.ui.onAction('close'));
  await wait(500);
  await page.evaluate(() => window.__emberwild.ui.onAction('settings'));
  await wait(700);
  const settings = await page.evaluate(() => window.__emberwild.ui.screen);
  const quality = await page.evaluate(() => {
    const sel = document.getElementById('quality-select');
    sel.value = 'balanced';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return window.__emberwild.renderer.quality;
  });
  return { ok: howto === 'howto' && settings === 'settings' && quality === 'balanced', info: `${howto}/${settings}/quality ${quality}` };
});

await t.check('no runtime errors', async () => ({ ok: errors.length === 0, info: errors.slice(0, 3).join(' | ') || 'none' }));

const ok = t.summary();
await close();
process.exit(ok ? 0 : 1);
