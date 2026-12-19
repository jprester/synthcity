# SynthCity 2.0 · Milestone 2 · Street furniture and infrastructure

## Assignment for Claude

Implement, visually tune and test a deterministic street furniture system for the planned city. The goal is to make the lower 5 metres of the city look inhabited, recognizable by district and convincing from a moving vehicle. Start with one complete street scene, look at it in the browser, then distribute the same system throughout the infinite city. All placement must come from the generator.

**Start from `synthcity-2.0`.** Milestone 1 is committed in `f725aca`, including the street inspection camera and reviewed visual baselines. Run `git status -sb` and preserve any local changes. If your checkout is behind, update it safely before starting. Use the committed street foundations as the before state for Milestone 2. Keep furniture changes in separate commits and do not push without authorization.

Read `AGENTS.md` and `docs/RUNNING.md`. This is an implementation task. Deliver working code, tests, before/after images and a short report of what you verified. No paid services or new runtime dependencies are necessary.

## Art direction

Look at these files directly, especially the lower third of each frame.

- [Entertainment district 04](concepts/midjourney/entertainment-district/entertainment-district-04.webp) for busy corners, projecting signs, amber pools and quiet gaps.
- [Flying perspective 03](concepts/midjourney/flying-perspective/flying-perspective-03.webp) for what reads at speed, overlapping silhouettes and vertical scale.
- [Residential 02](concepts/midjourney/residential-districts/residential-districts-02.webp) for warm practical lights and lived-in service areas.
- [Industrial 02](concepts/midjourney/industrial-district/industrial-district-02.webp) for clustered machinery, pipes and sparse work lights.
- [Financial 02](concepts/midjourney/financial-district/financial-district-02.webp) for restrained cool light and dark negative space.

Keep the paving, continuous yellow tactile strip, dropped curbs and lamp colours from Milestone 1. The owner specifically disliked a checkerboard sidewalk and seams across the yellow strip. Preserve darkness between pools of light. Aim for one readable activity per group, such as waiting for a bus, buying a drink or servicing a utility cabinet. Leave enough empty space to see the paving and wet reflections.

Prefer original procedural meshes. Replace relevant legacy props when useful. Keep the explicit legacy architecture option working. Save building interiors, shopfront reconstruction, crowds, railways and large skywalks for subsequent milestones.

## First prove the look

1. Run `npm run dev` if a server is not already listening. Capture the current working tree before changing it. Copy the relevant images out of `screenshots/visual/current/` before a full run clears it. Use identical seeds, poses, weather, FOV, viewport, time and quality for both sets. Use the existing capture harness for frozen frames.
2. Build one convincing transit stop and one service cluster. Use normal seeded placement from day one. A temporary debug view may display candidates and rejected footprints. Remove any forced placements.
3. Inspect from 1.85 m, 16 m above an intersection and 30–80 m in flight. Tune dimensions, contrast, density and silhouette before adding more types. Look sideways and behind the shelter as well as straight ahead.
4. Expand the catalogue and district weighting. Check dry, rain, day, distant and moving views. Keep the approved baseline geometry, traffic timing, building selection, signs, colour grade, rain and bloom settings intact.

## Suggested minimum kit

Dimensions below are starting points in metres. Use consistent human scale. Merge parts per reusable prototype, with detail on the faces the camera can actually see.

| Group           | Suggested pieces                                                     | Readable details                                                                                                    |
| --------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Transit stop    | 4–5 m canopy, 1.5–1.9 m depth, 2.6–3 m height, bench and route totem | Thin fascia, structural supports, recessed warm light, back panel, open boarding side. Keep opaque where practical. |
| Vending pair    | 0.9 × 0.8 × 1.95 m machines, small litter bin                        | Inset product rows, dark payment pad, retrieval slot, side louvers and feet. Vary lit and offline units.            |
| Service node    | Power cabinet, smaller junction box, conduit and vent                | Recessed doors, hinges, louvers, conduit elbows, muted hazard stripe, one status light.                             |
| Pedestrian edge | Short runs of 3–5 bollards or a 2–4 m railing                        | 0.85–1.05 m high, feet, reflector bands, gaps to access the road.                                                   |
| Rest area       | Bench, bin and occasional wayfinding post                            | Seat around 0.45 m high, slats, substantial brackets, small navigation panel.                                       |

