import { markRoofFaces } from '../rendering/windowLighting.ts';
import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Mesh, Shape } from 'three';
import type { BufferGeometry, MeshPhongMaterial, Texture } from 'three';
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
  // Project before tapering so jambs follow the lean. These atlases have
  // eight floors and repeat four times in V. End on a complete floor at
  // the louver, which covers the top five metres of each chamfered shaft.
  const uv = geometry.getAttribute('uv');
  const face = geometry.getAttribute('normal');
  const visibleHeight = part.shape === 'chamfer' && part.finish === 'glass' ? h - 5 : h;
  const floors = Math.max(1, Math.round(visibleHeight / 4.2));
  for (let i = 0; i < points.count; i++) {
    const glass = part.finish === 'glass' && Math.abs(face.getY(i)) < 0.55;
    const nx = face.getX(i),
      nz = face.getZ(i);
    const along = points.getX(i) * nz - points.getZ(i) * nx;
    const width = Math.max(58, Math.abs(nz) * w + Math.abs(nx) * d);
    uv.setXY(
      i,
      (glass ? 0.25 : 0.75) + (0.47 * along) / width,
      ((points.getY(i) + h / 2) * floors) / (32 * visibleHeight),
    );
  }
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
  geometry.setAttribute(
    'finish',
    new Float32BufferAttribute(new Float32Array(points.count).fill(finishes[part.finish]), 1),
  );
  return geometry.rotateX(part.pitch).translate(x, y + h / 2, z);
}

const profiles: Record<Structure, string> = {
  needle: '08',
  gateway: '01',
  terraces: '10',
  refinery: '09',
  plant: '09',
  span: '10',
  service: '09',
};

// One instanced draw per visible archetype, including its illuminated trim.
// The merged shell is also the collision proxy, preserving the open spans.
export class ArchitectureKit {
  readonly shapes = new Map<Structure, BufferGeometry>();
  private readonly materials = new Map<string, MeshPhongMaterial>();
  constructor(
    private readonly time: { readonly value: number },
    private readonly facade: (id: string) => MeshPhongMaterial,
    private readonly city: Texture,
  ) {}
  build(o: StructurePlacement): Mesh<BufferGeometry, MeshPhongMaterial> {
    const id = profiles[o.model];
    let material = this.materials.get(id);
    if (!material) {
      material = architectureMaterial(this.time, this.facade(id), this.city);
      this.materials.set(id, material);
    }
    let geometry = this.shapes.get(o.model);
    if (!geometry) {
      geometry = mergeGeometries(structureParts(o.model).map(component));
      markRoofFaces(geometry);
      geometry.boundsTree = new MeshBVH(geometry);
      this.shapes.set(o.model, geometry);
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.set(o.x, o.y, o.z);
    mesh.scale.y = o.scaleY;
    mesh.rotation.y = o.yaw;
    return mesh;
  }
}
