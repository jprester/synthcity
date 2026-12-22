import { hashFloat, type Seed } from '../hash.ts';
import type { BuildingPlan, FacadeRun } from './buildingPlan.ts';
import type { PlannedBuildingObject, PlannedBlockObject } from './cityPlan.ts';
import type { DistrictKind } from './districts.ts';
import { PAVEMENT_HEIGHT } from './streetFurniture.ts';
import atlas from '../assets/adAtlases.json';

// Row-major order of architecture/shops.webp, top to bottom. Light is the
// linear colour cast through the shop glass, also used for the canopy strip.
export const BUSINESSES = [
  { name: 'ramen', signs: ['h_ramen_1', 'h_ramen_2', 'h_noodlebar_1'], light: [1, 0.34, 0.075] },
  { name: 'market', signs: ['h_open24_1'], light: [0.58, 1, 0.87] },
  { name: 'bar', signs: ['h_sakebar_gpt', 'h_liquor_1', 'h_sake_1', 'h_beer_1'], light: [1, 0.085, 0.14] },
  { name: 'repair', signs: ['h_dronerepair_gpt', 'h_cells_1'], light: [0.13, 0.64, 1] },
  { name: 'laundry', signs: ['h_laundry_1'], light: [0.38, 0.85, 1] },
  { name: 'capsule', signs: ['h_capsule_gpt', 'h_hotel_gpt'], light: [1, 0.55, 0.18] },
  { name: 'club', signs: ['h_jazz_1', 'h_karaoke_gpt', 'h_synth_1'], light: [0.43, 0.12, 1] },
  { name: 'garage', signs: ['h_parking_2'], light: [1, 0.47, 0.12] },
];
const mix: Record<DistrictKind, number[]> = {
  neon: [0, 0, 1, 2, 2, 3, 5, 6, 6],
  downtown: [0, 1, 2, 3, 5, 5, 6],
  industrial: [0, 1, 3, 3, 4, 7, 7],
  residential: [0, 1, 1, 2, 3, 4, 4, 5],
  mixed: [0, 1, 2, 3, 4, 5, 6, 7],
};

export interface Shop {
  x: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
  cell: number;
  sign: string;
  gain: number;
  variation: number;
  run: number;
}

// Only runs which the family planners actually designated for shops. The
// arcade also has lobby glass on the rear lane and the hall behind the row.
function retailHeight(plan: BuildingPlan, r: FacadeRun) {
  if (r.y0 !== 0 || r.floors !== 1 || r.pitch < 2.8) return 0;
  const u = r.length / 2,
    x = r.origin[0] + u * r.along[0],
    z = r.origin[2] + u * r.along[1];
  const awning = plan.solids.find(
    (s) => s.tag === 'awning' && x >= s.x0 - 0.01 && x <= s.x1 + 0.01 && z >= s.z0 - 0.01 && z <= s.z1 + 0.01,
  );
  if (plan.family === 'arcade') {
    if (r.kind !== 'lobby' || !awning) return 0;
  } else if (
    r.kind !== 'podium' ||
    !['cluster', 'anchored', 'walkup', 'midrise', 'residential', 'emporium'].includes(plan.family)
  )
    return 0;
  return Math.min(r.floorHeight - r.head, awning ? awning.y0 - 0.02 : Infinity) - PAVEMENT_HEIGHT;
}

export function storefronts(
  seed: Seed,
  district: DistrictKind,
  building: PlannedBuildingObject,
  plan: BuildingPlan,
  objects: readonly PlannedBlockObject[],
): Shop[] {
  const out: Shop[] = [];
  const a = (building.rotation * Math.PI) / 180,
    c = Math.round(Math.cos(a)),
    s = Math.round(Math.sin(a));
  const types = mix[district];
  const previous = new Map<number, number>();
  for (const r of plan.runs) {
    const height = retailHeight(plan, r);
    if (height < 2.55) continue;
    const nx = c * r.normal[0] + s * r.normal[1],
      nz = c * r.normal[1] - s * r.normal[0];

    for (let i = 0; i < r.bays; i += 2) {
      const bays = Math.min(2, r.bays - i);
      const u = r.margin + (i + bays * 0.5) * r.pitch;
      const width = bays * r.pitch - 0.08;
      // Preserve the main lobby in long residential and midrise podiums.
      const e = plan.entrance;
      if (
        (plan.family === 'midrise' || plan.family === 'residential') &&
        e.face === r.face &&
        Math.abs(e.u - u) < (width + e.width) * 0.5
      )
        continue;
      const lx = r.origin[0] + r.along[0] * u,
        lz = r.origin[2] + r.along[1] * u;
      const x = building.x + c * lx + s * lz,
        z = building.z + c * lz - s * lx;
      const random = (key: string) => hashFloat(seed, building.x, building.z, 'retail:' + key, r.id, i);
      let index = Math.floor(random('tenant') * types.length);
      while (types[index] === previous.get(r.face)) index = (index + 1) % types.length;
      let cell = types[index];
      // Respect any existing fascia sign above this exact stretch of glass.
      let existing = false;
      for (const o of objects) {
        if (o.kind !== 'sign' || o.atlas !== 'neon' || o.mount !== 'wall' || o.y > r.floorHeight + 0.1)
          continue;
        const dx = o.x - x,
          dz = o.z - z;
        if (Math.abs(dx * nx + dz * nz) > 1 || Math.abs(dx * nz - dz * nx) > width * 0.5) continue;
        const id = atlas.neon.entries[o.art].id;
        const match = BUSINESSES.findIndex((b) => b.signs.includes(id));
        if (match >= 0) cell = match;
        existing = true;
        break;
      }
      previous.set(r.face, cell);
      const signs = BUSINESSES[cell].signs;
      const closed = !existing && random('shutter') < (district === 'neon' ? 0.09 : 0.21);
      const gain = closed ? 0 : (0.66 + 0.48 * random('power')) * (random('late') < 0.15 ? 0.36 : 1);
      out.push({
        x,
        z,
        yaw: Math.atan2(nx, nz),
        width,
        height,
        cell,
        run: r.id,
        gain,
        variation: random('trim'),
        sign: existing || closed ? '' : signs[Math.floor(random('sign') * signs.length)],
      });
    }
  }
  return out;
}
