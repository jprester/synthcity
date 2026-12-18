# SynthCity · Architecture references VI

Concepts from the owner for larger, more futuristic towers. As with the earlier plates, they are references for massing and construction, not for brightness or colour grading.

| Plate                                      | Where it went                                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ![Monolith](monolith.webp)                 | `monolith` family (`src/generation/families/monolith.ts`): four plated legs round a dark core, flaring into sloped buttresses at the foot              |
| ![Buttressed tower](buttressed-tower.webp) | `monolith` too: the waist with plates stepping out above it, and the red light climbing the deep front slot                                            |
| ![Machine tower](machine-tower.webp)       | `machine` family (`src/generation/families/machine.ts`): black plates of different depths, red light channels between them, pods clinging to the sides |

Both stand on the same street base with shops (`plating.ts`) and use two surface roles of their own: `plate` (large armour panels) and `channel` (stacked red tubes). They carry no signs above the base.

They are landmarks and share the megatower's places: each 3×3 group of blocks has one candidate, which becomes a landmark with a 50% chance downtown, 22% in neon districts and 12% in industrial ones (`LANDMARK_CHANCE` and `LANDMARK_MIX` in `cityPlan.ts`).
