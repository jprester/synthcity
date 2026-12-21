import { Raycaster, Matrix4, Sphere, MeshBasicMaterial } from 'three';
import type { Intersection, Mesh, Vector3 } from 'three';
import type { MeshBVH } from 'three-mesh-bvh';

const _inverse = new Matrix4();
const _sphere = new Sphere();

// Sphere collision against building meshes whose geometry has a BVH
// (computeBoundsTree). Only meshes within maxDist of the query are tested; that
// set is refreshed when the query point moves by updateDist.
class Collider {
  enabled = false;
  debug = false;
  rayCaster = new Raycaster();

  // distance optimization
  maxDist = 600;
  updateDist = 160;
  meshesInRange: Mesh[] = [];
  private rangeFrom: { x: number; z: number } | null = null; // where the set was gathered

  // A city block leaving the disc removes a few hundred meshes at once.
  // Removing each from the list (find and splice over every mesh in the
  // city) cost about 4 ms per cell crossing, so removals are marked and
  // the list is compacted once, the next time it is read. Order does not
  // matter: sphere tests return a boolean and raycasts sort by distance.
  private list: Mesh[] = [];
  private removed = new Set<string>();

  get meshes(): Mesh[] {
    if (this.removed.size > 0) {
      const removed = this.removed;
      this.list = this.list.filter((m) => !removed.has(m.uuid));
      removed.clear();
    }
    return this.list;
  }
  set meshes(meshes: Mesh[]) {
    this.list = meshes;
    this.removed.clear();
  }

  add(mesh: Mesh): void {
    // removed and added again before the list was compacted
    if (this.removed.has(mesh.uuid)) void this.meshes;
    this.list.push(mesh);
    // Blocks that stream in after the set was gathered (a respawn far away
    // builds its city a frame later) must be solid right away.
    if (this.rangeFrom && this.isNear(mesh, this.rangeFrom)) this.meshesInRange.push(mesh);
  }

  // By the world matrix: the building proxies set only their matrix, and
  // their position stays at the origin.
  private isNear(mesh: Mesh, from: { x: number; z: number }): boolean {
    const e = mesh.matrixWorld.elements;
    return Math.hypot(e[12] - from.x, e[14] - from.z) < this.maxDist;
  }

  remove(uuid: string): void {
    this.removed.add(uuid);
    const inRange = this.meshesInRange.findIndex((e) => e.uuid === uuid);
    if (inRange != -1) this.meshesInRange.splice(inRange, 1);
  }

  intersectsSphere(pos: Vector3, rad: number): boolean {
    if (!this.enabled) return false;

    this.updateMeshesInRange(pos);

    for (let i = 0; i < this.meshesInRange.length; i++) {
      // the sphere in the mesh's local space
      _inverse.copy(this.meshesInRange[i].matrixWorld).invert();
      _sphere.center.set(pos.x, pos.y, pos.z).applyMatrix4(_inverse);
      _sphere.radius = rad * _inverse.getMaxScaleOnAxis();
      // mesh geometry builds a MeshBVH (computeBoundsTree)
      const hit = (this.meshesInRange[i].geometry.boundsTree as MeshBVH).intersectsSphere(_sphere);
      if (hit) return true;
    }

    return false;
  }

  raycast(origin: Vector3, dir: Vector3): Intersection[] {
    if (!this.enabled) return [];

    // update meshes
    this.updateMeshesInRange(origin);

    // raycast
    this.rayCaster.set(origin, dir);
    return this.rayCaster.intersectObjects(this.meshesInRange);
  }

  updateMeshesInRange(pos: Vector3): void {
    const cell = (v: number) => Math.round(v / this.updateDist);
    const from = this.rangeFrom;
    if (from && cell(pos.x) === cell(from.x) && cell(pos.z) === cell(from.z)) return;
    this.rangeFrom = { x: pos.x, z: pos.z };
    this.meshesInRange = this.meshes.filter((mesh) => this.isNear(mesh, pos));
    if (this.debug) {
      for (const mesh of this.meshesInRange) {
        mesh.material = new MeshBasicMaterial({ color: 0x444444, wireframe: true });
      }
    }
  }
}

export { Collider };
