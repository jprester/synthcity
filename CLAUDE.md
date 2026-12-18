@AGENTS.md

## Claude Code notes

For the highway flicker and white flashes, see the [debugging instructions and frame comparisons](docs/flicker/README.md).

- AGENTS.md above is the shared guide for all agents; put project rules there, not here.
- In Claude Code on the web, Chromium is preinstalled for `npm run visual:compare` (no `playwright install` needed). The full compare is slow; use `--only <shot>` (e.g. `npm run visual:compare -- --only drive-9746`) and follow "Verifying a change" in AGENTS.md for when to run the full set.
- When a visual frame changes intentionally, open the new frame and the diff image and check them before running `npm run visual:baseline`.
