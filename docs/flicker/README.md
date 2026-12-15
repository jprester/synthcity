# SynthCity motion defects · 15 December 2026

Investigate the two intermittent rendering bugs separately. Reproduce each issue, test one variable at a time and report which changes resolve it. The proposed causes below are hypotheses.

[Quick comparison of both defects](Examples.png)

Source `synth-city-2_basic.mov`, 1280×764, 1,739 frames, variable frame rate. Each row in the PNGs shows the preceding frame, event, and following frame. Frame numbers are zero-based in the recording. Use presentation timestamps to locate the events in the recording. Simulation frame numbers will differ. Code leads refer to synthcity-2.0 at ae8fdd0. The video does not identify its build or seed.

## Expressway

Inspect [the highway frames](Highway.png) at 24.720, 26.495 and 27.237 seconds. At 26.495 the pavement light pools disappear along a segment while individual cars, road edges and neighboring traffic remain visible. In the 100×140 region starting at (590,410), pixels with red channel over 110 fall from 2,647 to 566 and recover to 2,578.

First test depth fighting in [`src/classes/RoadKit.ts`](../../src/classes/RoadKit.ts) expressway(). The luminous pavement is a plane at local Y=0, above the dark box top at -0.025. Both have the same material and polygon offset. The drive camera near plane is 0.15. Temporarily remove only the underlying top face. For a permanent fix use a single shared top surface tagged as pavement. Preserve collision geometry and inspect from below. Compare with car meshes hidden to isolate the shader-painted light pools in [`src/rendering/roads.ts`](../../src/rendering/roads.ts). If it persists inspect per-instance attributes and visibility as batches compact.

## White bursts

See [the flash frames](Flash.png). Nine large one-frame events after 10s at 12.428, 12.937, 12.978, 13.078, 17.228, 17.362, 18.878, 19.037 and 23.187 seconds. The last is over a facade. The double flash around 12.94 has a normal frame in between.

Test with bloom disabled and inspect HDR before bloom. Flag invalid and extreme values with a debug color. Compare with facade interiors bypassed. In [`src/rendering/facade.ts`](../../src/rendering/facade.ts) interior() can run outside the opening before masking. Check signed ray distances tX, tY, tZ and z. A negative z can produce exponential gain at lines 273 and 297, and line 492 reuses room light on reveals. Reject invalid room hits before exponential falloff, ensure finite nonnegative depth and guard grazing rays. Verify in raw emission, then restore bloom. If inconclusive isolate other emissive passes and reflections.

## Verification

Verify with a continuous camera sweep across several hundred rendered frames. Isolated stills are unlikely to catch either defect. Preserve time, seed, camera and pixel ratio for A/B captures. Do not mask the symptoms by lowering global bloom. Follow AGENTS.md for checks.
