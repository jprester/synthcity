import { describe, expect, it, vi } from 'vitest';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { BlockFurniture, StreetFurnitureKit } from '../src/classes/StreetFurnitureKit.ts';
import type { WorldContext } from '../src/classes/WorldContext.ts';
import { FAMILY_NAMES } from '../src/generation/buildingFamilies.ts';
import { HEIGHT_CLASSES, VARIANTS, cataloguePlan } from '../src/generation/cityPlan.ts';
import { districtKindAt, type DistrictKind } from '../src/generation/districts.ts';
import {
  CORNER,
  CORRIDOR,
  CURB,
  DEEP,
  KERB,
  MAJOR,
  PROPS,
  PROP_KEYS,
  SIDES,
  pavementPoint,
  streetFurniture,
  transitStopAt,
  type StreetProp,
} from '../src/generation/streetFurniture.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, createDistrictNoise } from '../src/generation/world.ts';
import type { SignLightMap } from '../src/rendering/signLight.ts';
import { makeWorld } from './helpers.ts';

const SEED = 4217;
const KINDS: DistrictKind[] = ['mixed', 'downtown', 'neon', 'industrial', 'residential'];
// 400 blocks round the origin, so half of them at negative coordinates
const BLOCKS = Array.from({ length: 400 }, (_, i) => [
  ((i % 20) - 10) * CELL_SIZE,
  (Math.floor(i / 20) - 10) * CELL_SIZE,
]);
const each = (f: (props: StreetProp[], x: number, z: number, kind: DistrictKind) => void) => {
  for (const kind of KINDS) for (const [x, z] of BLOCKS) f(streetFurniture(SEED, x, z, kind), x, z, kind);
};
const groupOf = (p: StreetProp) => p.id.slice(0, p.id.lastIndexOf(':'));

