# Tower campaigns

GPT Image generated `products.png` as a square sheet of three independent portrait ads, ordered OCULA, KORI and VOLT. Keep equal-width columns, dark borders and generous vertical margins for animated cropping. These designs are for tower screens. They are outside the curated hologram list.

A full ad build includes this sheet. To rebuild only the screen atlas without the external original artwork, run from the project root using the original 21-entry atlas as the source. Never feed an already repacked WebP back into the build.

```bash
git show a8f08c2:public/assets/textures/ads_screens.webp > /tmp/synthcity-original-screens.webp
python3 scripts/assets/build_ad_atlases.py --campaigns /tmp/synthcity-original-screens.webp
npx prettier --write src/assets/adAtlases.json
```

The partial build preserves the original screen IDs, UVs and brightness calibration. It incurs one lossy recompression of the original artwork. The three products use the spare space in the final row.
