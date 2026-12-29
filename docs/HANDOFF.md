# Handoff: SynthCity

Current state and working notes for continuing SynthCity. Read [AGENTS.md](../AGENTS.md) first for the project rules, commands and architecture. [ARCHITECTURE_LAB_HANDOFF.md](ARCHITECTURE_LAB_HANDOFF.md) is the current planned-building handoff; this document started as the `epic/2026-agent-rework` handoff and keeps those earlier notes as history. The original models, the towers later added to them and their code are gone (last in commit 8526124), so sections about `generateBlock`, building models, `facades.json`, toppers, spotlights, light bars and their textures are history only.

The active development branch is `synthcity-2.0`; `synthcity-2.0-dsh` carries the local DeepSeek Harness tooling on top. Changes arrive through pull requests (the `check` and `visual` workflows), while the original `main` line is older.

## Where things stand

SynthCity 2.0 is the default city: planned buildings from the generated families, with signs, traffic and lights driven by the world seed. Its architecture and current trade-offs are in [ARCHITECTURE_LAB_HANDOFF.md](ARCHITECTURE_LAB_HANDOFF.md). It is the only city.

- **Nothing of the original's assets is left** (2026-12-21). Gone with commit 07ab132 as the last that has them: the car and its cockpit, windscreen and crash, the radio, music and sound effects, the OBJ traffic, the skies, the day and Classic looks. In their place:
  - the cruise and manual flight (`src/generation/cruise.ts`, `src/classes/Flyer.ts`, `Controls.ts`);
  - flying craft built in `VehicleKit.ts` (since 2026-12-22 wedges, gliders, streamliners, catamarans, spinners, shuttles and cargo lifters; about half as many as before);
  - a reflection panorama rendered from the city itself (`scripts/assets/build_environment.mjs`; rerun it when the city's look changes a lot).
  - Still derived from the original's code: the streaming grid (`Generator.ts`), the collider, the district light pool and the noise. LICENSE keeps its notice.
  - The soundtrack and ambience of our own are in, chosen with the owner (`src/audio/`).
  - The notes below that mention drive mode, the radio, `PlayerCar` or OBJ models are history.
- **Build:**
  - Vite replaces webpack; built output is no longer committed.
  - The app uses ES modules throughout: Alea/Perlin are in `src/lib/`, and the terminal UI is `src/ui/terminal.ts` without jQuery.
  - The font is self-hosted.
  - Launch settings can be preset with query params (`src/settings.ts`).
- **Checks:**
  - ESLint and Prettier. The one-time reformat commit is listed in `.git-blame-ignore-revs`; enable it locally with `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
  - Vitest: 33 test files and 182 tests (as of 2026-12-21), including planned-building plans, shop-sign slots, signs, streaming and golden layout snapshots.
  - Deterministic visual regression: `npm run visual:compare`, currently 68 reference frames.
- **Docs:** `AGENTS.md` is the guide shared by all agents, and `CLAUDE.md` imports it.

### Local setup

```bash
git checkout synthcity-2.0 && git pull
npm ci
npx playwright install chromium   # once; Playwright is pinned to 1.56.1
npm run check                     # lint, format, tests, build (~15 s)
npm run visual:compare            # full 63-frame regression (slow; once before merging a rendering change)
npm run dev                       # http://localhost:5173
```

The visual harness forces SwiftShader (software GL), so your local results are identical to the ones recorded in the cloud, whatever GPU you have. Because of that, the harness is useless for measuring performance; see task 4.

## How the safety nets work

Knowing this helps you tell whether a diff is real.

**Layout snapshots.**

- `test/generation.test.ts` snapshots the plain data of the default city for a 7×7 block area (seed 9746), with no stubs. It also checks independence from `Math.random`, and distributions.
- `test/cityLayout.test.ts` runs the three.js builders (`GeneratorItem_CityBlock`, `GeneratorItem_Traffic`) with the context from `test/helpers.ts`. It records a fingerprint of every instance per block for seeds 9746 and 6362.
- If only the builder changes, the data snapshot must stay put; if only generation changes, both move.

**Visual harness** (`scripts/visual/capture.mjs`):

- **Frozen state.** The wall clock is frozen, `performance.now` advances exactly 1/60 s per frame, `requestAnimationFrame` is driven manually, and `Math.random` is a seeded PRNG.
- **Reseeds** the PRNG twice:
  - at the game's first `assets/` image request (this pinned the building hues before 1a; they now come from the seed, so it's harmless but no longer needed);
  - at the Launch click.
- **Skips draws on intermediate frames.** The game logic still runs every frame, but only the captured frame is drawn. Nothing accumulates across frames, so the image is unaffected, and it makes a 360-frame shot take seconds instead of about 40 minutes.
- **Depends on these DOM ids:** `#enterBtn`, `#canvas`, `#blocker`, `#crashMessage`. If you rebuild the UI, keep them or update the harness.
- **Legacy builds:** it also sets `window.userSettings` so it can capture them.

**Re-recording from legacy.** To capture frames from an older checkout:

1. Serve that checkout with any static server.
2. Run `node scripts/visual/capture.mjs --url http://localhost:8080/ --out /tmp/frames`.
3. Add `--jquery path/to/jquery.min.js` only if the jQuery CDN isn't reachable.

**Expected failures.** Tests marked `it.fails` document known bugs (none left right now). When the bug is fixed the test starts failing; change it to `it`.

**Intentional changes.** Update in the same commit (`npx vitest run -u`, `npm run visual:baseline`), look at the new frames, and describe the visual change in the commit message.

## TypeScript — done

- All of `src/` and `test/` are strict TypeScript.
- `npm run typecheck` (`tsc -p .`) is part of `npm run check`.
- The vendored `src/lib/*.js` keep hand-written `.d.ts` files.
- three-mesh-bvh's own type augmentation targets a module path `@types/three` doesn't expose, so `src/types/three-mesh-bvh.d.ts` repeats it.
- `@types/three` is pinned to match `three`; bump both together.
- `package.json` `overrides` pins `ignore` to 7.0.10: the registry lists 7.0.11 but its tarball 404s. Remove the pin once installs work without it.

## Decisions

1. **Keep or re-roll the curated cities.** Decided: 1b was accepted, so seeds 9746, 6362, 4217 and 5794 now produce different (still district-identical) cities. Re-curating the seed list in `src/settings.ts` is optional.
2. **Building hue source.** Decided and done: `AssetManager.setBuildingHues(seed)`, called from `Game.init()`, sets each building material's pale emissive hue from the world seed.
3. **three.js version.** Decided: upgraded to r186, keeping the r159 bloom and FXAA passes so the look doesn't change (task 8).

## Tasks

Suggested order. Each task lists what "done" looks like and the traps I know about.

### 1a. Seed-driven decorations and traffic — done

`src/hash.ts` provides `hashFloat`/`hashRandom` keyed by (seed, position, purpose salt).

- Decorations get a stream per lot, and traffic gets a stream per cell.
- Each car has a fixed turn-around distance. The traffic count distribution (re-rolled per loop iteration) is unchanged.
- Building emissive hues come from the seed (decision 2).
- The only `Math.random` left is in `Radio.ts`, `ui/terminal.ts` and `settings.ts`, none of which is world content. three.js `generateUUID` also calls it, which the determinism tests show doesn't leak into the world.

### 1b. Decorrelate per-lot choices — done

- Perlin now only decides districts (`typeNoise`, factor 0.0017). Every per-lot choice (variant, rotation, height, material, ad model, topper, rare material, big-block ads, storefront material, city light hue) is an independent hash with its own salt.
- Rates were matched to what the old clamped noise actually produced, not its nominal thresholds:
  - toppers on 6% of eligible lots (the old `> 0.998` hit about 6.6%);
  - big-block ads 55%;
  - rare big-building materials 10%.
- Spotlights stay restricted to `s_03_03`, whose roof their 160 × scale height fits. They are placed at 5% of those lots, the same overall rate as before.
- `test/generation.test.ts` asserts variant, rotation and height are independent. If you ever read rotations back from meshes, use the quaternion: three.js's Euler for a 180° `rotateY` comes back as y = 0 with x = z = π.

### 2. Split generation from rendering — done

- `src/generation/` holds pure functions that return plain data: `generateBlock`, `generateTrafficCell` and `cityLightHue`.
- The `GeneratorItem_*` classes are thin builders that take a context object (seed, noise, assets, scene, collider, player, city light pool). `Game.init()` passes it through `Generator`.
- `window.game` is gone. `PlayerCar` and `AssetManager` take their dependencies as parameters, and `GeneratorUtils.ts` was folded into `src/generation/`.
- **Trap:** `generateBlock` returns one ordered list. Mesh creation order decides ties in three.js render sorting, so the builder creates meshes in that order: decorations enter the scene as they are created, ground and buildings afterwards. Regrouping the list by kind breaks pixel neutrality.
- Advert material switches use their own `'advert-switch'` stream at the advert's position, so the data only carries the initial state.
- Next step if wanted: move `generateBlock` into a worker. It already depends only on the seed, the Perlin instance and the position.

### 3. Generator bugs — done

- **Teleport crash:** a jump of `cell_count` cells or more (crash respawn) now removes everything and rebuilds.
- **Corner leftovers:** `add_items` removes items that end up outside the disc after a shift.
- The effect on the frames was tiny: one distant traffic car and a slightly different city light assignment in drive-9746-f0360 (0.001%).
- Both former `it.fails` tests are now `it`, plus teleports along x and along both axes.

### 4. Performance

- **Measure first — done.** `?stats=1` shows an overlay (`src/ui/stats.ts`), and `npm run perf` flies drive mode in Chromium on the real GPU and prints it every second.
  - Current (2026-12-23, Apple M5 on battery, High at 2400×1350 uncapped, seed 9746): cruise about 85 fps, the ad crossing 83, cruise in rain 79. Before the facade shader's one loop was unrolled: 42, 45 and 40. At the crossing the facades take about 8 of 10 ms; of those the ten district point lights about 1.5 ms and the near window detail about 1 ms. Unrolling the loops of the haze, sign and hologram shaders gained nothing.
  - Baseline (2026-09-30, Apple M5, 1920×1080, seed 9746): 175–220 fps, about 2,000 draw calls (all passes), about 1.05 M triangles and about 8,600 scene objects.
  - CPU: update about 0.3 ms, render about 5.3 ms. The frame is CPU-bound in three.js traversal and draw submission, which is what instancing cuts.
  - The worst frame per half second stayed under 9 ms, so row construction isn't a visible hitch on this machine.
- **Instancing — buildings and ground done.**
  - `src/classes/InstancePool.ts` keeps one `InstancedMesh` per (geometry, material). Slots are allocated and freed as blocks stream, and freed slots are refilled by swapping in the last instance.
  - It frustum culls per instance each frame (`Game.animate` calls `cull(camera)`), with the same bounding-sphere test three.js uses per mesh. Without that, triangles went from 1.05 M to 4.2 M and fps dropped by a third.
  - Result: about 650 draw calls instead of 2,000, and about 2,700 scene objects instead of 8,600. At 960×540 that's about 370 fps instead of about 275. At 1080p the M5 is GPU-bound (bloom and fill rate), so it's a wash there.
  - Collision uses the off-scene `Mesh` each building still has as a proxy, with its world matrix computed once.
  - Visual: about 20 isolated edge pixels per frame (0.002%) from the GPU multiplying the instance matrix instead of a CPU-premultiplied model-view matrix.
  - Still separate meshes: adverts (their material switches), toppers, smoke and spotlights. Adverts are the next candidate: about 2,000 more objects. A switch would move the instance to another batch, and additive blending without depth write makes their order irrelevant.
- **Spread construction over frames.** Crossing a cell boundary builds a whole row of about 40 blocks in one frame. Queue new blocks and build a few per frame, nearest first.
- **Smaller costs.**
  - `Smoke` and `Spotlight` call `lookAt` every frame for every instance.
  - `Collider.intersectsSphere` allocates an `Object3D`, a `Matrix4` and a `Sphere` per mesh per frame (`Collider.ts:41–50`).

### 5. Frame-rate independence — done

- `Game.animate` takes the rAF timestamp and computes `k`, the frame time in 60 Hz frames (`src/classes/frameRate.ts`). The first frame counts as one nominal frame, `k` is capped at 4, and float noise around 60 Hz snaps to exactly 1.
- `k` is passed through `Generator.update(k)` to every item and decoration, and to `Player`/`PlayerCar`.
- The maths:
  - increments: `x += v * k`
  - per-frame damping: `decay(f, k) = f^k`
  - easing (camera slerp, FOV): `ease(a, k) = 1 − (1 − a)^k`
- At `k = 1` everything reduces to the original maths bit for bit, so the 60 Hz harness stays at 0.000%.
- `test/frameRate.test.ts` simulates the same wall-clock time at 30/60/144 Hz. The car, freeroam flight and traffic end up within 2% of the same place.
- The fade-in used accumulated time. It now follows the same ~2.6 s ease-in curve by elapsed time, and master volume follows it.
- Not scaled: mouse look. `PlayerController` keeps only the last `mousemove` of a frame rather than summing them, so look speed still depends on mouse polling and frame rate. Summing the movement would fix it but makes look much more sensitive, so it needs re-tuning `mouse_sensitivity` by feel.
- Still open from task 6: collision is enabled after the first frame via a flag.

### 6. Smaller fixes

Done:

- `Collider.remove` ignores unknown uuids (it used to `splice(-1, 1)`) and also drops the mesh from `meshesInRange`. `intersectsSphere` no longer allocates per mesh. `test/collider.test.ts` checks it against the original maths.
- The FXAA resolution uniform is updated on resize.
- Input uses the `wheel` event (Firefox line deltas scaled to pixels) and `event.button`.
- `Player` and `PlayerCar` share the camera-look code, `angleDist` and `clamp` (`src/classes/cameraLook.ts`).
- Crash handling runs in the frame loop: a 2 s `crashTimer` scaled by `k` and a `respawn()` method. The UI is told through an `onCrash` callback (`src/ui/hud.ts`) instead of `PlayerCar` touching the DOM with `setTimeout`.
- `?env=day` selects the original's unused day environment: an orange haze, with no window lights, city lights or spotlights. Night stays the default.

Open:

- **FXAA runs before bloom** (`Game.ts`). Moving it after bloom changes the look slightly, so it's an art-direction decision, not a fix.
- Collision is enabled after the first frame via a flag (`Game.animate`); it could start enabled once the first frame's matrices exist.
- The day environment isn't in the settings form or the visual shot list yet.

### 7. Assets

The repo carries about 105 MB of assets. The two biggest cuts:

- **Audio:** WAV to Opus or MP3. `city_ambient.wav` is 14 MB, `traffic_ambient.wav` 10.5 MB, `car_ambient.wav` 3.3 MB, `car_wind.wav` 3.1 MB. This is lossy, so listen before committing.
- **Models:** OBJ to glTF with meshopt or Draco compression, then switch `AssetManager` to `GLTFLoader`. Geometry must stay identical: vertex order, and the `rotateY(-π/2)` applied to the spinner models. Run `visual:compare`.
- **Textures:** optionally convert to KTX2/Basis. Compression artefacts are a visual change, so review them.
- **Asset manifest — done.** `src/assets/manifest.ts` lists every texture and model in load order, with its options. `AssetManager` loads it and only hand-writes the materials, which must keep their creation order (material ids break ties in render sorting). `test/models.test.ts` checks that manifest files exist, keys are unique, every OBJ in the folder is listed, and models have consistent attributes.
- **Car textures** are lossless WebP (14 → 10 MB, identical pixels).

### 8. three.js upgrade — done (r159 → r186)

- `three` 0.186.1, `@types/three` 0.186.0 and `three-mesh-bvh` 0.9.15, all pinned exactly. Imports use `three/addons/...`.
- **Look preserved.** r186 changed UnrealBloom's blur kernel (roughly double the bloom at strength 7), the bloom's luminance weights and the FXAA implementation. Unmodified, the city came out washed out, with 90% of pixels different. Those three files are vendored from r159 in `src/lib/three-r159/` (see its README). With them, r186 renders within 0.008% of r159, and the baseline was re-recorded on r186.
- Moving to the current bloom/FXAA is an intentional look change: drop the vendored files and re-tune bloom strength/radius.
- The image is still composed as before: the base is tone mapped, and the bloom is added raw on top (see below).
- three-mesh-bvh 0.9 types `boundsTree` as the generic `GeometryBVH`; `Collider` casts it to `MeshBVH`, which mesh geometry builds. Its type augmentation now works, so the local one was removed.
- **How the image is composed today (keep it when upgrading).** Scene → FXAA (linear render targets) → UnrealBloom. As the last pass, UnrealBloom first draws the scene image to the screen with a `MeshBasicMaterial`, which applies ACES tone mapping, exposure and sRGB conversion. It then adds the bloom on top with a plain copy shader: no tone mapping, no colour conversion. So the base image is tone mapped but the bloom is added raw, and that is a large part of the look. `OutputPass` would tone map after bloom instead, which is a different look.

### 9. Optional

- **CI — fast and opt-in.** `.github/workflows/check.yml` runs only `npm run check` on pushes and PRs targeting `synthcity-2.0`, ignoring docs/markdown/screenshot/DSH-only changes; concurrent runs cancel the older one. The 63-frame `visual` workflow is separate and runs when a PR carries the `visual` label (on the label event or the next push). Its manual trigger only appears in Actions once `visual.yml` is also on `main`, the default branch. It is pinned to Ubuntu 24.04 (Playwright 1.56.1 cannot install on 26.04) and has a 30-minute timeout for slow runners. For iteration, use `--only <shot>` locally instead of waiting for the full set.
- **Type checking — done** (see TypeScript above).
- **UI.** The terminal UI works but is hand-rolled; leave it unless you want to change it. If you do, keep the DOM ids the harness uses.

## Districts — done

- `src/generation/districts.ts`: a second noise map (frequency 0.0006, sampled far from the density map) picks a kind per 4×4-block neighbourhood, so borders follow roads.
- Kinds and shares (quantiles over many seeds): industrial ~15%, residential ~18%, mixed ~32%, neon ~17%, downtown ~18%.
- Each kind is a row in `DISTRICT_STYLES`:
  - density thresholds (empty / small lots / big blocks / towers / mega buildings);
  - small-lot building groups and a height multiplier;
  - ad rules;
  - topper, spotlight and smoke chances;
  - city-light hue range.
- `mixed` is the original generator. `generation.test.ts` pins that by comparing it with the pre-district snapshot. Other tests check each kind's character and coverage.
- Tuning notes:
  - Neon toppers were halved (0.25 → 0.12) because many near the camera blow out under the bloom.
  - Close-up ads still blow out. The default seed's drive spawn (downtown) has one filling the windshield; that's the ad-art task.
- Review tools: `?at=x,z&alt=&yaw=&pitch=` starts the camera anywhere, and the stats overlay shows the district kind under the camera.

## Wall signs (ads) — done, step 1

Ads are signs placed on buildings' real walls, sized by their art. They are no longer art stretched onto the old ad-wrap models.

- **Ad placement (current, December 2026):** the notes on banners and tower screens below are history. Opaque ads stay low: in the `adBays` of commercial blocks (`families/emporium.ts`; four round a crossing, `isCommercial` in `cityPlan.ts`), as posters near the street and as billboards on low roofs. The owner's rule for towers: an ad up there is big, bright and rare, or not there. The landmarks are media walls (`placeMediaWall`, mount `led`): nearly solid LED screens over most of a face, on the side towards a street and often round the corner, on at most every other block (`mayHaveMediaWall` in `cityPlan.ts`). The rest is light: see-through films (`film`) and words in tubes of light down a tower's height, on clear ground (`placeShow`, `lightshow` atlas, effect `show`; a word is picked that covers most of the face), and whole ads floating 6–10 m off the wall as see-through holograms (`placeHolos`, mount `holo`; `HOLO_ART` takes art on dark grounds only). Neighbouring blocks avoid each other's ads (`adVariety.ts`, `adsAround` in `cityBlock.ts`); new kinds of ads should choose through `AdChooser` too. Tower ads span the face: `widest` picks among the art that fills it well (`WELL`; higher repeats the same few). Chances per district are in `districts.ts`; sizes in `SIGN_LAYOUT`. Films use their own premultiplied material (`FILM_FRAGMENT` in `adArt.ts`): the light is added, the glass behind is dimmed. The towers' crowns, and half of the plain flat roofs (as standing letters, `SIGN_LAYOUT.logo.roofs`), carry company logos only (`placeCrown`, `ads_logos.webp` from `scripts/assets/company_logos.py`, `--logos`), no shop signs; an ad whose art id names a company makes the tower that company's. Two more atlases: `ads_billboards.webp` from `assets-src/billboards/` (`--billboards`) and `ads_lightshow.webp` (`--lightshow`, needs macOS's Hiragino font).
- **Art atlases (current):** `scripts/assets/build_ad_atlases.py` packs 78 generated neon signs from `assets-src/signs/` into `ads_neon.webp`; `build_ad_atlases.py --neon assets-src/signs` rebuilds only that atlas. The same file packs 143 posters, 21 screens and 5 videos, with rectangles in `src/assets/adAtlases.json`. The old external art folder was for the pre-December-2026 atlas.
- **Walls:** `node scripts/assets/extract_facades.mjs` (~25 s) finds each building model's flat vertical walls.
  - It samples them on a 3-unit grid and keeps a cell only where the surface is really there and an outward ray leaves the building without hitting it again. That excludes courtyards, notches between wings and inner walls.
  - It covers the usable cells with the largest rectangles (at most 60 per model) and writes `src/assets/facades.json`, in model space: normal, plane offset, extent along the wall, height range.
  - Re-run it when building models change.