describe('street furniture', () => {
  it('is the same whatever was generated before, and never asks Math.random', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('world randomness');
    });
    try {
      const forwards = BLOCKS.map(([x, z]) => streetFurniture(SEED, x, z, 'neon'));
      const backwards = [...BLOCKS].reverse().map(([x, z]) => streetFurniture(String(SEED), x, z, 'neon'));
      expect(backwards.reverse()).toEqual(forwards);
      expect(streetFurniture(SEED + 1, 0, 0, 'neon')).not.toEqual(streetFurniture(SEED, 0, 0, 'neon'));
    } finally {
      random.mockRestore();
    }
  });

  it('faces the road on all four sides', () => {
    const half = CITY_BLOCK_SIZE / 2;
    // the west side, as in the handoff: x - 2 + inward, z + 64 + along
    expect(pavementPoint(304, -152, 0, 7, 3)).toEqual([304 - 2 + 3, -152 + 64 + 7]);
    for (const [side, { n, t }] of SIDES.entries()) {
      const [x, z] = pavementPoint(0, 0, side, 0, 0);
      expect([x - half, z - half]).toEqual([n[0] * CURB + 0, n[1] * CURB + 0]);
      // a prop turned to the road has its width along the tangent
      const yaw = Math.atan2(n[0], n[1]);
      expect(Math.cos(yaw)).toBeCloseTo(t[0]);
      expect(-Math.sin(yaw)).toBeCloseTo(t[1]);
    }
    const seen = new Set<number>();
    each((props) => {
      for (const p of props.filter((p) => p.key === 'shelter')) {
        seen.add(p.side);
        expect(Math.sin(p.yaw)).toBeCloseTo(SIDES[p.side].n[0]);
        expect(Math.cos(p.yaw)).toBeCloseTo(SIDES[p.side].n[1]);
      }
    });
    expect(seen.size).toBe(4);
  });

  it('keeps the curb, the corners and the walking corridor clear', () => {
    each((props, x, z) => {
      for (const p of props) {
        // the whole turned footprint, worked out from the world position
        const { n, t } = SIDES[p.side];
        const { width, depth } = PROPS[p.key];
        const dx = p.x - x - CITY_BLOCK_SIZE / 2;
        const dz = p.z - z - CITY_BLOCK_SIZE / 2;
        for (const a of [-width / 2, width / 2])
          for (const b of [-depth / 2, depth / 2]) {
            const px = dx + a * Math.cos(p.yaw) + b * Math.sin(p.yaw);
            const pz = dz - a * Math.sin(p.yaw) + b * Math.cos(p.yaw);
            const d = CURB - (px * n[0] + pz * n[1]);
            const s = px * t[0] + pz * t[1];
            expect(Math.abs(s)).toBeLessThanOrEqual(CURB - CORNER + 1e-6);
            const band = d < CORRIDOR[0] ? KERB : DEEP;
            expect(d, p.id).toBeGreaterThanOrEqual(band[0] - 1e-6);
            expect(d, p.id).toBeLessThanOrEqual(band[1] + 1e-6);
          }
      }
    });
    expect(KERB[1]).toBeLessThan(CORRIDOR[0]);
    expect(CORRIDOR[1]).toBeLessThan(DEEP[0]);
    expect(CORRIDOR[1] - CORRIDOR[0]).toBeGreaterThanOrEqual(2);
    expect(KERB[1]).toBeLessThan(1.68 - 0.55); // the utility covers' centre line and radius
  });

  it('overlaps nothing and leaves gaps to pass between groups', () => {
    each((props) => {
      for (const [i, a] of props.entries())
        for (const b of props.slice(i + 1)) {
          if (a.side !== b.side || a.d1 <= b.d0 || b.d1 <= a.d0) continue;
          const gap = Math.max(a.s0 - b.s1, b.s0 - a.s1);
          expect(gap, `${a.id} ${b.id}`).toBeGreaterThanOrEqual(groupOf(a) === groupOf(b) ? -1e-6 : 1);
        }
      // nothing at the curb in front of a shelter
      for (const stop of props.filter((p) => p.key === 'shelter'))
        for (const p of props)
          if (p.side === stop.side && p.d0 < CORRIDOR[0])
            expect(p.s1 <= stop.s0 || p.s0 >= stop.s1, p.id).toBe(true);
      expect(new Set(props.map((p) => p.id)).size).toBe(props.length);
      expect(props.length).toBeLessThan(120);
    });
  });

  it('stays in front of every building, at street level', () => {
    let reach = 0;
    for (const family of FAMILY_NAMES)
      for (let heightClass = 0; heightClass < HEIGHT_CLASSES[family].length; heightClass++)
        for (let variant = 0; variant < VARIANTS; variant++) {
          const plan = cataloguePlan(SEED, { family, heightClass, variant });
          const low = [
            ...plan.solids,
            ...plan.tiers.map((t) => ({ ...t.rect, y0: t.y0 })),
            ...plan.cylinders.map((c) => {
              const r = Math.max(c.r0, c.r1);
              const [lx, lz] = [c.axis === 'x' ? c.length : 0, c.axis === 'z' ? c.length : 0];
              return {
                x0: c.x - r,
                x1: c.x + lx + r,
                z0: c.z - r,
                z1: c.z + lz + r,
                y0: c.axis === 'y' ? c.y : c.y - r,
              };
            }),
          ].filter((b) => b.y0 < 3.3);
          for (const b of low) reach = Math.max(reach, b.x1, -b.x0, b.z1, -b.z0);
        }
    expect(reach).toBeGreaterThan(40);
    expect(CURB - reach).toBeGreaterThan(DEEP[1] + 1);
  }, 60000);

  it('suits the district and leaves some sides empty', () => {
    const count = new Map(KINDS.map((k) => [k, {} as Record<string, number>]));
    const empty = new Map(KINDS.map((k) => [k, 0]));
    each((props, _x, _z, kind) => {
      const c = count.get(kind)!;
      for (const p of props) c[p.key] = (c[p.key] ?? 0) + 1;
      for (let side = 0; side < 4; side++)
        if (!props.some((p) => p.side === side)) empty.set(kind, empty.get(kind)! + 1);
    });
    const of = (kind: DistrictKind, key: string) => count.get(kind)![key] ?? 0;
    for (const other of KINDS.filter((k) => k !== 'neon'))
      expect(of('neon', 'vending')).toBeGreaterThan(1.5 * of(other, 'vending'));
    for (const other of KINDS.filter((k) => k !== 'industrial')) {
      expect(of('industrial', 'cabinet')).toBeGreaterThan(2 * of(other, 'cabinet'));
      expect(of('industrial', 'bench')).toBeLessThan(0.3 * of(other, 'bench'));
      expect(of('industrial', 'shelter')).toBeLessThan(of(other, 'shelter'));
    }
    for (const kind of KINDS) {
      expect(empty.get(kind)! / (4 * BLOCKS.length)).toBeGreaterThan(0.04);
      expect(empty.get(kind)! / (4 * BLOCKS.length)).toBeLessThan(0.4);
      expect(of(kind, 'shelter') / BLOCKS.length).toBeLessThan(1);
    }
  });

  it('spaces the stops three blocks apart along a street', () => {
    let routes = 0;
    for (let line = -12; line < 12; line++)
      for (const side of [0, 1, 2, 3]) {
        const stops = Array.from({ length: 12 }, (_, i) => i - 6).filter((i) =>
          side < 2
            ? transitStopAt(SEED, line * CELL_SIZE, i * CELL_SIZE, side)
            : transitStopAt(SEED, i * CELL_SIZE, line * CELL_SIZE, side),
        );
        if (stops.length === 0) continue;
        routes++;
        expect(stops.length).toBe(4);
        expect(stops.slice(1).every((s, i) => s - stops[i] === 3)).toBe(true);
      }
    expect(routes).toBeGreaterThan(30);
    expect(routes).toBeLessThan(80);
    // the two pavements of one road agree that it has a route
    const has = (x: number, side: number) =>
      Array.from({ length: 3 }, (_, i) => transitStopAt(SEED, x, i * CELL_SIZE, side)).some(Boolean);
    for (let i = -8; i < 8; i++) expect(has(i * CELL_SIZE, 1)).toBe(has((i + 1) * CELL_SIZE, 0));
  });
});

