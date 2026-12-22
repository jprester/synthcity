import { describe, expect, it, vi } from 'vitest';
import { HEIGHT_CLASSES, VARIANTS, cataloguePlan, catalogueKey, generatePlannedBlock, plannedBuildingAt, type CatalogueEntry } from '../src/generation/cityPlan.ts'; // prettier-ignore
import { TOWER_LIMIT } from '../src/generation/planContext.ts';
import { TOWER_AD_LIMIT, towerReach, generateCityBlock, cityBuildingAt, insideTower, towersAt } from '../src/generation/cityBlock.ts'; // prettier-ignore
import { CELL_SIZE, CITY_BLOCK_SIZE, createDistrictNoise } from '../src/generation/world.ts';
import { TOWER_REACH } from '../src/generation/families/tower.ts';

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

describe('city blocks', () => {
  it('keeps every tower within its reach, with all of its shapes', () => {
    for (const family of ['spire', 'colossus'] as const)
      HEIGHT_CLASSES[family].forEach((_, heightClass) => {
        for (let variant = 0; variant < VARIANTS; variant++) {
          const { bounds: b, height } = plans({ family, heightClass, variant });
          const reach = Math.max(-b.x0, b.x1, -b.z0, b.z1) - 0.5; // less the bounds' margin
          expect(reach, `${family} ${heightClass} ${variant}`).toBeLessThanOrEqual(TOWER_REACH[family]!);
          expect(height).toBeGreaterThan(family === 'spire' ? 90 : 340);
        }
      });
  });

  it('is the same in any order and never asks Math.random', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('world randomness');
    });
    try {
      const at = ([x, z]: number[]) => generateCityBlock(SEED, noise, x, z, plans);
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
        const reach = towerReach(a);
        const off = Math.max(
          Math.abs(a.x - x - CITY_BLOCK_SIZE / 2),
          Math.abs(a.z - z - CITY_BLOCK_SIZE / 2),
        );
        expect(off + reach).toBeLessThanOrEqual(TOWER_LIMIT + 1e-6);
        for (const b of towers.slice(i + 1)) {
          const apart = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
          expect(apart - reach - towerReach(b)).toBeGreaterThan(3);
        }
      }
    }
  });

  it('rises high downtown, keeping some low blocks', () => {
    const tops: Record<string, number[]> = {};
    for (const [x, z] of blocks(50)) {
      const towers = towersAt(SEED, noise, x, z);
      const { building, district } = cityBuildingAt(SEED, noise, x, z, towers);
      const top = Math.max(...plans(building).tiers.map((t) => t.y1), ...towers.map((t) => plans(t).height));
      for (const k of [district.kind, 'all']) (tops[k] ??= []).push(top);
    }
    const at = (k: string, f: number) => tops[k].sort((a, b) => a - b)[Math.floor(f * tops[k].length)];
    if (process.env.SHOW)
      console.log(Object.keys(tops).map((k) => [k, ...[0.1, 0.5, 0.9, 0.999].map((f) => Math.round(at(k, f)))].join(' ')).join('\n')); // prettier-ignore
    expect(at('downtown', 0.5)).toBeGreaterThan(300);
    expect(at('all', 0.5)).toBeGreaterThan(130);
    expect(at('all', 0.15)).toBeLessThan(90);
  });

  it('hangs a few films and floating ads on the towers, one per face, and nothing opaque but their names', () => {
    let outer = 0;
    for (const [x, z] of blocks(30)) {
      const towers = towersAt(SEED, noise, x, z);
      if (towers.length !== 1) continue;
      const [host] = towers;
      const { building } = cityBuildingAt(SEED, noise, x, z, towers);
      const roof = Math.max(...plans(building).tiers.map((t) => t.y1));
      const ads = generateCityBlock(SEED, noise, x, z, plans).filter(
        // the billboards on the low building's own roofs stay near them
        (o) => o.kind === 'sign' && o.mount !== 'roof' && o.y > roof + 3,
      );
      let campaigns = 0,
        logos = 0;
      const faces = new Map<number, number>();
      for (const ad of ads) {
        if (ad.kind !== 'sign') continue;
        if (ad.mount === 'logo') {
          logos++;
          continue;
        }
        expect(['film', 'holo', 'led']).toContain(ad.mount);
        campaigns++;
        faces.set(ad.yaw, (faces.get(ad.yaw) ?? 0) + 1);
        // on a wing's outer face, within the host's reach
        if (Math.hypot(ad.x - host.x, ad.z - host.z) > 23 && insideTower(towers, ad.x, ad.z)) outer++;
        expect(Math.abs(ad.x - host.x) + (Math.abs(Math.cos(ad.yaw)) * ad.width) / 2).toBeLessThan(
          CITY_BLOCK_SIZE / 2,
        );
        expect(Math.abs(ad.z - host.z) + (Math.abs(Math.sin(ad.yaw)) * ad.width) / 2).toBeLessThan(
          CITY_BLOCK_SIZE / 2,
        );
      }
      expect(logos).toBeLessThanOrEqual(4);
      expect(campaigns).toBeLessThanOrEqual(TOWER_AD_LIMIT);
      expect(Math.max(0, ...faces.values())).toBeLessThanOrEqual(1);
    }
    expect(outer).toBeGreaterThan(0);
  });

  it('keeps media walls rare: one tower’s on a block, none on the blocks beside it', () => {
    const at = new Set<string>();
    for (const [x, z] of blocks(30)) {
      const walls = generateCityBlock(SEED, noise, x, z, plans).filter(
        (o) => o.kind === 'sign' && o.mount === 'led',
      );
      expect(walls.length).toBeLessThanOrEqual(2);
      if (walls.length) at.add(`${x},${z}`);
    }
    expect(at.size).toBeGreaterThan(5);
    for (const key of at) {
      const [x, z] = key.split(',').map(Number);
      expect(at.has(`${x + CELL_SIZE},${z}`) || at.has(`${x},${z + CELL_SIZE}`)).toBe(false);
    }
  });

  it('leaves no signs inside a tower and changes nothing in the city without them', () => {
    let onTowers = 0;
    for (const [x, z] of blocks(16)) {
      const objects = generateCityBlock(SEED, noise, x, z, plans);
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
});

describe('tower bases', () => {
  const families = ['cluster', 'arcade', 'midrise', 'galleria', 'emporium'] as const;
  const bases = families.flatMap((family) =>
    [0, 1].flatMap((heightClass) =>
      Array.from({ length: VARIANTS }, (_, variant) =>
        plans({ family, heightClass, variant, towerBase: true }),
      ),
    ),
  );

  it('leave a flat deck where the towers stand', () => {
    for (const p of bases) {
      const inCore = (r: { x0: number; x1: number; z0: number; z1: number }) =>
        Math.min(r.x1, TOWER_LIMIT) - Math.max(r.x0, -TOWER_LIMIT) > 0.4 &&
        Math.min(r.z1, TOWER_LIMIT) - Math.max(r.z0, -TOWER_LIMIT) > 0.4;
      const deck = Math.max(...p.tiers.filter((t) => inCore(t.rect)).map((t) => t.y1));
      expect(deck, p.family).toBeLessThan(30);
      for (const t of p.tiers)
        if (t.y1 > deck - 0.01 && inCore(t.rect)) {
          // the deck covers all of the core
          expect(t.rect.x0, p.family).toBeLessThanOrEqual(-TOWER_LIMIT);
          expect(t.rect.x1, p.family).toBeGreaterThanOrEqual(TOWER_LIMIT);
          expect(t.rect.z0, p.family).toBeLessThanOrEqual(-TOWER_LIMIT);
          expect(t.rect.z1, p.family).toBeGreaterThanOrEqual(TOWER_LIMIT);
        }
      for (const s of p.solids) if (s.y1 > deck + 0.01) expect(inCore(s), `${p.family} ${s.tag}`).toBe(false);
    }
  });

  it('stand under every tower', () => {
    for (const [x, z] of blocks(30)) {
      const towers = towersAt(SEED, noise, x, z);
      expect(!!cityBuildingAt(SEED, noise, x, z, towers).building.towerBase).toBe(towers.length > 0);
    }
  });
});

it('no parapet lies in the plane of a wall', () => {
  for (const family of Object.keys(HEIGHT_CLASSES) as (keyof typeof HEIGHT_CLASSES)[])
    for (let variant = 0; variant < VARIANTS; variant++) {
      const p = plans({ family, heightClass: 0, variant });
      for (const s of p.solids.filter((q) => q.tag === 'parapet'))
        for (const { rect: r, y0, y1, radius } of p.tiers) {
          const y = Math.min(s.y1, y1) - Math.max(s.y0, y0);
          if (radius || y < 0.02) continue;
          const along = (a: 'x' | 'z') => Math.min(s[`${a}1`], r[`${a}1`]) - Math.max(s[`${a}0`], r[`${a}0`]);
          const same = (k: 'x0' | 'x1' | 'z0' | 'z1') => Math.abs(s[k] - r[k]) < 0.005;
          const fights =
            ((same('z0') || same('z1')) && along('x') > 0.5) ||
            ((same('x0') || same('x1')) && along('z') > 0.5);
          expect(fights, `${family} ${variant} at ${s.y0}`).toBe(false);
        }
    }
});
