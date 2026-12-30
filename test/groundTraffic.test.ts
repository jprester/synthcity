import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GROUND_KINDS, LONG } from '../src/generation/groundTraffic.ts';
import { groundModels, groundVehicle } from '../src/classes/GroundVehicleKit.ts';
import { CAR_BANDS } from '../src/rendering/fade.ts';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { RoadKit } from '../src/classes/RoadKit.ts';
import { CELL_SIZE } from '../src/generation/world.ts';
import { makeWorld } from './helpers.ts';

describe('road vehicles', () => {
  it('share out all the traffic', () => {
    for (const road of ['street', 'express'] as const)
      expect(GROUND_KINDS.reduce((sum, k) => sum + k[road], 0)).toBeCloseTo(1, 6);
  });

  it('have models that fit their stated size, on the ground, with unit normals', () => {
    for (const kind of GROUND_KINDS) {
      const g = groundVehicle(kind.name);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(min.y, kind.name).toBeCloseTo(0, 2);
      // roof signs, beacons and mirrors stand a little proud of the body
      expect(Math.abs(max.z - min.z - kind.length), kind.name).toBeLessThan(0.2);
      expect(max.y - kind.height, kind.name).toBeLessThan(0.25);
      expect(max.y - kind.height, kind.name).toBeGreaterThan(-0.2);
      expect(max.x - min.x, kind.name).toBeLessThan(kind.width + 0.4);
      const n = new Vector3();
      const normals = g.getAttribute('normal');
      for (let i = 0; i < normals.count; i++)
        expect(n.fromBufferAttribute(normals, i).length()).toBeCloseTo(1, 4);
      expect(normals.count).toBeLessThanOrEqual(groundModels().vertices);
    }
    expect((groundModels().texture.image.data as Float32Array).every(Number.isFinite)).toBe(true);
  });

  it('have their lamps in front of the bodywork, not in it', () => {
    for (const { name } of GROUND_KINDS) {
      const g = groundVehicle(name);
      const [at, paint, glow] = ['position', 'paint', 'glow'].map((a) => g.getAttribute(a));
      const reach = (side: number, of: (i: number) => boolean) => {
        let z = -Infinity;
        for (let i = 0; i < at.count; i++) if (of(i)) z = Math.max(z, side * at.getZ(i));
        return z;
      };
      // -1: the marks for the car's own paint and head lamps; -2: tail lamps;
      // under 1 m, as the coupe's wing reaches out over its lamps
      const body = (side: number) => reach(side, (i) => paint.getX(i) === -1 && at.getY(i) < 1);
      expect(reach(1, (i) => glow.getX(i) === -1) - body(1), `${name}, front`).toBeGreaterThan(0.01);
      expect(reach(-1, (i) => glow.getX(i) === -2) - body(-1), `${name}, rear`).toBeGreaterThan(0.01);
    }
  });

  it('cannot touch the car ahead', () => {
    // spacing, jitter and drift as in rendering/roads.ts
    for (const [road, spacing, jitter, drift] of [
      ['street', 11, 2.4, 0.9],
      ['express', CELL_SIZE / 8, 6, 2.4],
    ] as const) {
      const kinds = GROUND_KINDS.filter((k) => k[road] > 0);
      const short = Math.max(...kinds.filter((k) => k.length <= LONG).map((k) => k.length));
      for (const k of kinds) {
        const own = k.length > LONG ? 0.2 * drift : drift;
        expect((k.length + short) / 2 + jitter + own + drift, `${k.name}, ${road}`).toBeLessThan(
          spacing + 0.001,
        );
      }
    }
  });

  it('draw the full and the simple models only near enough for a car to show them', () => {
    const world = makeWorld();
    const pool = new InstancePool(world.scene);
    const roads = new RoadKit(9746, pool, world.time);
    const [street, ...others] = roads.traffic(0, 0);
    for (const cars of others) cars.remove();
    const count = () =>
      [roads.detailed[0], roads.simple[0], roads.cars[0]].map((g) =>
        [...(pool.batches.get(g)?.values() ?? [])].reduce((n, b) => n + b.handles.length, 0),
      );
    // the street runs 12 units off the cell's origin, its cars up to 12 to a side
    const at = (x: number) => (street.update({ x, y: 0, z: 0 }), count());
    const [full, simple] = CAR_BANDS.map((band) => band[1]);
    expect(at(0)).toEqual([1, 1, 1]);
    expect(at(full - 2)).toEqual([1, 1, 1]);
    expect(at(full + 5)).toEqual([1, 1, 1]); // kept a little longer
    expect(at(full + 30)).toEqual([0, 1, 1]);
    expect(at(full + 5)).toEqual([0, 1, 1]);
    expect(at(simple - 2)).toEqual([0, 1, 1]);
    expect(at(simple + 30)).toEqual([0, 0, 1]);
    street.remove();
    expect(count()).toEqual([0, 0, 0]);
  });
});
