// The skyline's big gestures, over the tall city's roofs (hybridCity.ts):
// giant holograms, a picture floating in a projector's beam, and pairs of
// searchlights sweeping the sky. Plain data; src/rendering/spectacle.ts draws
// them.

import { hashFloat, hashRandom, type Seed } from '../hash.ts';
import atlasData from '../assets/adAtlases.json';
import type { DistrictKind } from './districts.ts';
import type { SignAtlas } from './signs.ts';

export interface HologramObject {
  kind: 'hologram';
  atlas: SignAtlas;
  art: number; // index into the atlas entries
  x: number; // the projector, on the roof
  y: number;
  z: number;
  width: number; // the figure, keeping the art's aspect
  height: number;
  lift: number; // gap between the projector and the figure's bottom
  hue: number; // the projector's light, as in HSL (0..1)
  phase: number; // offsets its animation (0..1)
}

export interface SearchlightObject {
  kind: 'searchlight';
  x: number;
  y: number;
  z: number;
  length: number;
  hue: number;
  saturation: number; // mostly white light, now and then a colour
  phase: number; // where its sweep starts (0..1)
}
export type SpectacleObject = HologramObject | SearchlightObject;

// chance per block: a hologram where there is room for one, searchlights on
// the block's highest roof
export const SPECTACLE: Record<DistrictKind, { hologram: number; searchlights: number }> = {
  neon: { hologram: 0.7, searchlights: 0.08 },
  downtown: { hologram: 0.45, searchlights: 0.07 },
  mixed: { hologram: 0.25, searchlights: 0.03 },
  residential: { hologram: 0.04, searchlights: 0 },
  industrial: { hologram: 0.04, searchlights: 0 },
};

export const HOLOGRAM_LAYOUT = {
  height: [75, 130] as [number, number],
  minHeight: 40, // smaller than this after fitting the space: none
  lift: [6, 14] as [number, number],
  hues: [0.5, 0.55, 0.8, 0.88], // cyan, sky blue, violet, magenta
};

// Pieces that work without their background: a figure on near-black, which
// the hologram leaves see-through. A full-bleed picture would read as a lit
// rectangle. Chosen by eye; video ads move by themselves.
const CHOSEN = [
  'thenightocean_vertical_digital_billboard_advertisement_artwor_4ea793ce-de1e-4515-a9ef-f9bd014b8019_3', // dragon
  'thenightocean_vertical_digital_billboard_advertisement_artwor_8f6a0b7d', // red dragon
  'thenightocean_vertical_digital_billboard_advertisement_artwor_6e8749bf', // robed figure
  'thenightocean_vertical_digital_billboard_advertisement_artwor_ac320c90-2044-44ef-aad4-4ea6ace49bbc_2', // figure in a long coat
  'thenightocean_vertical_digital_billboard_advertisement_artwor_1f8a274e', // head in a ring
  'thenightocean_tall_vertical_holo~-9b0392ee0586', // lettering, a bottle
  'thenightocean_tall_vertical_holo~-8f0ef78e8dbe',
  'thenightocean_beautiful_cyberpun~-a1dbe6b26c20', // katana
  'thenightocean_cyberpunk_japanese~-6e5cb92cb9e4', // neon lettering
  'thenightocean_cyberpunk_poster_J~-b8a22122baf8_1', // face
  'legacy-pixel-koi',
  'kuro-arcade',
  'kitsune',
  'orbit-ramen',
  'aero-9',
  'nova',
  'koi-ad_video',
  'koi-ad2_video',
];

interface Entry {
  id: string;
  aspect: number;
}
const ART = atlasData as unknown as Record<SignAtlas, { entries: Entry[] }>;

// each chosen piece once, though some are in an atlas twice
export const HOLOGRAM_ART = CHOSEN.flatMap((id) => {
  for (const atlas of ['screens', 'videos', 'posters'] as const) {
    const art = ART[atlas].entries.findIndex((e) => e.id.startsWith(id));
    if (art >= 0) return [{ atlas, art, aspect: ART[atlas].entries[art].aspect }];
  }
  return [];
});

// a hologram at most maxWidth across, projected from the roof at (x, roof, z);
// null where nothing big enough fits
export function hologramAt(
  seed: Seed,
  x: number,
  roof: number,
  z: number,
  maxWidth: number,
): HologramObject | null {
  const random = hashRandom(seed, x, z, 'hologram-look');
  const L = HOLOGRAM_LAYOUT;
  const tall = L.height[0] + random() * (L.height[1] - L.height[0]);
  const fits = HOLOGRAM_ART.map((a) => ({ ...a, height: Math.min(tall, maxWidth / a.aspect) })).filter(
    (a) => a.height >= L.minHeight,
  );
  if (!fits.length) return null;
  const { atlas, art, aspect, height } = fits[Math.floor(random() * fits.length)];
  return {
    kind: 'hologram',
    atlas,
    art,
    x,
    y: roof,
    z,
    width: height * aspect,
    height,
    lift: L.lift[0] + random() * (L.lift[1] - L.lift[0]),
    hue: L.hues[Math.floor(random() * L.hues.length)],
    phase: random(),
  };
}

// one searchlight; a pair shares a colour (hashed from the pair's position)
export function searchlightAt(
  seed: Seed,
  pairX: number,
  pairZ: number,
  i: number,
  at: { x: number; y: number; z: number },
): SearchlightObject {
  const h = (purpose: string, k = 0) => hashFloat(seed, pairX, pairZ, 'searchlight-' + purpose, k);
  const coloured = h('coloured') < 0.35;
  return {
    kind: 'searchlight',
    ...at,
    length: 650 + 450 * h('length'),
    hue: coloured ? (h('hue') < 0.5 ? 0.5 : 0.86) : 0.56,
    saturation: coloured ? 0.8 : 0.25,
    phase: (h('phase') + 0.37 * i) % 1,
  };
}
