# Agent guide

SynthCity is an infinite, procedurally generated cyberpunk city in three.js. It is always night, under heavy bloom. The camera cruises through it by itself (cruise mode, the default) or you fly it freely (freeroam mode). A soundtrack and the city's sounds start on the first click.

## Project rules

These hold for every change:

- **The city is procedural and infinite.** Everything in the world is generated from the world seed and the cell coordinates. Never hand-place content or add fixed maps.
- **Same seed, same city.** For a given seed, generating a cell must give the same result every time, whatever else happened before. World content must never use `Math.random()`; derive it from the seed and position with `src/hash.ts` (`hashFloat(seed, x, z, 'purpose')`, or `hashRandom(...)` for a stream). Use a distinct purpose salt for each new use.
- **The goal is a gorgeous procedural cyberpunk city.** Any model, texture, shader, palette or setting may be replaced or retuned when it serves that goal; nothing is sacred. No assets of the original SynthCity are left; don't bring any back. Make look changes deliberately (look at the frames), not as a side effect of other work.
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
npm run perf            # follow the cruise on the real GPU and print the ?stats=1 readout
```

Ready-made links for every look, viewpoint and the rain are in [docs/RUNNING.md](docs/RUNNING.md). Query params preset the launch settings, e.g. `/?seed=9746&mode=freeroam`. See `src/settings.ts`. The game launches as soon as assets load (no boot screen; `hold=1` waits for `window.__synthcityLaunch()`, which the capture scripts use); click the canvas to grab the mouse. The city is SynthCity 2.0 by default: planned buildings with towers rising out of many blocks (`src/generation/cityPlan.ts`, `cityBlock.ts`) at night; `look=` picks another look. The original SynthCity's buildings were last in commit 8526124; its car, cockpit, traffic models, audio, day and classic looks in 07ab132.

The dev tweak panel (`src/ui/devPanel.ts`, lil-gui) is on under `npm run dev` (`gui=0` hides it, `gui=1` enables it in a build). It covers bloom, FXAA, sky and fog, lights, glow, time scale and the stats overlay, and can relaunch with another seed, mode or look. "copy values" puts the tweaked values on the clipboard. Panel changes are temporary; move values you want to keep into the code deliberately (the look is intentional). `at=x,z` (plus `alt`, `yaw`, `pitch`) starts somewhere else, in freeroam unless `mode=cruise` is given; `stats=1` shows a performance overlay (fps, CPU update/render time, draw calls, triangles, objects, and the camera position and district kind). `dpr=<ratio>` sets the highest device pixel ratio rendered (default 1.25; Retina screens are 2) and `fps=<n>` the frame rate cap (default 60, `0` for none); both are in the panel's Performance folder. `videos=0` holds the video ads on their first frame (the visual harness uses it, since video playback runs on the wall clock).

## Verifying a change

1. Always: `npm run check`.
2. Only for changes that can affect the picture (generation, rendering, materials, assets, frame loop): run one to three affected shots with `npm run visual:compare -- --only <shot>`, and the full shot set once, before merging (locally, or by labelling the PR `visual`). Docs, tests, tooling and UI changes need no visual run.
   - It builds the app, serves it, and renders the shot list (`scripts/visual/shots.mjs`) in headless Chromium with SwiftShader. Time is frozen, `Math.random` is seeded and frames are stepped manually, so the output is identical on every machine.
   - It reports the share of differing pixels per frame. Diff images go to `screenshots/visual/diff/`, the new frames to `screenshots/visual/current/`.
   - It needs Playwright's Chromium once: `npx playwright install chromium`.
3. If a snapshot test or visual frame changes:
   - **Unintentional:** it's a bug. Fix the code; don't update the snapshot.
   - **Intentional** (a deliberate change to generation or look): update in the same commit with `npx vitest run -u` and/or `npm run visual:baseline`. Say in the commit message what changed visually and why, and look at the new frames before committing. Refresh every frame that changed, not only the FAILs: the compare tolerates small colour shifts, so a change to a dark sky can pass and leave a stale reference.

Test layout:

- `test/generation.test.ts` covers the pure generators (`src/generation/`): a data snapshot of a 7×7 block area, determinism, and distribution checks. No stubs. Sign art is recorded by stable atlas ID, so atlas order changes do not churn the snapshot.
- `test/cityLayout.test.ts` runs the three.js builders over that data and records a fingerprint of every instance for two seeds. It is the main safety net for builder and rendering refactors.
- `test/generator.test.ts` covers the streaming grid, including teleports and disc coverage after moving.
- `test/collisionStreaming.test.ts` checks that the city's own collision proxies are solid far from the origin and right after streaming in. `Collider` finds nearby meshes by their world matrix, not `position`.
- `test/traffic.test.ts` and `test/input.test.ts` cover cars turning round, the controls and the seed parameter.
- `test/fade.test.ts` checks that detail has faded out before its mesh is swapped, and that the district lights change smoothly.
- `test/groundTraffic.test.ts` checks the road vehicles: shares, models that fit their stated size, no two touching, and the swap between models and plain shapes.
- `test/flight.test.ts` follows the cruise through the real city blocks (it must keep clear of every wall) and checks manual flight against walls.
- `test/plannedSigns.test.ts` checks the planned-building neon slots: valid geometry, no overlap with real window openings, shop-scale bounds, and no overlapping signs in a block.
- `test/skyways.test.ts` checks the bridges and viaducts: they end in real walls, join without gaps, and keep clear of the traffic, the cruise and the ads.
- `test/sound.test.ts` checks the sound mix, which sources get a voice, which billboard speaks, the trains' positions and that every audio file exists.
- `test/signs.test.ts` checks posters and screens on every building family: art shape, on a real wall, open air in front, no overlaps.
- Tests marked `it.fails` document known bugs. When you fix one, change it to `it`.

## Architecture

```
index.html              loading/pause overlay markup + canvas
src/main.ts             entry: styles, query params, creates the Game, loads it
src/Game.ts             renderer, post-processing (FXAA + UnrealBloom), generators, frame loop
src/settings.ts         launch settings (query params)
src/hash.ts             deterministic hash of (seed, position, purpose) for world content
src/ui/boot.ts          loading bar, pause overlay and the note line at the foot of the screen
src/audio/              the sound; no files are fetched before the first click or key, nor in captures (hold=1)
  Soundscape.ts         plays the soundtrack (TRACKS), looped ambience, events far off and the nearest crafts and trains; `trim` holds the mix
  mix.ts                how loud each ambience is by altitude, speed, rain, shelter and district (pure)
  ads.ts                the billboards that speak: which art has a voice, and which one is next
  trains.ts             where the monorail's trains are; the same maths as the shader in rendering/monorail.ts, change them together
