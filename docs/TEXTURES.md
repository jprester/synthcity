# Building textures

All 13 tower materials and the shared mega-building material use the same three maps. Colour uses JPEG. Window emission uses lossless WebP so the black pixels outside the glass stay black. The lossless WebP surface stores the tangent-space normal in RGB and specular intensity in alpha. Keep this map linear, with no alpha premultiplication. The schema in `src/assets/manifest.ts` registers all three files together.

## Review views

Run `npm run dev` and open these seed 9746 views. The regression shots are `material-office`, `material-lab`, `material-housing` and `material-foundry`.

| Atlas | Window source   | Wall source       | Review camera                                                                                                                                    |
| ----- | --------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01    | win_smoked.jpg  | wall_cassette.jpg | [Office](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=25,-32&alt=603&yaw=151&pitch=9&fov=51&skip=1&music=0&sfx=0&gui=0)      |
| 09    | win_lab.jpg     | wall_fluted.jpg   | [Industrial](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=-567,762&alt=445&yaw=22&pitch=9&fov=51&skip=1&music=0&sfx=0&gui=0) |
| 03    | win_housing.jpg | wall_concrete.jpg | [Housing](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=-279,120&alt=600&yaw=151&pitch=9&fov=54&skip=1&music=0&sfx=0&gui=0)   |
| Mega  | win_foundry.jpg | Square projection | [Foundry](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=2010,-187&alt=490&yaw=-24&pitch=6&fov=54&skip=1&music=0&sfx=0&gui=0)  |

## Rebuilding

Install NumPy and Pillow with WebP support. Use the checked-in sources in `assets-src/facades/`.

```bash
scripts/assets/facades.sh build      # all 14 materials
scripts/assets/facades.sh showcase   # original pair, 01 and 09 only
```

The optional `generate` command overwrites local model sources. It is unnecessary for normal rebuilds. The GPT Image sources are smoked office glass, laboratory windows, housing, vertical blades, the exchange, the foundry, cassette panels and fluted concrete. Keep source images straight-on and seamless. Inspect a 2×2 tiled preview, including the wrap between the last and first floors.

The build table in `scripts/assets/facades.sh` selects window and wall styles. When replacing an image update its crop height, column count, glass openings, frame width and lighting threshold in `scripts/assets/facade_relief.py`. These measurements are in source pixels except for frame widths in output pixels. Rebuild the generated assets instead of editing them directly.

The builder aligns floor rows, cuts emission to the glass apertures, limits overly bright floors, and suppresses baked light in the base colour. Wrapped height differences generate raised frames and smooth panes. The solid walls use filtered relief. The builder uses the same rounded row boundaries for resampling and glass masks. It decodes the saved maps and rejects any lit pixel outside the flat glass (surface alpha 172).

## Rendering

- The numbered tower atlases are 2048 × 1024. The left half contains windows and the right contains cladding. `AssetManager` scales only V to give approximately 32 floors per UV unit across different source grids. Apply the same repeat to all three maps.
- The six mega models share a square 1024 × 1024 industrial tile. The OBJ islands have different rotations. `installFacadeLighting` projects upright rows in model space at five model units per floor and fades emission on sloped surfaces and roofs.
- The same shader samples the normal and specular response together, retaining Three.js tangent-space handling. Verify the shader chunk when upgrading Three.js. Seeded occupancy patches break up repeating windows. The landmark towers reuse the same material maps and shader. `ArchitectureKit` computes UVs on each shaft before tapering, with whole floors between the base and upper louver. The connecting skybridge retains its recessed corridor. Storefront art has its own UV layout.
- `markRoofFaces` classifies each triangle by its geometric normal before BVH indexing. Roofs, soffits and ledges sample a dedicated opaque cassette tile from atlas 01, with neutral normals and zero window emission. Keep this tile separate to avoid window bleed at distant mip levels.
- The 42 facade textures and the shared 512 × 512 roof tile total approximately 19.25 MB on disk and 433 MiB in GPU memory assuming RGBA8 and full mipmaps. KTX2 is a future option if GPU memory becomes limiting.

## Verification

Run `npm run check` and then `npm run visual:compare`. Inspect the four detail shots plus downtown, street, aerial, Classic, Day and rainy drive frames. Review the diffs before refreshing affected baselines. Repeat builds with identical sources should produce identical textures. The optional contrast 1.57 and bloom threshold 0.17 preview remains available through the dev panel. Defaults stay at 1.06 and 0, with rain opt-in.