- **Placement** (`src/generation/signs.ts`, pure data): per building that has ads (same district gates as before), per wall rectangle:
  - **Planned buildings (current):** `signWalls` adds `neonSlots` from plan data (`cityPlan.ts` `neonSlots`): fascia bands over the ground-floor shop glass, spandrels between the lower floors, blades on piers and corners, and flat signs only on opaque walls. No band slot overlaps a real window opening. Shop neon is sized in metres: band signs up to 1.8 m high, blades 2.8–6 m tall, wall art 2.5–5 m long; everything stays under 16 m (blades can reach 20 m) — `SHOP_SIGNS`, `SHOP_BAND`.
  - **Legacy models** still use the unit-scale rules below:
  - Small neon signs low on the building: 14–28 units on the long side, in the lower half of the height (capped at 200 units), up to 10 per wall, density per district (`neonSigns`).
  - Big posters and designs in the 45–85% band: 35–80 units tall, one chance per ~110 units of band, at the district's `posterChance`.
  - Each sign keeps its art's exact aspect, stays inside an exposed rectangle with 2-unit margins, and never overlaps another. Everything is hashed from (seed, building).
  - Measured per building with ads (sign area in units²): downtown ~2,050, neon ~2,470, mixed higher after the last tuning, industrial ~80, residential ~135.
