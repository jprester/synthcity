# Architecture lab · handoff

Branch `synthcity-2.0`. Brief: [ARCHITECTURE_LAB.md](ARCHITECTURE_LAB.md). Concept references: [concepts/architecture-01](concepts/architecture-01/README.md). Links: [RUNNING.md › Architecture lab](RUNNING.md#architecture-lab-synthcity-20).

## Status

Milestone 1 (Architecture Lab and the corporate tower) works at all four poses. The ordinary city is unchanged (`npm run visual:compare`: every existing frame identical). Milestone 2 (industrial and residential families) has not started: both families currently reuse the corporate massing with their own ranges, as placeholders.

## How it fits together

| File                                   | Role                                                                                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/generation/buildingFamilies.ts`   | Family ranges, surface roles, window kinds, palettes, occupancy profiles                                                                                                                                                  |
| `src/generation/buildingPlan.ts`       | Pure plan from (seed, lot, family, overrides): shared floor levels, tiers in stacks, facade runs with whole bays, walls, solids, wedge crowns, decks, beacons, sign areas, colliders, occupancy zones                     |
| `src/classes/BuildingKit.ts`           | Plan → one merged indexed geometry per building and detail level (0: silhouette and structural fins; 1: adds per-bay fins, slab edges, railings, plant). Attributes carry the role, facade metres, bay grid, zone, window |
| `src/rendering/facade.ts`              | One `MeshStandardMaterial` for every building: ray-cast window recess, suite rooms (atlas back wall, ceiling luminaires, two furniture layers, blinds), box-filtered distance fallback, opaque roles, debug views         |
| `src/classes/ArchitectureLab.ts`       | Lab scene (`?scene=architecture-lab`): hero on the block of cell (0, 0), city ground and roads, seeded context towers, stand-in district lights, poses framed on the plan's bounds, legacy A/B reference                  |
| `scripts/assets/build_architecture.py` | Builds `public/assets/architecture/` from `assets-src/architecture/raw/` ([MANIFEST](../assets-src/architecture/MANIFEST.md))                                                                                             |

Game skips the city block and district light generators in the lab (traffic stays unless `traffic=0`). The lab module and its 350 KB of textures load only on the lab route, in parallel with the city assets, so the launch button waits for both.

## Next concrete tasks

See the end of the session report for the latest findings; in order:

1. Milestone 2: give `industrial` and `residential` their own massing functions in `buildingPlan.ts` following `docs/concepts/architecture-01/` (leaning buttresses and cantilevers with a pipe/stair service zone; balcony runs around a dark stair core with planted terraces). Add window kinds' interiors (cells 5–7 exist) and a three-building comparison scene (`family=all`).
2. Real-GPU measurement: `npm run perf -- --mode freeroam --look cinematic --query "scene=architecture-lab&labView=street"` against the city at a matched pose.
3. Milestone 3: stream an opt-in population (`architecture=next`), instancing a finite catalogue of shells.

## Verification at handoff

- `npm run check`: lint, format, typecheck, 188 tests (including `test/buildingPlan.test.ts`) and the build pass.
- `npm run visual:compare`: all 39 city frames 0.000% different. The four `lab-corporate-*` baselines were recorded after inspection.
- Seeds 9746, 4217 and 6362 give distinct, coherent towers (heights 239–305 m, bay 2.86–3.25 m); the plan tests prove repeatability after unrelated generation.
- Debug `emission` at the roof pose: window light only on glass; the roof, frames, fins and mast are unlit, and only beacons and the red core line emit. (Debug colours are scaled by 0.09, except the room-id view, so the bloom doesn't saturate them.)
- A 3 m sideways sweep at the detail pose shows the room parallax, blinds and frame occlusion staying stable, with no swimming.
- Rain (`rain=1`) and day (`env=day`) render correctly in the lab.

## Known defects

1. The roof pose is too dark to read the plant and the wedge slope: give roofs a little emissive service lighting, or move the pose closer to the blade B deck.
2. Interior back walls still look slightly flat close up (one atlas cell repeated per suite); the brightness is tamed, but foreground furniture silhouettes with alpha would add depth (see the MANIFEST requests).
3. `metal.webp` is almost uniform (1 KiB); the metal reads through the per-panel tilt, not the texture.
4. The lab's context towers are simple boxes with the new shader: fine as context, not a target.
5. Only measured with SwiftShader; real-GPU frame cost is not measured yet (`npm run perf -- --query ...`).
6. Capture gotcha: viewports smaller than about 960×540 hide the terminal's Launch button, so headless captures stall.
