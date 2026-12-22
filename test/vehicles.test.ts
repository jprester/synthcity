// The vehicles of the flying traffic: where they appear, their
// geometry, and how traffic turns around.
import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { makeWorld } from './helpers.ts';
import { GeneratorItem_Traffic } from '../src/classes/GeneratorItem_Traffic.ts';
import { VehicleKit } from '../src/classes/VehicleKit.ts';
import {
  CAR_KINDS,
  generateTrafficCell,
  SERVICE_KINDS,
  VEHICLE_VARIANTS,
  type CarSpawn,
} from '../src/generation/traffic.ts';
import { CELL_SIZE as CELL } from '../src/generation/world.ts';

const SERVICE: readonly string[] = SERVICE_KINDS;
const traffic = (seed: number, r = 12) => {
  const out: CarSpawn[] = [];
  for (let i = -r; i <= r; i++)
    for (let j = -r; j <= r; j++) out.push(...generateTrafficCell({ seed, x: i * CELL, z: j * CELL }));
  return out;
};

describe('vehicles', () => {
  it('are deterministic, all kinds present, the service vehicles a minority', () => {
    const cars = traffic(9746);
    expect(traffic(9746)).toEqual(cars);
    const special = cars.filter((c) => SERVICE.includes(c.vehicle.kind));
    expect(special.length / cars.length).toBeGreaterThan(0.12);
    expect(special.length / cars.length).toBeLessThan(0.32);
    for (const kind of [...CAR_KINDS, ...SERVICE_KINDS])
      for (let v = 0; v < VEHICLE_VARIANTS; v++)
        expect(cars.some((c) => c.vehicle.kind === kind && c.vehicle.variant === v)).toBe(true);
    // the slow ones keep out of the fast lanes
    for (const c of special) if (c.vehicle.kind !== 'police') expect(c.speedFactor).toBe(1);
  });

  it('have finite geometry with unit normals, sitting on the ground line', () => {
    const kit = new VehicleKit({ value: 0 });
    for (const kind of [...CAR_KINDS, ...SERVICE_KINDS])
      for (let variant = 0; variant < VEHICLE_VARIANTS; variant++) {
        const g = kit.geometry({ kind, variant });
        expect(kit.geometry({ kind, variant })).toBe(g); // built once
        const count = g.getAttribute('position').count;
        for (const name of ['position', 'normal', 'paint', 'surface', 'glow', 'blink', 'panel', 'edge']) {
          expect(g.getAttribute(name).count).toBe(count);
          expect((g.getAttribute(name).array as Float32Array).every(Number.isFinite)).toBe(true);
        }
        const n = new Vector3();
        for (let i = 0; i < count; i++)
          expect(n.fromBufferAttribute(g.getAttribute('normal'), i).length()).toBeCloseTo(1, 4);
        g.computeBoundingBox();
        const size = g.boundingBox!.getSize(new Vector3());
        expect(size.z).toBeGreaterThan(size.x); // longer than wide
        expect(size.z).toBeLessThan(20);
      }
  });

  it('fly nose first, also after turning around', () => {
    const world = makeWorld();
    let turned = 0;
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++)
        for (const car of new GeneratorItem_Traffic(i * CELL, j * CELL, world).cars) {
          const check = () => {
            const nose = new Vector3(0, 0, 1).applyQuaternion(car.mesh.quaternion);
            expect(nose.x * car.v.x + nose.z * car.v.y).toBeGreaterThan(0);
          };
          check();
          const before = car.v.clone();
          // step just past the turning distance, once
          car.x = car.v.x ? Math.sign(car.v.x) * (car.reverseDistance + 1) : 0;
          car.z = car.v.y ? Math.sign(car.v.y) * (car.reverseDistance + 1) : 0;
          car.update(1);
          if (car.v.dot(before) < 0) turned++;
          check();
        }
    expect(turned).toBeGreaterThan(50);
  });
});
