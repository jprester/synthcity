// The bridges and viaducts between the towers: real walls at their ends, and
// room for the flying traffic, the cruise and the ads.
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Collider } from '../src/classes/Collider.ts';
import { GeneratorItem_CityBlock } from '../src/classes/GeneratorItem_CityBlock.ts';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { SkywayKit } from '../src/classes/SkywayKit.ts';
import { cataloguePlan, catalogueKey, type CatalogueEntry } from '../src/generation/cityPlan.ts';
import type { BuildingPlan } from '../src/generation/buildingPlan.ts';
import { generateCityBlock } from '../src/generation/cityBlock.ts';
import { HIGH, LOW } from '../src/generation/cruise.ts';
import { districtKindAt } from '../src/generation/districts.ts';
import {
  HEADROOM,
  depthOf,
  boxOf,
  isOpenStreet,
  pointOn,
  skywaysAt,
  type SkywayPiece,
} from '../src/generation/skyways.ts';
import { CELL_SIZE, ROAD_WIDTH, createDistrictNoise } from '../src/generation/world.ts';
import { MONORAIL } from '../src/rendering/monorail.ts';
import { makeWorld } from './helpers.ts';

const SEEDS = [9746, 4217, 6362];
const R = 7;

function plansOf(seed: number) {
  const cache = new Map<string, BuildingPlan>();
  return (e: CatalogueEntry) => {
    const key = catalogueKey(e);
    if (!cache.has(key)) cache.set(key, cataloguePlan(seed, e));
    return cache.get(key)!;
  };
}
function city(seed: number) {
  const noise = createDistrictNoise(seed);
  const plans = plansOf(seed);
  const pieces: SkywayPiece[] = [];
  for (let i = -R; i <= R; i++)
    for (let j = -R; j <= R; j++) pieces.push(...skywaysAt(seed, noise, i * CELL_SIZE, j * CELL_SIZE, plans));
  return { seed, noise, plans, pieces };
}
const cities = SEEDS.map(city);
const isBridge = (p: SkywayPiece) => p.portals.length === 2;

