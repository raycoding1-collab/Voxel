# Voxel City

A tiny living diorama: a voxel city that founds itself at dawn by the water and
grows, block by block, into a skyline. Leave it running on a second monitor.

Vite + TypeScript + Three.js, no game engine.

**Live:** https://raycoding1-collab.github.io/Voxel/ (works on phones; add `#yourseed` to pick a city)

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build in dist/
npm test           # unit + determinism tests (vitest)
```

## Controls

The screen starts clean: just the city. Move the mouse or tap and the controls
fade in; they fade away again after 3 quiet seconds (tap again on a phone to put
them away immediately).

| | |
|---|---|
| Drag / scroll | take over the camera (the director resumes after 6 s idle) |
| `Space` | play / pause |
| `1`–`5` | speed 1× · 2× · 5× · 10× · 20× |
| `N` | new city (random seed) |
| `R` | restart this city |
| `H` | keep the UI hidden even when the mouse moves (clean screenshots) |
| `F` | performance overlay |
| Seed label | copies a link to this exact city |

### URL parameters

| | |
|---|---|
| `#abc` | city seed in the hash (written automatically; same seed ⇒ same city). `?seed=abc` also works |
| `size=256` | world width/depth in voxels (96–512) |
| `height=64` | world height (48–128) |
| `warp=3000` | dev: fast-forward this many sim seconds on load |
| `tod=0.8` | dev: pin the time of day (0 midnight, 0.25 sunrise, 0.5 noon) |
| `nodirector` | dev: disable the auto camera |
| `fixedres` | dev: disable adaptive resolution |
| `mobile` / `desktop` | force the phone or desktop quality profile |

Full screen: on Android the first tap switches to full screen; on desktop use the
full-screen button or double-click. iPhone Safari has no full-screen mode for
web pages, so iPhones get a tip to use Share → Add to Home Screen, which then
opens the city like an app without browser bars (web app manifest + icons in
`public/`).

On phones the app switches to a lighter profile automatically: a 192-voxel
world, 2048 shadow map, fewer bloom levels and DOF taps, fewer cars and
pedestrians, a wider lens in portrait, and a touch-first HUD (tap to show or
hide the controls, tap the city card to collapse it).

Deploy: `npm run build:pages` writes the static site to `docs/`, which GitHub
Pages serves from this branch.

Time: one in-game day is 4 minutes at 1×, a year is 8 days (spring, summer,
autumn, winter). The skyline matures around year 3 (≈5 minutes at 20×,
≈1.5 hours at 1×).

## How the city grows

1. **Terrain**: layered noise hills, a meandering river and/or coastline, sand
   banks, rock on steep slopes, forests, and a sedimentary cutaway on the
   diorama edges.
2. **Founding**: at dawn the first road blocks drop into a freshly dug trench
   near the water; a plaza is reserved beside the main avenue and the clock-tower
   town hall is the first building.
3. **Roads** are agents that branch at block spacing, follow and grade the
   terrain, close loops by joining perpendicular streets (with zebra crossings and
   opened kerbs), pause and resume as the city radius grows, fill in gaps later,
   and build stone-arch bridges. Planned roads reserve a corridor so plots don't
   block them.
4. **Zoning** subdivides road frontage into plots sized by ring (core, mid-rise,
   suburb, rural farms) plus parks, harbours and industry.
5. **Construction** is never instant: site cleared → concrete foundation →
   scaffolding and a growing tower crane → blocks dropped layer by layer with an
   eased squash-bounce → landscaping → scaffolding struck top-down.
6. **Redevelopment**: as population and eras unlock density, older buildings
   near the centre are peeled off top-down and replaced by taller ones; towers
   rise one or two at a time.
7. **Life**: traffic on the road graph (lanes, turns, queues at junctions,
   headlights), pedestrians, boats, growing trees, chimney and factory smoke,
   fountains, weather (rain, snow that settles in winter), day/night with lit
   windows and street lamps.

## Architecture

```
src/
  core/       seeded RNG streams, noise, fixed-timestep clock, event bus
  world/      voxel grid + dirty chunks, block registry, curated palette
  gen/        terrain generation
  sim/        simulation (roads, zoning, development, construction,
              placer, weather) and life/ (traffic, pedestrians, boats, trees)
  buildings/  blueprint canvas, facade schemes, archetypes
  render/     greedy mesher (+AO) in web workers, voxel/water/prop shaders,
              instanced renderers, effects, day/night, post-processing
  camera/     cinematic director
  ui/         HUD
```

- The **simulation** is the single source of truth, runs on a fixed 20 Hz step
  and never imports Three.js. Every random decision comes from an `Rng(seed,
  stream)`; ambient life uses separate streams and only reads city state, so it
  never changes what gets built (`tests/core.test.ts` checks this).
- **Animated placement**: the sim schedules each block with a start time and
  writes it to the world exactly when it lands. The renderer draws the in-flight
  list and holds landed blocks as instances until their chunk mesh catches up,
  so nothing flickers.
- **Meshing**: 32³ chunks, greedy-merged only where block and 4-corner AO match.
  Dirty chunks are snapshotted with a 1-voxel border and meshed in a worker
  pool. The voxel shader rebuilds per-cell detail (framed windows, brick, paving,
  road markings, clock faces, picket fences) from the world position, so merged
  quads still read as individual blocks.
- **Post**: MSAA HDR target → mip-chain bloom → depth-based tilt-shift depth of
  field focused on the camera target → ACES, grade, vignette, grain. Internal
  resolution adapts to hold 60 fps.

## Verification scripts

```bash
node scripts/shoot.mjs --seed meadow --warp 3000 --tod 0.42 --views overview,mid,site,car
node scripts/interact.mjs   # director handoff, controls, UI hide, console errors
```

`shoot.mjs` captures screenshots into `shots/`, fails loudly on console errors and
prints frame/draw-call/triangle stats. Headless Chromium renders with SwiftShader
(CPU), so its fps is not representative. Use the `F` overlay on real hardware.
