import { describe, expect, it } from 'vitest';
import type { BuildingPlan } from '../src/generation/buildingPlan.ts';
import { cataloguePlan, catalogueKey, type CatalogueEntry } from '../src/generation/cityPlan.ts';
import { generateHybridBlock, insideTower, type TowerObject } from '../src/generation/hybridCity.ts';
import {
  HOLOGRAM_ART,
  HOLOGRAM_LAYOUT,
  hologramAt,
  type HologramObject,
  type SearchlightObject,
} from '../src/generation/spectacle.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, createDistrictNoise } from '../src/generation/world.ts';
import { AD_ATLASES } from '../src/rendering/adArt.ts';

const seed = 9746;
const noise = createDistrictNoise(seed);
const cache = new Map<string, BuildingPlan>();
const plans = (e: CatalogueEntry) => {
  const key = catalogueKey(e);
  if (!cache.has(key)) cache.set(key, cataloguePlan(seed, e));
  return cache.get(key)!;
};
const blocks = Array.from({ length: 196 }, (_, i) => {
  const x = ((i % 14) - 7) * CELL_SIZE;
  const z = (Math.floor(i / 14) - 7) * CELL_SIZE;
  return { x, z, objects: generateHybridBlock(seed, noise, x, z, plans) };
});

describe('holograms and searchlights', () => {
  it('finds every chosen piece, on a dark background', () => {
    expect(HOLOGRAM_ART).toHaveLength(18);
    for (const { atlas, art } of HOLOGRAM_ART) expect(AD_ATLASES[atlas].entries[art].edge).toBeLessThan(0.06);
  });

  it('keeps the shape of the art, within the space given', () => {
    for (let i = 0; i < 200; i++) {
      const o = hologramAt(seed, i * 64, 150, -i * 64, 46)!;
      expect(o.width).toBeLessThanOrEqual(46.001);
      expect(o.height).toBeGreaterThanOrEqual(HOLOGRAM_LAYOUT.minHeight);
      expect(o.width / o.height).toBeCloseTo(AD_ATLASES[o.atlas].entries[o.art].aspect, 5);
    }
    expect(hologramAt(seed, 0, 150, 0, 4)).toBeNull();
  });

  it('stands clear of the towers, inside its block', () => {
    let count = 0;
    for (const { x, z, objects } of blocks) {
      const towers = objects.filter((o): o is TowerObject => o.kind === 'tower');
      for (const o of objects.filter((o): o is HologramObject => o.kind === 'hologram')) {
        count++;
        expect(insideTower(towers, o.x, o.z)).toBe(false);
        const half = CITY_BLOCK_SIZE / 2;
        for (const [p, c] of [
          [o.x, x + half],
          [o.z, z + half],
        ])
          expect(Math.abs(p - c) + o.width / 2).toBeLessThanOrEqual(half + 0.001);
      }
    }
    expect(count).toBeGreaterThan(10);
  });

  it('puts searchlights in pairs on the roofs', () => {
    let count = 0;
    for (const { objects } of blocks) {
      const pair = objects.filter((o): o is SearchlightObject => o.kind === 'searchlight');
      if (!pair.length) continue;
      count++;
      expect(pair).toHaveLength(2);
      expect(pair[0].y).toBeGreaterThan(20);
      expect(pair[0].hue).toBe(pair[1].hue);
      expect(pair[0].phase).not.toBe(pair[1].phase);
    }
    expect(count).toBeGreaterThan(2);
  });
});
