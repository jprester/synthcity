# Visual improvements: first pass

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

`/?seed=9746&mode=freeroam&music=0&sfx=0&skip=1&at=0,0&alt=1400&yaw=20&pitch=-48&gui=1`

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

Choose **Cinematic** under **Night** in the terminal, or launch with
`?look=cinematic`. Classic remains the default. Day ignores the night look.
Freeroam starts at 45° vertical FOV in Cinematic and 80° in Classic. Drive
starts at 50° in both. Override with `fov=60`, use the mouse wheel, or
adjust **Simulation → vertical FOV** in the dev panel. The range is 30–90°
in freeroam and 30–70° in drive.

To reproduce the downtown comparison, run `npm run dev` and open
[Classic](http://localhost:5173/?seed=9746&mode=freeroam&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&look=classic&skip=1&music=0&sfx=0&gui=0)
or [Cinematic](http://localhost:5173/?seed=9746&mode=freeroam&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&look=cinematic&skip=1&music=0&sfx=0&gui=0).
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

[Ground traffic](http://localhost:5173/?look=cinematic&mode=freeroam&seed=4217&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&skip=1&music=0&sfx=0&gui=0)
and [stacked highways](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=-12,-406&alt=36&yaw=0&pitch=-21&fov=58&skip=1&music=0&sfx=0&gui=0)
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

## Cinematic architecture

The camera links below use generated locations from the regression shots.
Run `npm run dev` to explore them. Use `gui=1` to pause the simulation or
adjust the field of view.

| View                                                                                                                                              | What to look for                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [Spire](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=292,-245&alt=818&yaw=-15&pitch=2&fov=86&skip=1&music=0&sfx=0&gui=0)      | Sloping upper floors, offset crown and antenna                       |
| [Twin towers](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=-12,550&alt=676&yaw=-28&pitch=4&fov=73&skip=1&music=0&sfx=0&gui=0) | Two lift cores, recessed connecting floors and vertical light strips |
| [Skybridge](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=292,-22&alt=173&yaw=0&pitch=-6&fov=66&skip=1&music=0&sfx=0&gui=0)    | Glazed truss above the street, with a second link higher up          |
| [Refinery](http://localhost:5173/?look=cinematic&mode=freeroam&seed=6362&at=276,249&alt=370&yaw=56&pitch=-29&fov=68&skip=1&music=0&sfx=0&gui=0)   | Exhaust stacks, maintenance galleries and the adjoining plant        |

In Cinematic Night, each 4×4 neighbourhood can reserve one pair of adjacent
blocks. The selected lots replace their regular buildings and decorations
while retaining ground, storefronts, trams and roads. The mixed district
keeps its existing architecture. Other lots can receive service shafts on
measured walls that have room clear of signs.

- `src/generation/architecture.ts` selects the two lots, orientation, tower
  family, height, accent colour and links from district and seed. Both blocks
  calculate the same plan independently. Only the first owns the links.
- `src/generation/structureParts.ts` describes each model in local coordinates.
  Dimensions and materials are shared across instances of each model.
- `src/classes/ArchitectureKit.ts` merges parts once per model. The same
  geometry supplies collision surfaces for drive mode, including the bridge
  trusses. The openings between spans remain clear.
- `src/rendering/architecture.ts` uses the existing building_11 cladding,
  procedural windows, louvres and world-clock obstruction lighting.
  The illuminated rooms and bridge interiors are surface effects.

### Close-range glass and fixtures

Use the [window view](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=278,33&alt=183&yaw=-51&pitch=14&fov=53&skip=1&music=0&sfx=0&gui=0)
and [bridge trim view](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=292,36&alt=149&yaw=0&pitch=3&fov=54&skip=1&music=0&sfx=0&gui=0)
to inspect the materials. Move sideways to see the interior parallax.

The landmark shader intersects viewing rays with a virtual room behind each
pane. Reflections use the existing night panorama, so they approximate the
surrounding skyline and do not show passing vehicles. Fine details fade
to simpler shading as the window grid becomes small on screen.

The merged geometry retains local coordinates for light fixtures. Horizontal
and vertical strips use the same segmented diffuser, central light, secondary
line and metal bracket shader. The bridge has projecting lips and mounting
clips. Beacons use a separate lens profile and the existing world clock.

## Rain

Rain is opt-in and part of Cinematic Night: add `rain=1` (or a fraction such
as `rain=0.4`) to a Cinematic link, or pick **Weather → Rain** in the terminal.
Dry views are unchanged.

| View                                                                                                                                                    | What to look for                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Street](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=4217&at=-12,-62&alt=16&yaw=0&pitch=-14&fov=62&skip=1&music=0&sfx=0&gui=0)      | Streaks lit by tail lights and facades, invisible against shadow |
| [Expressway](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=9746&at=-12,-406&alt=36&yaw=0&pitch=-21&fov=58&skip=1&music=0&sfx=0&gui=0) | Rain lit by the neon sign; the decks shelter the street below    |
| [Downtown](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=9746&at=-12,456&alt=780&yaw=0&pitch=-20&fov=45&skip=1&music=0&sfx=0&gui=0)   | Depth from three layers of drops in front of the skyline         |
| [Underpass](http://localhost:5173/?look=cinematic&rain=1&mode=freeroam&seed=9746&at=-12,-420&alt=5&yaw=180&pitch=3&fov=70&skip=1&music=0&sfx=0&gui=0)   | Tail lights smeared on wet asphalt; puddles mirror the towers    |
| [Drive](http://localhost:5173/?look=cinematic&rain=1&mode=drive&seed=9746&skip=1&music=0&sfx=0&gui=0)                                                   | Streaks lean with the car's speed; none inside the cabin         |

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