Use roughly 6–10 shared prototypes and variations through rotation, arrangement, colour, lit state and missing optional pieces. Avoid scaling the entire group randomly. At eye level, a few bevels, panel gaps, fasteners, recessed faces and contact darkening matter more than hundreds of bolts. Give each large object a base that touches the pavement. Avoid bright featureless rectangles and coplanar decals. Reuse an existing appropriate atlas region only if it reads at actual size. Never add a font draw or canvas texture per object.

## Procedural placement

Keep generation independent of Three.js. Suggested files are `src/generation/streetFurniture.ts`, `src/classes/StreetFurnitureKit.ts` and, if needed, `src/rendering/streetFurniture.ts`. Follow existing conventions if another layout fits better.

- Inspect `src/generation/cityPlan.ts`, `districts.ts`, `roads.ts`, `world.ts`, `src/classes/RoadKit.ts` and `src/rendering/sidewalk.ts`. Use the actual exported constants and inspect the geometry before choosing clearance distances.
- A city cell is 152 m. The 128 m block starts at `(x,z)`, with centre `(x+64,z+64)`. The 20 m asphalt starts 10 m either side of each road axis. Relative to the block centre, the curb is at ±66 m. A typical 112 m plan extends to ±56 m. The nominal 10 m sidewalk includes the entire circulation area. Check actual projecting geometry, especially at arcades, curved towers and entrance canopies.
- Represent each side by an outward normal and tangent. Use a signed position along the side and an inward distance from the curb. For example, on the west edge, `worldX = x - 2 + inward`, `worldZ = z + 64 + along`. Rotate the prototype so its active face opens toward the intended audience. Document the convention and test all four directions. The sidewalk stays aligned to the street even if the building is rotated.
- The flat sidewalk is at world Y **0.22**, the road at **0.08**. Reserve at least the first and last 7 m of each edge for corners, ramps, crossings and visibility. Keep all footprints off the curb itself. Reserve a continuous walking corridor at least 2 m wide around the tactile guide centred 2.85 m inward. Test complete rotated footprints including overhangs. Keep boarding and access gaps. Put small items between the curb and corridor, and deeper groups behind the corridor where the frontage allows. Skip a group if it cannot fit.
- Reserve space for existing lamps and signals, drains and covers, expressway supports, entrances, projecting signs and adjacent props. Lamp poles sit near ±38 m along an edge. Verify local versus world coordinates. Derive shared reservations from the same formulas where possible. If extracting a cover position from the shader would alter Milestone 1, reserve its entire possible range or keep outer objects out of that band. Do not scrape framebuffer colours to infer clearances.
- Give each candidate a stable identity from seed, block corner, street side, slot and purpose. Use `hashFloat` or `hashRandom` from `src/hash.ts` with new distinct salts. Never use `Math.random()`, frame time, camera distance or the order neighbouring blocks streamed in. Resolve conflicts in stable priority order, with an explicit gap. Place major clusters first. Each sidewalk belongs to one block. Avoid global state keyed by visited positions.
- Return plain data such as prototype key, position, yaw, variation, lit state, detail class and footprint. Keep prop and building decisions independent. Use the district even on an empty lot. Skip storefront-dependent props there. Do not add a fake building to host furniture.
- Begin with 0–2 substantial groups per populated edge, a few secondary details and some intentionally empty edges. Use a deterministic street corridor or spaced slots for transit stops so every block does not get one. A shelter counts as a single composition. Never spawn the bench, bin and route marker independently on unrelated corners.