public/assets/audio/    built by scripts/assets/build_audio.mjs, which holds every prompt and seed (local `sa3`, free) or takes its source from assets-src/sounds
src/lib/                vendored Alea PRNG, Perlin noise and the r159 bloom/FXAA passes (plain JS with .d.ts types; not linted or formatted)
src/types/              type augmentations (three-mesh-bvh on BufferGeometry)
src/generation/         pure world generation: plain data from (seed, position), no three.js
  world.ts              world constants, district noise
  cityPlan.ts           the default city: one catalogue building per block (family by district), its signs
  buildingPlan.ts       building planner: plan data (tiers, facade runs, walls, solids, roofs) per family in families/
                        (corporate, industrial, residential, office, midrise, megatower,
                        walkup, arcade, drum, galleria, cluster, anchored,
                        monolith, machine, emporium)
  cityBlock.ts          a city block: the planned building with one or several towers (families/tower.ts: spire, colossus) set back inside them
  districts.ts          district kinds (mixed/downtown/neon/industrial/residential): a data table of their density, ads and light hues
  signs.ts              ads and signs, placed as in real cities: every place built for one on commercial blocks (families/emporium.ts adBays; cityPlan.ts isCommercial puts them round crossings), posters near the street, billboards on low roofs, shop neon; on towers few but big and bright: media walls (`placeMediaWall`), ads floating as holograms (`placeHolos`), films and light shows; on a tower's crown the logo of the company it belongs to (`placeCrown`, companies by district in `TRADES`)
  adVariety.ts          keeps the same ad from turning up twice close together: a block looks at what its neighbours show (`adsAround` in cityBlock.ts, in four rounds, so the build order doesn't matter)
  spectacle.ts          holograms and searchlights over the tall city's roofs: chances per district, the art that works as a hologram
  traffic.ts            generateTrafficCell: starting state of the vehicles in a cell
  skyways.ts            the upper levels, for people on foot: bridges between towers on both sides of a street, viaducts along streets that turn into a tower at each end (a garden walk on top, a suspended monorail below), and the ramps off them; it lists the heights it shares with the traffic and the cruise (which changes storey only over `isOpenStreet` streets, those without bridges)
  groundTraffic.ts      the kinds of vehicles on the roads: their share on streets and expressways, size and outline from afar
  cruise.ts             the cruise's endless seeded route along the streets, between the traffic's storeys
  cityLight.ts          cityLightHue: district edge lights
  streetFurniture.ts    stops, vending machines, cabinets, benches, posts per pavement side (bands and frame documented there)
  weather.ts            rain: seeded drop lattice, wind, shelters, rain fronts, mist noise, steam vents
src/assets/manifest.ts  every texture to load (key, file, options); add assets here
src/assets/adAtlases.json  ad art rectangles, generated by scripts/assets/build_ad_atlases.py (also tiles the video ads into one looping video, ads_videos.webm/.mp4; needs ffmpeg)
assets-src/billboards/  ads made by `scripts/assets/generate_billboards.mjs` (Nano Banana 3 on fal.ai, needs FAL_KEY); `build_ad_atlases.py --billboards assets-src/billboards` rebuilds their atlas (`--lightshow` draws the towers' light shows, `--logos` the companies' logos in `scripts/assets/company_logos.py`)
assets-src/sounds/      crowds, vehicles, details and the spoken ads, bought by `scripts/assets/generate_sounds.mjs` (ElevenLabs SFX v3 and Seed Audio 1.5 on fal.ai, needs FAL_KEY; costs money, ask first)
assets-src/signs/       neon sign sources (generated; text checked by eye); `build_ad_atlases.py --neon assets-src/signs` rebuilds only the neon atlas
assets-src/facades/     seamless wall and window sources (AI-generated); the planned buildings' walls and windows are cut from them (build_walls.py, build_windows.py)
assets-src/architecture/  sources of the planned buildings' textures (MANIFEST.md): room interiors, tiles, lit windows (scripts/assets/build_windows.py) and wall materials (scripts/assets/build_walls.py)
assets-src/blender-exported/  earlier building models exported from Blender; not used by the game
src/rendering/adArt.ts  the ad atlases; sign quads read their art rectangle and animation per instance
src/rendering/looks.ts  the looks (?look=night|midnight|noir|neon|amber|smog): sky, haze, light, bloom and grade per look
src/rendering/rain.ts   RainPass: world-anchored rain streaks lit by the blurred scene (?rain=1)
src/rendering/fade.ts   the distances over which detail fades in and out (see Conventions)
src/rendering/steam.ts  street steam plumes around the camera, drawn by RainPass
src/rendering/streetFurniture.ts  the furniture's one material: paint, lit panels and lamps drawn in the shader
src/rendering/plumes.ts  PlumePass: steam and smoke off the roofs (plan `plumes`), rain or not
src/rendering/districtGlow.ts  coloured light of the blocks in the low haze (blockGlow), read by HeightFogPass and PlumePass
src/rendering/wet.ts    WetPass: screen-space reflections, puddles and ripples on level surfaces when it rains
src/rendering/spectacle.ts  SpectaclePass: holograms, projector beams and searchlights, drawn after the haze; animated on the world clock (AssetManager.time)
src/classes/
  AssetManager.ts       loads the manifest, creates materials (in a fixed order: material ids affect render sorting)
  Generator.ts          streaming grid: spawns/removes items in a disc of cells around the camera
  GeneratorItem_CityBlock.ts   builds a block's meshes from generateCityBlock
  VehicleKit.ts / VehicleShape.ts   the flying traffic's craft (wedges, gliders, spinners, police, shuttles, cargo lifters) and the hull builder they use; material in src/rendering/vehicles.ts
  GroundVehicleKit.ts   the road vehicles' models (sedan, cab, van, bus, hauler, ...), packed into one texture; the vertex shader (src/rendering/groundVehicles.ts) picks each car's model by its kind. Where the cars are and what they are is in src/rendering/roads.ts, shared with their light on the asphalt; RoadKit's GroundCars adds the full and the simple models near the camera, and plain shapes stand for the cars further off
  PlannedKit.ts / BuildingKit.ts   catalogue plans, their merged geometry and collision; the facade material (src/rendering/facade.ts: which rooms are lit, window shapes and wall material per building; lit windows show windows.webp at mid distance and a ray-traced room up close)
  SkywayKit.ts          one mesh per block of its bridges and viaducts, with their lamps, a simpler one to collide with, and shared plants; shading, lamplight and tunnel mouths in src/rendering/skyways.ts; the trains' movement and look in src/rendering/monorail.ts
  StreetFurnitureKit.ts  street furniture meshes, and each block's instances and lights by camera distance
  ArchitectureLab.ts    the ?scene=architecture-lab test scene
  GeneratorItem_CityLight.ts   the lights at district edges; `shareCityLights` gives the pooled PointLights to the nearest each frame, dimmed before they move
  GeneratorItem_Traffic.ts     spawns and moves the cars of a traffic cell
  WorldContext.ts       the context type generator items receive (seed, noise, assets, scene, ...)
  InstancePool.ts       one InstancedMesh per geometry+material, per-instance frustum culling
  Collider.ts           three-mesh-bvh sphere collision against nearby building proxies
  Flyer.ts              the camera's flight: the cruise and manual flight
  Controls.ts           keyboard and mouse state
public/assets/          textures; served as-is
scripts/assets/build_environment.mjs  renders the city into the panorama its windows reflect (environment_night.jpg)
scripts/visual/         deterministic capture + pixel compare
test/                   Vitest
```

World constants: city block 128 units, road 24, so a cell is 152. A second, lower-frequency noise map picks a district kind per 4×4-block neighbourhood (`src/generation/districts.ts`); its `DISTRICT_STYLES` table sets the density threshold for open blocks, ads and light hues; families and heights per district are in `cityPlan.ts` and `cityBlock.ts`. District types come from low-frequency Perlin noise (`DISTRICT_NOISE_FACTOR` 0.0017); every per-lot choice is a hash of (seed, lot position, purpose) from `src/hash.ts`.

Generation and rendering are separate. New world content goes into `src/generation/` as plain data, and the builder in `src/classes/GeneratorItem_*` turns it into three.js objects. Builders get their dependencies (seed, noise, assets, scene, collider, player) from the context object `Game.init()` passes through `Generator`. There is no global game object; pass dependencies explicitly.

## Conventions

- Per-frame motion takes `k` (frame time in 60 Hz frames, `src/classes/frameRate.ts`): scale increments by `k`, use `decay(f, k)` for damping and `ease(a, k)` for easing. Never assume 60 Hz.
- TypeScript (strict) and three.js; no framework. Vite runs `.ts` directly; `tsc` only type-checks. Import local modules with their `.ts` extension. Type data contracts explicitly (e.g. `BlockObject`, `WorldContext`) rather than reaching for `any`. Match the surrounding code; Prettier handles formatting.
- Detail must not pop. Whatever a nearer mesh adds fades in per pixel over a band of distance (`src/rendering/fade.ts`: a noise pattern, so it stays opaque), and the mesh is swapped only beyond that band, where the shader already hides it. Two versions of one object fill complementary parts of the pattern, and should be equally bright.
- No plain loops in the facade shader (`src/rendering/facade.ts`): on Metal one loop, even in a branch that never runs, doubled the cost of every facade pixel. Use three.js's `#pragma unroll_loop_start` form; `test/facadeShader.test.ts` checks it.
- three.js is pinned at 0.186.1 (with `@types/three` 0.186.0). The bloom and FXAA passes are vendored from r159 in `src/lib/three-r159/` to keep the tuned look; don't swap them for the current addons as a side effect. Upgrades are separate, visually verified tasks.
- Keep commits focused: one concern per commit, with the verification you ran mentioned in the message.
- Put large binary assets in `public/assets/` only when they are actually referenced.

## Roadmap

Detailed task notes, open decisions and known traps: [docs/HANDOFF.md](docs/HANDOFF.md).

Roughly in priority order:

1. **Performance.** Buildings, ground and wall signs are instanced (`InstancePool`). The frame is GPU-bound, mostly on shading the facades (`facade.ts`); measure with `npm run perf`.
2. **Smaller fixes.**
   - FXAA runs before bloom (moving it is a look decision).
3. **Building textures.** More window images for apartments; sources in `assets-src/`.
4. **Sound.** In, with the owner's approval of the tracks and mix (2026-12-29): dark beatless drones; traffic leads on the streets but softly, crowds only in places, hardly any hum. Still open: sounds for signs, steam and the like.
5. **Assets.** Textures → KTX2.
