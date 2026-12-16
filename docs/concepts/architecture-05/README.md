# SynthCity · Architecture references V

The owner's references for the low districts. Before (`before-perimeter-blocks.png`), residential, commercial and mixed blocks were mostly large, low, flat structures (walk-up rings, arcade halls, mid-rise podiums), which read as warehouses. The references ask for clusters of many separate buildings of different sizes and heights.

| Plate                               | Where it went                                                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ![Dense aerial](dense-aerial.png)   | `cluster` family (`src/generation/families/cluster.ts`): the block cut at uneven places into 20-40 parcels, each its own building of 2-8 floors with the odd slim tower, alleys or party walls between |
| ![Dense skyline](dense-skyline.png) | the low fabric under the towers: cluster blocks lead the residential, mixed and neon districts; `hybrid` blocks put a tower among the small buildings, in place of a tower on a lot-wide podium        |