| Actual district key | Bias                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `neon`              | Vending clusters, route panels, more foot traffic implied by grouped amenities. Allow colourful accents near arcades. |
| `downtown`          | Shelters, brushed-metal bollards, formal benches and restrained cool-white wayfinding.                                |
| `residential`       | Warm vending light, small benches, bins and older utility boxes. Keep quiet sections.                                 |
| `industrial`        | Paired utility cabinets, barriers, vents and warning lamps. Rare public seating.                                      |
| `mixed`             | A sparse blend with contrasting ages and occasional repairs.                                                          |

## Rendering, lighting and streaming

1. Build a shared kit once per game using the existing `WorldContext` injection in `src/Game.ts`. Make the kit optional so test worlds and legacy mode work. Start in `GeneratorItem_CityBlock.buildPlanned()`. Do not tie all furniture to the existence of a building or to the Cinematic-only RoadKit. Planned day and Classic should have the same object layout with appropriate lighting. Keep Architecture Lab uncluttered by default.
2. Use `InstancePool` and the existing handles. One merged geometry per prototype and detail level, shared material where practical. The pool batches by geometry AND material. Reusing the material alone does not combine distinct meshes. If using per-instance data, respect the single-batch-per-geometry constraint in `InstancePool.ts`. Do not introduce a mesh, material, texture or draw call per item.
3. Generate nearby furniture lazily. Test squared distance from the camera to the closest point of the block footprint, including height. A player on the curb can be far from the lot centre. Start with full detail inside 100–120 m and major silhouettes to 240–300 m, with 15–25% hysteresis on exit. Scale distances through the existing `planned.detailScale` and `Game.updateDetail()`. Keep the same content across presets. Drop secondary pieces first. Avoid generating and retaining lists for the full 40-cell-wide city disc.
4. Look at `showFrames()`, `update()` and `remove()` in `GeneratorItem_CityBlock.ts`. Manage furniture handles separately. Add and remove only on transitions. Release all handles and light registrations when leaving range, changing detail, unloading a block or teleporting. Avoid per-frame object allocations and repeated rebuilding. A preset switch must not leave doubled props. Reuse the finite kit independently of the planned building geometry cache.
5. Use dark painted metal, concrete and a small range of warm/cool practical lamps. Prefer opaque glass approximations or sparse framing. Anchor canopies and feet with soft contact darkening, ideally in the shared geometry or a bounded shader detail. For spill inspect `src/rendering/signLight.ts` and the block's sign light registration. The pavement already samples the sign map. Keep light sources sparse, aligned to the emitting face and limited to the sidewalk. Keep registration lifetime consistent with the visible prop. Avoid per-prop PointLights and extra full-screen passes. The rooftop lamp map is height-specific.
6. Keep vehicle lanes and flight paths clear. Freeroam inspection is a camera, so no pedestrian physics is needed. Avoid adding thousands of BVHs for small props. Investigate collision only for large solids a drive-mode vehicle can actually reach.
7. Suggested performance targets for review, not measured promises: aim for ≤12 additional visible draw calls and ≤50k additional visible triangles in the High street view, with less detail on Performance. Compare the same camera and viewport before and after. Record any excess and its cause. Prefer fewer prototypes or simpler distant meshes over lowering global resolution, traffic density or bloom.

## Inspection locations

These block kinds and families were checked with `plannedBuildingAt` on seed 4217. The coordinates are camera locations for testing only. Check both directions, and move if a group is around the corner. No guarantee that a specific prop spawns at these coordinates.

