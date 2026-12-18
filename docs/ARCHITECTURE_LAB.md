# SynthCity 2.0 · Procedural architecture implementation brief

15 December 2026 · For Claude Code · Reviewed against `jprester/synthcity`, branch `epic/2026-agent-rework`, commit `ba2dd32`.

> **Historical brief.** The Architecture Lab and the planned city it describes have shipped and are now the default. For current status, measurements and the remaining work, see [ARCHITECTURE_LAB_HANDOFF.md](ARCHITECTURE_LAB_HANDOFF.md).

## Assignment for the next session

Implement **Milestone 1, an opt-in Architecture Lab with one excellent corporate tower**. Start coding after inspecting the current city. A plan alone is insufficient. If time permits, continue with the industrial and residential prototypes in Milestone 2. Leave a working, reviewable build at every stopping point.

The owner is open to replacing every building, texture and architectural rule. The long-term goal is a fully procedural city with believable buildings at windshield distance and a distinctive skyline. Prove the approach at three distances before rolling it across the streaming city. Keep the current city launchable as the visual control during development. A recognizable improvement in motion matters more than the number of variants.

This brief supersedes the older building roadmap in [CLAUDE_HANDOFF.md](CLAUDE_HANDOFF.md) and [HANDOFF.md](HANDOFF.md). Read [AGENTS.md](../AGENTS.md), [CLAUDE.md](../CLAUDE.md), [RUNNING.md](RUNNING.md) and [TEXTURES.md](TEXTURES.md). Check the actual code if these notes have aged. The linked lab modes and proposed files below are work to implement.

## Establish a reference before editing