- **Rendering:**
  - Every sign is one instance of a unit quad in `InstancePool`. Its art rectangle is per-instance data (`INSTANCE_DATA`, a vec4 kept on the batch's own geometry, packed through growth, removal and culling).
  - `useInstanceArt` (`src/rendering/adArt.ts`) maps the quad's UVs into it in the material's vertex shader.
  - Materials `ads_neon`, `ads_posters` and `ads_screens`: emission only (black diffuse and specular), sRGB atlases, opaque normal blending and fogged, emissive 0.3 (`signsEmissiveIntensity`). Neon art is tubes on pure black with a soft baked halo, so a sign reads as a dark board.
  - Screens (35% of posters) switch between art of the same aspect.
  - Result: ~240 draw calls instead of ~866, and ~800 scene objects instead of ~2,700, at ~197 fps at 1080p on the M5.
- **Removed:** the `ads_s_*` ad-wrap models, the panel mapping, `ads_01..05`, and the flat ad-panel toppers `topper_10..12`. Rooftop holograms keep `ads_large_*`.
- **Tests:** `test/signs.test.ts` checks the art aspect, that each sign lies inside an exposed wall rectangle (transformed back to model space), and that a ray from each sign leaves its building (against the real model). It also checks the zones (neon low, posters in the middle band), no overlaps and determinism. `test/plannedSigns.test.ts` checks the planned-building slots and their placements: band slots avoid every window opening, sign scale stays in metres, and no two signs in a block overlap. Generation snapshots record stable art IDs rather than atlas indices, so rebuilding an atlas no longer rewrites every sign snapshot.
- **Step 2 — done: banners, blade signs, density.**
  - **Banners:** tall billboards down skyscrapers (buildings of 250+ units). They use tall art from both atlases, 90–360 units high, in 25–97% of the building's height.
    - They hang on a second, coarser wall scan (`banners` in `facades.json`) that treats ribbed facades (surfaces within 4 units) as one wall at their front, so towers whose walls are broken into strips still get them.
    - Posters and neon avoid the areas banners take.
    - Every skyscraper gets banner chances, even without the district's ads roll. Chances per ~70 units of wall width: downtown 0.7, neon 0.6, mixed 0.5.
    - Two sculpted towers (s_04_03, s_05_02) have no tall flat walls and stay mostly bare.
  - **Blade signs:** upright neon art sticking out perpendicular to walls that face a street (checked per sign against the block's footprint). Each is two back-to-back single-sided quads, so it reads from both sides. Share per district: `bladeShare`.
  - **Density:** raised in every district. Measured sign area per building: downtown ~4,700, neon ~3,000, mixed ~1,300; industrial and residential stay quiet.
  - **Signs sit 0.6 in front of walls:** the facade scan casts from 0.5, and ledges up to ~0.4 deep exist.
  - **Extractor fixes along the way:**
    - `-0.00` vs `0.00` in the plane key split one wall into two, giving duplicate overlapping rectangles.
    - Near-coplanar layered surfaces now keep only the front-most rectangle.
    - A test pins both.
- **Polish after review — done.**
  - **Light bars restored:** the original tower ad model `ads_s_05_01` was only 13 thin vertical light strips. It's back as `light_bars` (same geometry, hologram materials, the original transform with negated rotation) on s_05 towers per `lightBarChance`. Signs keep that face clear.
  - **Even glow:**
    - The atlas build measures every artwork (geometric mean of mean and 95th-percentile linear luminance) and stores a `gain` toward the median (0.35–2.0).
    - Signs also scale by size (`signSizeGain`: (1600/area)^0.3, clamped 0.45–1.2), since emitted light grows with area.
    - Both multiply the emission through the pool's per-instance brightness (`useInstanceArt` multiplies by `vColor.r`; switching screens update it).
  - **Skyscrapers lead with picture ads:** banners come only from the posters atlas (aspect ≤ 0.75), posters on 250+ unit buildings are 60–130 tall, and neon there is ×0.3 and stays below 120. Banner chances: mixed 0.65, downtown 0.85, neon 0.75.
- **Tower screens — done.**
  - Banners became big screens that fill 72–95% of a wall's width (art up to square, 70–420 units tall), up to three stacked per wall, each less likely (×0.55).
  - The extractor has a third scan, `screens`: a tower's four bounding-box sides, usable where the building is within 12 units behind. Screens hang on frames over ribs and setbacks (s_04_03, which had no banner walls, now has 114×141 faces). Screens try these first, then the ribbed `banners` walls.
  - Overlap checks between banners, posters and neon compare parallel walls up to a frame depth (14) apart.
  - Coverage: 95–100% of skyscrapers carry screens (mean ~4,000 units², p90 ~165 tall).
  - Size dimming softened to (1600/area)^0.2, floor 0.6, so big screens stay visible across the skyline.
  - The limit now is art: many tall "posters" are typography; the user is generating picture ads.
- **Screen art — done (first batch).**
  - The user's generated "vertical digital billboard" ads (`signs-src/ads/*vertical_digital_billboard*.png`, 640×1904) go into a third atlas, `ads_screens.webp`, at up to 1354 px per piece (posters: 446).
  - Tower screens pick these first (`screenShare` 0.65) and can cycle between them, since they share one shape.
  - To add more: generate with the same prompt (session prompt template), drop the files in that folder, and re-run `scripts/assets/build_ad_atlases.py`. As the count grows the per-piece resolution drops; past ~30 images consider 2 screen atlases.
- **Next:**
  - More tall picture ads (the user offered to generate them; see the spec in the session summary).
  - Rooftop billboards on frames (needs roof data; Codex's `RooftopKit` finds roofs).
  - Per-art brightness from the catalog's `gain`.
  - Collision for blade signs if flying low through them matters.

## Skyways (bridges and viaducts) — done

`src/generation/skyways.ts` plans them, `src/classes/SkywayKit.ts` builds them.

- A bridge crosses a street where a flat wall faces it on both sides at its height; most stand downtown and in the neon districts. They are for walking. Kinds: a wide deck with trees and benches (sometimes two stacked), a roofed truss, a glazed walkway.
- A viaduct runs along a street for up to nine blocks at 52.5 (along z) or 73 (along x), turns into a tower at each end, and has ramps (walks) into others. Streets with a low expressway get none.
- **Heights are shared.** `LEVELS`, the traffic's lanes and the cruise's `LOW` and `HIGH` must stay apart; change them together. The cruise changes storey only over open streets, which have no bridges.
- Ads and holograms give way to roads (`crossed` in cityBlock.ts): about one in eight of the big tower ads went.
- **Suspended monorail.** Under each viaduct hang two beams with trains of four short cars, one track each way (`src/rendering/monorail.ts`). Where a train is follows from the world clock and `SkywayPiece.s`, which runs on along the whole viaduct, so the blocks that draw a line need not know of each other. Trains keep one speed and run from tower to tower without a stop; stations on the way would need a stop in that formula. The cars are smooth shells (`trainGeometry` in `SkywayKit.ts`); windows, doors and the glass canopy are drawn on them in the shader, which casts the view ray into the car for its seats, poles and ceiling lights. The cars are empty on purpose: the owner found drawn passengers crude.
- The trains hang 7.6 below the walk (`depthOf`), over the flying traffic along the street: a viaduct's height leaves only a metre or two either way.
- Nobody walks on them yet.

## Procedural feature ideas (after 1–5)

These fit the original vision and become cheap once generation returns plain data:

- **More districts.** Done (see above). Still open: a waterfront/void kind needs new assets (water, piers).
- **Road hierarchy.** Occasional wide avenues or plazas from a second low-frequency channel, instead of a uniform 152-unit grid.
- **Landmarks and skybridges.** Rare landmarks per region (the existing mega buildings are a start), and skybridges between tall neighbours.
- **Traffic lanes along avenues.** Traffic that follows the road hierarchy, with lane altitude bands per district.
- **Seeded atmosphere.** Weather or haze per seed (fog colour and density, rain on the windshield) and a seed-derived palette shift, within the night look.
- **Shareable views.** `?seed=` already works; add camera position/heading params so a view can be shared.

## Things in epic/2026-rework worth looking at

Don't merge that branch. It moved to React/R3F, swapped the bloom for the `postprocessing` library behind quality presets (the default "Low" likely disables bloom), and changed assets. These pieces are worth reading as reference:

- **New building models and bake scripts.** New GLB buildings in `public/assets/models/`, and the Blender scripts `scripts/bake_model_textures.py` and `scripts/export_centered_glb.py`. Evaluate each model against the look before adopting it.
- **Asset manifest and registry:** `src/assets/manifests/*` and `src/config/buildingRegistry.ts`.
- **Asset viewer** (`src/scene/systems/AssetViewerScene.tsx`, `src/ui/AssetViewerUI.tsx`). Handy for checking new models; worth reimplementing as a plain page behind `?viewer=1`.
- **Performance monitor and quality/FPS settings:** `src/ui/PerformanceMonitor.tsx`.

## Environment notes

- Node 20.19+ (Vite 8).
- In Claude Code on the web, Chromium is preinstalled and the `playwright install` step isn't needed.
- `npm run visual:compare -- --only drive-9746` runs a single shot while iterating. Run the full set once, before merging a rendering change.
