import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { roadsAt } from '../src/generation/roads.ts';
import { CELL_SIZE } from '../src/generation/world.ts';
import { RoadKit } from '../src/classes/RoadKit.ts';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { Collider } from '../src/classes/Collider.ts';
import { GeneratorItem_CityBlock } from '../src/classes/GeneratorItem_CityBlock.ts';
import { GeneratorItem_Traffic } from '../src/classes/GeneratorItem_Traffic.ts';
import { makeWorld } from './helpers.ts';

describe('Cinematic roads', () => {
  it('joins decks and traffic phases at cell boundaries on both axes', () => {
    for (const east of [true, false]) {
      for (let group = -3; group <= 3; group++) {
        let highways = 0;
        for (let i = 0; i < 6; i++) {
          const line = (group * 6 + i) * CELL_SIZE;
          const at = (k: number) =>
            roadsAt(4217, east ? k * CELL_SIZE : line, east ? line : k * CELL_SIZE).filter(
              (r) => r.east === east,
            );
          const roads = at(-1),
            next = at(0);
          expect(roads[0].height).toBe(0);
          expect(roads.length).toBe(next.length);
          for (const [j, road] of roads.entries()) {
            expect(road.end).toBe(next[j].start);
            expect(road.phase).toBe(next[j].phase);
            if (road.height) {
              highways++;
              expect(i % 2).toBe(0);
              expect(road.height).toBe(east ? 26 : 11);
              expect(Math.abs(road.start)).toBeLessThanOrEqual(1);
            }
          }
        }
        expect(highways).toBe(1);
      }
    }
  });

  it('rebuilds the same network after unrelated calls and varies with the seed', () => {
    const first = roadsAt(9746, 0, -2 * CELL_SIZE);
    expect(roadsAt(4217, 0, -2 * CELL_SIZE)).not.toEqual(first);
    expect(roadsAt('9746', 0, -2 * CELL_SIZE)).toEqual(first);
  });

  it('streams both decks with collision proxies, leaving the flight lane open', () => {
    const world = makeWorld();
    const pool = (world.instances = new InstancePool(world.scene));
    world.roads = new RoadKit(world.seed, pool, world.time);
    const collider = new Collider();
    collider.enabled = true;
    world.collider = collider;
    const block = new GeneratorItem_CityBlock(0, -2 * CELL_SIZE, world);
    const traffic = new GeneratorItem_Traffic(0, -2 * CELL_SIZE, world);
    expect(traffic.ground).toHaveLength(4);
    expect(block.detailMeshes).toHaveLength(2);
    // Keep only the real bridge geometry; the test world's buildings are placeholders.
    collider.meshes = block.detailMeshes.slice();
    const hit = (x: number, y: number, z: number) =>
      collider.intersectsSphere(new Vector3(x - 12, y, z - 12 - 2 * CELL_SIZE), 1);
    expect(hit(0, 11, 0)).toBe(true);
    expect(hit(0, 26, 0)).toBe(true);
    expect(hit(0, 20, 0)).toBe(false);
    expect(hit(38, 20, 0)).toBe(false);
    expect(hit(0, 115, 0)).toBe(false);
    traffic.remove();
    block.remove();
    expect(collider.meshes).toHaveLength(0);
    expect(collider.meshesInRange).toHaveLength(0);
    for (const batches of pool.batches.values())
      for (const batch of batches.values()) expect(batch.handles).toHaveLength(0);
  });
});
