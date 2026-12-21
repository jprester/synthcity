import { hashFloat } from '../hash.ts';
import type { Seed } from '../hash.ts';
import type { DistrictKind } from './districts.ts';
import { CELL_SIZE } from './world.ts';

export const HAZE_CELL_SIZE = CELL_SIZE * 4;

// Two bands of weather per neighbourhood. Hash the world cell, never the
// camera-relative texture slot, so streaming and teleports cannot change it.
export function hazeWeather(seed: Seed, x: number, z: number, district: DistrictKind): [number, number] {
  if (district === 'mixed') return [0, 0];
  const low = hashFloat(seed, x, z, 'haze-low-density');
  const high = hashFloat(seed, x, z, 'haze-high-density');
  const amount = district === 'industrial' ? 1 : district === 'residential' ? 0.55 : 0.8;
  return [amount * (0.25 + low * 0.75), amount * Math.max(0, high - 0.35)];
}

// Light scattered by the lower city and the density of high cloud banks.
// Encoded in the two spare channels of the weather grid.
export function skylineWeather(seed: Seed, x: number, z: number, district: DistrictKind): [number, number] {
  const lights = district === 'neon' ? 1 : district === 'downtown' ? 0.85 : 0.55;
  return [
    lights * (0.35 + 0.65 * hashFloat(seed, x, z, 'haze-illumination')),
    0.18 + 0.82 * hashFloat(seed, x, z, 'haze-skyline'),
  ];
}

// The colour of the light a city block throws into the low haze over it:
// amber sodium lamps over industry and housing, magenta and cyan over the neon
// quarters, pale teal downtown. Only some blocks glow, so the haze pools
// instead of tinting the whole city. The amber stays faint: under the dark sky it
// would otherwise drown whole districts in orange. Linear RGB, 0 to 1.
const GLOWS: Record<DistrictKind, { chance: number; strength: number; colors: [number, number, number][] }> =
  {
    industrial: { chance: 0.42, strength: 0.45, colors: [[1, 0.46, 0.16]] },
    residential: { chance: 0.28, strength: 0.3, colors: [[1, 0.54, 0.24]] },
    mixed: {
      chance: 0.3,
      strength: 0.6,
      colors: [
        [0.45, 0.23, 0.09],
        [0.2, 0.62, 0.7],
      ],
    },
    neon: {
      chance: 0.5,
      strength: 0.8,
      colors: [
        [0.85, 0.16, 0.62],
        [0.1, 0.55, 0.85],
      ],
    },
    downtown: { chance: 0.4, strength: 0.6, colors: [[0.24, 0.66, 0.78]] },
  };

export function blockGlow(
  seed: Seed,
  x: number,
  z: number,
  district: DistrictKind,
): [number, number, number] {
  const { chance, strength, colors } = GLOWS[district];
  const h = (salt: string) => hashFloat(seed, x, z, 'block-glow', salt);
  if (h('lit') >= chance) return [0, 0, 0];
  const color = colors[Math.floor(h('color') * colors.length)];
  const k = strength * (0.45 + 0.55 * h('strength'));
  return [color[0] * k, color[1] * k, color[2] * k];
}