describe('skyways', () => {
  it('come out the same in any order', () => {
    const { seed, noise, plans } = cities[0];
    const fresh = createDistrictNoise(seed);
    for (let i = 5; i >= -5; i--)
      for (let j = 5; j >= -5; j--) {
        const at = [i * CELL_SIZE, j * CELL_SIZE] as const;
        expect(skywaysAt(seed, fresh, ...at, plans)).toEqual(skywaysAt(seed, noise, ...at, plans));
      }
  });

  it('are of every kind, and mostly downtown and in the neon districts', () => {
    const kinds = new Set(cities.flatMap((c) => c.pieces.map((p) => p.style)));
    expect([...kinds].sort()).toEqual(['deck', 'ramp', 'truss', 'tube', 'viaduct']);
    let tall = 0;
    let all = 0;
    for (const { noise, pieces } of cities)
      for (const p of pieces.filter(isBridge)) {
        const mid = pointOn(p, p.length);
        const kind = districtKindAt(noise, mid.x, mid.z);
        all++;
        if (kind === 'downtown' || kind === 'neon') tall++;
      }
    expect(all).toBeGreaterThan(60);
    expect(tall / all).toBeGreaterThan(0.6);
  });

  it('keep out of the way of the flying traffic and the cruise', () => {
    for (const { seed, pieces } of cities)
      for (const p of pieces) {
        const [low, high] = [p.y - depthOf(p.style), p.y + HEADROOM - 1];
        for (const [a, b] of [LOW, HIGH]) expect(high < a - 4 || low > b + 4).toBe(true);
        if (p.style === 'viaduct' && !p.curve && !p.portals.length) {
          // over the cars along its street, under those of the crossing ones
          const alongX = Math.abs(Math.sin(p.heading)) > 0.5;
          const along = alongX ? 60 : 40;
          expect(low).toBeGreaterThan(along + 3);
          if (!alongX) expect(p.y + 4).toBeLessThan(60 - 2);
        }
        if (!isBridge(p)) continue;
        // it crosses the street that runs the other way
        const overZ = Math.abs(Math.sin(p.heading)) > 0.5;
        for (const lane of overZ ? [40, 240, 440] : [20, 60, 220, 260, 420, 460])
          expect(low > lane + 3 || high < lane - 3).toBe(true);
        const mid = pointOn(p, p.length / 2);
        const line = Math.round(((overZ ? mid.x : mid.z) + ROAD_WIDTH / 2) / CELL_SIZE);
        expect(isOpenStreet(seed, overZ ? 'z' : 'x', line)).toBe(false);
      }
  });

  it('lead on without a gap: every end is a wall, another piece or a viaduct to leave from', () => {
    for (const { pieces } of cities) {
      const near = (p: SkywayPiece) => {
        const m = pointOn(p, p.length / 2);
        return Math.max(Math.abs(m.x), Math.abs(m.z)) < (R - 1) * CELL_SIZE;
      };
      for (const p of pieces.filter(near)) {
        for (const end of ['start', 'end'] as const) {
          if (p.portals.some((q) => q.at === end)) continue;
          const at = pointOn(p, end === 'start' ? 0 : p.length);
          const joined = pieces.some((q) => {
            if (q === p || Math.abs(q.y - p.y) > 0.1) return false;
            const start = pointOn(q, end === 'start' ? q.length : 0);
            return Math.hypot(start.x - at.x, start.z - at.z) < 0.01;
          });
          const leaves = end === 'start' && p.style === 'ramp' && p.curve !== 0;
          expect(joined || leaves).toBe(true);
        }
      }
    }
  });

  it('the trains come from one piece of their line onto the next', () => {
    for (const { pieces } of cities)
      for (const p of pieces.filter((q) => q.style === 'viaduct')) {
        // longer than a piece: there is one train a track on it
        expect(p.length + 2 * MONORAIL.car).toBeLessThan(MONORAIL.headway);
        const end = pointOn(p, p.length);
        for (const q of pieces) {
          if (q === p || q.style !== 'viaduct' || q.y !== p.y) continue;
          if (Math.hypot(q.x - end.x, q.z - end.z) > 0.01) continue;
          expect(q.s).toBeCloseTo(p.s + p.length, 6);
          expect(q.tint).toBe(p.tint);
          expect(Math.cos(q.heading - end.heading)).toBeCloseTo(1, 6);
        }
      }
  });

  it('no ad or hologram has a road through it', () => {
    const { seed, noise, plans, pieces } = cities[0];
    const boxes = pieces.map(boxOf);
    let ads = 0;
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++)
        for (const o of generateCityBlock(seed, noise, i * CELL_SIZE, j * CELL_SIZE, plans)) {
          if (o.kind !== 'sign') continue;
          ads++;
          const hit = boxes.some(
            (b) =>
              o.x > b.x0 &&
              o.x < b.x1 &&
              o.z > b.z0 &&
              o.z < b.z1 &&
              o.y + o.height / 2 > b.y0 &&
              o.y - o.height / 2 < b.y1,
          );
          expect(hit).toBe(false);
        }
    expect(ads).toBeGreaterThan(300);
  });

  it('are solid, end inside real buildings, and go with their block', () => {
    const { seed, pieces } = cities[0];
    const bridge = pieces.find((p) => isBridge(p) && Math.sin(p.heading) > 0.5)!;
    const [i, j] = [
      Math.floor((bridge.x + bridge.length) / CELL_SIZE),
      Math.floor((bridge.z + ROAD_WIDTH / 2) / CELL_SIZE),
    ];
    const world = makeWorld({ worldSeed: seed });
    const pool = (world.instances = new InstancePool(world.scene));
    world.skyways = new SkywayKit(pool, world.time);
    const collider = (world.collider = new Collider());
    collider.enabled = true;
    const blocks = [i - 1, i].map((n) => new GeneratorItem_CityBlock(n * CELL_SIZE, j * CELL_SIZE, world));
    const hit = (s: number, h: number, r: number, aside = 0) => {
      const at = pointOn(bridge, s, aside);
      return collider.intersectsSphere(new Vector3(at.x, bridge.y + h, at.z), r);
    };
    expect(hit(bridge.length / 2, 0, 1)).toBe(true);
    // room to walk, beside the trees
    expect(hit(bridge.length / 2, 1.5, 1, 0.55 * bridge.half)).toBe(false);
    // the walls it lands on, without the bridge
    const own = new Set(blocks.map((b) => b.skyways?.proxy?.uuid));
    collider.meshes = collider.meshes.filter((m) => !own.has(m.uuid));
    collider.meshesInRange = collider.meshesInRange.filter((m) => !own.has(m.uuid));
    expect(hit(0, 3, 1.5)).toBe(true);
    expect(hit(bridge.length, 3, 1.5)).toBe(true);
    expect(hit(bridge.length / 2, 0, 5)).toBe(false);
    for (const block of blocks) block.remove();
    expect(collider.meshes).toEqual([]);
    for (const batches of pool.batches.values())
      for (const batch of batches.values()) expect(batch.handles).toHaveLength(0);
  }, 30000);
});
