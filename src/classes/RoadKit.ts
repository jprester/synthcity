import { BoxGeometry, Float32BufferAttribute, Matrix4, Mesh, PlaneGeometry, Sphere, Vector3 } from 'three';
import type { BufferGeometry, Material } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { ROAD_HALF, STREET_HEIGHT, roadsAt, type RoadSegment } from '../generation/roads.ts';
import { CELL_SIZE } from '../generation/world.ts';
import type { Seed } from '../hash.ts';
import { roadMaterial } from '../rendering/roads.ts';
import type { InstanceHandle, InstancesLike } from './WorldContext.ts';

// Geometry is built once per road type. Each part carries a surface ID,
// plus the lane and slot for cars or the signal direction for stoplights.
class Parts {
  items: BufferGeometry[] = [];
  add(g: BufferGeometry, id: number, lane = 0, slot = 0) {
    const data = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < data.length; i += 3) data.set([id, lane, slot], i);
    g.setAttribute('part', new Float32BufferAttribute(data, 3));
    this.items.push(g);
  }
  box(id: number, x: number, y: number, z: number, w: number, h: number, d: number, axis = 0) {
    this.add(new BoxGeometry(w, h, d).translate(x, y, z), id, axis);
  }
  merge() {
    return mergeGeometries(this.items);
  }
}

// A box without its +y face (BoxGeometry faces: +x, -x, +y, -y, +z, -z;
// six indices each).
function withoutTop(box: BoxGeometry): BufferGeometry {
  const index = Array.from(box.getIndex()!.array);
  box.setIndex([...index.slice(0, 12), ...index.slice(18)]);
  box.clearGroups();
  return box;
}

function street(east: boolean) {
  const parts = new Parts();
  parts.add(new PlaneGeometry(2 * ROAD_HALF, CELL_SIZE).rotateX(-Math.PI / 2), 0);
  for (const side of [-1, 1]) {
    for (const z of [-38, 38]) {
      parts.box(1, side * 9.4, 3.2, z, 0.17, 6.4, 0.17);
      parts.box(1, side * 8.6, 6.4, z, 1.8, 0.18, 0.38);
      parts.box(4, side * 8.2, 6.28, z, 0.92, 0.16, 0.34);
    }
    // One pair per approach, facing the incoming lane.
    const x = side * 9.5,
      z = -side * 14;
    parts.box(1, x, 2.1, z, 0.17, 4.2, 0.17);
    parts.box(1, x, 4.1, z, 0.66, 1.2, 0.38);
    parts.box(5, x, 4.1, z - side * 0.22, 0.43, 0.43, 0.1, east ? -1 : 1);
  }
  return parts.merge();
}

function expressway(height: number) {
  const parts = new Parts();
  parts.add(new PlaneGeometry(15.6, CELL_SIZE).rotateX(-Math.PI / 2), 0);
  // The deck body has no top face: the pavement above is the deck's only top
  // surface. With the body's own top 2.5 cm below it, the two depth-fought
  // at a distance (drive camera near plane 0.15, 24-bit depth) and the dark
  // top hid the light pools along whole segments for a frame.
  parts.add(withoutTop(new BoxGeometry(15.6, 1.55, CELL_SIZE).translate(0, -0.8, 0)), 1);
  for (const side of [-1, 1]) {
    parts.box(1, side * 7.65, 0.43, 0, 0.32, 0.94, CELL_SIZE);
    parts.box(2, side * 7.65, 0.94, 0, 0.26, 0.1, CELL_SIZE);
    for (let i = -4; i < 4; i++) parts.box(3, side * 7.84, 0.23, (i + 0.5) * 19, 0.08, 0.28, 2.4);
    // Pylons straddle the traffic lanes and leave the flight corridor open.
    const z = side * 38;
    for (const edge of [-1, 1]) parts.box(1, edge * 8.15, -height / 2, z, 1.1, height - 0.1, 2.3);
    parts.box(1, 0, -1.85, z, 17.4, 0.8, 2.5);
    parts.box(4, 0, -2.3, z, 9, 0.12, 0.27);
  }
  const geometry = parts.merge();
  geometry.boundsTree = new MeshBVH(geometry);
  return geometry;
}

