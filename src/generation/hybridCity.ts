// The hybrid city (architecture=hybrid, an experiment): SynthCity 2.0 streets
// and low buildings with the original and v1.5 tower models rising out of the
// middle of many blocks, several to a block. The towers are set back behind the
// planned street fronts, so the shops, pavements and furniture stay as they
// are and the tower models' plain ground floors stay out of sight. Blocks
// without towers keep their planned building, taller in the tall districts.
// Plain data, no three.js.

import { hashFloat, type Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import type { FamilyName } from './buildingFamilies.ts';
import type { BuildingPlan } from './buildingPlan.ts';
import {
  HEIGHT_CLASSES,
  generatePlannedBlock,
  plannedBuildingAt,
  type CatalogueEntry,
  type PlannedBlockObject,
} from './cityPlan.ts';
import type { DistrictKind } from './districts.ts';
import { FACADES, dropOverlappingSigns, placeSigns, type FacadeRect, type SignObject } from './signs.ts';
import { CITY_BLOCK_SIZE, districtAt, pick } from './world.ts';

// Each tower model's reach from its origin (the larger of x and z), in world
// units. test/hybridCity.test.ts checks them against the OBJs.
export const TOWER_REACH: Record<string, number> = {
  s_03_01: 29.8,
  s_03_02: 30.2,
  s_03_03: 30.7,
  s_04_01: 59.2,
  s_04_02: 60.9,
  s_04_03: 58.3,
  s_05_01: 60.5,
  s_05_02: 62.3,
  s_05_03: 60.7,
  commercial_06: 31.1,
  commercial_07: 26.1,
  commercial_08: 24.1,
  commercial_09: 22.1,
  highrise_01: 57.5,
  highrise_02: 59.5,
  highrise_03: 58.0,
  skyscraper_01: 53.0,
  skyscraper_02: 57.5,
  skyscraper_03: 45.0,
};
const SLIM = ['s_03_01', 's_03_02', 's_03_03', 'commercial_06', 'commercial_07', 'commercial_08', 'commercial_09']; // prettier-ignore
const HIGH = ['highrise_01', 'highrise_02', 'highrise_03', 's_04_01', 's_04_02', 's_04_03'];
const TALLEST = ['skyscraper_01', 'skyscraper_02', 'skyscraper_03', 's_05_01', 's_05_02', 's_05_03'];
// the models with red beacons of their own
const BEACONS = /^(commercial_0[789]|highrise|skyscraper)/;
const SLIM_MATERIALS = [
  'building_05',
  'building_11',
  'building_12',
  'building_13',
  'building_01',
  'building_03',
];
const BIG_MATERIALS = ['building_01', 'building_02', 'building_03', 'building_04', 'building_05'];

// Towers stay this far inside the block: in front of it stand the planned
// buildings' street fronts (about 52 from the centre).
export const TOWER_LIMIT = 44;
const SLOT = 23; // centres of the four tower places on a shared block
const SLOT_REACH = 20; // and how far a tower there reaches

export interface TowerObject {
  kind: 'tower';
  model: string;
  material: string;
  x: number;
  z: number;
  rotation: number; // degrees
  scale: number; // in x and z
  scaleY: number;
  height: number; // world units, for layout (the model's facade height)
  beacons: string | null; // a model of beacon lights, drawn with the same transform
}
export type HybridBlockObject = PlannedBlockObject | TowerObject;

// How a district's blocks split: one great tower, a group of towers, or (the
// rest) a planned building alone.
const SHARES: Record<DistrictKind, { one: number; group: number; tallest: number; stretch: number }> = {
  downtown: { one: 0.5, group: 0.3, tallest: 0.6, stretch: 1.1 },
  neon: { one: 0.22, group: 0.48, tallest: 0.4, stretch: 1 },
  mixed: { one: 0.12, group: 0.5, tallest: 0.3, stretch: 0.95 },
  residential: { one: 0.02, group: 0.32, tallest: 0, stretch: 0.8 },
  industrial: { one: 0.02, group: 0.14, tallest: 0, stretch: 0.75 },
};
// what stands round the towers' feet: low buildings with shops
const PODIUMS: Partial<Record<FamilyName, number>> = {
  cluster: 0.35,
  arcade: 0.25,
  midrise: 0.25,
  galleria: 0.15,
};
const LANDMARKS = new Set<FamilyName>(['megatower', 'monolith', 'machine']);

const modelHeight = (model: string) => FACADES[model].height;

// The towers on the block at corner (x, z); empty for a planned building alone.
export function towersAt(seed: Seed, noise: Perlin, x: number, z: number): TowerObject[] {
  const { building, district } = plannedBuildingAt(seed, noise, x, z);
  // landmarks stand alone, and the quietest blocks stay low: valleys make the
  // rest look taller
  if (LANDMARKS.has(building.family) || districtAt(noise, x, z) < district.emptyBelow) return [];
  const h = (purpose: string, i = 0) => hashFloat(seed, x, z, 'hybrid:' + purpose, i);
  const share = SHARES[district.kind];
  const roll = h('kind');
  const tower = (
    models: string[],
    materials: string[],
    i: number,
    dx: number,
    dz: number,
    reach: number,
    scaleY: number,
  ): TowerObject => {
    const model = pick(models, h('model', i));
    return {
      kind: 'tower',
      model,
      material: pick(materials, h('material', i)),
      x: building.x + dx,
      z: building.z + dz,
      rotation: pick([0, 90, 180, 270], h('rotation', i)),
      scale: Math.min(1, reach / TOWER_REACH[model]),
      scaleY,
      height: modelHeight(model) * scaleY,
      beacons: BEACONS.test(model) ? model + '_lights' : null,
    };
  };
  if (roll < share.one) {
    const models = h('tallest') < share.tallest ? TALLEST : HIGH;
    return [tower(models, BIG_MATERIALS, 0, 0, 0, TOWER_LIMIT, (0.85 + 0.35 * h('height')) * share.stretch)];
  }
  if (roll >= share.one + share.group) return [];
  // two to four places taken, one tower clearly the highest
  const count = 2 + Math.floor(h('count') * 3);
  const first = Math.floor(h('first') * 4);
  const out: TowerObject[] = [];
  for (let i = 0; i < count; i++) {
    // opposite corners first
    const place = (first + [0, 3, 1, 2][i]) % 4;
    const [dx, dz] = [place % 2 ? SLOT : -SLOT, place < 2 ? -SLOT : SLOT];
    const lift = i === 0 ? 1.3 + 0.45 * h('height', i) : 0.65 + 0.5 * h('height', i);
    out.push(tower(SLIM, SLIM_MATERIALS, i, dx, dz, SLOT_REACH, lift * share.stretch));
  }
  return out;
}

// The planned building of a hybrid block: low round towers, else its own,
// two height classes up downtown and in the neon districts.
export function hybridBuildingAt(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
  towers: readonly TowerObject[],
): ReturnType<typeof plannedBuildingAt> {
  const { building, district } = plannedBuildingAt(seed, noise, x, z);
  const entry: CatalogueEntry = { ...building };
  if (towers.length) {
    let r = hashFloat(seed, x, z, 'hybrid:podium');
    for (const [family, share] of Object.entries(PODIUMS) as [FamilyName, number][]) {
      entry.family = family;
      if (r < share) break;
      r -= share;
    }
    entry.heightClass = hashFloat(seed, x, z, 'hybrid:podium-height') < 0.5 ? 0 : 1;
  } else if (district.kind === 'downtown' || district.kind === 'neon') {
    entry.heightClass = Math.min(HEIGHT_CLASSES[entry.family].length - 1, entry.heightClass + 2);
  }
  return { building: { ...building, ...entry }, district };
}

// is a point inside a tower's footprint, or within margin of it?
export const insideTower = (towers: readonly TowerObject[], x: number, z: number, margin = 0) =>
  towers.some((t) => {
    const reach = TOWER_REACH[t.model] * t.scale + margin;
    return Math.abs(x - t.x) < reach && Math.abs(z - t.z) < reach;
  });

// The block at corner (x, z): the planned block's objects, and the towers with
// their signs.
export function generateHybridBlock(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
  plans: (e: CatalogueEntry) => BuildingPlan,
): HybridBlockObject[] {
  const towers = towersAt(seed, noise, x, z);
  const found = hybridBuildingAt(seed, noise, x, z, towers);
  const objects: HybridBlockObject[] = generatePlannedBlock(seed, noise, x, z, plans, found);
  if (!towers.length) return objects;

  // signs of the low building that the towers swallow
  const kept = objects.filter((o) => o.kind !== 'sign' || !insideTower(towers, o.x, o.z, 1));
  const { building, district } = found;
  const roof = Math.max(...plans(building).tiers.map((t) => t.y1));
  const signs: SignObject[] = [];
  for (const [i, t] of towers.entries()) {
    // the model's walls, narrowed like the tower and above the low building
    const above = (rects: readonly FacadeRect[]) =>
      rects.flatMap((r) => {
        const y0 = Math.max(r.y0, (roof + 3) / t.scaleY);
        if (r.y1 - y0 < 12) return [];
        return [{ ...r, d: r.d * t.scale, s0: r.s0 * t.scale, s1: r.s1 * t.scale, y0 }];
      });
    const walls = FACADES[t.model];
    placeSigns(
      signs,
      t,
      seed,
      district,
      hashFloat(seed, x, z, 'hybrid:ads', i) >= district.bigAdChance,
      null,
      {
        height: walls.height,
        rects: above(walls.rects),
        banners: above(walls.banners),
        screens: above(walls.screens),
      },
    );
  }
  // none inside a neighbouring tower, or over the street
  const lot = CITY_BLOCK_SIZE / 2;
  const clear = signs.filter(
    (s) =>
      !towers.some((t) => Math.hypot(s.x - t.x, s.z - t.z) > SLOT && insideTower([t], s.x, s.z)) &&
      Math.max(Math.abs(s.x - building.x), Math.abs(s.z - building.z)) < lot,
  );
  return dropOverlappingSigns([...kept, ...towers, ...clear]);
}
