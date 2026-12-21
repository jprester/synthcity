import { computeBoundsTree } from 'three-mesh-bvh';
import { BufferGeometry, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { Texture, Raycaster, Mesh, Vector3 } from 'three';
import { FACES } from '../src/generation/planContext.ts';
import { PlannedKit } from '../src/classes/PlannedKit.ts';
import { perimeter } from '../src/classes/BuildingKit.ts';
import { ROLES } from '../src/generation/buildingFamilies.ts';

BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;

describe.each(['drum', 'galleria'] as const)('%s footprint', (family) => {
  it('joins quarter seams, keeps glass off caps and leaves cut corners flyable', () => {
    const texture = new Texture();
    const kit = new PlannedKit(
      9746,
      {
        interiors: texture,
        windows: texture,
        walls: texture,
        metal: texture,
        concrete: texture,
        roof: texture,
      },
      texture,
      { value: 0 },
      true,
    );
    const entry = { family, variant: 0, heightClass: 1 };
    const plan = kit.plan(entry);
    for (const tier of plan.tiers.filter((t) => t.radius)) {
      const paths = FACES.map((face) => perimeter(tier, face));
      paths.forEach((path, i) => {
        const next = paths[(i + 1) % 4][0];
        expect(path.at(-1)![0]).toBeCloseTo(next[0], 6);
        expect(path.at(-1)![1]).toBeCloseTo(next[1], 6);
      });
    }
    const tier = plan.tiers.find((t) => t.kind === 'section')!;
    const { x0, x1, z1 } = tier.rect;
    const mesh = new Mesh(kit.collision(entry), new MeshBasicMaterial());
    const ray = (x: number) =>
      new Raycaster(
        new Vector3(x, (tier.y0 + tier.y1) / 2, z1 + 2),
        new Vector3(0, 0, -1),
        0,
        4,
      ).intersectObject(mesh);
    expect(ray(x1 - 0.1)).toHaveLength(0);
    expect(ray((x0 + x1) / 2).length).toBeGreaterThan(0);
    for (const detail of [0, 1] as const) {
      const { normal, aRole, position, aUv } = kit.geometry(entry, detail).attributes;
      expect(position.array.every(Number.isFinite)).toBe(true);
      expect(aUv.array.every(Number.isFinite)).toBe(true);
      let curved = 0,
        invalid = 0;
      for (let i = 0; i < normal.count; i++) {
        if (aRole.getX(i) !== ROLES.glass) continue;
        if (Math.abs(normal.getY(i)) > 0.001) invalid++;
        if (Math.abs(normal.getX(i) * normal.getZ(i)) > 0.1) curved++;
      }
      expect(curved).toBeGreaterThan(0);
      expect(invalid).toBe(0);
    }
    mesh.material.dispose();
    kit.dispose();
    texture.dispose();
  });
});
