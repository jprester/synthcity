# Building textures

Every building material (`building_01`..`13`, `mega_building_01`) uses a 2:1 atlas: the **window facade in the left half, solid wall in the right half**. The models' UVs pick a half per face and both halves repeat, so any model can take any material. Each material has a colour map, an emissive map (lit windows) and, for 01–13, a specular map (glass shiny, walls matte).

Lit windows come from the textures themselves. Because the textures repeat, `installFacadeLighting` (`src/rendering/windowLighting.ts`) dims and brightens them in smooth patches: value noise in model space, about 30 × 11 units, offset per building. It changes over far more than a window, so windows are never cut. (A room grid, as the mega building still uses, cuts windows that don't line up with it.) The per-material window tint is mostly warm white with some cool white (`AssetManager.setBuildingHues`). The landmark towers (`src/rendering/architecture.ts`) draw their windows procedurally, in the same warm mix.

## building_01..13: the AI facade family

The look follows the owner's reference images: realistic, very dark facades with sparse warm windows. Except for the two showcase pairs below, the sources come from the local image model (`img ... --tile`, Z-Image Turbo), kept in `assets-src/facades/`:

- `win_*`: window facades (office curtain wall, Hong Kong residential, ribbon windows, black glass, concrete block, industrial, fins, brutalist, louvred glass)
- `wall_*`: walls (concrete, grimy concrete, steel, corrugated metal, stone)

```bash
scripts/assets/facades.sh build      # sources -> public/assets/textures/building_01..13 (+ _em and either _spec or _surface)
scripts/assets/facades.sh generate   # regenerate the sources (about 70 s each)
```

`build_facade_textures.py` resizes both halves to 1024 px, repeats the window image (`--repeat`, so floors come out at the city's scale), levels the colour map to the city's average brightness, and derives the emissive map from the brightest window pixels. To add a style, add a prompt to `generate` and a row to the `build` table. Avoid wall prompts that invite one-off features (a single big stain, a horizon-like band): they repeat visibly.

## Material showcase · 01 and 09

Run `scripts/assets/facades.sh showcase` to rebuild only these pairs with Pillow and NumPy. The full build also includes them. The local generation command leaves the four GPT Image sources alone.

| Atlas | Window source  | Wall source       | Review camera                                                                                                                                    |
| ----- | -------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01    | win_smoked.jpg | wall_cassette.jpg | [Office](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=25,-32&alt=603&yaw=151&pitch=9&fov=51&skip=1&music=0&sfx=0&gui=0)      |
| 09    | win_lab.jpg    | wall_fluted.jpg   | [Industrial](http://localhost:5173/?look=cinematic&mode=freeroam&seed=9746&at=-567,762&alt=445&yaw=22&pitch=9&fov=51&skip=1&music=0&sfx=0&gui=0) |

Both pairs use 1254 × 1254 originals. The measured bounds in `scripts/assets/facade_relief.py` rectify eight floors per image. Re-measure the openings and mullion counts when replacing a source. The build gives each half the full 1024 × 1024 tile. Three.js repeats all three maps four times vertically, keeping U within the original atlas half. Check both raw tiles and assembled maps in a 2×2 repeat.

The aperture mask separates specular glass from matte panels and confines emission to interiors. The tangent-space normal uses raised mullions and recessed panes on the left and filtered wall relief on the right. Wrapped differences preserve slope across repeats. Keep normals in linear space.

### Compression

`building_01_surface.webp` and `building_09_surface.webp` combine tangent-space normals (RGB) and specular intensity (alpha). Pillow needs WebP support. Use lossless encoding with exact transparent colours, no sRGB conversion, and no alpha premultiplication. The builder reproduces the previous grayscale JPEG mask in memory to keep its edge values. The colour and emissive JPEGs are unchanged.

`AssetManager` binds the packed surface as the normal map. `installFacadeLighting` reads both signals with one texture fetch and uses the existing Three.js tangent-space transform. Check the shader chunk when upgrading Three.js. Other facades keep their separate specular maps and bump path.

| Both showcase materials together     |        Original |          Packed |
| ------------------------------------ | --------------: | --------------: |
| Surface files only                   | 3,524,184 bytes | 2,994,598 bytes |
| Including colour and emission        | 4,441,016 bytes | 3,911,430 bytes |
| Texture count                        |               8 |               6 |
| Estimated RGBA8 storage with mipmaps |        85.3 MiB |          64 MiB |

WebP reduces transfer size. Eliminating the extra texture saves GPU memory. The estimate assumes 2048 × 1024 RGBA8 textures with a full mip chain and excludes driver overhead. A trial encoding both packed surfaces as UASTC KTX2 with mipmaps and supercompression gave 2,097,019 bytes before the runtime transcoder. Revisit that lossy option when extending the family, with checks on multiple GPU formats.

To verify a rebuild, run `scripts/assets/facades.sh showcase`, check the two WebPs for unexpected changes, then run `npm run check` and `npm run visual:compare`. Compression alone should leave the references unchanged.

The `material-office` and `material-lab` regression shots use the above cameras. The procedural landmark shader has its own grouped occupancy and subdued metal response. Its close-up is `cinematic-windows`. For the optional higher-contrast preview, set contrast to 1.57 and bloom threshold to 0.17 in the dev panel. Defaults remain 1.06 and 0. Rain remains opt-in.

## building_11..13

The commercial towers' materials, built the same way (corporate glass, luxury residential and office-grid facades). They replaced Blender-exported variants of the original building_05 with cyan panel strips (`scripts/assets/convert_blender_textures.py`, kept for reference).

## Next texture work

Keep new inputs in `assets-src/facades/`. Register each pair in `scripts/assets/facades.sh` and rebuild. Generated textures are build outputs. Never hand-edit `public/assets/textures/building_*`.

**Requirements for every source image**

- Seamless in both directions (it repeats on every facade). Check a 2×2 tiling before using it.
- Straight-on orthographic view, no perspective, sky, ground, people, text or logos.
- Night: very dark materials. Window images: realistic window grid with lit windows only where a light would be (the emissive map is derived from the brightest ~6% of pixels, so reflections or bright frames would glow too). Lit windows mostly warm amber/warm white, a few cool white; the per-building patch lighting decides which areas are busy, so the image can be fairly densely lit.
- Window images should show about 10 floors per image (the build repeats them 1–3× per texture half, `--repeat`, to reach the city's floor scale: a storey is about 4–4.5 units). Wall images: no one-off features (single big stains, horizon-like bands, signs).
- 1024² or larger.

**Open tasks, roughly in priority order**

1. **Window facades.** Compare 01 and 09 against their neighbours before extending the method. Building 10 still uses the original win_office texture.
2. **Walls.** `wall_stone` has visible tile seams; the steel prompt produced a stain band and was dropped. Add 2–3 more dark walls (ribbed concrete, metal louvres, dark composite panels with service hatches).
3. **Normal maps.** Outside the showcase, the conventional building materials use the colour map as a bump map (`bumpScale` 5), which turns AI noise into speckle up close. Generate proper normal maps (the local `texmaps` tool or Codex), add a `normalMap` per material in `AssetManager` (keep the atlas layout), and drop the bump map.
4. **Mega building and storefronts.** `mega_building_01` and `storefronts_02` are still the original textures and now look dated beside the family. Replace them in the same style (the mega building keeps its room-grid window lighting; see `Game.ts`).
5. **Classic look.** Classic now uses the same textures and is much darker than before (realistic, sparse windows instead of near-fully-lit facades). If Classic should stay glittering, give it denser emissive maps (a second build with a higher `--lit`) or skip the facade patches there.
6. **Day environment.** The textures are night-only (dark, lit windows). Daylight frames look acceptable but flat; a day variant (lighter materials, unlit windows) would help if Day matters.

**Verify every change**

`npm run check`, then `npm run visual:compare`; look at the new frames and diffs (at least `cinematic-downtown`, `cinematic-street`, `aerial-9746`, `classic-avenue`, `day-9746`, `rain-drive`), then `npm run visual:baseline` and commit with a note on what changed visually. For a quick look in the browser see `docs/RUNNING.md` (downtown: `look=cinematic&mode=freeroam&seed=9746&at=-12,456&alt=300&yaw=0&pitch=-12&fov=55`).
