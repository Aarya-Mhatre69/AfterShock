# Contributing to AFTERSHOCK

Thanks for helping! The easiest first contribution is **a new calamity**: each one is a small, self-contained class.

## Run it
```bash
npm install
npm run dev        # http://localhost:5190
npm run build      # typecheck + production build (run this before a PR)
```

## Add a calamity (about 40 lines)
1. Copy a small one, e.g. `src/calamities/warfare.ts` (`OrbitalStrike`), into a new file.
2. Extend `Calamity` from `src/calamities/base.ts`: set `id`, `name`, `blurb`, `icon`, `category` (`"natural"` or `"manmade"`), declare `params`, then implement `start()`, `update(dt)` and `stop()`.
3. Register it in `src/calamities/index.ts`. The card, sliders and status line are generated for you.
4. Add a glyph for it in `ICON` in `src/ui.ts`.

Handy helpers: `blast()` in `src/calamities/incidents.ts` (damage + fire + debris at a point), `ctx.fires`, `ctx.flood`, `ctx.destruction.begin()`, `ctx.rig.flyTo()` for cinematic cameras.

## Other good first issues
- New landmarks or districts (`src/render/`)
- More vehicles, boats or aircraft
- Sound effects (`src/audio.ts`)
- Performance on low-end GPUs

## Pull requests
- One idea per PR, with a short GIF or screenshot if it is visual.
- `npm run build` must pass.
- Keep keys 1-9 per category usable: if you add a calamity, say which one it should replace or whether it belongs on a new tab.
