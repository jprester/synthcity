// The tall city (architecture=hybrid): SynthCity 2.0 streets and low buildings
// with procedural towers (families/tower.ts) rising out of the middle of many
// blocks, several to a block. The towers are set back behind the planned street
// fronts, so the shops, pavements and furniture stay as they are. Blocks without
// towers keep their planned building, taller in the tall districts. Plain data,
// no three.js.

import { hashFloat, type Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import type { FamilyName } from './buildingFamilies.ts';
import type { BuildingPlan } from './buildingPlan.ts';
import {
  HEIGHT_CLASSES,
  VARIANTS,
  cachedSignWalls,
  catalogueKey,
  generatePlannedBlock,
  plannedBuildingAt,
  type CatalogueEntry,
  type PlannedBlockObject,
} from './cityPlan.ts';
import type { DistrictKind } from './districts.ts';
import { TOWER_REACH } from './families/tower.ts';
import { dropOverlappingSigns, placeSigns, type FacadeRect, type SignObject } from './signs.ts';
import { CITY_BLOCK_SIZE, districtAt, pick } from './world.ts';

// Towers stay this far inside the block: in front of it stand the planned
// buildings' street fronts (about 52 from the centre).
export const TOWER_LIMIT = 44;
const SLOT = 23; // centres of the four tower places on a shared block

export interface TowerObject extends CatalogueEntry {
  kind: 'tower';
  x: number;
  z: number;
  rotation: number; // degrees
  variation: number; // 0..1, as for planned buildings
}
export type HybridBlockObject = PlannedBlockObject | TowerObject;

export const towerReach = (t: TowerObject) => TOWER_REACH[t.family]!;

// How a district's blocks split: one great tower, a group of towers, or (the
// rest) a planned building alone. tall: 0..1, how high its towers go.
const SHARES: Record<DistrictKind, { one: number; group: number; tall: number }> = {
  downtown: { one: 0.5, group: 0.3, tall: 1 },
  neon: { one: 0.22, group: 0.48, tall: 0.85 },
  mixed: { one: 0.12, group: 0.5, tall: 0.75 },
  residential: { one: 0.02, group: 0.32, tall: 0.5 },
  industrial: { one: 0.02, group: 0.14, tall: 0.4 },
};
// what stands round the towers' feet: low buildings with shops
const PODIUMS: Partial<Record<FamilyName, number>> = {
  cluster: 0.35,
  arcade: 0.25,
  midrise: 0.25,
  galleria: 0.15,
};
const LANDMARKS = new Set<FamilyName>(['megatower', 'monolith', 'machine']);

// The towers on the block at corner (x, z); empty for a planned building alone.
export function towersAt(seed: Seed, noise: Perlin, x: number, z: number): TowerObject[] {
  const { building, district } = plannedBuildingAt(seed, noise, x, z);
  // landmarks stand alone, and the quietest blocks stay low: valleys make the
  // rest look taller
  if (LANDMARKS.has(building.family) || districtAt(noise, x, z) < district.emptyBelow) return [];
  const h = (purpose: string, i = 0) => hashFloat(seed, x, z, 'hybrid:' + purpose, i);
  const share = SHARES[district.kind];
  const roll = h('kind');
  // height: 0..1 of the family's classes
  const tower = (family: FamilyName, i: number, dx: number, dz: number, height: number): TowerObject => {
    const classes = HEIGHT_CLASSES[family].length;
    return {
      kind: 'tower',
      family,
      heightClass: Math.min(classes - 1, Math.floor(height * classes)),
      variant: Math.floor(h('variant', i) * VARIANTS),
      x: building.x + dx,
      z: building.z + dz,
      rotation: pick([0, 90, 180, 270], h('rotation', i)),
      variation: h('variation', i),
    };
  };
  if (roll < share.one) return [tower('colossus', 0, 0, 0, h('height') * share.tall)];
  if (roll >= share.one + share.group) return [];
  // two to four places taken, one tower clearly the highest
  const count = 2 + Math.floor(h('count') * 3);
  const first = Math.floor(h('first') * 4);
  const out: TowerObject[] = [];
  for (let i = 0; i < count; i++) {
    // opposite corners first
    const place = (first + [0, 3, 1, 2][i]) % 4;
    const [dx, dz] = [place % 2 ? SLOT : -SLOT, place < 2 ? -SLOT : SLOT];
    const height = i === 0 ? 0.55 + 0.45 * h('height', i) : 0.6 * h('height', i);
    out.push(tower('spire', i, dx, dz, height * share.tall));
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
    const reach = towerReach(t) + margin;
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
    // the tower's walls above the low building
    const walls = cachedSignWalls(plans(t));
    const above = (rects: readonly FacadeRect[]) =>
      rects.flatMap((r) => {
        const y0 = Math.max(r.y0, roof + 3);
        return r.y1 - y0 < 12 ? [] : [{ ...r, y0 }];
      });
    placeSigns(
      signs,
      { model: catalogueKey(t), x: t.x, z: t.z, rotation: t.rotation, scaleY: 1 },
      seed,
      district,
      hashFloat(seed, x, z, 'hybrid:ads', i) >= district.bigAdChance,
      null,
      {
        height: walls.height,
        rects: above(walls.rects),
        banners: above(walls.banners),
        screens: above(walls.screens),
        volumes: walls.volumes,
        neonSlots: [], // the street's signs are the low building's
      },
      t.family === 'colossus' ? 1 : 0.7,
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
