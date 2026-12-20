# Agent guide

SynthCity is an infinite, procedurally generated cyberpunk city in three.js. You fly a car through it (drive mode) or roam freely (freeroam mode) at night, under heavy bloom, with a synthwave radio.

## Project rules

These hold for every change:

- **The city is procedural and infinite.** Everything in the world is generated from the world seed and the cell coordinates. Never hand-place content or add fixed maps.
- **Same seed, same city.** For a given seed, generating a cell must give the same result every time, whatever else happened before. World content must never use `Math.random()`; derive it from the seed and position with `src/hash.ts` (`hashFloat(seed, x, z, 'purpose')`, or `hashRandom(...)` for a stream). Use a distinct purpose salt for each new use.
- **The goal is a gorgeous procedural cyberpunk city.** Any model, texture, shader, palette or setting may be replaced or retuned when it serves that goal; the original assets are not sacred, and keeping them is a practical choice, not a rule. Make look changes deliberately (look at the frames), not as a side effect of other work.
- **Refactors are pixel-neutral.** Anything that isn't meant to change the look must leave the visual frames unchanged; intentional changes rebaseline the affected shots. Keep visual runs few: see "Verifying a change".

## Commands

```bash
npm install
npm run dev             # dev server at http://localhost:5173 (with the lil-gui tweak panel)
npm run build           # production build into dist/
npm run preview         # serve the build
npm test                # Vitest unit + snapshot tests (fast, headless)
npm run lint            # ESLint (typescript-eslint)
npm run typecheck       # tsc, strict, no emit
npm run format          # Prettier (format:check to verify)
npm run check           # lint + format:check + typecheck + test + build
npm run visual:compare  # full visual regression (slow; add -- --only <shot> for one shot)
npm run perf            # fly drive mode on the real GPU and print the ?stats=1 readout
```

Ready-made links for every look, viewpoint and the rain are in [docs/RUNNING.md](docs/RUNNING.md). Query params preset the launch settings, e.g. `/?seed=9746&mode=freeroam&music=0&sfx=0`. See `src/settings.ts`. The game launches as soon as assets load (no boot screen; `hold=1` waits for `window.__synthcityLaunch()`, which the capture scripts use); click the canvas to grab the mouse and start audio. The city is SynthCity 2.0 by default: planned buildings with towers rising out of many blocks (`src/generation/cityPlan.ts`, `hybridCity.ts`) in the Cinematic look; `look=classic` brings back the original look, and `architecture` picks the city: `hybrid` (the tall city, the default), `next` (the same streets and buildings without the towers), `v1.5` (the original models plus the commercial towers, highrises, skyscrapers and structures added to them) or `legacy` (the original models and mix alone).

The dev tweak panel (`src/ui/devPanel.ts`, lil-gui) is on under `npm run dev` (`gui=0` hides it, `gui=1` enables it in a build). It covers bloom, FXAA, sky and fog, lights, glow, time scale and the stats overlay, and can relaunch with another seed, mode or environment. "copy values" puts the tweaked values on the clipboard. Panel changes are temporary; move values you want to keep into the code deliberately (the look is intentional). `at=x,z` (plus `alt`, `yaw`, `pitch` in freeroam) starts somewhere else; `env=day` selects the day environment; `stats=1` shows a performance overlay (fps, CPU update/render time, draw calls, triangles, objects, and the camera position and district kind). `dpr=<ratio>` sets the highest device pixel ratio rendered (default 1.25; Retina screens are 2) and `fps=<n>` the frame rate cap (default 60, `0` for none); both are in the panel's Performance folder. `videos=0` holds the video ads on their first frame (the visual harness uses it, since video playback runs on the wall clock).

## Verifying a change

1. Always: `npm run check`.
2. Only for changes that can affect the picture (generation, rendering, materials, assets, frame loop): run one to three affected shots with `npm run visual:compare -- --only <shot>`, and the full 64-shot set once, before merging (locally, or by labelling the PR `visual`). Docs, tests, tooling and UI changes need no visual run.
   - It builds the app, serves it, and renders the shot list (`scripts/visual/shots.mjs`) in headless Chromium with SwiftShader. Time is frozen, `Math.random` is seeded and frames are stepped manually, so the output is identical on every machine.
   - It reports the share of differing pixels per frame. Diff images go to `screenshots/visual/diff/`, the new frames to `screenshots/visual/current/`.
   - It needs Playwright's Chromium once: `npx playwright install chromium`.
3. If a snapshot test or visual frame changes:
   - **Unintentional:** it's a bug. Fix the code; don't update the snapshot.
   - **Intentional** (a deliberate change to generation or look): update in the same commit with `npx vitest run -u` and/or `npm run visual:baseline`. Say in the commit message what changed visually and why, and look at the new frames before committing.

