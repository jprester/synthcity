import { hashFloat, type Seed } from '../hash.ts';
import { NEIGHBOURHOOD_SIZE, type DistrictKind } from './districts.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE } from './world.ts';
import { FACADES, type SignObject } from './signs.ts';
import type { BuildingObject } from './cityBlock.ts';

export type Structure = 'needle' | 'gateway' | 'terraces' | 'refinery' | 'plant' | 'span' | 'service';
export interface StructurePlacement {
  kind: 'structure';
  model: Structure;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleY: number;
  variation: number;
}

// Neighbours independently recover the same two lots, axis and floor scale.
// Both endpoints stay inside one district. Only the first lot owns the span.
export function landmarkAt(seed: Seed, x: number, z: number, district: DistrictKind): StructurePlacement[] {
  if (district === 'mixed') return [];
  const u = Math.floor(x / NEIGHBOURHOOD_SIZE) * NEIGHBOURHOOD_SIZE;
  const v = Math.floor(z / NEIGHBOURHOOD_SIZE) * NEIGHBOURHOOD_SIZE;
  const h = (salt: string) => hashFloat(seed, u, v, salt);
  const chance = { downtown: 0.95, neon: 0.68, industrial: 0.88, residential: 0.27 }[district];
  if (h('landmark-presence') >= chance) return [];
  const east = h('landmark-axis') < 0.5;
  const size = NEIGHBOURHOOD_SIZE / CELL_SIZE;
  const ax = u + CELL_SIZE * Math.floor(h('landmark-column') * (size - Number(east)));
  const az = v + CELL_SIZE * Math.floor(h('landmark-row') * (size - Number(!east)));
  const first = x === ax && z === az;
  if (!first && (x !== ax + (east ? CELL_SIZE : 0) || z !== az + (east ? 0 : CELL_SIZE))) return [];

  const industrial = district === 'industrial';
  const low = industrial || district === 'residential';
  const main: Structure = industrial
    ? 'refinery'
    : district === 'residential'
      ? 'terraces'
      : h('landmark-profile') < (district === 'neon' ? 0.32 : 0.56)
        ? 'needle'
        : 'gateway';
  const yaw = (east ? Math.PI / 2 : 0) + (first ? 0 : Math.PI);
  const scaleY = 0.93 + 0.16 * h('landmark-height');
  const base = {
    kind: 'structure' as const,
    x: x + CITY_BLOCK_SIZE / 2,
    z: z + CITY_BLOCK_SIZE / 2,
    yaw,
    variation: h('landmark-livery'),
  };
  const placements: StructurePlacement[] = [
    { ...base, model: first ? main : industrial ? 'plant' : 'terraces', scaleY, y: 0 },
  ];
  if (first) {
    placements.push({ ...base, model: 'span', scaleY: 1, y: 153 * scaleY });
    if (!low && h('landmark-upper-link') < 0.55)
      placements.push({ ...base, model: 'span', scaleY: 1, y: 322 * scaleY });
  }
  return placements;
}

// Exterior service shafts occupy one measured, unadvertised section of wall.
export function serviceShaft(seed: Seed, b: BuildingObject, signs: SignObject[]): StructurePlacement | null {
  if (hashFloat(seed, b.x, b.z, 'shaft-presence') > 0.38) return null;
  const angle = (b.rotation * Math.PI) / 180;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (const r of FACADES[b.model]?.rects ?? []) {
    const height = (r.y1 - r.y0) * b.scaleY;
    if (height < 98 || r.s1 - r.s0 < 13) continue;
    const nx = c * r.n[0] + s * r.n[1],
      nz = c * r.n[1] - s * r.n[0];
    const t = (r.s0 + r.s1) / 2;
    const x = b.x + nx * r.d - nz * t,
      z = b.z + nz * r.d + nx * t;
    // Check the outer edge of the projecting brackets against the block.
    const cx = Math.floor(b.x / CELL_SIZE) * CELL_SIZE + CITY_BLOCK_SIZE / 2;
    const cz = Math.floor(b.z / CELL_SIZE) * CELL_SIZE + CITY_BLOCK_SIZE / 2;
    if (
      Math.abs(x + nx * 3.2 - cx) + Math.abs(nz) * 4.5 > CITY_BLOCK_SIZE / 2 ||
      Math.abs(z + nz * 3.2 - cz) + Math.abs(nx) * 4.5 > CITY_BLOCK_SIZE / 2
    )
      continue;
    const y = r.y0 * b.scaleY + 9;
    const length = Math.min(154, height - 18);
    if (
      signs.some(
        (a) =>
          a.y + a.height / 2 > y &&
          a.y - a.height / 2 < y + length &&
          Math.hypot(a.x - x, a.z - z) < a.width / 2 + 8,
      )
    )
      continue;
    return {
      kind: 'structure',
      model: 'service',
      x,
      y,
      z,
      yaw: Math.atan2(nx, nz),
      scaleY: length / 100,
      variation: hashFloat(seed, b.x, b.z, 'shaft-light'),
    };
  }
  return null;
}
