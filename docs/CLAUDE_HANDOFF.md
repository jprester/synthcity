# SynthCity · Cinematic Night handoff

14 December 2026 · Branch `epic/2026-agent-rework` · Base `9cf0fa6`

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

## Suggested next milestone · local rain

This is proposed work. Start with one independently testable effect once the owner chooses to proceed.

1. Add an opt-in rain setting gated by Cinematic Night. Leave existing shots dry. Route it through settings, Game and the dev panel. Reuse the world clock and seeded weather field. Keep procedural decisions in `src/generation/` with distinct salts from `src/hash.ts`. Never use `Math.random()` for world content.
2. Render a bounded batch of instanced streaks in nearby world cells. Derive phase and wind from stable world coordinates. Recycle cells as the camera moves, fade the perimeter and test fast turns, negative coordinates and teleports. Pause must freeze motion. Use the project's frame-time helpers for CPU animation.
3. Depth-test against opaque geometry. Exclude the cockpit volume explicitly because windshield glass does not write city depth. Check under an expressway and skybridge. Depth testing alone cannot stop drops spawning beneath shelter. Prototype a local overhead mask if leaks are visible.
4. Add seeded tests for cell continuity and replay. Capture dedicated rainy street and drive views at two times. Check motion manually, confirm the dry controls stay identical, compare GPU timings and report any remaining clipping or shimmer. Keep allocation out of the frame loop and release resources on teardown.

After rain is stable, consider weather-driven road wetness and slow fog drift, then windshield droplets with wiper clearing. Inspect the existing windshield path first. Other independent options are local sign light on nearby walls, more traffic silhouettes and distance-based simplification for landmarks. Profile fill rate before extending the view distance. Avoid changing global bloom to solve a local lighting problem.
