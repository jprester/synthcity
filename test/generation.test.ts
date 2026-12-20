// Pure generation: plain data from (seed, position), no three.js and no stubs.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { seedMathRandom } from './helpers.ts';
import type { BuildingPlan } from '../src/generation/buildingPlan.ts';
import { cataloguePlan, catalogueKey, type CatalogueEntry } from '../src/generation/cityPlan.ts';
import { generateHybridBlock, type HybridBlockObject } from '../src/generation/hybridCity.ts';
import { generateTrafficCell } from '../src/generation/traffic.ts';
import type { CarSpawn } from '../src/generation/traffic.ts';
import { cityLightHue } from '../src/generation/cityLight.ts';
import { AD_ATLASES } from '../src/rendering/adArt.ts';
import { CELL_SIZE as CELL, createDistrictNoise } from '../src/generation/world.ts';
import { DISTRICT_STYLES, districtKindAt, districtStyleAt } from '../src/generation/districts.ts';

// Compact lines for the snapshot. Signs are recorded by the art's stable ID,
// not its atlas index: rebuilding or reordering an atlas must not rewrite
// every sign.
const n = (v: number) => Math.round(v * 100) / 100;
function describe1(o: HybridBlockObject): string {
  const at = `@${n(o.x)},${n(o.z)}`;
  if (o.kind === 'ground') return `ground ${at}`;
  if (o.kind === 'sign')
    return `${o.mount} ${AD_ATLASES[o.atlas].entries[o.art].id} ${at} y${n(o.y)} ${n(o.width)}x${n(o.height)} yaw${n(o.yaw)} ${o.effect}`;
  if (o.kind === 'hologram')
    return `hologram ${AD_ATLASES[o.atlas].entries[o.art].id} ${at} y${n(o.y)} ${n(o.width)}x${n(o.height)}`;
  if (o.kind === 'searchlight') return `searchlight ${at} y${n(o.y)} ${n(o.length)} hue${o.hue}`;
  return `${o.kind} ${catalogueKey(o)} ${at} r${o.rotation} v${n(o.variation)}`;
}

const plans = new Map<string, BuildingPlan>();
function city(seed: number, range: number) {
  const noise = createDistrictNoise(seed);
  const plan = (e: CatalogueEntry) => {
    const key = `${seed}/${catalogueKey(e)}`;
    if (!plans.has(key)) plans.set(key, cataloguePlan(seed, e));
    return plans.get(key)!;
  };
  const out: Record<string, HybridBlockObject[]> = {};
  for (let i = -range; i <= range; i++)
    for (let j = -range; j <= range; j++)
      out[`${i},${j}`] = generateHybridBlock(seed, noise, i * CELL, j * CELL, plan);
  return out;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the city', () => {
  it('matches the recorded data for seed 9746', () => {
    const lines = Object.entries(city(9746, 3)).map(([cell, objects]) => [cell, objects.map(describe1)]);
    expect(Object.fromEntries(lines)).toMatchSnapshot();
  });

  it('returns plain JSON data, different for each seed', () => {
    const a = city(9746, 1);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(city(6362, 1)).not.toEqual(a);
  });
});

describe('generateTrafficCell', () => {
  const cells = (seed: number) => {
    const out: CarSpawn[][] = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) out.push(generateTrafficCell({ seed, x: i * CELL, z: j * CELL }));
    }
    return out;
  };

  it('is deterministic per seed and independent of Math.random', () => {
    seedMathRandom(1);
    const a = cells(9746);
    seedMathRandom(2);
    expect(cells(9746)).toEqual(a);
    expect(a.flat().length).toBeGreaterThan(0);
  });

  it('differs between seeds', () => {
    expect(cells(9746)).not.toEqual(cells(6362));
  });

  it('keeps the original car count distribution (0.89 per lane)', () => {
    let cars = 0;
    let lanes = 0;
    for (let i = 0; i < 2000; i++) {
      cars += generateTrafficCell({ seed: 1, x: i * CELL, z: 0 }).length;
      lanes += 3;
    }
    expect(cars / lanes).toBeCloseTo(8 / 9, 1);
  });
});

describe('cityLightHue', () => {
  it('lights only district edges, with hues in the district range', () => {
    const noise = createDistrictNoise(9746);
    let lit = 0;
    for (let i = -20; i < 20; i++) {
      for (let j = -20; j < 20; j++) {
        const hue = cityLightHue({ seed: 9746, noise, x: i * CELL * 4, z: j * CELL * 4 });
        if (hue === null) continue;
        lit++;
        const [min, max] = districtStyleAt(noise, i * CELL * 4, j * CELL * 4).lightHue;
        expect(hue).toBeGreaterThanOrEqual(min);
        expect(hue).toBeLessThan(max);
      }
    }
    expect(lit).toBeGreaterThan(0);
    expect(lit).toBeLessThan(1600);
  });
});

describe('districts', () => {
  it('every kind appears in a city, with mixed still common', () => {
    const noise = createDistrictNoise(9746);
    const counts: Record<string, number> = {};
    for (let i = -60; i < 60; i++) {
      for (let j = -60; j < 60; j++) {
        const kind = districtKindAt(noise, i * CELL * 2, j * CELL * 2);
        counts[kind] = (counts[kind] ?? 0) + 1;
      }
    }
    const total = 120 * 120;
    for (const kind of Object.keys(DISTRICT_STYLES))
      expect(counts[kind] ?? 0, kind).toBeGreaterThan(total * 0.05);
    expect(counts.mixed).toBeGreaterThan(total * 0.15);
  });

  it('keeps a block in one kind (decided by its corner)', () => {
    const noise = createDistrictNoise(9746);
    // neighbouring blocks mostly share their kind: districts are regions, not noise
    let same = 0;
    let n = 0;
    for (let i = -40; i < 40; i++) {
      const a = districtKindAt(noise, i * CELL, 0);
      const b = districtKindAt(noise, (i + 1) * CELL, 0);
      n++;
      if (a == b) same++;
    }
    expect(same / n).toBeGreaterThan(0.85);
  });
});
