# Architecture lab sources

Local renders for the procedural architecture system (SynthCity 2.0). Rebuild the shipped textures in `public/assets/architecture/` with:

```bash
python3 scripts/assets/build_architecture.py
```

Tool: `img` (Z-Image Turbo, 4-bit mflux build, local). Interiors are 1344×768 (`--wide`); tiles are 1024×1024 seamless (`--tile`, image quilting by `make-tileable`). Every interior prompt ends with: _no exterior glass, no window frame, no view of the street, no people, no lettering, no text, no logos_.

## Interiors → `interiors.webp` (8 cells of 1024×512, 16 px gutters)

The atlas covers a room's rear wall, floor to ceiling. The shader scales a cell to the room height (about 3.3 m), so a cell covers about 6.6 m of wall, and repeats it along the suite.

| Cell | Source                      | Seed | Prompt (start)                                                                                    | Crop (fractions), copies |
| ---- | --------------------------- | ---- | ------------------------------------------------------------------------------------------------- | ------------------------ |
| 0    | `raw/office_warm.png`       | 101  | rear wall of an open-plan corporate office at night, grey storage cabinets, desks, warm pools     | 0.055–0.945 × 0.07–0.93  |
| 1    | `raw/office_cool.png`       | 202  | rear wall of a modern office at night, cool fluorescent panels, glass meeting room, filing        | 0.02–0.98 × full         |
| 2    | `raw/corridor.png`          | 303  | empty office corridor wall at night with two closed doors, dim emergency lighting                 | 0.2–0.8 × full, 2 copies |
| 3    | `raw/executive.png`         | 404  | executive office rear wall at night, dark wood panelling, bookshelves, amber desk lamp            | 0.06–0.94 × 0–0.96       |
| 4    | `raw/server.png`            | 505  | rear wall of a server room at night, black racks, tiny status lights                              | full                     |
| 5    | `raw/apartment_warm.png`    | 606  | rear wall of a small cluttered apartment living room at night, shelves, sofa, warm lamp, curtains | full                     |
| 6    | `raw/apartment_kitchen.png` | 707  | rear wall of a tiny apartment kitchen at night, cabinets, fridge, range-hood light                | 0–0.8 × full             |
| 7    | `raw/workshop.png`          | 808  | rear wall of an industrial workshop at night, pegboard of tools, shelving, sodium lamp            | full                     |

Intended use: offices use cells 0–4 by suite, the lobby cell 3, apartments 5–6 and workshops 7 and 4 (`suiteAt` in `src/rendering/facade.ts`).

## Tiles (512 px, seamless, albedo only)

| Output          | Source               | Seed | Prompt                                                                                           | Physical size |
| --------------- | -------------------- | ---- | ------------------------------------------------------------------------------------------------ | ------------- |
| `metal.webp`    | `raw/metal_b.png`    | 21   | fine brushed dark graphite metal surface, very subtle horizontal brushing, soft mottled tone     | 3 m           |
| `concrete.webp` | `raw/concrete_b.png` | 22   | smooth dark grey cast concrete surface, fine pores and tiny aggregate, very subtle soft mottling | 4 m           |
| `roof.webp`     | `raw/roof_b.png`     | 23   | dark grey fine gravel roof ballast, small even pebbles, evenly lit from above                    | 6 m           |

Rejected takes (not committed): `metal_dark` seed 11 (read as siding planks), `concrete` seed 12 (visible seam), `roof_membrane` seed 13 (repeating stain), alternates `concrete_c` seed 32 and `roof_c` seed 33.

## Replacement requests

- Separate foreground silhouettes (desks, chairs, plants) with alpha for a parallax layer; the shader draws furniture procedurally for now.
- Tangent-space normal maps for the metal and concrete tiles (`texmaps` can derive them); the shader uses per-panel normal tilt instead.
- Residential and industrial interiors for Milestone 2: more apartment variations (bedroom, curtains drawn), a control room and a loading bay.

## Lit windows → `windows.webp`

What a lit window shows from mid distance on: panes cut from photograph-like images, so light falls unevenly (ceiling lamps, blinds, columns). The facade shader picks the rooms, their brightness and tint. `windows_a.jpg` and `windows_b.jpg` are the project owner's Midjourney office facades (six floors of 22 panes each); the apartment windows come from `../facades/win_housing.jpg`. Rebuild with `python3 scripts/assets/build_windows.py` and copy the printed means to `WINDOW_MEANS` in `src/rendering/facade.ts`.

## Walls → `walls.webp`

Six seamless wall materials from `../facades/wall_*.jpg` (concrete, grime, stone, fluted, cassette, steel), each scaled to the same mean brightness. The facade shader picks one per building and lays it over the palette's wall colour as detail and relief. Rebuild with `python3 scripts/assets/build_walls.py`.

## Street interiors → `shops.webp`

GPT Image generated `shops.png` as a single two-column, four-row sheet of straight-on, illuminated commercial interiors seen from outside. The row pairs from top to bottom are ramen and market, bar and repair, laundry and capsule hotel, club and garage. Keep the order aligned with `BUSINESSES` in `src/generation/storefronts.ts`. The storefront shader crops within each room. Exterior trim, glass, lanterns and signs are separate from the artwork.

Rebuild independently from the lab textures with

```bash
cwebp -quiet -q 92 -m 6 assets-src/architecture/shops.png -o public/assets/architecture/shops.webp
```
