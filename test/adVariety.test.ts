import { describe, expect, it } from 'vitest';
import { AdChooser, adId } from '../src/generation/adVariety.ts';
import { generateCityBlock } from '../src/generation/cityBlock.ts';
import { cataloguePlan, catalogueKey, type CatalogueEntry } from '../src/generation/cityPlan.ts';
import type { BuildingPlan } from '../src/generation/buildingPlan.ts';
import { CELL_SIZE, createDistrictNoise } from '../src/generation/world.ts';

const cache = new Map<string, BuildingPlan>();
const plansOf = (seed: number) => (e: CatalogueEntry) => {
  const key = seed + catalogueKey(e);
  if (!cache.has(key)) cache.set(key, cataloguePlan(seed, e));
  return cache.get(key)!;
};
const N = 6;
const cells = Array.from({ length: (2 * N + 1) ** 2 }, (_, i) => [
  (i % (2 * N + 1)) - N,
  Math.floor(i / (2 * N + 1)) - N,
]);

describe('ad variety', () => {
  it('prefers ads not up nearby, then those that repeat least', () => {
    const ads = new AdChooser(
      [
        { id: 'a', x: 0, z: 50 },
        { id: 'b', x: 0, z: 300 },
      ],
      0,
      0,
    );
    const id = (s: string) => s;
    expect(ads.fresh(['a', 'b', 'c'], id)).toEqual(['c']);
    expect(ads.fresh(['a', 'b', 'c'], id, 200)).toEqual(['b', 'c']);
    expect(ads.fresh(['a', 'b'], id)).toEqual(['b']);
    ads.add('b');
    expect(ads.fresh(['a', 'b'], id)).toEqual(['a']);
    expect(ads.fresh([], id)).toEqual([]);
  });

  it("hardly ever repeats a tower's ad or a hologram on the blocks next to it", () => {
    for (const seed of [9746, 4217]) {
      const noise = createDistrictNoise(seed);
      const up: { id: string; i: number; j: number }[] = [];
      for (const [i, j] of cells) {
        const ids = new Set<string>(); // a media wall round a corner is one ad
        for (const o of generateCityBlock(seed, noise, i * CELL_SIZE, j * CELL_SIZE, plansOf(seed)))
          if (
            o.kind === 'hologram' ||
            (o.kind === 'sign' &&
              (['holo', 'led'].includes(o.mount) || (o.mount === 'film' && o.atlas !== 'lightshow')))
          )
            ids.add(adId(o));
        for (const id of ids) up.push({ id, i, j });
      }
      expect(up.length).toBeGreaterThan(80);
      const repeats = up.filter((a, k) =>
        up.some((b, l) => l > k && a.id === b.id && Math.abs(a.i - b.i) <= 1 && Math.abs(a.j - b.j) <= 1),
      );
      expect(repeats.length).toBeLessThanOrEqual(2);
    }
  });

  it('comes out the same in whatever order the blocks are built', () => {
    const build = (order: number[][]) => {
      const noise = createDistrictNoise(9746); // a new world: nothing remembered
      const out: Record<string, string> = {};
      for (const [i, j] of order)
        out[`${i},${j}`] = JSON.stringify(
          generateCityBlock(9746, noise, i * CELL_SIZE, j * CELL_SIZE, plansOf(9746)),
        );
      return out;
    };
    expect(build([...cells].reverse())).toEqual(build(cells));
  });
});
