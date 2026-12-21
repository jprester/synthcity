# SynthCity - An Infinite Procedural Cyberpunk City

An endless cyberpunk city at night, generated in the browser with [Three.js](https://threejs.org/). It opens on a cruise: the camera drifts through the streets by itself. Press any movement key to fly it yourself, from the pavement to above the towers.

## Setup

Requires [Node.js](https://nodejs.org/) 20.19+.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. `npm run build` produces a static site in `dist/` that can be hosted from any path.

Launch settings can be preset with query params, e.g. `?seed=9746&mode=freeroam`. Ready-made links are in [docs/RUNNING.md](docs/RUNNING.md).

## Development

- The current SynthCity 2.0 work is on the `synthcity-2.0` branch.
- `npm run check` runs lint, format check, tests and a production build.
- `npm run visual:compare` is the full visual regression, run once before merging a rendering change: it renders a fixed set of frames and diffs them against `screenshots/visual/baseline` (use `-- --only <shot>` while iterating). The first time, run `npx playwright install chromium`. CI runs this only when a PR is labelled `visual`.
- See [AGENTS.md](AGENTS.md) for architecture, project rules and the verification workflow (it is also the guide for coding agents).

## Credits

This project is based on [SynthCity](https://jeff-beene.com/synthcity/) by Jeff Beene, the infinite synthwave city it started from, and keeps its [MIT license](LICENSE). The city, its traffic, art and rendering have since been rebuilt. None of the original's models, textures, sounds or music are used any more, though some of its code still is; the original version is in this repository's history.

If you enjoy the idea, you can [buy Jeff a coffee](https://www.paypal.com/donate/?business=DV5PFYEPQ59W4&no_recurring=0&item_name=Want+to+support+my+side-projects+or+buy+me+a+coffee?+Feel+free+to+leave+a+donation+below%21&currency_code=USD).
