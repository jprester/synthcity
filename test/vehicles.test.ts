// The built vehicles of the flying traffic: where they appear, their
// geometry, and how traffic turns around.
import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { makeWorld } from './helpers.ts';
import { GeneratorItem_Traffic } from '../src/classes/GeneratorItem_Traffic.ts';
import { VehicleKit } from '../src/classes/VehicleKit.ts';
import { generateTrafficCell, SPECIAL_VARIANTS, type CarSpawn } from '../src/generation/traffic.ts';
import { CELL_SIZE as CELL } from '../src/generation/world.ts';

const KINDS = ['police', 'hauler', 'bus'] as const;
const traffic = (seed: number, r = 12) => {
  const out: CarSpawn[] = [];
  for (let i = -r; i <= r; i++)
    for (let j = -r; j <= r; j++) out.push(...generateTrafficCell({ seed, x: i * CELL, z: j * CELL }));
  return out;
};

describe('service vehicles', () => {
  it('are a deterministic minority of the traffic, all kinds present', () => {
    const cars = traffic(9746);
    expect(traffic(9746)).toEqual(cars);
    const special = cars.filter((c) => c.special);
    expect(special.length / cars.length).toBeGreaterThan(0.12);
    expect(special.length / cars.length).toBeLessThan(0.32);
    for (const kind of KINDS) expect(special.some((c) => c.special!.kind === kind)).toBe(true);
    // the slow ones keep out of the fast lanes
    for (const c of special) if (c.special!.kind !== 'police') expect(c.speedFactor).toBe(1);
  });

  it('have finite geometry with unit normals, sitting on the ground line', () => {
    const kit = new VehicleKit({ value: 0 });
    for (const kind of KINDS)
      for (let variant = 0; variant < SPECIAL_VARIANTS; variant++) {
        const g = kit.geometry({ kind, variant });
        expect(kit.geometry({ kind, variant })).toBe(g); // built once
        const count = g.getAttribute('position').count;
        for (const name of ['position', 'normal', 'paint', 'glow', 'blink']) {
          expect(g.getAttribute(name).count).toBe(count);
          expect((g.getAttribute(name).array as Float32Array).every(Number.isFinite)).toBe(true);
        }
        const n = new Vector3();
        for (let i = 0; i < count; i += 3)
          expect(n.fromBufferAttribute(g.getAttribute('normal'), i).length()).toBeCloseTo(1, 4);
        g.computeBoundingBox();
        const size = g.boundingBox!.getSize(new Vector3());
        expect(size.z).toBeGreaterThan(size.x); // longer than wide
        expect(size.z).toBeLessThan(20);
      }
  });

  it('fly nose first, also after turning around', () => {
    const world = makeWorld();
    world.vehicles = new VehicleKit({ value: 0 });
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
