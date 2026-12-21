// The city's own collision proxies, far from the origin and streamed in late.
import { describe, it, expect } from 'vitest';
import { Mesh, Vector3 } from 'three';
import { Collider } from '../src/classes/Collider.ts';
import { GeneratorItem_CityBlock } from '../src/classes/GeneratorItem_CityBlock.ts';
import { CELL_SIZE } from '../src/generation/world.ts';
import { makeWorld } from './helpers.ts';

// a block with its proxies in a real collider, and a point on one of its walls
function blockAt(x: number, z: number, collider: Collider) {
  const proxies: Mesh[] = [];
  const context = makeWorld();
  context.collider = {
    add: (mesh: Mesh) => {
      proxies.push(mesh);
      collider.add(mesh);
    },
    remove: (uuid: string) => collider.remove(uuid),
  };
  const block = new GeneratorItem_CityBlock(x, z, context);
  const p = proxies[0].geometry.getAttribute('position');
  const wall = new Vector3();
  for (let i = 0; i < 3; i++) wall.add(new Vector3().fromBufferAttribute(p, i));
  wall.divideScalar(3).applyMatrix4(proxies[0].matrixWorld);
  return { block, wall };
}

describe('collision while streaming', () => {
  for (const cell of [0, 30, -400]) {
    it(`buildings are solid at cell ${cell}`, () => {
      const collider = new Collider();
      collider.enabled = true;
      const { wall } = blockAt(cell * CELL_SIZE, cell * CELL_SIZE, collider);
      expect(collider.intersectsSphere(wall, 1)).toBe(true);
    });
  }

  it('a block built after the camera arrived is solid at once, and gone once removed', () => {
    const collider = new Collider();
    collider.enabled = true;
    const x = 50 * CELL_SIZE;
    collider.intersectsSphere(new Vector3(x + 64, 200, 64), 1); // nothing built here yet
    const { block, wall } = blockAt(x, 0, collider);
    expect(collider.intersectsSphere(wall, 1)).toBe(true);
    block.remove();
    expect(collider.intersectsSphere(wall, 1)).toBe(false);
  });

  it('only gathers meshes near the camera', () => {
    const collider = new Collider();
    blockAt(0, 0, collider);
    blockAt(40 * CELL_SIZE, 0, collider);
    collider.updateMeshesInRange(new Vector3(64, 100, 64));
    expect(collider.meshesInRange.length).toBeGreaterThan(0);
    expect(collider.meshesInRange.length).toBeLessThan(collider.meshes.length);
  });
});
