# Visual improvements: first pass

> The window brightness and rooftop parts of this pass applied to the original building models, which are gone (last in commit 8526124).

This pass adds window brightness variation, rooftop equipment and antennas,
and layered night haze. Ad artwork, materials, UVs and switching logic are
left to the separate ad work. The existing r159 bloom, FXAA ordering, exposure,
sky and distance fog settings stay unchanged.

- `src/generation/buildingDetails.ts` hashes window brightness and rooftop kit
  choices independently from the existing building layout. `mixed` keeps its
  original window brightness and receives no new rooftop kits.
- `RooftopKit` finds a safe area on an actual horizontal roof triangle. It
  avoids roofs with existing toppers or spotlights, shares three primitive
  geometries/materials through `InstancePool`, and registers collision proxies.
- The pool keeps each window multiplier with its matrix through growth,
  removal and visibility packing. The material shader applies it only to
  emission, preserving the colour of the walls.
- `HeightFogPass` integrates two height bands against scene depth. Weather
  comes from hashed world neighbourhoods and remains stable across streaming
  and teleports. Haze uses half-resolution integration and depth-aware
  upsampling. Glass keeps its shading but no longer writes windshield depth
  over city depth. Day mode has no layered haze.
- Freeroam now reaches 1,800 units, allowing views above the tallest buildings.
  City ambience still fades out at 800 and stays at zero above that altitude.

The dev panel's **Sky and fog** folder has **layered haze** and **haze density**
controls. **Glow → windows** still controls the overall window intensity.
Changes in the panel remain temporary.

An aerial view for manual review:

`/?seed=9746&mode=freeroam&music=0&sfx=0&at=0,0&alt=1400&yaw=20&pitch=-48&gui=1`

Validation covers deterministic generation, weather after teleports, emission
after instance swaps/culling, rooftop collisions/removal and high-altitude
audio. The visual shot list now includes aerial, skyline and day views, and
capture fails on shader/browser errors (apart from headless pointer-lock
errors). A resized drive shot also checks the advanced windshield. Baseline changes are intentional: subdued windows, new silhouettes
and night haze. Existing layout/data snapshots remain unchanged.

A short isolated 1920×1080 drive benchmark on the Apple M5 measured roughly
193–211 fps before and 169–178 fps after this pass: about 0.8–1 ms additional
frame time. The new work adds three rooftop batches and two haze draws. These
are short local measurements, not a cross-device performance guarantee.

## Cinematic Night

Cinematic is the default; `look=classic` brings back the original night (or
pick it in the tweak panel). Day ignores the night look.
Freeroam starts at 45° vertical FOV in Cinematic and 80° in Classic. Drive
starts at 50° in both. Override with `fov=60`, use the mouse wheel, or
adjust **Simulation → vertical FOV** in the dev panel. The range is 30–90°
in freeroam and 30–70° in drive.

To reproduce the downtown comparison, run `npm run dev` and open
[Classic](http://localhost:5173/?seed=9746&mode=freeroam&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&look=classic&music=0&sfx=0&gui=0)
or [Cinematic](http://localhost:5173/?seed=9746&mode=freeroam&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&music=0&sfx=0&gui=0).
Use `gui=1` for live contrast, saturation, highlights and haze controls.
The launch folder switches looks on reload.

Cinematic uses a fog-coloured sky, cooler ambient and directional light,
and a linear HDR grade before FXAA and bloom. Two extra haze bands at 470
and 820 units use the weather grid's spare channels for cloud density and
district illumination. This approximates scattered city light. Individual
signs do not cast volumetric light.

The window shader masks the existing emissive map in model space. The
occupancy grid approximates floors and rooms and fades to a mean value
at distance. Eligible tall roofs outside mixed districts have more masts.
Beacon pulses follow the world clock. The light core has a minimum angular
size, while the physical mast and beacon use the generated collision shapes.

Run `npm run perf -- --look cinematic` and `npm run perf -- --look classic`
separately for a GPU comparison. Visual regression includes matching avenue
and downtown views as well as a moving cockpit frame.

## Cinematic streets and expressways

[Ground traffic](http://localhost:5173/?mode=freeroam&seed=4217&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&music=0&sfx=0&gui=0)
and [stacked highways](http://localhost:5173/?mode=freeroam&seed=9746&at=-12,-406&alt=36&yaw=0&pitch=-21&fov=58&music=0&sfx=0&gui=0)
show the street system with the dev server running.

- `src/generation/roads.ts` selects a through route in each group of six
  streets per axis. Neighbouring road sections share endpoints, and each
  street has a common vehicle phase. Heights of 11 and 26 units leave the
  20-unit flying traffic lane open.
- `RoadKit` batches the streets, expressways and vehicles in the instance
  pool. The larger city grid owns the road surfaces, fixtures and highway
  collision proxies. The traffic grid owns the nearby car geometry.
- `src/rendering/roads.ts` uses the world clock for moving cars, signals
  and their light on wet asphalt. Signals alternate every six seconds.
  Through traffic travels in timed groups without pathfinding or turns.
  The wet look uses procedural light pools and coloured streaks. It does
  not reflect the full scene. Distant traffic keeps its light pools after
  the vehicle meshes leave the traffic grid.
- As with flying traffic, vehicles are decorative. The elevated decks,
  rails and supports collide with the player in drive mode.

## Rain

Rain is opt-in and part of Cinematic Night: add `rain=1` (or a fraction such
as `rain=0.4`) to a link, or set it in the tweak panel.
Dry views are unchanged.

| View                                                                                                                              | What to look for                                                 |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Street](http://localhost:5173/?rain=1&mode=freeroam&seed=4217&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&music=0&sfx=0&gui=0)      | Streaks lit by tail lights and facades, invisible against shadow |
| [Expressway](http://localhost:5173/?rain=1&mode=freeroam&seed=9746&at=-12,-406&alt=36&yaw=0&pitch=-21&fov=58&music=0&sfx=0&gui=0) | Rain lit by the neon sign; the decks shelter the street below    |
| [Downtown](http://localhost:5173/?rain=1&mode=freeroam&seed=9746&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&music=0&sfx=0&gui=0)   | Depth from three layers of drops in front of the skyline         |
| [Underpass](http://localhost:5173/?rain=1&mode=freeroam&seed=9746&at=-12,-420&alt=5&yaw=180&pitch=3&fov=70&music=0&sfx=0&gui=0)   | Tail lights smeared on wet asphalt; puddles mirror the towers    |
| [Drive](http://localhost:5173/?rain=1&mode=drive&seed=9746&music=0&sfx=0&gui=0)                                                   | Streaks lean with the car's speed; none inside the cabin         |

Each drop is anchored in world space and wrapped into a box around the camera,
so streaming and teleports never change the rain. The streaks are lit by a
blurred copy of the city behind them. They are not lit by off-screen lights.

Rain also wets level surfaces. Streets and decks get puddles that mirror
the city, with ripples from falling drops. Elsewhere, reflections smear
vertically like light on wet asphalt. Reflections are screen space: they
show only what is in frame and fade at its edges.

The rain comes in fronts that drift with the wind, from light rain to
downpour, and the haze thickens with them. Low mist drifts over the
streets, and steam rises from manholes and kerb grates, most of all in
industrial districts. The steam is lit by the lights around it.

In drive mode, drops gather on the windscreen and side windows. They refract
the city, stream away in the airflow at speed, and an intermittent wiper
clears the windscreen, faster in heavier rain.
