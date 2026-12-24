# RED — base

A bare, expandable starting point for a survival game where you are a flame.
Nothing styled except the flame itself: plain flat background, plain grey
platforms, plain layout-only UI. Build the game on top of this.

## Run

```bash
npm start    # http://localhost:8000
npm test     # engine physics tests + vendored-effect API tests
```

No build step, no dependencies.

## What's here

| Piece | What it does |
| --- | --- |
| `vendor/flame-character.js` | Your WebGL flame character. The player — composited over the canvas, all 8 animations (`idle walk run dash jump fall crouch hit`) driven by movement/physics state. |
| `vendor/flame-button.js` | Your painterly flame button. Only its fire effect is used — one **Hit** button in the tester row triggers the flame's hit animation with the full press/burst bloom. |
| `js/engine.js` | The custom base engine: fixed-timestep loop, platformer physics (run, variable jump with coyote time + buffering, dash with cooldown, crouch), follow camera, unified keyboard + touch input, plain rectangle renderer. Pure physics — testable in Node. |
| `js/main.js` | Glue only: engine ↔ flame wiring (animation selection, facing, hit lock, positioning), camera follow, resize. |
| `index.html` / `css/main.css` | Layout only: canvas, flame layer, a plain animation-tester row (force any animation; movement hands control back), touch buttons for iPad, state readout. |

## Controls

- **PC**: `A`/`D` or `←`/`→` move · `W`/`↑`/`Space` jump (hold = higher) ·
  `Shift`/`K` dash · `S`/`↓` crouch
- **iPad/touch**: on-screen buttons (shown automatically on touch devices)

## Expanding from the base

- **Level**: edit `createLevel()` in `engine.js` — add/move `{x, y, w, h}`
  platform rectangles. That's the whole level format.
- **Tuning**: every physics/feel number lives in `Engine.TUNING`.
- **New mechanics**: add state to the player + logic in `stepPlayer`;
  expose new events from there if `main.js` needs to react (sounds, etc.).
- **Rendering/art**: replace the plain fills in `createRenderer` when the
  style pass happens — physics and flame wiring don't care.
- **UI style**: restyle `css/main.css`; structure is just readout + buttons.

Everything between the flame and the player is intentionally empty — that's
the base.
