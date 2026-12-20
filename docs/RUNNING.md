# Running SynthCity: quick reference

## Start it

```bash
npm install          # once
npm run dev          # http://localhost:5173 (with the tweak panel)
```

To try the production build instead: `npm run build && npm run preview` (http://localhost:4173, no panel unless you add `gui=1`).

Startup loads assets for the selected scene. Freeroam skips the cockpit, and Drive loads only the selected windshield. The lab skips city advertising and can skip traffic with `traffic=0`. Changing these options requires a relaunch. Graphics presets can still change in flight.

The city launches as soon as it has loaded; there is no boot screen. Click the canvas to grab the mouse and start the audio. Press Esc to release the mouse (and pause).

The city is SynthCity 2.0: planned buildings from the generated families, chosen by district, with procedural towers rising out of many blocks ([canyon](http://localhost:5173/?mode=freeroam&seed=9746&at=-12,200&alt=95&yaw=0&pitch=12&fov=70&music=0&sfx=0), [low flight](http://localhost:5173/?mode=freeroam&seed=4217&at=-12,-1420&alt=75&yaw=35&pitch=-12&fov=60&music=0&sfx=0)). It opens in the Cinematic look; `look=classic` brings back the original night treatment. Cinematic has looks to choose from (`src/rendering/looks.ts`, or live in the dev panel's Cinematic Night folder): [night](http://localhost:5173/?seed=4217&mode=freeroam&at=-2164,-1341&alt=330&yaw=139&pitch=-5&fov=60&music=0&sfx=0) (the default), [midnight](http://localhost:5173/?look=midnight&seed=4217&mode=freeroam&at=-2164,-1341&alt=330&yaw=139&pitch=-5&fov=60&music=0&sfx=0), [noir](http://localhost:5173/?look=noir&seed=4217&mode=freeroam&at=-2164,-1341&alt=330&yaw=139&pitch=-5&fov=60&music=0&sfx=0), [neon](http://localhost:5173/?look=neon&seed=4217&mode=freeroam&at=-2164,-1341&alt=330&yaw=139&pitch=-5&fov=60&music=0&sfx=0), [amber](http://localhost:5173/?look=amber&seed=4217&mode=freeroam&at=-2164,-1341&alt=330&yaw=139&pitch=-5&fov=60&music=0&sfx=0) and [smog](http://localhost:5173/?look=smog&seed=4217&mode=freeroam&at=-2164,-1341&alt=330&yaw=139&pitch=-5&fov=60&music=0&sfx=0).

## Tower advertising

To inspect the product campaigns at launch, open [OCULA](http://localhost:5173/?mode=freeroam&seed=9746&at=-772,-1693&alt=426&yaw=31&pitch=0&fov=72&gui=0&music=0&sfx=0), [KORI](http://localhost:5173/?mode=freeroam&seed=9746&at=-12,133&alt=402&yaw=32&pitch=0&fov=72&gui=0&music=0&sfx=0) or [VOLT](http://localhost:5173/?mode=freeroam&seed=9746&at=-476,1204&alt=412&yaw=122&pitch=0&fov=72&gui=0&music=0&sfx=0). Some screens cycle their artwork over time. See [campaign sources](../assets-src/campaigns/README.md) for rebuild instructions.

## Street inspection

Open [the sidewalk](http://localhost:5173/?seed=4217&street=1&gui=0) or [the same view in rain](http://localhost:5173/?seed=4217&street=1&rain=1&gui=0). Alternatively select **street** in the dev panel's Launch mode list and reload.

For storefronts, try [the noodle bar](http://localhost:5173/?seed=4217&street=1&at=-3024,-1701&yaw=180&pitch=5&fov=62&gui=0) or [the shop row in rain](http://localhost:5173/?seed=4217&street=1&at=-2930,-1699&yaw=-119&pitch=3&fov=68&rain=1&gui=0). Move sideways to see the parallax behind the glass. These are exterior displays on selected ground-floor bays of planned buildings. Shops stream with street furniture and are absent from the lab.

`street=1` starts a slower freeroam camera at 1.85 m above the city datum, about 1.63 m above the sidewalk. Click to look around. Use WASD to move, Shift to hurry, R/F to rise and descend, and the wheel to zoom. This is a free camera without pedestrian collisions. Supply `at=x,z`, `alt`, `yaw`, `pitch` and `fov` for a custom view. Explicit drive mode and lab poses take precedence.

SynthCity 2.0 generates its sidewalks and road markings without ground images. Cinematic adds seeded streetlamp colours and stronger puddling beside the curb in rain. Day and Classic use a static road surface.

## Graphics

Press **G** to open or close graphics settings during autopilot. During manual flight, **Esc** opens the pause overlay in production. Click the scene to take control again. The dev panel also has a Performance folder. The browser remembers changes to the quality preset and dynamic resolution on this device when local storage is available.

| Preset      | FPS cap | Rendering limit | Bloom width relative to High | Near building detail distance |
| ----------- | ------: | --------------- | ---------------------------: | ----------------------------: |
| Performance |      30 | 0.92 MP, DPR 1  |                          50% |                         143 m |
| Balanced    |      60 | 1.44 MP, DPR 1  |                          75% |                         208 m |
| High        |      60 | DPR 1.25        |                         100% |                         260 m |
| Cinematic   |      60 | DPR 1.5         |                         100% |                         364 m |

**Auto** is the initial preference. It starts at High with a 2560 × 1440 pixel budget (any aspect ratio), warms up for two seconds, then measures three seconds of rendered frames. Below 65% of target it selects Performance, below 90% it selects Balanced, otherwise it stays at High. After launch, three consecutive two-second windows below 80% of target lower the preset by one tier. When dynamic resolution is enabled, this fallback only starts once resolution has reached its floor. Auto never raises a preset mid-flight. Selecting Auto again after a manual choice repeats the measurement. Explicit High has no extra pixel budget. Cinematic is manual only.

**Dynamic resolution** is off by default. It scales width and height in 10% steps between 70% and 100% of the preset resolution. It steps down after two seconds below 85% of target and recovers after three healthy two-second windows. If a recovery fails within six seconds, the next increase waits 30 seconds. Target is the frame cap up to 60 FPS, or 60 for uncapped rendering. Weather, traffic, collision and city generation are unchanged.

Use `?quality=performance`, `balanced`, `high`, `cinematic` or `auto` to override the saved preset. A preset link starts with dynamic resolution off unless it includes `&dynamic=1`. Explicit `fps`, `dpr` and `scale` values take precedence. Manual `dpr` or `scale` bypasses the preset pixel budget. Without an explicit preset, manually tuned URLs, held launches and the architecture lab default to fixed High for reproducibility.

Buildings have three levels of detail. Near ones (the distance in the table) carry every prop. Beyond 1.2 km at High, scaled like the near distance, they drop trim thinner than about a pixel; windows, lights and masts stay.

### Building mesh memory

Use `?stats=1` to see retained building vertex and index data, the current soft limit, and cumulative mesh builds and evictions. Performance targets 256 MiB, Balanced 384 MiB, High 512 MiB and Cinematic 768 MiB. The counter excludes textures, collision proxies, plans, per-instance data and driver allocations.

After streaming, at most two idle meshes are released per frame. The cache favors keeping distant meshes and drops the least recently requested entries within each detail level first. A mesh used by any loaded block stays resident, even offscreen, so active geometry or a recent quality change can put the cache over budget. Normal streaming and detail changes share one new mesh build per frame. Initial fill and teleports still populate the whole disc immediately.

## Ready-made links (dev server)

Every link mutes the audio. Drop `&music=0&sfx=0` to hear the radio.

### Drive mode

- [Rainy drive](http://localhost:5173/?rain=1&mode=drive&seed=9746&music=0&sfx=0) (all the newest work: rain, wet streets, mist, steam, windscreen drops and wiper)
- [Dry Cinematic drive](http://localhost:5173/?mode=drive&seed=9746&music=0&sfx=0)
- [Classic drive](http://localhost:5173/?look=classic&mode=drive&seed=9746&music=0&sfx=0) (the original night treatment)

### Freeroam viewpoints (rain)

- [Rainy street](http://localhost:5173/?rain=1&mode=freeroam&seed=4217&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&music=0&sfx=0)
- [Underpass: wet reflections](http://localhost:5173/?rain=1&mode=freeroam&seed=9746&at=-12,-420&alt=5&yaw=180&pitch=3&fov=70&music=0&sfx=0)
- [Steam vent](http://localhost:5173/?rain=1&mode=freeroam&seed=4217&at=-12,-176&alt=15&yaw=180&pitch=-4&fov=62&music=0&sfx=0)
- [Downtown skyline in rain](http://localhost:5173/?rain=1&mode=freeroam&seed=9746&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&music=0&sfx=0)
- [Expressway](http://localhost:5173/?rain=1&mode=freeroam&seed=9746&at=-12,-406&alt=36&yaw=0&pitch=-21&fov=58&music=0&sfx=0)

### Freeroam viewpoints (dry)

- [Downtown skyline](http://localhost:5173/?mode=freeroam&seed=9746&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&music=0&sfx=0) (add `&look=classic` to compare with the original night treatment)
- [Office windows](http://localhost:5173/?mode=freeroam&seed=9746&at=-12,200&alt=95&yaw=-50&pitch=4&fov=53&music=0&sfx=0)
- [Day environment](http://localhost:5173/?env=day&mode=freeroam&seed=9746&music=0&sfx=0)

### Architecture lab (SynthCity 2.0)

One procedurally generated tower on a test lot, framed at four poses ([brief](ARCHITECTURE_LAB.md)). The tweak panel's **Architecture lab** folder switches poses, rebuilds the tower (floors, bay pitch, recess, silhouette), tunes the glass and occupancy, shows debug views and copies a URL of the current view.

Two rare colossus designs share the city’s facade materials. Try [Bastion](http://localhost:5173/?scene=architecture-lab&prototype=bastion&shape=broad&labView=skyline&mode=freeroam&seed=9746&context=0&traffic=0&music=0&sfx=0&gui=1) for the concrete shell or [Exchange](http://localhost:5173/?scene=architecture-lab&prototype=exchange&shape=broad&labView=skyline&mode=freeroam&seed=9746&context=0&traffic=0&music=0&sfx=0&gui=1) for the stepped glass wings. Both support 32–120 floors. Select either in the lab family menu and relaunch to switch. In the city they occasionally replace a 92- or 112-floor colossus. They never occupy adjacent blocks.

See [Bastion in the city](http://localhost:5173/?seed=9746&mode=freeroam&at=-1249,-398&alt=343&yaw=32&pitch=-11&fov=78&gui=0&music=0&sfx=0) or [Exchange in the city](http://localhost:5173/?seed=9746&mode=freeroam&at=1223,376&alt=330&yaw=-33&pitch=-11&fov=78&gui=0&music=0&sfx=0).

- [Drum skyscraper](http://localhost:5173/?seed=9746&mode=freeroam&music=0&sfx=0&videos=0&gui=1&scene=architecture-lab&family=drum&labView=skyline&look=cinematic&context=0&floors=65&at=220,560&alt=202&yaw=197.5&pitch=-6&fov=47) · [Galleria commercial terraces](http://localhost:5173/?seed=9746&mode=freeroam&music=0&sfx=0&videos=0&gui=1&scene=architecture-lab&family=galleria&labView=skyline&look=cinematic&context=0&floors=12&at=155,225&alt=90&yaw=209.5&pitch=-13&fov=47) · [Both buildings in the city](http://localhost:5173/?seed=9746&mode=freeroam&at=140,536&alt=149&yaw=180&pitch=-9&fov=57&gui=0&videos=0&music=0&sfx=0&look=cinematic)
- [Street](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=street) · [Detail](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=detail) · [Skyline](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=skyline) · [Roof](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=roof)
- [Detail in rain](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=detail&rain=1) · [Street by day](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&env=day&gui=1&music=0&sfx=0&videos=0&labView=street)
- Another seed: [4217](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=4217&gui=1&music=0&sfx=0&videos=0&labView=skyline) · [6362](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=6362&gui=1&music=0&sfx=0&videos=0&labView=skyline)
- Debug: [raw emission at the roof](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=roof&debug=emission) · [surface roles](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=street&debug=role) · [room ids](http://localhost:5173/?scene=architecture-lab&family=corporate&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=detail&debug=room)
- Three families side by side: [night](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=trio) · [rain](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=trio&rain=1) · [day](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&labView=trio&env=day)
- Industrial: [street](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&family=industrial&labView=street) · [skyline](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&family=industrial&labView=skyline) · [detail](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&family=industrial&labView=detail) — Residential: [street](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&family=residential&labView=street) · [skyline](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&family=residential&labView=skyline) · [detail](http://localhost:5173/?scene=architecture-lab&seed=9746&gui=1&music=0&sfx=0&videos=0&family=residential&labView=detail)

Lab parameters: `scene=architecture-lab`, `family=corporate|industrial|residential`, `labView=detail|street|skyline|roof|trio`, plan overrides `floors`, `bay`, `recess`, `shape=narrow|broad`, `context=0` (no surrounding towers), `traffic=0`, `debug=role|aperture|emission|room|occupancy`, `detail=0|1|2` (force window detail), shading `occupancy`, `interior` (room depth, m), `gain` (window light). Explicit `at`, `alt`, `yaw`, `pitch` and `fov` override the pose; the console prints each pose's effective link.

## Query parameters

| Parameter    | Values                                                                                  | What it does                                                                                             |
| ------------ | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `look`       | `cinematic`, `classic`, or a look: `night`, `midnight`, `noir`, `neon`, `amber`, `smog` | Night treatment. Cinematic (default, the `night` look), one of its other looks, or the original Classic. |
| `rain`       | `0`–`1` (e.g. `1`, `0.4`)                                                               | Rain and all weather effects. Cinematic only.                                                            |
| `mode`       | `drive`, `freeroam`                                                                     | Fly the car, or roam freely.                                                                             |
| `seed`       | any number                                                                              | World seed: same seed, same city.                                                                        |
| `env`        | `night`, `day`                                                                          | Environment.                                                                                             |
| `hold`       | `1`                                                                                     | Wait for `window.__synthcityLaunch()` after loading (capture scripts).                                   |
| `music`      | `0`, `1`                                                                                | Radio.                                                                                                   |
| `sfx`        | `0`, `1`                                                                                | Sound effects.                                                                                           |
| `at`         | `x,z`                                                                                   | Start position (world units).                                                                            |
| `alt`        | number                                                                                  | Start height (freeroam).                                                                                 |
| `yaw`        | degrees                                                                                 | Start heading (freeroam). `yaw=0` looks along +z, `yaw=180` along −z.                                    |
| `pitch`      | degrees                                                                                 | Start pitch (freeroam); negative looks down.                                                             |
| `fov`        | degrees                                                                                 | Field of view.                                                                                           |
| `gui`        | `0`, `1`                                                                                | Tweak panel (on by default under `npm run dev`).                                                         |
| `stats`      | `1`                                                                                     | Overlay: fps, draw calls, camera position and district.                                                  |
| `dpr`        | number (default 1.25)                                                                   | Highest device pixel ratio rendered.                                                                     |
| `fps`        | number (default 60)                                                                     | Frame-rate cap; `0` for none.                                                                            |
| `scale`      | number                                                                                  | Render scaling.                                                                                          |
| `windshield` | `simple`, `advanced`                                                                    | Car glass material.                                                                                      |
| `videos`     | `0`                                                                                     | Hold video ads on their first frame (for repeatable screenshots).                                        |

To find a spot of your own, turn on `stats=1`, fly there, and copy the position the overlay shows into `at=`.

## Tweak panel tips

- **Weather** folder: rain amount, the live local rain front, wet surfaces and reflections on/off (useful for before/after).
- **Sky and fog → ground mist**.
- Set **time scale** to 0 to freeze the world (rain, steam, wiper) and inspect a detail.
- **Launch** relaunches with another seed, mode, look or rain amount.
- Panel changes are temporary except for quality and dynamic resolution. **copy values** puts them on the clipboard.

## Checks

```bash
npm run check                           # lint, format, types, tests, build
npm run visual:compare                  # reference frames vs baseline (~2.5 min)
npm run perf -- --look cinematic --rain 1 --seconds 10   # real GPU frame times
```

For renderer diagnostics, run these separately from the normal FPS benchmark.

```bash
npm run perf -- --query gpuProfile=1 --rain 1 --seconds 15
npm run perf -- --uploads 1 --seconds 10
```

The first rotates GPU timer queries over enabled composer passes and the whole composer after 90 warm-up frames. It prints median milliseconds every 300 frames. Some drivers (including ANGLE Metal) can charge work outside a pass to its query. Disregard timings marked unreliable when the pass medians disagree with the whole composer by over 30%. The second counts WebGL bufferSubData calls per animation frame after the first second, including non-building uploads. Keep the default uncapped frame rate for this measurement.

### Isolating rendering costs

```bash
npm run perf -- --isolate 1 --rain 1
npm run perf -- --isolate 1 --rain 1 --width 1280 --height 720
```

This separate benchmark build freezes world time and video ads at the starting view. It reports the median and four samples in milliseconds per composer render. Each sample drains the GPU once after a batch of twelve renders. The full row includes every enabled pass. Other rows bypass one effect at a time. The rain row groups streaks and windscreen drops, and rooms forces the mid-distance facade shader. Differences include downstream interactions and cannot be summed. Use ordinary drive runs for actual FPS, including simulation, streaming and presentation.

### Sharing with lower-powered devices

Start with [Performance](http://localhost:5173/?quality=performance&mode=drive&seed=9746&music=0&sfx=0) for integrated graphics or [Auto with dynamic resolution](http://localhost:5173/?quality=auto&dynamic=1&mode=drive&seed=9746&music=0&sfx=0) for mixed hardware. Replace the localhost origin with the deployed site when sharing. Leave rain off for more headroom.