1. Run `git status -sb`, `git log -3 --oneline` and check the active branch. Preserve any newer work. If the checkout is clean on the intended branch, sync with `git pull --ff-only` when available. The reference commit is a comparison point, never a reset target.
2. Use Node 20.19+ and the checked-in lockfile. Run `npm ci` if dependencies are missing, then `npm run dev`. Three.js is pinned at 0.186.1. Leave engine upgrades and post-processing changes out of this experiment.
3. Inspect the existing [downtown](http://localhost:5173/?seed=9746&mode=freeroam&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&look=cinematic&skip=1&music=0&sfx=0&gui=0&videos=0) and [office](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=25,-32&alt=603&yaw=151&pitch=9&fov=51&skip=1&music=0&sfx=0&gui=0&videos=0) views. Inspect these images in `screenshots/visual/baseline/` even if the original conversation screenshots are unavailable.

| Reference frame                                               | What to judge                                                              |
| ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `cinematic-spire-f0001.png`                                   | Stepped silhouette against the distant spire, readable red trim            |
| `cinematic-windows-f0001.png` and `material-office-f0001.png` | Bright reflected city light versus dark glass, depth, frames and furniture |
| `rain-drive-f0120.png`                                        | Window scale, glass and lighting behind the wiper                          |
| `day-9746-f0001.png`                                          | Roof surfaces, ledges and geometry without night lighting hiding flaws     |
| `cinematic-trim-f0001.png`                                    | Recessed bridge corridor, handrails and light housings                     |
| `cinematic-downtown-f0001.png`                                | Large dark shapes separated by haze, signs and traffic                     |

4. Record the current FPS, draw calls, triangles and object counts on the target machine if available. Use the same settings for later comparisons. Save reference images outside the baseline directory before changing any existing shots.

## Art direction

Aim for a dense, rain-soaked retrofuturist metropolis. Large dark masses frame a brighter street canyon. Cool atmospheric depth separates silhouettes. Warm white, muted amber and occasional cool offices imply inhabitants. Saturated color belongs mainly to commercial signs, traffic, beacons and localized reflected light. Keep broad unlit areas, especially near crowns. The owner preferred the darker photographic facades and disliked regular orange rectangles on the newer stepped towers.

Build variation at three scales. At skyline distance the outline should identify the family. Across the street the floor groupings, structural bays and mechanical bands should make sense. At arm's length the frame, glass, blinds and reflected light should separate as the camera moves. Avoid uniform neon outlines, random rainbow windows, evenly luminous grids and full-facade dirt noise.

The last release deliberately moved landmarks onto photographic atlases. It fixed light leaking onto mullions and windows appearing on roofs. Preserve those wins. Generate the **placement and construction** of every window from building data. Use photographic detail for materials, interiors and wear. A repeated image of a complete lit facade is useful as a reference or distant fallback. It cannot determine the location of close-up windows.

## Milestone 1 · One complete tower

### 1A. Isolate the experiment

- Extend `src/settings.ts` with typed, validated query settings. Suggested manual URL after implementation
  `/?scene=architecture-lab&family=corporate&seed=9746&mode=freeroam&look=cinematic&labView=street&skip=1&gui=1&music=0&sfx=0&videos=0`.
- Support `labView=detail|street|skyline|roof`. Default to freeroam in the lab. Frame each pose relative to the generated tower bounds. Allow camera movement after launch. Give explicit `at`, `alt`, `yaw`, `pitch` overrides precedence where supplied. Keep a reproducible link for each pose and expose the effective seed.
- Reuse the game's renderer, camera, environment, lights, weather and composer. See `src/main.ts`, `Game.init()`, launch positioning and the frame loop in `src/Game.ts`. Add a small lab controller with create, update and dispose responsibilities. In lab mode bypass creation **and updates** of the ordinary block, city light and traffic generators as appropriate. Audit any dependent stats or panel code. Use a generated ground plane and optional seeded surrounding context for reflections and scale. Give the lab a repeatable lighting setup comparable to the city. Keep test camera poses separate from world generation.
- Add a lab folder in `src/ui/devPanel.ts`. Start with family, seed, pose, floor count, bay pitch, recess depth, glass roughness, occupancy, interior depth and forced detail level. Reuse existing rain and environment settings. Allow family and seed changes by relaunch. Rebuild geometry only after structural changes finish. Adjust material parameters through uniforms. Support copying a URL that reproduces adjustments.
- Keep ordinary launches unchanged. Avoid extra lab-only downloads and shader compilation on the default route. A useful first checkpoint is one plain mass visible in all four camera poses, with the original city still working.

### 1B. Design buildings as plain data

Proposed module boundaries follow the existing split between `src/generation/`, `src/classes/` and `src/rendering/`. Adapt names to the current checkout. Keep the input and output types explicit.

| Module                           | Responsibility                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| `generation/buildingPlan.ts`     | Pure plan from seed, lot, district, family and optional overrides                      |
| `generation/buildingFamilies.ts` | Ranges, material palettes, tier rules, floor uses and occupancy profiles               |
| `classes/BuildingKit.ts`         | Build and cache reusable geometry, provide render batches and simple collision proxies |
| `rendering/facade.ts`            | Shared glass, metal, interior, coverage and distance shading                           |
| `classes/ArchitectureLab.ts`     | Lab lifecycle, camera presets, debugging and review controls                           |

Define a plan in local coordinates, Y up, origin centered at the building base. Include overall bounds, tier footprints and elevations, floor ranges, facade runs, opaque bands, roof decks, service zones, sign rectangles, bridge sockets and collision volumes as needed. A facade run is one uninterrupted planar region with a local origin, horizontal direction, outward normal, length, floor range, bay count, pitch, edge margins and finish. Keep regular runs compact. Thousands of room objects per distant tower will break streaming.

Use integer floor counts and stable facade and bay IDs. Choose a pitch, reserve corner piers, then fit a whole number of bays to the remaining width. Distribute the remainder into the margins or slightly adjust pitch. A narrow leftover face becomes solid metal. Floor bands meet at the same elevation around corners. Setbacks create real roof decks. Taper and lean must move the structure and windows together.

Use `hashFloat(seed, lotX, lotZ, 'purpose', ...ids)` from `src/hash.ts`. Hash keys are floored for numbers. Use integer IDs and distinct purpose strings for massing, room groups, occupancy, blinds, fixture condition and materials. Never depend on traversal order, instance slots, time, camera or `Math.random()` for world content. Seed 9746 and string "9746" must agree. Keep the same plan across detail levels.

### 1C. Build a benchmark corporate tower

Starting dimensions are tunable in world units. Fit to the selected lot before applying them. A block is 128 units plus a 24-unit road. Lots can be much smaller than a full block.

- Try a 60–80 unit shaft on a wider podium, 3.8–4.4 units per office floor, 2.8–4.2 units per bay and approximately 0.15–0.35 units of window recess. Start with a lobby, two or three stepped office sections, one or two deep mechanical bands and an asymmetric crown. Test both narrow and broad silhouettes.
- Use real depth for podium setbacks, corner piers, major fins, sills, mechanical louvers and the roof parapet. Give an entrance a canopy, doors, mullions and a credible floor above. Place rooftop plant, maintenance access and antennas within the roof boundary. Reserve space around blinking red beacons.
- Label surfaces by purpose when building them. Only glazed walls receive apertures. Roof decks, soffits, parapets, solid walls and mechanical floors get opaque finishes and zero window emission. Fixtures have independent emission. Use world-scale panel UVs and avoid coplanar faces. Inspect underneath overhangs.
- Read `src/generation/structureParts.ts`, `src/classes/ArchitectureKit.ts` and `scripts/assets/generate_towers.mjs` for reusable extrusion, taper and trim ideas. Use merged or instanced parts, shared materials and a bounded number of draw calls. Avoid separate meshes, lights or draw calls per window.

### 1D. Make the glass convincing

1. Derive integer bay and floor IDs and local pane coordinates from the same facade run used by the geometry. Reserve structural margins before repetition. Define one aperture with antialiased edges. Use it for glass reflectivity, interior visibility, normal transitions and window emission. Subtract frame, mullion, sill and blind coverage consistently. Provide debug views for surface type, aperture, raw emission and room ID. Inspect raw emission before bloom.
2. Start with a dark opaque exterior material and shade the room behind the glass in the shader. Avoid thousands of transparent layers. Transform the camera ray into the facade's tangent, up and outward basis. Intersect the inward ray with a shallow room box. Sample the wall, floor or ceiling it hits. Guard near-zero directions and clamp at grazing angles. Check mirrored faces and nonuniform scales. `src/rendering/architecture.ts` already contains an example for the skybridge.
3. Add a few depth layers, such as a blind close to the glass, a desk or curtain farther back and a softly lit rear wall. Occlude layers behind the frame. Use a small padded atlas of interior details or repeatable patterns. Ensure a sideways camera move produces parallax without sliding the room across a mullion.
4. Choose occupancy by floor use, then by suite, then by room. For example, four adjacent bays may share an occupied office, color temperature and ceiling lights, with differing blinds and monitor silhouettes. Use sparse groups of busy floors separated by darker ones. Keep specular reflections on unoccupied glass. A lit room should still have dark furniture. Keep occupancy stable while moving.
5. Use view-dependent reflections from the existing environment with a Fresnel response and roughness variation. Separate subtle glass dirt from worn opaque panels. Preserve normal, color-space, fog and post-processing conventions. Check shader permutations for instancing and day/night. Keep global contrast, exposure and bloom unchanged for comparisons.
6. Filter high-frequency lines with derivatives. As windows become subpixel, blend toward occupancy-weighted mean radiance. Check thin lines for shimmer and distant floors for sudden brightening. Use appropriate mip padding and linear data maps. Inspect slow lateral motion, steep upward angles and a rapid approach.

**Milestone 1 is complete when** the tower works in the lab at all four poses, changing seed produces a coherent variation, returning to the seed reproduces it, the frame and roof debug views show no window light, and the original city retains its existing appearance. Provide at least one moving inspection and paired images under the same lighting. For a true A/B, add an optional lab reference using an existing tower fitted to comparable bounds, with the same camera and lens. Label unmatched compositions honestly.

## Milestone 2 · Prove the system generalizes

Build these families with the same planner, surface roles and rendering code. Add family-specific modules where useful. They should remain distinguishable in an untextured silhouette.

| Family                   | Shape and construction                                                                                                | Window behavior                                                                               |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Industrial megastructure | Staggered concrete blocks, deep reveals, service spines, gantries, pipes, rooftop exhaust                             | Narrow clustered workshops, dark service bays, sparse amber maintenance lighting              |
| Dense residential        | Smaller bays, stacked asymmetric balconies, side cores, repeated service modules, rooftop water and ventilation plant | Individually occupied apartments, curtains, plants, occasional cool screens, mostly dim rooms |

Use the same three seeds across families. Add a generated three-building comparison scene and inspect the roofline from above. Test wet and dry night views and at least one daylight view. Bring the owner these three prototypes and a recommendation on scale, lighting and density before making this the default city.

### Materials and asset production

Inventory `assets-src/facades/` first. Reuse solid cassette, fluted, concrete and other useful wall sources. The existing 14 facade sets are valuable controls. Keep the existing rebuild pipeline intact until its consumers are migrated.

For new sources, start with dark anodized metal, weathered precast concrete, coated steel, dirty glass masks, office interiors, residential interiors and service-room details. Use available local tools per project instructions. GPT Image is useful if available for interiors and photographic material sources. Claude can proceed without GPT Image. If assets are missing, build the geometry and shaders with temporary deterministic materials and record exact replacement requests.

- Tileable wall prompt example — “Seamless orthographic scan of dark charcoal architectural precast concrete panels, subtle fine aggregate, faint vertical rain residue, diffuse neutral illumination, consistent physical scale, no windows, text, logos, perspective, cast shadows or distinct landmarks.”
- Room prompt example — “Front elevation of the rear wall of a small night office seen from inside, ceiling strip, storage cabinets and a few soft warm light pools, restrained contrast, no exterior glass, no window frame, no view of the street, no lettering.” Separate foreground silhouettes from the back wall for parallax.
- Record source, tool, prompt, seed where supported, physical size and intended use in an asset manifest. Check wall tiles in a 2×2 preview. Keep the lighting of base color neutral. Derive normals from structure rather than bright lamps or photographic grain. Test OpenGL normal orientation with a moving light. Keep roughness and normal data linear. Give interior atlas cells gutters through mip levels.
- Build reproducibly from committed sources using scripts under `scripts/assets/`. Only ship referenced files. Measure compressed transfer size and GPU memory separately. Lossless WebP still expands on the GPU. Evaluate KTX2 after visual quality is established.

## Milestones 3–5 · Move into the infinite city

### 3. Stream a small opt-in population

- Add a separate proposed flag such as `architecture=next` for the live city. Begin with one eligible lot class in one district. Keep surrounding blocks as a control. Expand using deterministic selection so the same seed is comparable at each stage.
- Inspect `src/generation/cityBlock.ts`, `districts.ts`, `architecture.ts`, `buildingDetails.ts`, `signs.ts` and `holograms.ts`. Preserve road clearances, negative coordinates, lot ownership and the single owner of cross-block spans. Replace whole-building vertical scaling with a target height resolved to complete floors. Prevent overlaps after rotation or overhangs.
- Generate sign rectangles, roof equipment areas, bridge endpoints, smoke origins and collision proxies from the plan. The legacy path gets some of these from `src/assets/facades.json` and model-specific offsets. Avoid putting billboards on glass or floating fixtures over setbacks. Preserve traversable gaps under bridges.
- Connect through `WorldContext`, `GeneratorItem_CityBlock`, `InstancePool` and `Collider`. Track and release every handle when a block despawns. Collision should follow the main volumes and remain stable across detail changes. Use coarse proxies independently of decorative geometry.
- The pool batches by geometry and material identity. Reuse a finite catalog of part geometries or quantized shell variants. Do not cache a unique mesh permanently for every visited lot. The pool compacts visible slots. Supply stable style and room seeds via instance data, never `gl_InstanceID`. Check the existing per-batch attribute ownership rule before sharing geometry. Test teleport, return, long flights and repeated rebuilds for growth.

### 4. Extend the architectural vocabulary

Add five families after the first three work in motion. Financial towers use slender setbacks, vertical fins and a restrained crown. Entertainment buildings integrate ad frames into large opaque recesses. Arcologies connect multiple cores with terraces and inhabited spans. Old commercial buildings have varied shop bays, patched additions and service clutter. Brutalist monoliths use heavy cantilevers, deep voids and sparse slit windows. Keep the monolith distinct from exposed industrial plant.

Weight families by district with some crossovers. Vary era, maintenance and material palette per building. Give blocks a related architectural rhythm. Keep rare landmarks rare. Review each new family at street, vehicle, roof and skyline distance.

### 5. Optimize and retire the legacy path

Start with these approximate distance bands. Tune using projected size, FOV and measured frame time.

| World distance | Representation                                                      |
| -------------- | ------------------------------------------------------------------- |
| 0–100          | Major trim geometry, detailed room mapping, blinds and surface wear |
| 100–300        | Simplified trim, cheaper rooms and consistent occupancy             |
| 300–800        | Reduced shells, filtered glazing and grouped lights                 |
| 800–2,000      | Silhouette, broad light patterns and landmark beacons               |
| Beyond 2,000   | Haze and inexpensive skyline shapes where visible                   |

Use hysteresis for switching, keep silhouette and light identity stable and avoid allocating on every frame. Respect the existing generator spawn budget. Profile shader compilation, fill rate, memory and block insertion separately. Avoid spending interior shader work on solid walls or distant towers.

Replace the original small buildings, large towers, commercial models, mega buildings, landmarks and storefronts in reviewable batches. Track coverage in a table by lot class and district. Test both Classic and Cinematic. When the replacement covers every use, remove unused OBJ files, atlas registrations, model-specific placement assumptions and obsolete extraction steps. Confirm the production build no longer downloads old assets. Keep the last working comparison commit accessible.

## Verification and delivery for every milestone

### Tests and visual review

- Add pure tests for repeatability after shuffled generation, numeric/string seeds, negative coordinates, floor and bay fit, non-overlap, bounded roof equipment and valid sign regions. Test geometry for finite UVs and normals, valid indices and zero glazing on roof faces. Check room identity across detail levels and compaction. Test disposal, collisions and streaming once integrated.
- Add deterministic lab cameras to `scripts/visual/shots.mjs` using `mode: 'freeroam'`, seed 9746 and `view` fields for the lab query. Suggested names are `lab-corporate-detail`, `lab-corporate-street`, `lab-corporate-skyline` and `lab-corporate-roof`. Keep the normal launch button for captures. **Omit `skip=1` from harness shots** because `capture.mjs` waits for `#enterBtn`. Manual links can use `skip=1`.
- Run the commands below serially. Capture new shots first and inspect the images directly. The comparison script iterates existing baseline names, so missing baselines can hide a new shot. The unfiltered baseline command clears the baseline directory. Use explicit shot names to add approved views.

```bash
npm run check
shots=lab-corporate-detail,lab-corporate-street,lab-corporate-skyline,lab-corporate-roof
npm run visual:capture -- --only "$shots"
# Inspect screenshots/visual/current/ before accepting these new shots.
npm run visual:baseline -- --only "$shots"
npm run visual:compare
```

The current city has 39 reference frames. During the isolated lab phase, investigate any existing frame change and preserve the original baselines. During intentional migration, inspect both current frames and diffs, then rebaseline only affected views. Update data snapshots only for reviewed, intentional generator changes. Check for shader errors and missing assets in the browser. Review movement manually because still frames cannot reveal flicker or popping.

### Real GPU performance

```bash
npm run perf -- --seed 9746 --mode drive --look cinematic --width 1920 --height 1080 --device 2 --dpr 1.25 --seconds 30 --headed 1
npm run perf -- --seed 9746 --mode drive --look cinematic --rain 1 --width 1920 --height 1080 --device 2 --dpr 1.25 --seconds 30 --headed 1
```

The current perf script measures the city. Extend its query forwarding for the new mode before claiming a measurement of the replacement. Confirm the active path in the stats overlay. Compare like-for-like on the same GPU, viewport, drawing buffer, camera path and weather. Record the renderer name, warm-up, typical and worst samples, draw calls, triangles and memory estimate. For frame-time percentiles collect individual frames, since one-second overlay samples cannot provide them. Target 60 FPS on the owner's machine, subject to measurement. Software visual captures cannot establish GPU performance.

### Handoff when the session ends

Report what works, exact launch links, before/after images, tests, performance numbers or measurement limits, remaining defects and the next concrete task. Keep commits focused when committing and include verification in each message. Follow the owner's current Git instructions. If interrupted, leave a short progress note with working commands, relevant files and current milestone. Do not spend the remaining session rewriting the roadmap.

Planning estimate from the initial discussion, subject to prototype results — roughly 8–15 active engineering hours for a convincing first prototype, 25–50 for broad playable coverage and 55–110 for a polished replacement. These are cumulative ranges. Prioritize a finished example over starting all families at once.
