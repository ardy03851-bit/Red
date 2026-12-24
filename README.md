# RED — a flame survival

You *are* the flame. A tiny red-and-blue impasto flame, alone in a rain-swept
painted wood at dusk. Your heat drains constantly — faster in the downpour,
faster still standing in puddles — so gather ember shards, oil vials and dry
logs, shelter under the lean-tos when the wind rises, warm up at campfires…
and dash straight through the moths that come for your light.

**RED v1 is an expandable base**, not a finished game: a complete, tested
loop (menu → survive → gutter out → reignite, best-time saved) on top of a
clean custom engine — so the next features slot in without a rewrite.

- **PC**: `A`/`D` move · `W`/`Space` jump · `Shift` dash · `S` crouch · `P` pause · `R` restart · `M` sound
- **iPad / touch**: on-screen buttons (hold ◀ ▶, tap **Jump**, **Dash** douses moths, ▼ crouches)
- No build step, no dependencies to run: just serve the folder.

## Run it

```bash
npm start            # python3 -m http.server 8000  →  http://localhost:8000
```

Or open `index.html` via any static server. For the iPad, serve it on your
LAN (same `npm start`, browse to your machine's IP) — it is designed for
iPad landscape with touch controls + safe-area insets.

## The two assets you gave me (and how they are used)

Both effects kept their shaders intact; they are vendored under `vendor/` with
small fit tweaks, because **the flame is the hero of this game**:

| Asset | Where it lives | How RED uses it |
| --- | --- | --- |
| `vendor/flame-character.js` — realistic painterly flame character (WebGL) | `WebGLRealisticFireChar` | The player. One instance composited above the painted world, positioned every frame. Its 8 divided animations are driven by the sim: `idle` (standing), `walk` / `run` (by speed), `dash`, `jump` (rising), `fall`, `crouch`, and `hit` via `triggerHit()` whenever a moth strikes. Facing flips with `setFacing()`. |
| `vendor/flame-button.js` — painterly flame button (WebGL) | `WebGLPainterlyFlameButton` | Only the **effect**, as briefed: hover/press fire and click-burst blooms on the primary CTAs (**Ignite the flame**, **Reignite**). The button chrome around it is RED's. Touch buttons echo the same burst in-world via the particle system (`particles.burst`). |

Fit tweaks made (documented at the top of each vendored file):

- Flame host is now decorative-only (`aria-hidden`, no focus/tabindex,
  `pointer-events:none`) — the game engine owns all input, so the flame can
  never steal a tap on iPad.
- Button stage padding is tightened in RED's CSS (specificity override) so
  the huge default stage doesn't break the menu layout; the flames still
  have room to bloom above/below the button.

Both effects already had Canvas2D fallbacks for no-WebGL environments — RED
keeps them, so worst case you get the painted 2D flame instead of a void.

## Custom engine

```
index.html              DOM shell: canvas, flame layer, HUD, touch controls, overlays
css/main.css            UI layout (glass HUD/panels, responsive + safe-area)
js/util.js              seeded RNG, math helpers (pure, node-testable)
js/world.js             level data: terrain ribbon, platforms, shelters, campfires,
                        puddles, pickups, moth zones, seeded decor scatter
js/sim.js               PURE gameplay sim (no DOM): physics, heat/stamina survival,
                        weather + wind gusts, moth AI, pickups. Emits events.
js/particles.js         pooled particles: embers, bursts, smoke, splashes, leaves, rain
js/renderer.js          painted renderer: prerendered sky/ridges/ground texture,
                        parallax, shelters/campfires/moths, player light, fog, vignette
js/input.js             unified keyboard + multi-touch pointer buttons
js/audio.js             procedural WebAudio: rain/wind/fire beds, crackle, synth SFX
js/main.js              presentation glue: fixed-timestep loop, camera, HUD,
                        overlays, flame-shader driving, screen shake
vendor/                 your two WebGL effects (see above)
tests/                  sim.test.js · vendor.test.js · dom-smoke.test.js
```

Design split that makes it expandable: **the sim knows nothing about
rendering** and the renderer knows nothing about rules. `sim.js` steps at a
fixed timestep, reads one `input` object, and pushes events (`jump`, `dash`,
`pickup`, `playerHit`, `gustWarn`, `extinguished`, …). `main.js` turns those
events into flame animations, particles, sound and toasts. To add a feature
you typically touch two small places: data/logic in `world.js`/`sim.js`, and
one `case` in `main.js`'s event handler.

Painted look: everything except the flame is Canvas2D rendered in a muted
charcoal/indigo/umber impasto style (prerendered brush-dab ground texture,
periodic parallax pine ridges, canvas-shelter lean-tos, painted campfires) so
the red/blue shader flame is the single bright, living thing. The flame also
*is* the level's light source: a warm light pool follows it (stronger when
your heat is high, thinning to a cold blue wash as you gutter).

### Survival model (v1 tuning in `sim.js` → `TUNING`)

- **Heat** drains always; ×~3 in rain, hard in puddles; crouching halves rain
  drain and blunts gusts. Campfires restore heat — but each fire has a
  *warmth budget* that dims while you linger and rekindles while you're away,
  so camping one fire forever doesn't work.
- **Weather** cycles lull → drizzle → downpour. Random **wind gusts** are
  telegraphed ("Wind rising…") then shove you — shelter or crouch to resist.
- **Fuel**: ember shards / oil vials / dry logs restore heat and respawn.
- **Moths** patrol their zones and chase your light. Touch = hit + knockback
  + flame `hit` animation; **dash through them to douse them** (+heat).
- Difficulty ramps gently the longer you survive. Heat hits zero → you
  gutter out; best survival time persists in `localStorage`.

## Extend from here (suggested v2 hooks)

- **New levels**: parameterise `world.js` control points / placements, or add
  a second `createWorld2()` — sim + renderer already consume plain data.
- **New pickups/enemies**: add a `kind` def + a `drawPickup` case; add an
  enemy type beside `stepMoths` emitting its own events.
- **Refuelling fires with logs**: spend carried fuel on `state.fires[i].warmth`
  (the warmth budget is already the hook).
- **Day/night & seasons**: weather cycle lives in one array
  (`WEATHER_CYCLE`); renderer sky is one function (`buildSky`).
- **Art/UI pass**: brief was layout-only — `css/main.css` is organised for a
  restyle without touching JS.

## Tests

```bash
npm install   # dev-only: jsdom for the DOM smoke test
npm test      # sim logic + vendored-asset APIs + full DOM boot/play smoke
```

- `tests/sim.test.js` — pure Node unit tests of the whole sim: movement,
  variable jump, dash/cooldown, heat balance (shelter vs rain vs puddle vs
  campfire, warmth depletion), pickups, moth hit/douse, gusts, weather
  cycling, game-over, plus a 3-minute chaotic soak test.
- `tests/vendor.test.js` — loads both shader files headlessly and verifies
  all 8 flame animations return finite poses, and the button API exists.
- `tests/dom-smoke.test.js` — boots the real `index.html` + scripts in jsdom
  (Canvas2D stubbed, WebGL off → exercises the vendors' 2D fallbacks), then
  clicks *Ignite*, runs/jumps/dashes/pauses with synthetic events and asserts
  zero uncaught errors. (Skips cleanly if `jsdom` isn't installed.)

> Note on previews: the Arena live preview runs this same code path with real
> WebGL. If a device blocks WebGL contexts, both effects degrade to their
> Canvas2D fallbacks automatically.