Test layout:

- `test/generation.test.ts` covers the pure generators (`src/generation/`): a data snapshot of a 13×13 block area, determinism, and distribution checks. No stubs. Sign art is recorded by stable atlas ID, so atlas order changes do not churn the snapshot.
- `test/cityLayout.test.ts` runs the three.js builders over that data and snapshots every mesh for two seeds. It is the main safety net for builder and rendering refactors.
- `test/generator.test.ts` covers the streaming grid, including teleports and disc coverage after moving.
- `test/plannedSigns.test.ts` checks the planned-building neon slots: valid geometry, no overlap with real window openings, shop-scale bounds, and no overlapping signs in a block.
- Tests marked `it.fails` document known bugs. When you fix one, change it to `it`.

## Architecture

```
index.html              loading/pause overlay markup + canvas
src/main.ts             entry: styles, query params, creates the Game, loads it
src/Game.ts             renderer, post-processing (FXAA + UnrealBloom), environment, generators, frame loop, audio
src/settings.ts         launch settings (query params)
src/hash.ts             deterministic hash of (seed, position, purpose) for world content
src/ui/boot.ts          loading bar and pause overlay
src/lib/                vendored Alea PRNG, Perlin noise and the r159 bloom/FXAA passes (plain JS with .d.ts types; not linted or formatted)
src/types/              type augmentations (three-mesh-bvh on BufferGeometry)
src/generation/         pure world generation: plain data from (seed, position), no three.js
  world.ts              world constants, district noise
  cityPlan.ts           the default city: one catalogue building per block (family by district), its signs
  buildingPlan.ts       building planner: plan data (tiers, facade runs, walls, solids, roofs) per family in families/
                        (corporate, industrial, residential, office, midrise, megatower,
                        walkup, arcade, drum, galleria, cluster, hybrid,
                        monolith, machine)
  hybridCity.ts         the default, tall city (architecture=hybrid): planned blocks with one or several towers (families/tower.ts: spire, colossus) set back inside them
  cityBlock.ts          generateBlock (architecture=v1.5, and legacy with the mixed style everywhere): buildings, ads, toppers, smoke, spotlights, ground, storefronts
  districts.ts          district kinds (mixed/downtown/neon/industrial/residential): a data table of how each shapes its blocks
  signs.ts              wall signs: shop neon on planned-building slots (cityPlan.ts neonSlots); posters, banners and legacy signs from facades.json; their animation effect
  holograms.ts          hologram projections over roofs: dark-background picture art in a projector beam
  traffic.ts            generateTrafficCell: starting state of the cars in a cell
  cityLight.ts          cityLightHue: district edge lights
  streetFurniture.ts    stops, vending machines, cabinets, benches, posts per pavement side (bands and frame documented there)
  weather.ts            rain: seeded drop lattice, wind, shelters, rain fronts, mist noise, steam vents
src/assets/manifest.ts  every texture and model to load (key, file, options); add assets here
src/assets/adAtlases.json  ad art rectangles, generated by scripts/assets/build_ad_atlases.py (also tiles the video ads into one looping video, ads_videos.webm/.mp4; needs ffmpeg)
assets-src/signs/       neon sign sources (generated; text checked by eye); `build_ad_atlases.py --neon assets-src/signs` rebuilds only the neon atlas
assets-src/facades/     seamless facade sources (AI-generated) for building_01..13; scripts/assets/facades.sh builds the textures (docs/TEXTURES.md)
assets-src/architecture/  sources of the planned buildings' textures (MANIFEST.md): room interiors, tiles, lit windows (scripts/assets/build_windows.py) and wall materials (scripts/assets/build_walls.py)
src/assets/facades.json    exposed wall rectangles per building model, generated by scripts/assets/extract_facades.mjs
public/assets/models/commercial_*, highrise_*, skyscraper_*.obj  generated by scripts/assets/generate_towers.mjs (commercial towers on downtown/neon s_03 lots; highrises and skyscrapers on big lots outside mixed); their textures building_11-13 are levelled from the Blender exports in assets-src/blender-exported/ by scripts/assets/convert_blender_textures.py
src/rendering/adArt.ts  the ad atlases; sign quads read their art rectangle and animation per instance
src/rendering/rain.ts   RainPass: world-anchored rain streaks lit by the blurred scene (Cinematic, ?rain=1)
src/rendering/steam.ts  street steam plumes around the camera, drawn by RainPass
src/rendering/streetFurniture.ts  the furniture's one material: paint, lit panels and lamps drawn in the shader
src/rendering/plumes.ts  PlumePass: steam and smoke off the roofs (plan `plumes`), rain or not (Cinematic)
src/rendering/districtGlow.ts  coloured light of the blocks in the low haze (blockGlow), read by HeightFogPass and PlumePass
src/rendering/windshield.ts  drive-mode glass mask and windscreen drops (airflow, wiper) when it rains
src/rendering/wet.ts    WetPass: screen-space reflections, puddles and ripples on level surfaces when it rains
src/rendering/hologram.ts  hologram figure, beam and topper shading; animated on the world clock (AssetManager.time)
src/classes/
  AssetManager.ts       loads the manifest, creates materials (in a fixed order: material ids affect render sorting)
  Generator.ts          streaming grid: spawns/removes items in a disc of cells around the camera
  GeneratorItem_CityBlock.ts   builds a block's meshes and decorations from generatePlannedBlock (or generateBlock)
  VehicleKit.ts         built traffic vehicles (police, hauler, bus); material in src/rendering/vehicles.ts
  PlannedKit.ts / BuildingKit.ts   catalogue plans, their merged geometry and collision; the facade material (src/rendering/facade.ts: which rooms are lit, window shapes and wall material per building; lit windows show windows.webp at mid distance and a ray-traced room up close)
  StreetFurnitureKit.ts  street furniture meshes, and each block's instances and lights by camera distance
  ArchitectureLab.ts    the ?scene=architecture-lab test scene
  GeneratorItem_CityLight.ts   assigns pooled PointLights to district edges
  GeneratorItem_Traffic.ts     spawns and moves the cars of a traffic cell
  WorldContext.ts       the context type generator items receive (seed, noise, assets, scene, ...)
  InstancePool.ts       one InstancedMesh per geometry+material, per-instance frustum culling
  Collider.ts           three-mesh-bvh sphere collision against nearby building proxies
  Player.ts / PlayerCar.ts / PlayerController.ts   freeroam camera, flying car, input
  Radio.ts              music playlist
public/assets/          models (OBJ), textures, sounds, music; served as-is
scripts/visual/         deterministic capture + pixel compare
test/                   Vitest
```

