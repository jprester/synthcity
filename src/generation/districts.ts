// District kinds: a second, lower-frequency noise channel splits the city into
// areas (roughly 1-2 km across) that each shape their blocks differently:
// ads and light colour here, building families and heights in cityPlan.ts and
// cityBlock.ts.
//
// The density map (districtAt, DISTRICT_NOISE_FACTOR) still decides where the
// city is sparse or dense; the kind decides what that density looks like.

import { CELL_SIZE, fixNoise } from './world.ts';
import type { Perlin } from '../lib/perlin.js';

export type DistrictKind = 'mixed' | 'downtown' | 'neon' | 'industrial' | 'residential';

export interface DistrictStyle {
  kind: DistrictKind;
  // block layout by the block's density value (0..1)
  emptyBelow: number; // no buildings
  // ads and signs (src/generation/signs.ts)
  bigAdChance: number; // chance a big block or tower has any
  commercial: number; // share of commercial blocks away from the crossings (cityPlan.ts)
  adBays: number; // share of the places built for ads that are let
  posterChance: number; // a poster per ~22 m of blank wall near the street
  roofBoards: number; // a billboard per roof edge over the street
  film: number; // a see-through film per outer face of a tower
  mediaWall: number; // a face-high screen on a tower, where cityPlan.ts mayHaveMediaWall
  holo: number; // an ad floating in front of an outer face of a tower
  lightShow: number; // a word of light down a tower
  neonSigns: number; // small neon signs, scales their chances
  bladeShare: number; // share of those sticking out of walls that face a street
  // district lights (GeneratorItem_CityLight): hue range, as in HSL (0..1)
  lightHue: [number, number];
}

export const DISTRICT_STYLES: Record<DistrictKind, DistrictStyle> = {
  // a bit of everything
  mixed: {
    kind: 'mixed',
    emptyBelow: 0.1,
    bigAdChance: 0.55,
    commercial: 0.08,
    adBays: 0.8,
    posterChance: 0.22,
    roofBoards: 0.03,
    film: 0.1,
    mediaWall: 1,
    holo: 0.14,
    lightShow: 0.13,
    neonSigns: 5,
    bladeShare: 0.3,
    lightHue: [0.5, 1],
  },
  // dense core: big ads, cold light
  downtown: {
    kind: 'downtown',
    emptyBelow: 0,
    bigAdChance: 0.85,
    commercial: 0.1,
    adBays: 0.92,
    posterChance: 0.2,
    roofBoards: 0.04,
    film: 0.2,
    mediaWall: 1,
    holo: 0.26,
    lightShow: 0.24,
    neonSigns: 3,
    bladeShare: 0.15,
    lightHue: [0.5, 0.66],
  },
  // entertainment strip: ads and signs everywhere
  neon: {
    kind: 'neon',
    emptyBelow: 0.05,
    bigAdChance: 1,
    commercial: 0.18,
    adBays: 0.97,
    posterChance: 0.4,
    roofBoards: 0.07,
    film: 0.26,
    mediaWall: 1,
    holo: 0.35,
    lightShow: 0.26,
    neonSigns: 9,
    bladeShare: 0.5,
    lightHue: [0.8, 0.95],
  },
  // spread out, few ads, sodium-amber light
  industrial: {
    kind: 'industrial',
    emptyBelow: 0.2,
    bigAdChance: 0.25,
    commercial: 0,
    adBays: 0.5,
    posterChance: 0.12,
    roofBoards: 0.015,
    film: 0,
    mediaWall: 0,
    holo: 0.04,
    lightShow: 0,
    neonSigns: 1.5,
    bladeShare: 0.1,
    lightHue: [0.04, 0.1],
  },
  // small, quiet buildings, a few ads, violet light
  residential: {
    kind: 'residential',
    emptyBelow: 0.1,
    bigAdChance: 0.3,
    commercial: 0.02,
    adBays: 0.7,
    posterChance: 0.08,
    roofBoards: 0.01,
    film: 0,
    mediaWall: 0.2,
    holo: 0.08,
    lightShow: 0.05,
    neonSigns: 3,
    bladeShare: 0.25,
    lightHue: [0.7, 0.85],
  },
};

// frequency of the district-kind map (the density map uses 0.0017)
export const KIND_NOISE_FACTOR = 0.0006;
// sample the same noise far away from the density map, so the two don't correlate
const KIND_OFFSET = 10000;
// kinds are decided per neighbourhood of 4x4 blocks, so district borders run
// along roads instead of following the noise's fine detail
export const NEIGHBOURHOOD_SIZE = CELL_SIZE * 4;

// Kind by noise value. The bounds are quantiles of the noise over many seeds,
// for roughly: industrial 15%, residential 18%, mixed 32%, neon 17%,
// downtown 18%.
const KIND_BOUNDS: [number, DistrictKind][] = [
  [0.31, 'industrial'],
  [0.445, 'residential'],
  [0.65, 'mixed'],
  [0.775, 'neon'],
  [Infinity, 'downtown'],
];

export function districtKindAt(noise: Perlin, x: number, z: number): DistrictKind {
  // centre of the neighbourhood containing (x, z)
  const cx = (Math.floor(x / NEIGHBOURHOOD_SIZE) + 0.5) * NEIGHBOURHOOD_SIZE;
  const cz = (Math.floor(z / NEIGHBOURHOOD_SIZE) + 0.5) * NEIGHBOURHOOD_SIZE;
  const n = fixNoise(noise.noise(cx * KIND_NOISE_FACTOR + KIND_OFFSET, cz * KIND_NOISE_FACTOR + KIND_OFFSET));
  return KIND_BOUNDS.find(([bound]) => n < bound)![1];
}

export function districtStyleAt(noise: Perlin, x: number, z: number): DistrictStyle {
  return DISTRICT_STYLES[districtKindAt(noise, x, z)];
}
