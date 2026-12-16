# SynthCity · Architecture references IV

Midjourney concepts from the owner. As with the earlier plates, they are references for massing and construction, not for brightness or colour grading.

| Plate                               | Where it went                                                                                                                                                                |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Monolith](monolith.png)           | `megatower` family (`src/generation/families/megatower.ts`): the glowing orange slot between the two main shafts (the `furnace` surface role) and the stepped base           |
| ![Megastructure](megastructure.png) | `megatower` too: shafts of different heights, the tall screen spine on the main shaft, the cantilevered lit sky deck, louvered pods on the lower shafts and antenna clusters |
| ![Pod tower](pod-tower.png)         | still open: rounded corners and wrap-around pods need curved geometry the box-based plans don't have yet                                                                     |

Megatowers are landmarks: each 3×3 group of blocks has one candidate block, which becomes a megatower with a 40% chance in downtown districts and 15% in neon ones (`isLandmark` in `cityPlan.ts`).
