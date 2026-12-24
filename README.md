# Emberwild

You are the last flame in a cold valley. Ember is life: it burns down constantly,
faster at night, in rain and in water. Feed on branches, logs and dry grass, kindle
waystones to hold back the dark, and survive three nights to see the long dawn.

A first, expandable version of an indie survival game for **PC (keyboard + mouse)**
and **iPad (touch, retina)**. Painted / painterly-realistic art direction, a custom
WebGL2 render engine and a custom game engine — no engine or art dependencies, and
no binary assets: every prop is painted procedurally at load time.

## Run it

Any static server works — the app is plain ES modules:

```bash
python3 -m http.server 8080     # then open http://localhost:8080/
```

or `node tools/serve.mjs` (serves on `:8099`).

## Controls

| Action | PC | iPad |
| --- | --- | --- |
| Move | `A` / `D` or `←` / `→` | drag the left stick |
| Run | hold `Shift` | push the stick past ~86% |
| Leap | `Space` / `W` | ⬈ button |
| Dash (scatters wisps) | `J` / `K` / `Ctrl` | ✦ button |
| Crouch (shields from wind) | `S` / `↓` | stick down |
| Kindle a waystone | `E` / `F` | `E` button |
| Pause | `Esc` | ❚❚ button |
| Debug overlay | `F3` | — |

## What is in this build

* **Custom renderer** (`src/gfx`) — WebGL2 frame graph: sky, terrain, instanced
  sprite batches, additive glows, off-screen flame, bright-pass + separable blur
  bloom, and a painterly composite (brush averaging, ACES tone map, grade, grain).
  Quality tiers scale resolution and blur passes for iPad.
* **Custom game layer** (`src/game`, `src/engine`) — fixed-timestep loop, procedural
  valley with a hand-authored height field, day/night cycle, weather squalls, ember
  economy, wisps that hunt at night, waystones, pickups, save data, and a
  procedural WebAudio soundscape.
* **The supplied flame character** (`src/vendor/flame-core.js`) is used verbatim and
  split into its eight authored animations — idle, walk, run, dash, jump, fall,
  crouch and hit — each driven separately by player state, fuel level, facing and
  wind. It renders off-screen through the asset's own shader and is composited into
  the world, so it can scale with fuel and light the scene.
* **The supplied button fire** is used for every menu button (`src/ui/ui.js`), with
  the button chrome discarded and the fire effect kept.
* **The supplied transition** is the flame wipe between screens
  (`UI.transitionTo`, respects `prefers-reduced-motion`).
* **All art is procedural** (`src/gfx/atlas.js`): 23 props painted with layered
  brush strokes into one atlas at boot — pines, dead trees, boulders, the waystone
  brazier, logs, branches, grass, bushes, mushrooms, puddles, fog, wisps, shadows.

## Layout

```
index.html            canvas, HUD, 7 screens, touch controls
styles/ui.css         HUD, menus, touch pad
src/main.js           boot, sizing/DPR, actions, frame loop, state → UI routing
src/engine/           math, input (keyboard + multi-touch), audio, save, loop
src/gfx/              gl, shaders, atlas, palette, flame, renderer
src/game/             world, player, entities (particles + wisps), game
src/ui/ui.js          screens, flame buttons, transitions, HUD, settings
src/vendor/           the supplied flame character, button fire and transition
tools/                headless Chrome checks and screenshot harness
```

## Tests

`tools/` boots the game in real headless Chrome and drives it — 19 gameplay
checks, 8 iPad/touch checks, and a screenshot run for every screen:

```bash
cd tools && npm install
CHROME_PATH=/path/to/chrome npm run test:gameplay
CHROME_PATH=/path/to/chrome npm run test:touch
CHROME_PATH=/path/to/chrome npm run shots     # tools/shots/*.png
```

See `tools/README.md` for what each check covers.

## Notes / next

* The build is deliberately a base: three nights is a complete loop, but the world
  is a single valley and there is no meta-progression yet.
* Braziers, pickups and weather are data-driven and trivially extensible.
* Untested on physical devices; verified in headless Chrome at 1280×720 and
  820×1180 @ DPR 2 in software GL.
