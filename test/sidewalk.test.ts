import { describe, expect, it } from 'vitest';
import { Raycaster, Mesh, Vector3 } from 'three';
import { ROAD_HALF } from '../src/generation/roads.ts';
import { sidewalkGeometry } from '../src/rendering/sidewalk.ts';
import { CELL_SIZE } from '../src/generation/world.ts';
import { applyQueryParams, userSettings } from '../src/settings.ts';
import { launchAssets } from '../src/assets/manifest.ts';

describe('street foundations', () => {
  const edge = CELL_SIZE / 2 - ROAD_HALF;
  const mesh = new Mesh(sidewalkGeometry());
  const ray = new Raycaster();
  function sample(surface: Mesh, x: number, y: number) {
    ray.set(new Vector3(x, y, 1), new Vector3(0, 0, -1));
    return ray.intersectObject(surface, false)[0]?.point.z;
  }
  it('meets all four road edges and drops the curb at both zebra crossings', () => {
    for (const a of [-1, 1]) {
      expect(sample(mesh, a * (edge - 0.01), 0)).toBeCloseTo(0.22);
      expect(sample(mesh, 0, a * (edge - 0.01))).toBeCloseTo(0.22);
      expect(sample(mesh, a * (edge + 0.01), 0)).toBeUndefined();
      for (const b of [-1, 1]) {
        const zebra = b * (CELL_SIZE / 2 - 11.8);
        expect(sample(mesh, a * (edge - 0.01), zebra)).toBeCloseTo(0.085);
        expect(sample(mesh, zebra, a * (edge - 0.01))).toBeCloseTo(0.085);
        expect(sample(mesh, zebra, a * (edge - 2))).toBeCloseTo(0.22);
      }
    }
  });
  it('fills only the road gaps when the cinematic road kit is absent', () => {
    const full = new Mesh(sidewalkGeometry(true));
    for (let x = -75; x <= 75; x += 3)
      for (let y = -75; y <= 75; y += 3) {
        const curb = sample(mesh, x, y);
        const h = sample(full, x, y);
        if (Math.max(Math.abs(x), Math.abs(y)) > edge) {
          expect(curb).toBeUndefined();
          expect(h).toBeCloseTo(0.08);
        } else {
          expect(curb).toBeDefined();
          expect(h).toBeCloseTo(curb!);
        }
      }
  });
  it('shares the seeded street palette across camera modes and omits the old ground images', () => {
    const settings = { worldSeed: 4217, cinematic: true };
    const drive = launchAssets(settings);
    expect(drive.streetSeed).toBeDefined();
    expect(launchAssets({ ...settings, mode: 'freeroam' }).streetSeed).toBe(drive.streetSeed);
    expect(launchAssets({ ...settings, worldSeed: 42 }).streetSeed).not.toBe(drive.streetSeed);
    expect(launchAssets({ ...settings, architecture: 'legacy' }).streetSeed).toBeUndefined();
    expect(launchAssets({ ...settings, environment: 'day' }).standaloneRoads).toBe(true);
    expect(drive.standaloneRoads).toBe(false);
  });
});

describe('street inspection', () => {
  const defaults = { ...userSettings };
  function parse(search: string) {
    try {
      return { ...applyQueryParams(search) };
    } finally {
      for (const key of Object.keys(userSettings) as (keyof typeof userSettings)[])
        Reflect.deleteProperty(userSettings, key);
      Object.assign(userSettings, defaults);
    }
  }
  it('starts on the pavement, respects custom poses and leaves drive and lab alone', () => {
    expect(parse('?street=1')).toMatchObject({
      mode: 'freeroam',
      street: true,
      view: { alt: 1.85 },
      fov: 68,
    });
    expect(parse('?street=1&at=3,7&alt=4&yaw=-8&fov=55')).toMatchObject({
      view: { x: 3, z: 7, alt: 4, yaw: -8 },
      fov: 55,
    });
    expect(parse('?mode=drive&street=1').street).toBeUndefined();
    expect(parse('?scene=architecture-lab&street=1').street).toBeUndefined();
  });
});
