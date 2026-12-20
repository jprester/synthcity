// Mesh-level layout: runs the three.js builders (GeneratorItem_*) over the
// generated data with the real plans and geometry. The snapshots pin every
// instance; the pure data is covered in generation.test.ts.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { makeWorld, seedMathRandom, describeMesh } from './helpers.ts';
import { GeneratorItem_CityBlock } from '../src/classes/GeneratorItem_CityBlock.ts';
import { GeneratorItem_Traffic } from '../src/classes/GeneratorItem_Traffic.ts';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { Collider } from '../src/classes/Collider.ts';
import { hashFloat } from '../src/hash.ts';
import { CELL_SIZE as CELL } from '../src/generation/world.ts';

const round = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3).replace('-0.000', '0.000');

// per block: how many instances and collision proxies, and a fingerprint of
// each instance's geometry, place, brightness and data
function layout(worldSeed: number, randomSeed: number) {
  const world = makeWorld({ worldSeed });
  world.player.camera.position.set(0, 2, 0);
  seedMathRandom(randomSeed);
  const blocks: Record<string, string> = {};
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const instances: string[] = [];
      let proxies = 0;
      world.instances.add = (geometry, _material, matrix, brightness = 1, data = []) => {
        const size = geometry.getAttribute('position')?.count ?? geometry.name;
        const values = [...matrix.elements, brightness, ...Array.from(data)].map(round);
        instances.push([size, ...values].join());
        return {};
      };
      world.collider.add = () => void proxies++;
      new GeneratorItem_CityBlock(i * CELL, j * CELL, world);
      const print = hashFloat(0, instances.join(';')).toFixed(9);
      blocks[`${i},${j}`] = `${instances.length} instances, ${proxies} proxies, ${print}`;
    }
  }
  return blocks;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('city block layout', () => {
  it.each([9746, 6362])(
    'matches the recorded layout for seed %i, regardless of Math.random',
    (seed) => {
      const first = layout(seed, 1);
      expect(first).toMatchSnapshot();
      expect(layout(seed, 2)).toEqual(first);
    },
    30000,
  );

  it('collides with every building and tower, and lets everything go with the block', () => {
    const world = makeWorld();
    const pool = (world.instances = new InstancePool(world.scene));
    const collider = (world.collider = new Collider());
    let towers = 0;
    const blocks = Array.from({ length: 6 }, (_, i) => new GeneratorItem_CityBlock(i * CELL, 0, world));
    for (const block of blocks) {
      towers += block.towers.length;
      for (const placed of [block.planned!, ...block.towers]) {
        expect(collider.meshes).toContain(placed.proxy);
        const [x, , z] = placed.proxy.matrixWorld.elements.slice(12);
        expect([x, z]).toEqual([placed.o.x, placed.o.z]);
      }
    }
    expect(towers).toBeGreaterThan(0);
    for (const block of blocks) block.remove();
    expect(collider.meshes).toEqual([]);
    for (const batches of pool.batches.values())
      for (const batch of batches.values()) expect(batch.handles).toHaveLength(0);
  }, 30000);
});

describe('traffic', () => {
  const cars = (worldSeed: number, randomSeed: number) => {
    const world = makeWorld({ worldSeed });
    seedMathRandom(randomSeed);
    const out = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        for (const car of new GeneratorItem_Traffic(i * CELL, j * CELL, world).cars) {
          out.push(`${describeMesh(car.mesh)} x=${car.x} z=${car.z} v=${car.v.x},${car.v.y}`);
        }
      }
    }
    return out;
  };

  it('spawns the same cars for a world seed regardless of Math.random', () => {
    const a = cars(9746, 1);
    expect(a.length).toBeGreaterThan(0);
    expect(cars(9746, 2)).toEqual(a);
  });
});
