# Architecture lab · handoff

Branch `synthcity-2.0`. Brief: [ARCHITECTURE_LAB.md](ARCHITECTURE_LAB.md). Concept references: [concepts/architecture-01](concepts/architecture-01/README.md). Links: [RUNNING.md › Architecture lab](RUNNING.md#architecture-lab-synthcity-20).

## Status

- **Milestone 1** (lab and corporate tower): done.
- **Milestone 2** (industrial and residential families, comparison scene, wet/dry/day): done.
- **Beyond the brief:** the planned buildings are now the city default (`architecture=next`). The original models stay available under `architecture=legacy`.
- **Boot:** there is no boot terminal any more. The game launches as soon as it has loaded.

## How it fits together

| File                                     | Role                                                                                                                                                                                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/generation/buildingFamilies.ts`     | Family ranges, surface roles (0–18), window kinds (office, lobby, podium, apartment, workshop, stair), palettes, occupancy profiles                                                                                                                  |
| `src/generation/planContext.ts`          | Plan types and the helpers each family builds with: floor levels, tiers, facade runs with whole bays, walls, solids, wedges, cylinders, prisms, plant placement, bounds                                                                              |
| `src/generation/buildingPlan.ts`         | `generateBuildingPlan` dispatches to `families/corporate.ts`, `industrial.ts`, `residential.ts`, `office.ts`, `midrise.ts`, `megatower.ts`, `walkup.ts`, `arcade.ts`, `curved.ts`, `cluster.ts`, `monolith.ts` or `machine.ts`                       |
| `src/generation/cityPlan.ts`             | The city: one catalogue building per block (family by district kind, a skewed height class, 6 variants, turned to a street), sign walls from plan walls and street glazing                                                                           |
| `src/classes/BuildingKit.ts`             | Plan → one merged indexed geometry per building and detail level (0: silhouette and structure; 1: every prop)                                                                                                                                        |
| `src/classes/PlannedKit.ts`              | City cache: catalogue plans, their near/far geometry and BVH collision boxes, the shared facade material, the texture loader                                                                                                                         |
| `src/rendering/facade.ts`                | One `MeshStandardMaterial` for every building: ray-cast window recess and rooms per kind, distance fallback, opaque roles (concrete, metal, pipe, perforated panel, foliage, tile, timber), debug views. Instances get a per-instance occupancy seed |
| `src/classes/GeneratorItem_CityBlock.ts` | `buildPlanned`: draws the block's building through the InstancePool, swapping detail 1 ↔ 0 at 260/320 m, plus signs and ground                                                                                                                       |
| `src/classes/ArchitectureLab.ts`         | Lab scene: hero on the block of cell (0, 0), context towers, district lights, poses framed on the plan (`detail`, `street`, `skyline`, `roof`, `trio`)                                                                                               |

### Catalogue sizes

| Family      | Floors per class             | Variants |
| ----------- | ---------------------------- | -------- |
| Corporate   | 22 / 32 / 44 / 58 / 80 / 105 | 6 each   |
| Industrial  | 10 / 14 / 20                 | 6 each   |
| Residential | 16 / 24 / 34 / 46            | 6 each   |
| Office      | 16 / 24 / 32 / 42            | 6 each   |
| Midrise     | 7 / 10 / 13 / 17             | 6 each   |

That makes 126 plans in all, built on first sight, at roughly 1–35 ms per plan and detail level.

The office and midrise families (references in [concepts/architecture-03](concepts/architecture-03/README.md)) came after Milestone 2. Corporate towers now end in one of three crowns: the sloping wedge, a lit lantern or stepped setbacks. `FAMILY_MIX` in `cityPlan.ts` sets each district's share of every family. New families go at the end of `FAMILY_NAMES`, because a family's index keys its catalogue plans. The `megatower` landmark ([concepts/architecture-04](concepts/architecture-04/README.md)) is not in `FAMILY_MIX`: `isLandmark` places it, at most one landmark per 3×3 group of blocks. `LANDMARK_MIX` shares those places with the armoured `monolith` and `machine` towers ([concepts/architecture-06](concepts/architecture-06/README.md)). The low districts (residential, mixed) are filled by `walkup` (a ring of 3-7 floor apartment houses round a planted courtyard) and `arcade` (rows of 1-4 floor shops round a vaulted market hall or a parking deck, with rooftop billboards and three times the district's neon); half their formerly empty lots now take a low walkup or arcade. Those big low footprints read as warehouses, so the `cluster` family ([concepts/architecture-05](concepts/architecture-05/README.md)) now leads the residential, mixed and neon districts: the block cut into 20-40 parcels, each its own building of 2-8 floors with the odd slim tower. Its `hybrid` variant (`planCluster(ctx, true)`) gives one larger parcel to an 18-48 floor tower among the small buildings, in place of a tower on a lot-wide podium; hybrids take about a quarter to a third of every district but industrial, and the podium families, warehouses and slabs became rarer.

## Recommendation: scale, lighting, density

**Scale.**

- Keep corporate bays at 2.9–3.3 m and floors at 4 m.
- Keep industrial floors at 4.8–5.6 m with 9–11.5 m dock halls, and residential bays at 2.6–3.1 m.
- At these sizes the windows read as rooms from the street and as texture from the air, which the Blade Runner references need.
- Reach a skyline through rare tall classes (80 and 105 floors, about 400–530 m), not by stretching storeys. Downtown puts about a quarter of its lots in the top class; mixed districts rarely leave the lower three.

**Lighting.**

- Keep the darker night: occupancy around 0.35 lit for offices, warm amber in housing, and nearly dark industrial halls with lit clerestories and soffit downlights.
- The bright accents should stay where they are now: the district lights, the signs and the beacons.
- Window gain defaults to 0.55 (raised from 0.45 for a brighter window glow). Pushing it much higher flattens the facades into beige grids at mid distance; adjust occupancy per district instead if more variety is needed (`uOccupancy`).

**Density.**

- One building per block, a full 112 m lot, gives the massing room for podiums, lean-tos and slab pairs.
- Smaller lots made the families read as boxes in early tests. Keep plazas rare (only below `emptyBelow`), and let street life (signs, traffic, roads, steam) fill the ground.

**Performance.**

- Re-measured 2026-12-18 on an M5 Max at 1080p on Metal, seed 9746 in drive mode, a single 15 s pass each after the first second: the planned city averaged about 3.6 ms a frame (277 fps), legacy about 3.1 ms (327 fps). Planned drew 176–211 calls and 2.0–2.2 M triangles; legacy drew 323–368 calls and 1.2–1.3 M triangles. On this run the planned path used about 58% of legacy's draw calls but 1.7× its triangles, and was ~0.5 ms heavier — much closer than the earlier 7.5 vs 5.5 ms sample. Results vary with machine load; repeat paired runs before attributing small changes.
- If this needs trimming: drop the room ray-cast beyond about 150 m (the fallback already exists), or merge the far detail-0 geometry per neighbourhood.

## Next concrete tasks

1. Steam on the industrial cooling stacks (the stacks are open cylinders ready for it; reuse `src/rendering/steam.ts`).
2. City extras on planned roofs: holograms, spotlights and toppers sit on legacy roofs only. Place them on plan decks (`plan.decks`), following `cityBlock.ts`.
3. Residential roof pose framing; the industrial and residential `roof` views are weak.
4. More catalogue variety in mixed districts, such as low commercial podium blocks, so the street wall varies more.
5. Retire the legacy path when nobody needs the A/B any more: `cityBlock.ts`, the rooftop and architecture kits, the OBJ towers and their visual shots.

## Verification at handoff

- `npm run check`: lint, format, typecheck, 198 tests (including `test/buildingPlan.test.ts`, `test/cityPlan.test.ts` and `test/plannedSigns.test.ts`) and the build pass.
- `npm run visual:compare`:
  - The default-city frames were rebaselined after inspection.
  - Every shot pinned to `architecture=legacy` (landmarks, materials, classic) still matches its old baseline exactly, as do the four lab corporate shots.
  - Shots added since the first handoff include `city-avenue`, `city-industrial`, `lab-trio`, `lab-trio-rain`, `lab-corporate-wedge`, `lab-galleria-roof` and `lab-corporate-far` (the forced detail-0 view).
- Planner determinism: the city plan test generates a block, then unrelated blocks, clears the cache and gets the same block back.
- `npm run perf` was run for both the default and `architecture=legacy`; the figures are under Performance above.

## Known defects

1. The roof pose is too dark to read the plant and the wedge slope.
2. Interior back walls still look slightly flat close up, with one atlas cell repeated per suite.
3. `metal.webp` is almost uniform; the metal reads through the per-panel tilt, not the texture.
4. **Fixed:** window occupancy now varies per building around the plan's zone value (`buildingOccupancy` in `facade.ts`), so repeated catalogue copies are not identical at distance. The far mean also keeps a portion of the suite's lit state while suites are still several pixels wide, so detail-0 grids do not collapse to uniform bands.
5. Planned buildings have no rooftop holograms or spotlights yet, so the skyline has fewer accents than legacy.
