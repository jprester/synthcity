// The SynthCity 2.0 city (src/generation/cityPlan.ts): pure data, no stubs.
import { describe, it, expect } from 'vitest';
import {
  cataloguePlan,
  catalogueKey,
  generatePlannedBlock,
  plannedBuildingAt,
  signWalls,
  HEIGHT_CLASSES,
  PLAN_LOT,
  VARIANTS,
  type CatalogueEntry,
} from '../src/generation/cityPlan.ts';
import { FAMILY_NAMES, type FamilyName } from '../src/generation/buildingFamilies.ts';
import type { BuildingPlan } from '../src/generation/buildingPlan.ts';
import { districtKindAt } from '../src/generation/districts.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, createDistrictNoise } from '../src/generation/world.ts';

const SEED = 9746;
const noise = createDistrictNoise(SEED);
const cache = new Map<string, BuildingPlan>();
const plans = (e: CatalogueEntry) => {
  const key = catalogueKey(e);
  if (!cache.has(key)) cache.set(key, cataloguePlan(SEED, e));
  return cache.get(key)!;
};
const blocks = (r: number) =>
  Array.from({ length: (2 * r + 1) ** 2 }, (_, k) => [
    (Math.floor(k / (2 * r + 1)) - r) * CELL_SIZE,
    ((k % (2 * r + 1)) - r) * CELL_SIZE,
  ]);

describe('planned city', () => {
  it('gives the same block every time, whatever was generated before', () => {
    const a = JSON.stringify(generatePlannedBlock(SEED, noise, 3 * CELL_SIZE, -5 * CELL_SIZE, plans));
    for (const [x, z] of blocks(2)) generatePlannedBlock(SEED, noise, x, z, plans);
    cache.clear();
    const b = JSON.stringify(generatePlannedBlock(SEED, noise, 3 * CELL_SIZE, -5 * CELL_SIZE, plans));
    expect(b).toBe(a);
  });

  it('keeps every catalogue plan on its block, clear of the road', () => {
    for (const family of FAMILY_NAMES as readonly FamilyName[])
      for (let heightClass = 0; heightClass < HEIGHT_CLASSES[family].length; heightClass++)
        for (let variant = 0; variant < VARIANTS; variant++) {
          const plan = plans({ family, heightClass, variant });
          const { bounds } = plan;
          // canopies may reach over the sidewalk around the lot, never the road
          const half = CITY_BLOCK_SIZE / 2 - 2;
          expect(PLAN_LOT / 2).toBeLessThan(half);
          expect(
            Math.max(-bounds.x0, bounds.x1, -bounds.z0, bounds.z1),
            catalogueKey({ family, heightClass, variant }),
          ).toBeLessThanOrEqual(half);
        }
  });

  it('puts buildings on the block, turned to a street, and fits families to districts', () => {
    const families = new Map<string, Record<string, number>>();
    for (const [x, z] of blocks(14)) {
      const found = plannedBuildingAt(SEED, noise, x, z);
      const { building } = found;
      expect(building.x).toBe(x + CITY_BLOCK_SIZE / 2);
      expect(building.z).toBe(z + CITY_BLOCK_SIZE / 2);
      expect([0, 90, 180, 270]).toContain(building.rotation);
      const kind = districtKindAt(noise, x, z);
      const count = families.get(kind) ?? {};
      count[building.family] = (count[building.family] ?? 0) + 1;
      families.set(kind, count);
    }
    expect(families.get('industrial')?.corporate ?? 0).toBeLessThan(
      families.get('industrial')?.industrial ?? 1,
    );
    for (const kind of ['downtown', 'residential']) expect(families.get(kind)?.industrial ?? 0).toBe(0);
  });

  it('builds low-density blocks even where the old planner returned only pavement', () => {
    for (const seed of [4217, 6362, 9746]) {
      const map = createDistrictNoise(seed);
      for (const [x, z] of blocks(16)) {
        const { building } = plannedBuildingAt(seed, map, x, z);
        expect(building.kind).toBe('planned');
      }
    }
  });

  it('breaks up large lots with separate buildings and leaves room between them', () => {
    for (const family of ['office', 'walkup', 'residential', 'arcade', 'midrise'] as const) {
      for (let heightClass = 0; heightClass < HEIGHT_CLASSES[family].length; heightClass++)
        for (let variant = 0; variant < VARIANTS; variant++) {
          const entry = { family, heightClass, variant };
          const { tiers } = plans(entry);
          const area = tiers
            .filter((t) => t.y0 === 0)
            .reduce((a, { rect: r }) => a + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
          expect(area / PLAN_LOT ** 2, catalogueKey(entry)).toBeGreaterThan(0.5);
          // Count independent upper volumes, ignoring signs and cores.
          // On arcades the street shops themselves can have upper floors.
          // Count only buildings over the inner hall in that case.
          const hall =
            family === 'arcade'
              ? tiers.find(
                  (t) => t.y0 === 0 && t.rect.x0 < 0 && t.rect.x1 > 0 && t.rect.z0 < 0 && t.rect.z1 > 0,
                )
              : undefined;
          if (family === 'arcade') expect(hall).toBeDefined();
          const upper = tiers.filter(
            (t) =>
              t.kind === 'section' &&
              (!hall ||
                (t.y0 === hall.y1 &&
                  t.rect.x0 >= hall.rect.x0 &&
                  t.rect.x1 <= hall.rect.x1 &&
                  t.rect.z0 >= hall.rect.z0 &&
                  t.rect.z1 <= hall.rect.z1)),
          );
          expect(new Set(upper.map((t) => t.stack)).size, catalogueKey(entry)).toBeGreaterThanOrEqual(4);
          for (const a of tiers)
            for (const b of tiers.slice(a.id + 1)) {
              if (a.y1 <= b.y0 || b.y1 <= a.y0) continue;
              const r = a.rect,
                s = b.rect;
              if (
                Math.min(r.x1, s.x1) - Math.max(r.x0, s.x0) > 0.001 &&
                Math.min(r.z1, s.z1) - Math.max(r.z0, s.z0) > 0.001
              )
                throw new Error(`${catalogueKey(entry)} overlaps tiers ${a.id} and ${b.id}`);
            }
        }
    }
  });

  it('finds sign walls on every family and places signs on them', () => {
    for (const family of FAMILY_NAMES as readonly FamilyName[]) {
      const plan = plans({ family, heightClass: 1, variant: 0 });
      if (plan.tiers.every((t) => t.radius)) continue; // a round tower has no flat wall
      const walls = signWalls(plan);
      expect(walls.rects.length + (walls.bays?.length ?? 0), family).toBeGreaterThan(0);
    }
    let signs = 0;
    for (const [x, z] of blocks(4))
      signs += generatePlannedBlock(SEED, noise, x, z, plans).filter((o) => o.kind === 'sign').length;
    expect(signs).toBeGreaterThan(20);
  });
});
