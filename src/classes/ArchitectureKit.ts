import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Mesh, Shape } from 'three';
import type { BufferGeometry, Material, Texture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { structureParts, type Finish, type Part } from '../generation/structureParts.ts';
import type { Structure, StructurePlacement } from '../generation/architecture.ts';
import { architectureMaterial } from '../rendering/architecture.ts';

const finishes: Record<Finish, number> = {
  steel: 0,
  glass: 1,
  louver: 2,
  accent: 3,
  red: 4,
  lamp: 5,
  amber: 6,
  passage: 7,
};

function component(part: Part): BufferGeometry {
  const { w, h, d, x, y, z } = part;
  let geometry: BufferGeometry;
  if (part.shape === 'chamfer') {
    const a = w / 2,
      b = d / 2,
      k = Math.min(a, b) * 0.24;
    const profile = new Shape();
    profile.moveTo(-a + k, -b);
    profile.lineTo(a - k, -b);
    profile.lineTo(a, -b + k);
    profile.lineTo(a, b - k);
    profile.lineTo(a - k, b);
    profile.lineTo(-a + k, b);
    profile.lineTo(-a, b - k);
    profile.lineTo(-a, -b + k);
    profile.closePath();
    geometry = new ExtrudeGeometry(profile, { depth: h, bevelEnabled: false })
      .rotateX(-Math.PI / 2)
      .translate(0, -h / 2, 0);
  } else {
    geometry = (
      part.shape === 'round' ? new CylinderGeometry(w / 2, w / 2, h, 12) : new BoxGeometry(w, h, d)
    ).toNonIndexed();
  }
  const points = geometry.getAttribute('position');
  if (part.taper !== 1 || part.lean !== 0) {
    for (let i = 0; i < points.count; i++) {
      const t = points.getY(i) / h + 0.5;
      const scale = 1 + (part.taper - 1) * t;
      points.setXYZ(i, points.getX(i) * scale + t * part.lean, points.getY(i), points.getZ(i) * scale);
    }
  }
  // Flat facet normals keep cylindrical panel coordinates stable.
  if (part.shape === 'round' || part.taper !== 1 || part.lean !== 0) geometry.computeVertexNormals();
  // Preserve the fixture's own cross-section after merging the parts.
  // The long coordinate is in metres, the short one runs from -1 to 1.
  const rail = new Float32Array(points.count * 2);
  if (
    part.finish === 'accent' ||
    part.finish === 'amber' ||
    part.finish === 'lamp' ||
    part.finish === 'red'
  ) {
    const normals = geometry.getAttribute('normal');
    const vertical = h > Math.max(w, d);
    for (let i = 0; i < points.count; i++) {
      const ax = normals.getZ(i),
        az = -normals.getX(i);
      const t = points.getY(i) / h + 0.5;
      const along = (points.getX(i) - t * part.lean) * ax + points.getZ(i) * az;
      const faceWidth = Math.hypot(w * ax, d * az) * (1 + t * (part.taper - 1)) || 1;
      if (part.finish === 'red') {
        // Beacons use both normalized axes for the lens and its metal rim.
        rail[2 * i] = (2 * along) / faceWidth;
        rail[2 * i + 1] = 2 * t - 1;
        continue;
      }
      rail[2 * i] = vertical ? points.getY(i) : along;
      rail[2 * i + 1] = vertical ? (2 * along) / faceWidth : 2 * t - 1;
    }
  }
  geometry.setAttribute('rail', new Float32BufferAttribute(rail, 2));
  geometry.deleteAttribute('uv');
  geometry.setAttribute(
    'finish',
    new Float32BufferAttribute(new Float32Array(points.count).fill(finishes[part.finish]), 1),
  );
  return geometry.rotateX(part.pitch).translate(x, y + h / 2, z);
}

// One instanced draw per visible archetype, including its illuminated trim.
// The merged shell is also the collision proxy, preserving the open spans.
export class ArchitectureKit {
  readonly shapes = new Map<Structure, BufferGeometry>();
  readonly material: Material;
  constructor(time: { readonly value: number }, panels: Texture, city: Texture) {
    this.material = architectureMaterial(time, panels, city);
  }
  build(o: StructurePlacement): Mesh<BufferGeometry, Material> {
    let geometry = this.shapes.get(o.model);
    if (!geometry) {
      geometry = mergeGeometries(structureParts(o.model).map(component));
      geometry.boundsTree = new MeshBVH(geometry);
      this.shapes.set(o.model, geometry);
    }
    const mesh = new Mesh(geometry, this.material);
    mesh.position.set(o.x, o.y, o.z);
    mesh.scale.y = o.scaleY;
    mesh.rotation.y = o.yaw;
    return mesh;
  }
}
