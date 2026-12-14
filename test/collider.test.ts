import { describe, it, expect } from 'vitest';
import { BoxGeometry, BufferGeometry, Matrix4, Mesh, Object3D, Sphere, Vector3 } from 'three';
import { computeBoundsTree } from 'three-mesh-bvh';
import type { MeshBVH } from 'three-mesh-bvh';
import { Collider } from '../src/classes/Collider.ts';

BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;

function building(x: number, z: number, scaleY: number, rotation: number) {
  const geometry = new BoxGeometry(20, 100, 20);
  geometry.computeBoundsTree();
  const mesh = new Mesh(geometry);
  mesh.position.set(x, 50 * scaleY, z);
  mesh.scale.set(1, scaleY, 1);
  mesh.rotateY(rotation);
  mesh.updateMatrixWorld();
  return mesh;
}

// the original implementation, allocating per mesh
function originalHit(mesh: Mesh, pos: Vector3, rad: number) {
  const obj = new Object3D();
  obj.position.set(pos.x, pos.y, pos.z);
  obj.updateMatrixWorld();
  const m = new Matrix4().copy(mesh.matrixWorld).invert().multiply(obj.matrixWorld);
  const sphere = new Sphere(undefined, rad).applyMatrix4(m);
  return (mesh.geometry.boundsTree as MeshBVH).intersectsSphere(sphere);
}

describe('Collider', () => {
  it('intersectsSphere agrees with the original implementation', () => {
    for (const scaleY of [0.75, 1, 1.4]) {
      const mesh = building(0, 0, scaleY, Math.PI / 2);
      const collider = new Collider();
      collider.enabled = true;
      collider.add(mesh);
      for (let x = -20; x <= 20; x += 0.5) {
        for (const y of [10, 60, 99, 120]) {
          const pos = new Vector3(x, y, 3);
          expect(collider.intersectsSphere(pos, 1)).toBe(originalHit(mesh, pos, 1));
        }
      }
    }
  });

  it('removing an unknown mesh leaves the others alone', () => {
    const collider = new Collider();
    const a = building(0, 0, 1, 0);
    const b = building(100, 0, 1, 0);
    collider.add(a);
    collider.add(b);
    collider.remove('not-a-uuid');
    expect(collider.meshes).toEqual([a, b]);
  });

  it('stops colliding with a removed mesh right away', () => {
    const collider = new Collider();
    collider.enabled = true;
    const a = building(0, 0, 1, 0);
    collider.add(a);
    const nearWall = new Vector3(0, 50, 9.5); // the BVH tests triangles, so touch a face
    expect(collider.intersectsSphere(nearWall, 1)).toBe(true);
    collider.remove(a.uuid);
    expect(collider.intersectsSphere(nearWall, 1)).toBe(false);
  });

  // Removals are marked and the list compacted on the next read.
  const row = () => Array.from({ length: 6 }, (_, i) => building(i * 30, 0, 1, 0));

  it('drops removed meshes from the list and from those in range', () => {
    const collider = new Collider();
    const all = row();
    for (const m of all) collider.add(m);
    collider.updateMeshesInRange(all[0].position);
    expect(collider.meshesInRange).toHaveLength(6);
    collider.remove(all[1].uuid);
    collider.remove(all[4].uuid);
    expect(collider.meshesInRange).not.toContain(all[1]);
    expect(collider.meshes).toEqual([all[0], all[2], all[3], all[5]]);
  });

  it('keeps a mesh that is removed and added again before the list is read', () => {
    const collider = new Collider();
    const all = row();
    for (const m of all) collider.add(m);
    collider.remove(all[2].uuid);
    collider.add(all[2]);
    expect(collider.meshes.filter((m) => m === all[2])).toHaveLength(1);
    expect(collider.meshes).toHaveLength(6);
  });
});
