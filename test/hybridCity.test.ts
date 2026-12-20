import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { launchAssets } from '../src/assets/manifest.ts';
import { cataloguePlan, catalogueKey, generatePlannedBlock, plannedBuildingAt, type CatalogueEntry } from '../src/generation/cityPlan.ts'; // prettier-ignore
import { generateBlock } from '../src/generation/cityBlock.ts';
import { DISTRICT_STYLES } from '../src/generation/districts.ts';
import { TOWER_LIMIT, TOWER_REACH, generateHybridBlock, hybridBuildingAt, insideTower, towersAt } from '../src/generation/hybridCity.ts'; // prettier-ignore
import { CELL_SIZE, CITY_BLOCK_SIZE, createDistrictNoise } from '../src/generation/world.ts';
import { FACADES } from '../src/generation/signs.ts';

const SEED = 9746;
const noise = createDistrictNoise(SEED);
const cache = new Map<string, ReturnType<typeof cataloguePlan>>();
const plans = (e: CatalogueEntry) => {
  const key = catalogueKey(e);
  if (!cache.has(key)) cache.set(key, cataloguePlan(SEED, e));
  return cache.get(key)!;
};
const blocks = (n: number) =>
  Array.from({ length: n * n }, (_, i) => [
    ((i % n) - n / 2) * CELL_SIZE,
    (Math.floor(i / n) - n / 2) * CELL_SIZE,
  ]);

describe('hybrid city', () => {
  it('knows how far each tower model reaches', () => {
    for (const [model, reach] of Object.entries(TOWER_REACH)) {
      let max = 0;
      for (const line of readFileSync(`public/assets/models/${model}.obj`, 'utf8').split('\n')) {
        if (!line.startsWith('v ')) continue;
        const [, x, , z] = line.trim().split(/\s+/).map(Number);
        max = Math.max(max, Math.abs(x), Math.abs(z));
      }
      expect(reach, model).toBeGreaterThanOrEqual(max - 1e-6);
      expect(reach - max, model).toBeLessThan(0.3);
      expect(FACADES[model], model).toBeDefined();
    }
  });

  it('is the same in any order and never asks Math.random', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('world randomness');
    });
    try {
      const at = ([x, z]: number[]) => generateHybridBlock(SEED, noise, x, z, plans);
      const sample = blocks(8);
      const forwards = sample.map(at);
      expect([...sample].reverse().map(at).reverse()).toEqual(forwards);
    } finally {
      random.mockRestore();
    }
  });

  it('sets the towers back behind the street and apart from each other', () => {
    for (const [x, z] of blocks(40)) {
      const towers = towersAt(SEED, noise, x, z);
      for (const [i, a] of towers.entries()) {
        const reach = TOWER_REACH[a.model] * a.scale;
        const off = Math.max(
          Math.abs(a.x - x - CITY_BLOCK_SIZE / 2),
          Math.abs(a.z - z - CITY_BLOCK_SIZE / 2),
        );
        expect(off + reach).toBeLessThanOrEqual(TOWER_LIMIT + 1e-6);
        for (const b of towers.slice(i + 1)) {
          const apart = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
          expect(apart - reach - TOWER_REACH[b.model] * b.scale).toBeGreaterThan(3);
        }
      }
    }
  });

  it('restores the height of the older city, keeping some low blocks', () => {
    const tops: Record<string, number[]> = {};
    for (const [x, z] of blocks(50)) {
      const towers = towersAt(SEED, noise, x, z);
      const { building, district } = hybridBuildingAt(SEED, noise, x, z, towers);
      const top = Math.max(...plans(building).tiers.map((t) => t.y1), ...towers.map((t) => t.height));
      for (const k of [district.kind, 'all']) (tops[k] ??= []).push(top);
    }
    const at = (k: string, f: number) => tops[k].sort((a, b) => a - b)[Math.floor(f * tops[k].length)];
    if (process.env.SHOW)
      console.log(Object.keys(tops).map((k) => [k, ...[0.1, 0.5, 0.9, 0.999].map((f) => Math.round(at(k, f)))].join(' ')).join('\n')); // prettier-ignore
    expect(at('downtown', 0.5)).toBeGreaterThan(300);
    expect(at('all', 0.5)).toBeGreaterThan(130);
    expect(at('all', 0.15)).toBeLessThan(90);
  });

  it('leaves no signs inside a tower and changes nothing in the default city', () => {
    let onTowers = 0;
    for (const [x, z] of blocks(16)) {
      const objects = generateHybridBlock(SEED, noise, x, z, plans);
      const towers = objects.filter((o) => o.kind === 'tower');
      for (const o of objects)
        if (o.kind === 'sign' && towers.length) {
          if (towers.some((t) => insideTower([t], o.x, o.z, 14)) && o.y > 80) onTowers++;
          const half = CITY_BLOCK_SIZE / 2;
          expect(Math.max(Math.abs(o.x - x - half), Math.abs(o.z - z - half))).toBeLessThan(half + 4);
        }
      expect(generatePlannedBlock(SEED, noise, x, z, plans)[0]).toEqual(
        plannedBuildingAt(SEED, noise, x, z).building,
      );
    }
    expect(onTowers).toBeGreaterThan(100);
  });

  it('loads the towers with the planned city, and no other old models', () => {
    const { models, textures, streetSeed } = launchAssets({ worldSeed: SEED, cinematic: true, architecture: 'hybrid' }); // prettier-ignore
    const keys = models.map((m) => m.key);
    expect(keys).toEqual(expect.arrayContaining([...Object.keys(TOWER_REACH), 'skyscraper_01_lights']));
    expect(keys.some((k) => /^(s_01|s_02|mega|topper|storefronts|ground)/.test(k))).toBe(false);
    expect(textures.map((t) => t.key)).toEqual(expect.arrayContaining(['building_13_surface', 'shop_rooms']));
    expect(streetSeed).toBeDefined();
  });

  it("keeps this year's towers out of the original city", () => {
    for (const [x, z] of blocks(20))
      for (const o of generateBlock({ seed: SEED, noise, x, z, style: DISTRICT_STYLES.mixed }))
        if (o.kind === 'building') expect(o.model).toMatch(/^(s_|mega_)/);
  });
});