function vehicles(elevated: boolean) {
  const parts = new Parts();
  for (const lane of [-5.4, -1.9, 1.9, 5.4]) {
    for (let slot = elevated ? -4 : -2; slot <= (elevated ? 3 : 2); slot++) {
      const add = (g: BufferGeometry, id: number) => {
        if (lane < 0) g.rotateY(Math.PI);
        parts.add(g.translate(lane, 0, 0), id, lane, slot);
      };
      add(new BoxGeometry(1.94, 0.76, 4.4).translate(0, 0.52, 0), 0);
      const cabin = new BoxGeometry(1.72, 0.52, 2.75);
      const points = cabin.getAttribute('position');
      for (let i = 0; i < points.count; i++) {
        if (points.getY(i) > 0)
          points.setXYZ(i, points.getX(i) * 0.88, points.getY(i), points.getZ(i) * 0.62);
      }
      // The roof panel and the lamps are painted onto the cabin top and
      // the body's end faces in the shader. As separate planes 0.01 off
      // those faces they z-fought at a distance (the drive camera's near
      // plane is 0.15), and whole rows of cars flickered.
      add(cabin.translate(0, 1.14, -0.24), 1);
    }
  }
  const geometry = parts.merge();
  // Include all positions the vertex shader can reach during a cycle.
  geometry.boundingSphere = new Sphere(new Vector3(), CELL_SIZE / 2 + 10); // drift and long trucks
  return geometry;
}

function transform(s: RoadSegment) {
  const mid = (s.start + s.end) / 2;
  const bend = (s.end - s.start) / CELL_SIZE;
  const matrix = new Matrix4().makeRotationY(s.east ? Math.PI / 2 : 0);
  matrix.multiply(new Matrix4().makeShear(0, 0, 0, 0, bend, 0));
  return matrix.setPosition(s.x + (s.east ? 0 : mid), s.height || STREET_HEIGHT, s.z - (s.east ? mid : 0));
}

export class RoadKit {
  readonly streets = [street(false), street(true)];
  readonly decks = new Map([
    [11, expressway(11)],
    [26, expressway(26)],
  ]);
  readonly cars = [vehicles(false), vehicles(true)];
  readonly asphalt: Material;
  readonly paint: Material;
  constructor(
    readonly seed: Seed,
    readonly pool: InstancesLike,
    time: { readonly value: number },
    streetSeed = 0,
  ) {
    this.asphalt = roadMaterial(time, false, streetSeed);
    this.paint = roadMaterial(time, true, streetSeed);
  }

  // The city disc owns infrastructure. The smaller traffic disc owns car
  // meshes. Pavement light pools remain visible beyond the mesh cutoff.
  add(x: number, z: number, handles: InstanceHandle[], colliders?: Mesh[]) {
    const segments = roadsAt(this.seed, x, z);
    const crossPhase = segments.find((s) => s.east && !s.height)!.phase;
    for (const s of segments) {
      const matrix = transform(s);
      const data = [s.phase, Number(!!s.height), Number(s.east), s.tint, crossPhase];
      if (!colliders) {
        handles.push(this.pool.add(this.cars[s.height ? 1 : 0], this.paint, matrix, undefined, data));
        continue;
      }
      const geometry = s.height ? this.decks.get(s.height)! : this.streets[Number(s.east)];
      handles.push(this.pool.add(geometry, this.asphalt, matrix, undefined, data));
      if (s.height) {
        const proxy = new Mesh(geometry, this.asphalt);
        proxy.matrixAutoUpdate = false;
        proxy.matrix.copy(matrix);
        proxy.position.setFromMatrixPosition(matrix);
        proxy.updateMatrixWorld(true);
        colliders.push(proxy);
      }
    }
  }
}
