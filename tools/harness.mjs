/* =============================================================================
 * harness.mjs — shared plumbing for the headless checks.
 *
 * Boots the game in a real browser (WebGL), serves the repo over http and
 * exposes a few helpers so every test file stays short.
 *
 *   CHROME_PATH   path to a Chrome/Chromium binary (default: playwright/puppeteer cache)
 *   PORT          port for the local static server (default 8099)
 * ========================================================================== */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

export function serve(port = Number(process.env.PORT || 8099)) {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/') urlPath = '/index.html';
    const file = path.join(ROOT, urlPath);
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      return res.end('forbidden');
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end('not found');
      }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

export const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-gpu-sandbox'
];

export async function boot({ width = 1280, height = 720, dpr = 1, touch = false, reducedMotion = true, timeout = 180000 } = {}) {
  const server = await serve();
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: LAUNCH_ARGS,
    env: process.env
  });
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr, isMobile: touch, hasTouch: touch });
  if (reducedMotion) {
    // skip the 2 s flame wipe so the checks stay fast; the wipe itself is
    // exercised explicitly by test-visual.mjs
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  }
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await page.goto(`http://127.0.0.1:${process.env.PORT || 8099}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('!!window.__emberwild', { timeout });

  const close = async () => {
    await browser.close().catch(() => {});
    server.close();
  };
  return { page, browser, server, errors, close };
}

/** Advance the simulation deterministically, independent of render speed. */
export async function step(page, frames = 1, keys = []) {
  return page.evaluate(({ frames, keys }) => {
    const { game, input } = window.__emberwild;
    for (const k of keys) input.keys.add(k);
    for (let i = 0; i < frames; i++) { game.update(1 / 60); input.endFrame(); }
    for (const k of keys) input.keys.delete(k);
  }, { frames, keys });
}

export function checker() {
  const rows = [];
  return {
    async check(name, fn) {
      let ok = false;
      let info = '';
      try {
        const r = await fn();
        ok = !!(r === true || (r && r.ok));
        info = r && r.info !== undefined ? String(r.info) : '';
      } catch (err) {
        info = `threw: ${err.message}`;
      }
      rows.push({ name, ok, info });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  ${info}` : ''}`);
      return ok;
    },
    summary() {
      const passed = rows.filter((r) => r.ok).length;
      console.log(`\n${passed}/${rows.length} checks passed`);
      return passed === rows.length;
    }
  };
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
