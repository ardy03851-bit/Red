# Headless checks

The game is a WebGL app, so the only honest test is a real browser. These
scripts boot it in headless Chrome (software GL is fine) and drive it.

```bash
cd tools
npm install                      # puppeteer-core
CHROME_PATH=/path/to/chrome npm run test:gameplay
CHROME_PATH=/path/to/chrome npm run test:touch      # iPad portrait @ DPR 2
CHROME_PATH=/path/to/chrome npm run shots           # writes tools/shots/*.png
node serve.mjs                   # manual play at http://127.0.0.1:8099/
```

`CHROME_PATH` must point at a Chrome/Chromium binary (Puppeteer-core ships
without one). `PORT` overrides the static server port.

## What is covered

* **test-gameplay.mjs** — boot, title → run through the flame button, walking /
  running / jumping / dashing / crouching, ember drain and pickups, kindling a
  waystone, day → night, wisp damage, death → dead screen, pause/resume,
  victory on the third dawn, howto/settings panels, and a clean console.
* **test-touch.mjs** — iPad portrait layout, retina canvas sizing, virtual
  stick, jump / pause buttons.
* **test-visual.mjs** — renders every screen plus the supplied flame transition
  and the procedural atlas to `tools/shots/`.

Gameplay checks run with `requestAnimationFrame` stopped and the simulation
stepped by hand, so results are deterministic and independent of GPU speed.
