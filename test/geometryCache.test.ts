import { Matrix4, Scene, Texture } from 'three';
import { expect, it, vi } from 'vitest';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { PlannedKit } from '../src/classes/PlannedKit.ts';

function setup() {
  const texture = new Texture();
  const kit = new PlannedKit(
    9746,
    {
      interiors: texture,
      windows: texture,
      walls: texture,
      metal: texture,
      roof: texture,
      concrete: texture,
    },
    texture,
    { value: 0 },
    true,
  );
  const scene = new Scene();
  const pool = new InstancePool(scene);
  const entry = { family: 'walkup' as const, heightClass: 0, variant: 0 };
  const add = () => pool.add(kit.geometry(entry, 1), kit.material, new Matrix4(), 1);
  return { kit, scene, pool, entry, add };
}

it('protects all live slots, then releases the idle mesh and regenerates identical buffers', () => {
  const { kit, pool, scene, entry, add } = setup();
  const g = kit.geometry(entry, 1);
  const bytes = kit.geometryBytes;
  expect(bytes).toBeGreaterThan(0);
  const a = add(),
    b = add();
  const mesh = a.batch!.mesh;
  const release = vi.spyOn(mesh, 'dispose'),
    dispose = vi.spyOn(g, 'dispose');
  const material = vi.spyOn(kit.material, 'dispose');
  pool.remove(a);
  kit.trim(pool, 0);
  expect(kit.geometryBytes).toBe(bytes);
  expect(dispose).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
  pool.remove(b);
  kit.trim(pool, 0);
  expect(kit.geometryBytes).toBe(0);
  expect(scene.children).toHaveLength(0);
  expect(pool.batches.size).toBe(0);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
  expect(material).not.toHaveBeenCalled();
  const rebuilt = kit.geometry(entry, 1);
  expect(rebuilt).not.toBe(g);
  expect(kit.geometryBytes).toBe(bytes);
  for (const name of Object.keys(g.attributes))
    expect(
      Buffer.from(rebuilt.attributes[name].array.buffer).equals(Buffer.from(g.attributes[name].array.buffer)),
    ).toBe(true);
  expect(rebuilt.index!.array).toEqual(g.index!.array);
});

it('evicts cold detail first, reuses warm entries and limits disposal bursts', () => {
  const { kit, pool, entry } = setup();
  const far = kit.geometry(entry, 0);
  const hot = kit.geometry(entry, 1);
  const cold = kit.geometry({ ...entry, variant: 1 }, 1);
  expect(kit.geometry(entry, 1)).toBe(hot);
  const dispose = vi.spyOn(cold, 'dispose');
  kit.trim(pool, kit.geometryBytes - 1);
  expect(dispose).toHaveBeenCalledOnce();
  expect(kit.geometry(entry, 0)).toBe(far);
  expect(kit.geometry(entry, 1)).toBe(hot);
  kit.geometry({ ...entry, variant: 2 }, 1);
  kit.trim(pool, 0);
  expect(kit.evictions).toBe(3);
  expect(kit.geometryBytes).toBeGreaterThan(0);
  kit.trim(pool, 0);
  expect(kit.geometryBytes).toBe(0);
});

it('shares a build slot between streamed meshes and detail changes', () => {
  const { kit, entry } = setup();
  kit.geometry(entry, 0);
  expect(kit.ready(entry, 0)).toBe(true);
  expect(kit.ready(entry, 1)).toBe(false);
  kit.switchBudget = 1;
  expect(kit.ready(entry, 1)).toBe(true);
});
