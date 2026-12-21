import { catalogueKey, cataloguePlan, HEIGHT_CLASSES } from '../src/generation/cityPlan.ts';
import { towersAt } from '../src/generation/cityBlock.ts';
import { CELL_SIZE, createDistrictNoise } from '../src/generation/world.ts';
import { makePlannedKit } from './helpers.ts';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { planPrototype } from '../src/generation/families/prototypes.ts';
import { buildBuildingGeometry } from '../src/classes/BuildingKit.ts';
import { labSettings } from '../src/settings.ts';

describe.each(['bastion', 'exchange'] as const)('%s prototype', (model) => {
  it('supports lab selection and builds finite geometry throughout the lab height range', () => {
    expect(labSettings(new URLSearchParams()).prototype).toBeUndefined();
    expect(labSettings(new URLSearchParams({ prototype: model })).prototype).toBe(model);
    for (const floors of [32, 67, 120]) {
      const input = {
        seed: 9746,
        lotX: 64,
        lotZ: 64,
        family: 'colossus' as const,
        width: 112,
        depth: 112,
        overrides: { floors },
      };
      const p = planPrototype(input, model);
      expect(p).toEqual(planPrototype(input, model));
      expect(p.floors).toHaveLength(floors);
      expect(p.zones.reduce((sum, z) => sum + z.floors, 0)).toBe(floors);
      expect(p.tiers.every((t) => t.y1 > t.y0)).toBe(true);
      expect(p.solids.every((s) => s.y1 > s.y0 && s.x1 > s.x0 && s.z1 > s.z0)).toBe(true);
      expect(p.bounds.x1).toBeLessThan(44);
      expect(p.prisms.some((s) => s.tag === (model === 'bastion' ? 'haunch' : 'girder'))).toBe(true);
      for (const detail of [-1, 1]) {
        const g = buildBuildingGeometry(p, detail);
        expect(g.attributes.position.array.every(Number.isFinite)).toBe(true);
        g.dispose();
      }
    }
  });
});

it('keeps landmarks rare, separated and within their original colossus lots', () => {
  const seen = new Set<string>();
  let total = 0;
  const counts = { bastion: 0, exchange: 0 };
  for (const seed of [9746, 4217, 6362]) {
    const noise = createDistrictNoise(seed);
    for (let i = -16; i < 16; i++)
      for (let j = -16; j < 16; j++) {
        const towers = towersAt(seed, noise, i * CELL_SIZE, j * CELL_SIZE);
        total += towers.length;
        for (const t of towers) {
          if (!t.landmark) continue;
          counts[t.landmark]++;
          expect(towers).toHaveLength(1);
          expect(t.family).toBe('colossus');
          expect(t.heightClass).toBeLessThan(2);
          for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++) expect(seen.has([seed, i + dx, j + dz].join())).toBe(false);
          seen.add([seed, i, j].join());
          const plan = cataloguePlan(seed, t);
          const b = plan.bounds;
          expect(Math.max(-b.x0, b.x1, -b.z0, b.z1)).toBeLessThan(44);
          expect(plan.floors.length).toBe(HEIGHT_CLASSES.colossus[t.heightClass]);
        }
      }
  }
  expect(counts.bastion).toBeGreaterThan(0);
  expect(counts.exchange).toBeGreaterThan(0);
  expect(seen.size / total).toBeLessThan(0.01);
});

it('caches the models separately and collides with projecting shells and braces', () => {
  const kit = makePlannedKit(9746);
  const material = new MeshBasicMaterial();
  try {
    const entry = { family: 'colossus' as const, heightClass: 0, variant: 0 };
    const keys = new Set([catalogueKey(entry)]);
    for (const landmark of ['bastion', 'exchange'] as const) {
      const e = { ...entry, landmark };
      keys.add(catalogueKey(e));
      const p = kit.plan(e);
      const mesh = new Mesh(kit.collision(e), material);
      const hit = (x: number, y: number) =>
        new Raycaster(new Vector3(x, y, 60), new Vector3(0, 0, -1)).intersectObject(mesh)[0]?.point.z;
      if (landmark === 'bastion') {
        const shell = p.solids.find((s) => s.tag === 'shell')!;
        expect(hit((shell.x0 + shell.x1) / 2, (shell.y0 + shell.y1) / 2)).toBeCloseTo(shell.z1);
      } else {
        const girder = p.prisms.find((s) => s.tag === 'girder')!;
        const x = girder.profile.reduce((sum, v) => sum + v[0], 0) / 4;
        const y = girder.profile.reduce((sum, v) => sum + v[1], 0) / 4;
        expect(hit(x, y)).toBeGreaterThanOrEqual(girder.a0);
      }
    }
    expect(keys.size).toBe(3);
  } finally {
    kit.dispose();
    material.dispose();
  }
});
