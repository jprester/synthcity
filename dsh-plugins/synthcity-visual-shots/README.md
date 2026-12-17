# SynthCity visual shot review

A small DeepSeek Harness bundle that adds a **Visual shots** page to the right sidebar for reviewing SynthCity's visual-regression captures.

- **Changed shots** — compares `screenshots/visual/baseline` with `screenshots/visual/current` using the project's own `scripts/visual/compare.mjs`, including its `pixelmatch` threshold. Shots with no current capture are listed beside changed shots; **Show unchanged shots** includes the rest.
- **Compare** — switch between wipe, baseline, current and diff; drag the wipe slider, toggle blinking, and zoom the image. A wipe view overlays the baseline on the left and the current capture on the right.
- **Accept baseline** — replaces one baseline image with its current capture after an inline confirmation. It removes that shot's diff image and rescans. No global baselines are changed.
- **Refresh** — recomputes diffs and percentages. It does not capture new frames; run `npm run visual:compare` in a terminal first.

The page reads only `screenshots/visual` and the existing visual comparator. It is intended for a SynthCity workspace with `scripts/visual/compare.mjs`.