| Area                                                               | Link                                                                                                                    |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Downtown, residential tower, the existing sidewalk regression view | [Dry](http://localhost:5173/?seed=4217&street=1&gui=0) · [Rain](http://localhost:5173/?seed=4217&street=1&rain=1&gui=0) |
| Neon, arcade                                                       | [Inspect](http://localhost:5173/?seed=4217&street=1&at=-2583,-2344&yaw=-14&pitch=-6&gui=0)                              |
| Industrial, industrial building                                    | [Inspect](http://localhost:5173/?seed=4217&street=1&at=-3343,544&yaw=-14&pitch=-6&gui=0)                                |
| Residential, cluster                                               | [Inspect](http://localhost:5173/?seed=4217&street=1&at=-911,88&yaw=-14&pitch=-6&gui=0)                                  |
| Mixed, cluster                                                     | [Inspect](http://localhost:5173/?seed=4217&street=1&at=-911,-824&yaw=-14&pitch=-6&gui=0)                                |
| Moving between the two curbs and the intersection                  | [Overview](http://localhost:5173/?seed=4217&mode=freeroam&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&gui=0)               |

Click to take control. WASD moves, Shift accelerates, R/F change height. Add `&stats=1` to inspect counts or `&quality=performance` to inspect the lower tier. Existing regression views live in `scripts/visual/shots.mjs`.

## Verification and delivery

- Add Vitest coverage for deterministic generation after visiting other blocks, negative coordinates, both axes, district bias over a sample, rotated footprint bounds, clear corridors and crossing exclusions, no overlaps, finite counts and stable identity across LOD. Exercise load, approach, retreat, preset change, teleport and removal with the real instance pool. Check active handles and light registrations return to their starting counts.
- Run `npm run check`. For visual iteration use `npm run visual:compare -- --only sidewalk,cinematic-street,rain-street`. Add one close-up fixture shot if these miss the new details. Check day, low-altitude side views, flying views, the lab and legacy for regressions. Use the full visual suite once before merging, per AGENTS.md. Inspect actual frames and diffs before updating only intentional baselines. Preserve unrelated work and never use baseline updates to hide a failure.
- Measure before and after using the same machine and arguments, for example `npm run perf -- --seed 4217 --mode freeroam --seconds 12 --query "street=1&quality=high"`. Repeat on Performance and a rainy drive. Watch for flicker, obvious pop-in, repeated clusters, floating feet, props intersecting signs, misplaced light pools, night lights glowing in daylight and growth on a second pass along the same route.
- Deliver matched dry and rainy comparisons, at least one close-up of the best stop or vending cluster, one industrial example, test results, measured cost and any remaining clipping or performance issues. Include direct URLs to the best seeded locations found. Keep the report concise. Stop after the furniture milestone.

## Status

Implemented in `src/generation/streetFurniture.ts`, `src/classes/StreetFurnitureKit.ts` and `src/rendering/streetFurniture.ts`, with tests in `test/streetFurniture.test.ts`. Seeded places to look at:

- Transit stop, downtown: [dry](http://localhost:5173/?seed=4217&street=1&at=-0.8,34.2&yaw=30&pitch=-3&fov=60&gui=0) · [rain](http://localhost:5173/?seed=4217&street=1&rain=1&at=-0.8,34.2&yaw=30&pitch=-3&fov=60&gui=0)
- Vending machines, neon: [dry](http://localhost:5173/?seed=4217&street=1&at=-0.8,-1264.3&yaw=30&pitch=-3&fov=60&gui=0) · [rain](http://localhost:5173/?seed=4217&street=1&rain=1&at=-0.8,-1264.3&yaw=30&pitch=-3&fov=60&gui=0)
- Vending machines, residential: [close up](http://localhost:5173/?seed=4217&street=1&at=-732.6,151.2&yaw=-60&pitch=-2&fov=34&gui=0)
- Utility cabinets, industrial: [dry](http://localhost:5173/?seed=4217&street=1&at=-0.8,1276.2&yaw=30&pitch=-3&fov=60&gui=0)
- From the air: [downtown](http://localhost:5173/?seed=4217&mode=freeroam&at=-12,10&alt=14&yaw=8&pitch=-14&fov=58&gui=0) · [neon](http://localhost:5173/?seed=4217&mode=freeroam&at=-20,-1290&alt=9&yaw=25&pitch=-12&fov=58&gui=0)
