import { describe, expect, it } from 'vitest';
import { Texture } from 'three';
import atlas from '../src/assets/adAtlases.json';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { PlannedKit } from '../src/classes/PlannedKit.ts';
import { StorefrontKit, shopLight } from '../src/classes/StorefrontKit.ts';
import { BlockFurniture, StreetFurnitureKit } from '../src/classes/StreetFurnitureKit.ts';
import { createDistrictNoise } from '../src/generation/world.ts';
import { districtKindAt } from '../src/generation/districts.ts';
import {
  generatePlannedBlock,
  cataloguePlan,
  type PlannedBuildingObject,
} from '../src/generation/cityPlan.ts';
import { BUSINESSES, storefronts } from '../src/generation/storefronts.ts';
import { makeWorld } from './helpers.ts';

const seed = 4217;
const building: PlannedBuildingObject = {
  kind: 'planned',
  family: 'arcade',
  heightClass: 0,
  variant: 0,
  x: 64,
  z: 64,
  rotation: 0,
  variation: 0.5,
};
const plan = cataloguePlan(seed, building);
describe('street shops', () => {
  it('rotates tenants with their building and preserves them across revisits', () => {
    const shops = storefronts(seed, 'neon', building, plan, []);
    expect(shops.length).toBeGreaterThan(0);
    const rotated = storefronts(seed, 'neon', { ...building, rotation: 90 }, plan, []);
    expect(rotated).toHaveLength(shops.length);
    shops.forEach((s, i) => {
      const r = rotated[i];
      expect(r.x).toBeCloseTo(s.z);
      expect(r.z).toBeCloseTo(128 - s.x);
      expect(r.cell).toBe(s.cell);
      expect(Math.sin(r.yaw)).toBeCloseTo(Math.cos(s.yaw));
      const run = plan.runs.find((a) => a.id === s.run)!;
      expect(run.kind).toBe('lobby');
      expect(run.y0).toBe(0);
      expect(s.width).toBeLessThan(2 * run.pitch);
    });
    expect(storefronts(seed, 'neon', building, plan, [])).toEqual(shops);
    const tower = { ...building, family: 'corporate' as const };
    expect(storefronts(seed, 'neon', tower, cataloguePlan(seed, tower), [])).toEqual([]);
  });
  it('keeps the residential entrance clear and honours the existing ramen sign by the sidewalk', () => {
    const noise = createDistrictNoise(seed);
    const objects = generatePlannedBlock(seed, noise, 0, -152, (e) => cataloguePlan(seed, e));
    const lot = objects.find((o) => o.kind === 'planned')!;
    const p = cataloguePlan(seed, lot);
    const shops = storefronts(seed, districtKindAt(noise, 0, -152), lot, p, objects);
    const shop = shops.find((s) => Math.abs(s.x - 12) < 0.1 && Math.abs(s.z + 45.65) < s.width / 2)!;
    expect(BUSINESSES[shop.cell].name).toBe('ramen');
    expect(shop.sign).toBe('');
    expect(shop.gain).toBeGreaterThan(0);
    for (const s of shops) {
      const run = p.runs.find((r) => r.id === s.run)!;
      if (run.face !== p.entrance.face) continue;
      // This block is unrotated, so local and world axes are parallel.
      const u = (s.x - lot.x - run.origin[0]) * run.along[0] + (s.z - lot.z - run.origin[2]) * run.along[1];
      expect(Math.abs(u - p.entrance.u)).toBeGreaterThanOrEqual((s.width + p.entrance.width) / 2);
    }
  });

  it('uses valid neon art and keeps shutters dark', () => {
    const ids = new Set(atlas.neon.entries.map((e) => e.id));
    for (const b of BUSINESSES) for (const id of b.signs) expect(ids.has(id), id).toBe(true);
    const shops = storefronts(seed, 'neon', building, plan, []);
    const lights: number[] = [];
    shopLight(lights, { ...shops[0], gain: 0 });
    expect(lights).toEqual([]);
    shopLight(lights, { ...shops[0], gain: 1 });
    expect(lights).toHaveLength(11);
  });
  it('swaps shared batches as the camera moves and releases every shop on unload', () => {
    const instances = new InstancePool({ add() {}, remove() {} });
    const t = new Texture();
    const shops = new StorefrontKit(t, t, t, true);
    const context = {
      ...makeWorld({ worldSeed: seed }),
      instances,
      planned: new PlannedKit(
        seed,
        { interiors: t, windows: t, walls: t, metal: t, concrete: t, roof: t },
        t,
        { value: 0 },
        true,
      ),
      furniture: new StreetFurnitureKit({ value: 0 }, true, true, 1, shops),
    };
    const camera = context.player.camera.position;
    camera.set(64, 2, 64);
    const block = new BlockFurniture(0, 0, context, [building]);
    const counts = () =>
      [shops.near, shops.far].map((g) => instances.batches.get(g)?.get(shops.material)?.handles.length ?? 0);
    const n = counts()[0];
    expect(n).toBeGreaterThan(0);
    camera.z = 320;
    block.update();
    expect(counts()).toEqual([0, n]);
    block.remove();
    expect(counts()).toEqual([0, 0]);
  });
});