World constants: city block 128 units, road 24, so a cell is 152. A second, lower-frequency noise map picks a district kind per 4×4-block neighbourhood (`src/generation/districts.ts`); its `DISTRICT_STYLES` table sets density thresholds, building groups and height, ads, rooftop decorations and light hues. `mixed` began as the original generator (a snapshot test pins its current output; update it when you change it on purpose). District types come from low-frequency Perlin noise (`DISTRICT_NOISE_FACTOR` 0.0017); every per-lot choice is a hash of (seed, lot position, purpose) from `src/hash.ts`.

Generation and rendering are separate. New world content goes into `src/generation/` as plain data, and the builder in `src/classes/GeneratorItem_*` turns it into three.js objects. Builders get their dependencies (seed, noise, assets, scene, collider, player) from the context object `Game.init()` passes through `Generator`. There is no global game object; pass dependencies explicitly.

## Conventions

- Per-frame motion takes `k` (frame time in 60 Hz frames, `src/classes/frameRate.ts`): scale increments by `k`, use `decay(f, k)` for damping and `ease(a, k)` for easing. Never assume 60 Hz.
- TypeScript (strict) and three.js; no framework. Vite runs `.ts` directly; `tsc` only type-checks. Import local modules with their `.ts` extension. Type data contracts explicitly (e.g. `BlockObject`, `WorldContext`) rather than reaching for `any`. Match the surrounding code; Prettier handles formatting.
- three.js is pinned at 0.186.1 (with `@types/three` 0.186.0). The bloom and FXAA passes are vendored from r159 in `src/lib/three-r159/` to keep the tuned look; don't swap them for the current addons as a side effect. Upgrades are separate, visually verified tasks.
- Keep commits focused: one concern per commit, with the verification you ran mentioned in the message.
- Put large binary assets in `public/assets/` only when they are actually referenced.

## Roadmap

Detailed task notes, open decisions and known traps: [docs/HANDOFF.md](docs/HANDOFF.md).

Roughly in priority order:

1. **Performance.** Buildings, ground and wall signs are instanced (`InstancePool`). At 1080p the frame is GPU-bound on bloom and fill rate; measure with `npm run perf`.
2. **Smaller fixes.**
   - FXAA runs before bloom (moving it is a look decision).
3. **Building textures.** Facades are an AI-generated family built by `scripts/assets/facades.sh`; the next texture tasks (sharper sources, normal maps, mega building and storefronts) are in [docs/TEXTURES.md](docs/TEXTURES.md).
4. **Assets.** OBJ → glTF (meshopt), WAV → Opus, textures → KTX2.
