# SynthCity - An Infinite Procedural Cyberpunk City

SynthCity is an interactive WebGL experience built with [Three.js](https://threejs.org/). Sit back and relax while autopilot takes you for a ride, take the wheel and drive, or explore the endless world in freeroam mode - all while enjoying a curated synthwave playlist.

![Screenshot](https://jeff-beene.com/synthcity/screenshots/readme.jpg)

## Setup

Requires [Node.js](https://nodejs.org/) 20.19+.

```bash
npm install
npm run dev
```

Then open http://localhost:5173. `npm run build` produces a static site in `dist/` that can be hosted from any path.

Launch settings can be preset with query params, e.g. `?seed=9746&mode=freeroam`.

## Development

- The current SynthCity 2.0 work is on the `synthcity-2.0` branch.
- `npm run check` runs lint, format check, tests and a production build.
- `npm run visual:compare` is the full visual regression, run once before merging a rendering change: it renders a fixed set of frames and diffs them against `screenshots/visual/baseline` (use `-- --only <shot>` while iterating). The first time, run `npx playwright install chromium`. CI runs this only when a PR is labelled `visual`.
- See [AGENTS.md](AGENTS.md) for architecture, project rules and the verification workflow (it is also the guide for coding agents).

## Credits

- Bladerunner Sedan 3d Model - Quaz30 [sketchfab.com/quaz30](sketchfab.com/quaz30)
- Sound FX - Various contributors on [freesound.org](https://freesound.org)
- Music from [#Uppbeat](https://uppbeat.io/) (free for Creators!)
  - prigida [uppbeat.io/browse/artist/prigida](https://uppbeat.io/browse/artist/prigida)
  - pecanpie> [uppbeat.io/browse/artist/pecan-pie](https://uppbeat.io/browse/artist/pecan-pie)
  - mountaineer [uppbeat.io/browse/artist/mountaineer](https://uppbeat.io/browse/artist/mountaineer)
  - d0d [uppbeat.io/browse/artist/d0d](https://uppbeat.io/browse/artist/d0d)
  - fass [uppbeat.io/browse/artist/fass](https://uppbeat.io/browse/artist/fass)
  - tatami [uppbeat.io/browse/artist/tatami](https://uppbeat.io/browse/artist/tatami)
  - kaleidoscope [uppbeat.io/browse/artist/kaleidoscope](https://uppbeat.io/browse/artist/kaleidoscope)
  - noisecake> [uppbeat.io/browse/artist/noise-cake](https://uppbeat.io/browse/artist/noise-cake)
  - moodmaze> [uppbeat.io/browse/artist/mood-maze](https://uppbeat.io/browse/artist/mood-maze)
  - bosnow [uppbeat.io/browse/artist/bosnow](https://uppbeat.io/browse/artist/bosnow)
  - tecnosine [uppbeat.io/browse/artist/tecnosine](https://uppbeat.io/browse/artist/tecnosine)

## Want to support projects like this?

:coffee: [Buy me a coffee](https://www.paypal.com/donate/?business=DV5PFYEPQ59W4&no_recurring=0&item_name=Want+to+support+my+side-projects+or+buy+me+a+coffee?+Feel+free+to+leave+a+donation+below%21&currency_code=USD)
