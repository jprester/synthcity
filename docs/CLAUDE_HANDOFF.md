# SynthCity · Cinematic Night handoff (historical)

14 December 2026 · Branch `epic/2026-agent-rework` · Base `9cf0fa6`

> This is the historical handoff for the Cinematic Night pass on the legacy look. The current default city and its planned buildings are covered by [HANDOFF.md](HANDOFF.md) and [ARCHITECTURE_LAB_HANDOFF.md](ARCHITECTURE_LAB_HANDOFF.md); start with those for current work and use [Architecture Lab](ARCHITECTURE_LAB.md) for the original brief.

## Start here

The owner likes the latest version, including the revised close-up glass and neon. Preserve it as the reference for further work. Commit `fd6e65d` contains the three milestones, the close-up material follow-up, tests and 15 new reference images. Review with `git show --stat fd6e65d`. Check `git status --short` before editing and preserve any later work.

Read [AGENTS.md](../AGENTS.md) for project rules and [Visual improvements](VISUAL_IMPROVEMENTS.md) for exact camera links. [HANDOFF.md](HANDOFF.md) is older background. Use the current source for versions and behaviour.

Run `npm run dev` and open [Cinematic downtown](http://localhost:5173/?seed=9746&mode=freeroam&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&look=cinematic&skip=1&music=0&sfx=0&gui=0). Change only `look=classic` for a matched comparison. Keep the explicit FOV so the framing stays identical. Use `gui=1` for tuning, `videos=0` for repeatable ad frames and `stats=1` for the overlay. Set time scale to zero to inspect a detail.

The visual references show a dense city at night. Dark towers frame a bright avenue, blue haze separates successive skylines, and small red beacons punctuate the silhouettes. White headlights and red taillights lead the eye through the scene. Keep broad areas dark so the brightest signs stand out. At street level, lights should have visible housings and windows should suggest rooms even when the camera moves sideways.

## What changed

The starting project already had seeded districts, OBJ towers, instancing, ads, holograms, flying traffic, rooftop equipment, window brightness variation and two layers of height fog. The work below extends that foundation. It adds no external assets or dependencies.

### 1. Cinematic Night and camera controls

- `index.html`, `src/settings.ts`, `src/ui/terminal.ts`, `src/ui/devPanel.ts` and `src/Game.ts` add the launch choice, URL settings and live controls. Classic remains the default. Day ignores the night look. Freeroam defaults to 45° vertical FOV in Cinematic and 80° in Classic. Drive starts at 50° in both. The wheel, panel and `fov` parameter support 30–90° in freeroam and 30–70° in drive.
- `src/rendering/cinematicGrade.ts` grades linear HDR colour before FXAA and bloom. The sky meets the fog colour, with cooler ambient and directional light. The panel exposes contrast, saturation and highlights. Preserve exposure 1.7 and the vendored r159 passes with bloom threshold 0 and strength 1.5.
- `src/generation/atmosphere.ts` and `src/rendering/HeightFogPass.ts` reuse the seeded weather grid's spare channels for cloud density and district illumination. Two upper bands at 470 and 820 units complement the lower haze at 45 and 185. The half-resolution pass uses scene depth. District glow is an approximation of scattered light.
- `src/rendering/windowLighting.ts` groups lit rooms and floors on existing buildings using model coordinates and seeded instance variation. Fine variation fades at distance. `src/generation/buildingDetails.ts` and `src/classes/RooftopKit.ts` increase mast coverage on eligible tall roofs outside mixed districts. Red beacons pulse on the world clock. A minimum apparent light size keeps them visible without enlarging collision shapes.

### 2. Streets, moving traffic and elevated expressways

- `src/generation/roads.ts` aligns streets to the 152-unit grid with a −12 centre offset. Each group of six streets per axis gets a continuous elevated route. Even lines avoid trams. Decks at 11 and 26 units leave the 20-unit flying lane open.
- `src/classes/RoadKit.ts` batches surfaces, markings, crossings, rails, pylons and vehicles. `GeneratorItem_CityBlock.ts` owns infrastructure and collision in the larger city grid. `GeneratorItem_Traffic.ts` owns nearby vehicle meshes in the smaller traffic grid. `WorldContext.ts` and `Game.ts` supply the shared kits.
- `src/rendering/roads.ts` synchronizes four lanes of traffic, signals and wet asphalt highlights. Lights switch every six seconds. Cars travel straight in timed groups. Distant light pools continue beyond the mesh cutoff. Reflections are procedural and vehicles are decorative. Decks, rails and supports collide. For manually sheared collision proxies keep `matrixAutoUpdate = false` and explicitly update the world matrix.

### 3. District landmarks and skybridges

- `src/generation/cityBlock.ts` and `src/generation/architecture.ts` let each 4×4 neighbourhood reserve an adjacent pair of lots. Reservation chances are 95% downtown, 68% neon, 88% industrial and 27% residential. Mixed retains its building layout. Both lots compute the plan independently. Only the first owns connecting spans, preventing duplication across streaming boundaries.
- The pair replaces standard buildings and their decorations while retaining ground, storefronts, trams and roads. Families include an offset needle spire, twin gateway, terraces and industrial refinery with stacks, vapour and maintenance galleries. Other buildings can gain service shafts where measured wall space is clear of signs.
- `src/generation/structureParts.ts` describes local geometry. `src/classes/ArchitectureKit.ts` merges and caches seven instanced models. Collision follows the geometry so gaps between bridge trusses stay open. The landmark shader uses the instance colour's red channel for style. Preserve this when changing instance packing.

### 4. Close-up glass, cladding and neon

The owner flagged flat coloured windows and solid orange stripes on the new structures. Inspect [windows](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=278,33&alt=183&yaw=-51&pitch=14&fov=53&skip=1&music=0&sfx=0&gui=0) while strafing, then inspect [bridge trim](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=292,36&alt=149&yaw=0&pitch=3&fov=54&skip=1&music=0&sfx=0&gui=0) from above and below.

- `src/rendering/architecture.ts` combines existing `building_11` metal cladding and the `env_night` panorama with virtual room intersections. Recesses, mullions, ceiling lights, partitions, blinds, desks, monitors and warm/cool variation give panes depth. Rooms are shader effects. The panorama cannot reflect moving cars. Screen-space derivatives fade small details to limit shimmer.
- The merged meshes retain local fixture coordinates for both strip orientations. Segmented diffusers, a bright core, a secondary line, joints and brackets break up long runs. Projecting lips and clips add real bridge geometry. Beacons use a separate lens profile. Keep the shader cache key consistent with any future compile-time variants.

## Verification and regression workflow

At the end of the material pass, `npm run check` passed (157 tests in 14 files, lint, formatting, strict TypeScript and production build). `git diff --check` passed. Full `npm run visual:compare` reported **0.000% different pixels on all 26 frames** against the reviewed baselines. Eleven prior frames were retained, with two matching Classic views and 13 Cinematic frames added. This measures reproducibility after intentional changes.

- Test entry points are `test/roads.test.ts`, `test/architecture.test.ts` and `test/visualDetails.test.ts`. Preserve the existing layout and generation snapshots.
- `scripts/visual/shots.mjs` defines cameras and frame numbers. Inspect `screenshots/visual/baseline/` directly to save time. Start with `cinematic-downtown-f0001.png`, `cinematic-street-f0180.png`, `cinematic-windows-f0001.png`, `cinematic-trim-f0001.png` and `cinematic-drive-f0120.png`.
- Always run `npm run check`. For visual changes run `npm run visual:compare` separately. Both build into `dist/`. Inspect `screenshots/visual/current/` and `diff/`. Fix unintended changes. For approved updates use exact shot names, e.g. `npm run visual:baseline -- --only cinematic-windows,cinematic-trim`, then repeat the full comparison. An unrestricted baseline run clears the baseline directory. New shots need baseline files because comparison iterates existing references.
- SwiftShader captures cannot establish live GPU cost or smooth motion. `scripts/perf.mjs` now accepts `--look`. Run `npm run perf -- --look classic --seconds 10` and `npm run perf -- --look cinematic --seconds 10` sequentially. Short 1080p Apple M5 drive samples varied from 203/186 fps to 112/104 fps (Classic/Cinematic). Both modes slowed in the later run. Repeat paired runs under stable conditions before attributing cost to a feature.

## Rain and weather (in progress)

Opt-in with `rain=1` (or a fraction, `rain=0.4`) together with `look=cinematic`, the terminal's **Weather: [Rain]** row (shown for Cinematic), or **Launch → rain** in the dev panel. Classic, Day and dry Cinematic render exactly as before: the rain code is not in their pipeline, and all 26 earlier reference frames still match at 0.000%.

### R1 · World-space rain lit by the city

Try the [rainy street](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=4217&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&skip=1&music=0&sfx=0&gui=1), [downtown](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=9746&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&skip=1&music=0&sfx=0&gui=1) and a [rainy drive](http://localhost:5173/?look=cinematic&rain=1&mode=drive&seed=9746&skip=1&music=0&sfx=0&gui=1).

- `src/generation/weather.ts` holds the data: seeded drop offsets per layer (`rain-drops` salt), a constant per-world wind (`rain-wind-*`), and `sheltersNear`, which lists expressway decks (mirroring `roadsAt`) and skybridges (from `landmarkAt`) around a point. `rainDropPosition` is the reference for the shader's wrap maths.
- Drops are a periodic lattice in world space. The vertex shader moves each drop by the world clock and wraps it into a box around the camera, so a drop's world position depends only on seed and time. There are no cells to stream or recycle; teleports, respawns, negative coordinates and fast turns need no special handling, and pausing freezes the rain. Three layers (boxes of 44, 100 and 220 units; 39,000 quads, one draw each) fade at their sphere's rim, where the wrap jumps, and hand over by distance.
- `src/rendering/rain.ts` (`RainPass`) runs after the RenderPass and before haze. It box-filters the HDR scene to 1/4 and blurs it to 1/8 resolution, then draws the streaks additively into the scene buffer, depth-tested against the city's depth attachment without writing depth. Each streak takes its light from the blurred city behind it, so rain glows in front of signs, windows and street light and disappears against dark walls. The haze pass then fogs distant rain.
- Streaks are billboards along the drop's velocity relative to the camera (motion blur over a 0.08 s exposure), capped at 2.6 units and dimmed beyond so fast flight does not turn into hyperspace lines. They stay at least 1.4 px wide and trade width for opacity, which avoids shimmer at distance.
- Drive mode clears a 2.6-unit radius around the camera: the glass writes no depth, so the cabin must be excluded explicitly. Freeroam clears 0.6 units.
- Shelters: up to eight rectangles near the camera, recomputed when the camera crosses a 38-unit grid. Drops below a deck's or skybridge's top inside its footprint are hidden. Other overhangs are not modelled.
- Dev panel **Weather**: rain intensity, streak light, exposure, maximum length, drop width and fall speed. Material quads use `DoubleSide`: billboard winding flips with the view.
- Tests: `test/weather.test.ts` (determinism, world anchoring under teleports and negative coordinates, continuity while moving, shelters against generated decks and skybridges). Visual shots: `rain-street` (two times), `rain-express`, `rain-downtown`, `rain-windows`, `rain-drive` (two times).
- Cost: `npm run perf -- --look cinematic --rain 1 --seconds 10` against `--rain 0`, paired twice on the Apple M5 at 1080p: about 0.2–0.4 ms per frame (≈162–167 fps dry, 155–158 fps rainy).

### R2 · Wet surfaces and reflections

Best seen at street level: the [underpass](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=9746&at=-12,-420&alt=5&yaw=180&pitch=3&fov=70&skip=1&music=0&sfx=0&gui=1). In the dev panel's **Weather** folder, untick **reflections** for a before/after comparison.

- `src/rendering/wet.ts` (`WetPass`) runs before the rain, so reflections show the city without streaks. At half resolution it rebuilds normals from depth (using the neighbour with the smaller depth step, so silhouettes do not tilt surfaces). It keeps level surfaces only: roads, decks, roofs and car roofs. It then traces a screen-space reflection ray: 24 geometric steps from 0.4 units, a fixed per-pixel offset against banding (no temporal history, so captures stay deterministic), five bisection steps, and a thickness test so rays passing behind thin objects miss them.
- Puddles come from world-space noise and stand only at street and deck height (0, 11 and 26 units). Cars and roofs carry a thinner film. Puddles get near-mirror reflections with raindrop rings on the world clock. The rings fade by the ground footprint of a pixel, including grazing stretch, so they never alias. Elsewhere a 21-tap vertical smear gives the long light streaks of wet asphalt. Reflectance is Fresnel-weighted: standing water about 1.3× Fresnel, film about 0.6×, both above physical values for a cinematic read.
- Missed rays fall back to a faint sky tint when they point upwards. Off-screen objects cannot be reflected: screen space has a known limit at the frame edges, softened by a fade. The road shader's procedural light pools still stand in for off-screen traffic.
- It composites additively into the scene buffer without sampling depth. Sampling would form a feedback loop with the depth attachment the city wrote. It needs no swap, so rain and haze keep reading the city depth.
- Dev panel: wet surfaces, reflection strength (default 2.5), reflection smear and an on/off switch.
- Cost: rain and reflections together come to about 0.4–0.8 ms per frame in paired 1080p drive runs on the Apple M5 (≈190–200 fps dry, ≈170–182 fps wet). Street-level views have more reflective pixels than the high drive route.
- New shot `rain-underpass` (two times).

### R3 · Rain fronts, drifting mist and street steam

All three are part of the rain setting; dry Cinematic has none of them. Try a [steam vent](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=4217&at=-12,-176&alt=15&yaw=180&pitch=-4&fov=62&skip=1&music=0&sfx=0&gui=1) and the [industrial streets](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=6362&at=292,140&alt=15&yaw=180&pitch=-4&fov=62&skip=1&music=0&sfx=0&gui=1). Note: in URLs, `yaw=180` looks along −z.

- **Fronts.** `rainFront(seed, x, z, time)` in `weather.ts` is two octaves of seeded value noise on a 1,500-unit lattice, drifting at four times the wind. It ranges from light rain (0.5) to downpour (1). `RainPass` evaluates it at the camera each frame: streak intensity is the setting × front. The haze thickens with it (optical depth × 1 + 0.45 · rain). Wet surfaces follow the setting, not the front, because streets stay wet between showers. The dev panel shows the live **local front**; **rain** sets the base amount.
- **Mist.** With rain, `HeightFogPass` compiles a `MIST` variant: the 45-unit band's density drifts with the wind (sampled where the ray crosses it, or near the camera for level rays), and a thin ground layer (Gaussian, 9 units) is integrated like the other bands and modulated by drifting banks. The noise is a seeded, tileable 64² texture (`mistNoise`). Dry shaders are untouched (all dry frames 0.000%). Panel: **Sky and fog → ground mist**.
- **Steam.** `steamVents(seed, cell, district)` gives up to one vent per street per cell: a manhole in a lane or a kerb grate, 24–60 units from the crossing, never on a street under a deck. Chance by district: industrial 75% and strongest, neon 35%, downtown 30%, mixed 22%, residential 15%. `src/rendering/steam.ts` gathers the vents of the 6×6 cells around the camera when it changes cell (at most 80 instances, one draw), and draws camera-facing plumes with domain-warped, rising value noise that widens and bends downwind. Plumes are premultiplied (they scatter light and hide a little of the scene) and lit like the rain from the blurred city behind them, plus the street just below. They are drawn in `RainPass` before the streaks, depth-tested without soft-particle fades (sampling depth there would be a feedback loop), so the base fades out over its first 5%.
- Tests: fronts (range, both extremes occur, continuity in space and time), tileable mist, vents (on streets, clear of junctions and decks, determinism, district ordering).
- Cost: paired 1080p drive runs on the Apple M5: ≈195–203 fps dry vs ≈165–184 fps with all weather (about 0.5–1.0 ms).

### R4 · Windshield droplets, airflow and wiper

[Rainy drive](http://localhost:5173/?look=cinematic&rain=1&mode=drive&seed=9746&skip=1&music=0&sfx=0&gui=1). To inspect a stroke, set **time scale** to 0 in the dev panel, then step `assets.time` by hand: a stroke lasts 1.1 s per wiper period.

- `src/rendering/windshield.ts` has two passes, added only in drive mode with rain. `GlassMaskPass` runs right after the rain while the city depth is still in the buffer (later passes swap and clear it). It writes a half-resolution mask of where the view goes beyond the cabin (more than about 3 units away), because the glass itself writes no depth. `WindshieldPass` runs after the colour grade and before FXAA and bloom, so drop highlights bloom like other lights.
- Drops live in glass coordinates: azimuth and elevation of the view ray in the car's frame. Drops stay on the glass when the driver looks around, and the side windows get them too. Two layers of cells (17 and 40 per radian) each hold one drop with a hashed position, size and arrival time. A drop appears once its cell has been clear longer than its arrival time, which shortens in heavier rain (`fill` 6 s to 2.2 s).
- Rendering: each drop is a shallow lens. The scene seen through it is pulled in and flipped, darker at the rim, with a highlight.
- Clearing: an intermittent wiper pivots below the dash and sweeps ±77° from vertical at a constant speed. Strokes come every 2.4–6 s, faster in heavier rain. For each glass point the shader works out when the blade last passed, so drops vanish exactly behind the blade and build up again. The blade is drawn as a soft, out-of-focus band while it moves. Above about 20 units/s, airflow streams drops up and outwards and stretches them along their path. Under airflow every drop cycles on its own 0.9–2.2 s life, so the glass never clears at once.
- All of it runs on the world clock, so pause freezes the drops and captures are deterministic. `rain-drive` frames 120 and 300 show accumulation.
- Cost: about 0.5 ms on top of the rest of the weather in paired 1080p drive runs on the Apple M5 (≈190–203 fps dry, ≈151–159 fps with all rain effects). The drop field is evaluated per full-resolution glass pixel over 18 cells; this is the main R5 target.
- Known limits: glass coordinates treat the glazing as a sphere around the eye, so drops do not follow the exact curvature of the model's glass. The existing static `rain_normal` texture on the glass material still adds its fine streaks.

### R5 · Performance and streaming

- **Windscreen:** the drop field (18 cells per pixel) is evaluated at half resolution into a HalfFloat target (slope, coverage, blade). The full-resolution composite only does the lens lookups. Cost went from about 0.73 to about 0.35 ms at 1080p, and the result looks the same (rain-drive frames differ by up to 0.1%, slightly softer drop rims).
- **Cell-crossing hitch:** crossing a cell cost 5–6 ms of CPU in one frame. Nearly all of it was `Collider.remove`: a linear find and splice over every collision mesh in the city, about 220 times per crossing. Removals are now marked and the list compacted once on the next read (order never mattered: sphere tests are boolean, raycasts sort by distance). Spawning is spread too: `Generator` takes a `spawn_budget` (city blocks: 6 per update, nearest first). The first fill and teleports stay immediate. A crossing now costs about 1.5 ms; p99 frame time in a 15 s drive is 7.6 ms on the M5.
- No per-frame string allocations in the rain shelter or steam cell checks.
- Measured per-pass GPU cost at 1080p on the M5 (300 frozen frames each, passes toggled): windshield ≈0.35 ms, wet ≈0.3–0.4 ms, rain + steam ≈0.2–0.3 ms.
- Tests: spawn budget (per-update limit, nearest first, catches up to a fresh generator after any walk, teleports fill at once); collider deferred removal (in-range list, remove then re-add).

### Owner feedback after R5

- Rain read as too intense, with streaks flying horizontally at the viewer in drive mode. Streaks now take only 12% of the camera's motion (`relVelocity = velocity − 0.12 · cameraVelocity`), and gain is 1.45 (was 2.4).
- Windscreen drops ran up the glass under airflow; the owner expects them to run down. Flow is now down and slightly outward, drops are smaller (radius 0.12–0.27) and arrive more slowly (fill 9 s to 4 s). Keep weather effort modest from here: the owner prefers subtle rain.
- Street-traffic flicker (the one the owner meant): the instanced road cars had a roof plane and four lamp planes 0.01 off the cabin top and the body's end faces. With the drive camera's near plane at 0.15, depth resolves only about 0.4 units at 1,000, so rows of cars z-fought beyond about 150 units, worst on wide multi-lane roads. The planes are gone; `roads.ts` paints the roof and lamps onto the cabin and body faces (new `vHeight` varying). Avoid coplanar decal planes on anything seen from a distance.
- Flying-traffic pop-in: traffic cells spawn their cars about 760 units out, in view, so whole lanes popped in on every traffic-cell crossing (124 pop-ins in view in 20 s of driving). The `cars` material now fades cars by horizontal distance (560–720) in an `onBeforeCompile` patch. Dry reference frames changed by ≤0.011% (distant car pixels only).

### Building textures and window light

The owner lifted the "original look" guardrails (AGENTS.md updated). Following the owner's reference images (dark realistic towers, sparse warm windows, red/neon accents):

- building_01..13 are a new family generated with the local image model (`assets-src/facades/`, `scripts/assets/facades.sh`, `build_facade_textures.py`). See docs/TEXTURES.md.
- Window light is warm: landmark glazing in `architecture.ts` (was 92% cyan), the per-material hue in `setBuildingHues`, and the mega building's room grid.
- The facade textures no longer use the room grid (it cut windows); `installFacadeLighting` varies their own lit windows in smooth, per-building patches so the repeating texture doesn't stamp the same pattern up tall towers.
- Further texture detail work is handed to Codex: docs/TEXTURES.md, "Next texture work".

### Next steps

Rain milestone complete. Ideas: lightning flashes lighting the fog; drops on the car body; splashes at ground level; per-district rain intensity; a quality setting that drops SSR to quarter resolution on weak GPUs.