describe('street furniture meshes', () => {
  const kit = new StreetFurnitureKit({ value: 0 }, 1);

  it('fits every mesh in its footprint, standing on the pavement', () => {
    for (const key of PROP_KEYS)
      for (const detail of MAJOR.includes(key) ? ([0, 1] as const) : ([1] as const)) {
        const g = kit.geometry(key, detail);
        g.computeBoundingBox();
        const box = g.boundingBox as Box3;
        const { width, depth, height } = PROPS[key];
        expect(box.max.x, key).toBeLessThanOrEqual(width / 2 + 1e-3);
        expect(-box.min.x, key).toBeLessThanOrEqual(width / 2 + 1e-3);
        expect(box.max.z, key).toBeLessThanOrEqual(depth / 2 + 1e-3);
        expect(-box.min.z, key).toBeLessThanOrEqual(depth / 2 + 1e-3);
        expect(box.max.y, key).toBeLessThanOrEqual(height + 1e-3);
        expect(box.min.y, key).toBeGreaterThanOrEqual(0);
        expect(box.min.y, key).toBeLessThan(0.06);
        expect(g.getIndex()!.count / 3).toBeLessThan(detail ? 900 : 160);
        expect(Array.from(g.getAttribute('normal').array).every(Number.isFinite)).toBe(true);
      }
  });

  // a real pool and a light map that counts
  function world() {
    const pool = new InstancePool({ add() {}, remove() {} });
    const lights = new Set<number>();
    let next = 1;
    const context: WorldContext = {
      ...makeWorld({ worldSeed: SEED }),
      instances: pool,
      furniture: new StreetFurnitureKit({ value: 0 }, 1),
      signLights: {
        add: () => (lights.add(next), next++),
        remove: (id: number) => void lights.delete(id),
      } as unknown as SignLightMap,
    };
    const active = () => {
      let n = 0;
      for (const byMaterial of pool.batches.values())
        for (const batch of byMaterial.values()) n += batch.handles.length;
      return n;
    };
    return { pool, lights, context, active, camera: context.player.camera.position };
  }

  it('comes and goes with the distance and the preset, and lets everything go', () => {
    const { pool, lights, context, active, camera } = world();
    camera.set(0, 2, 5000);
    const block = new BlockFurniture(0, 0, context);
    const props = streetFurniture(SEED, 0, 0, districtKindAt(createDistrictNoise(SEED), 0, 0));
    const major = props.filter((p) => MAJOR.includes(p.key)).length;
    const at = (z: number) => {
      camera.set(64, 2, z);
      block.update();
      return [block.level, active(), lights.size];
    };
    const south = CITY_BLOCK_SIZE / 2 + CURB;
    // each prop and its shadow, and the far version of the large ones
    const near = [2, props.length * 2 + major, 1];
    const far = [1, major, 1];
    const lit = [0, 0, 1]; // only its light, for as far as the light map reaches
    const gone = [0, 0, 0];
    expect(major).toBeGreaterThan(0);
    expect([block.level, active(), lights.size]).toEqual(gone);
    for (let pass = 0; pass < 2; pass++) {
      expect(at(south + 275)).toEqual(lit);
      expect(at(south + 255)).toEqual(far);
      expect(at(south + 145)).toEqual(far);
      expect(at(south + 125)).toEqual(near);
      expect(at(south + 145)).toEqual(near); // hysteresis
      expect(at(south + 170)).toEqual(far);
      expect(at(south + 310)).toEqual(far);
      expect(at(south + 330)).toEqual(lit);
      expect(at(south + 800)).toEqual(gone);
    }
    // standing on the far curb counts as near, though the lot's centre is far
    expect(at(south + 3)).toEqual(near);
    // a preset change swaps, never doubles
    context.furniture!.setDetailScale(0.55);
    expect(at(south + 100)).toEqual(far);
    context.furniture!.setDetailScale(1.4);
    expect(at(south + 100)).toEqual(near);
    // a teleport, then unloading at any level
    expect(at(90000)).toEqual(gone);
    for (const z of [south + 10, south + 300, 90000]) {
      at(z);
      block.remove();
      expect([active(), lights.size]).toEqual([0, 0]);
    }
    // height counts too
    camera.set(64, 400, 64);
    block.update();
    expect(block.level).toBe(0);
    // no batch per prop: one for each mesh, and the shadows
    expect(pool.batches.size).toBeLessThanOrEqual(PROP_KEYS.length + MAJOR.length + 1);
    pool.cull(new PerspectiveCamera());
  });

  it('keeps the light on the pavement', () => {
    const { context, camera } = world();
    const out: number[] = [];
    context.signLights = {
      add: (l: Float32Array) => (out.push(...l), 1),
      remove() {},
    } as unknown as SignLightMap;
    camera.copy(new Vector3(64, 2, 64));
    for (let i = 0; i < 12; i++) new BlockFurniture(i * CELL_SIZE, 0, context);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length % 11).toBe(0);
    for (let k = 0; k < out.length; k += 11) {
      const cx = Math.round((out[k] - 64) / CELL_SIZE) * CELL_SIZE + 64;
      const cz = Math.round((out[k + 1] - 64) / CELL_SIZE) * CELL_SIZE + 64;
      const [x0, z0, x1, z1] = out.slice(k + 7, k + 11);
      expect(Math.max(cx - x0, x1 - cx, cz - z0, z1 - cz)).toBeLessThan(CURB);
      expect(Math.min(x1 - x0, z1 - z0)).toBeLessThan(10);
    }
  });
});
