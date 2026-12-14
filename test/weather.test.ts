import { describe, expect, it } from 'vitest';
import {
  RAIN_LAYERS,
  rainDropPosition,
  rainDrops,
  rainWind,
  sheltersNear,
} from '../src/generation/weather.ts';
import { roadsAt } from '../src/generation/roads.ts';
import { landmarkAt } from '../src/generation/architecture.ts';
import { districtKindAt } from '../src/generation/districts.ts';
import { CELL_SIZE, ROAD_WIDTH, createDistrictNoise } from '../src/generation/world.ts';

describe('rain', () => {
  it('derives drops and wind from the seed alone', () => {
    for (const [i, layer] of RAIN_LAYERS.entries()) {
      const drops = rainDrops(9746, i, layer.count);
      expect(drops).toEqual(rainDrops(9746, i, layer.count));
      expect(drops.length).toBe(layer.count * 4);
      expect(Math.min(...drops)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...drops)).toBeLessThan(1);
    }
    expect(rainDrops(9746, 0, 64)).not.toEqual(rainDrops(9746, 1, 64));
    expect(rainDrops(9746, 0, 64)).not.toEqual(rainDrops(4217, 0, 64));
    expect(rainWind(9746)).toEqual(rainWind('9746'));
  });

  it('anchors every drop in world space, wherever the camera came from', () => {
    const wind = rainWind(9746);
    const { box } = RAIN_LAYERS[0];
    const drops = rainDrops(9746, 0, 200);
    const cameras = [
      { x: 0, y: 30, z: 0 },
      { x: -123456.7, y: 410, z: -98765.4 }, // far negative: a teleport
      { x: 76000, y: 15, z: -3 },
    ];
    for (const time of [0, 13.37, 3600.5]) {
      for (const camera of cameras) {
        for (let i = 0; i < drops.length; i += 4) {
          const drop = drops.subarray(i, i + 4);
          const p = rainDropPosition(drop, box, time, wind, camera);
          // inside the camera's box
          expect(Math.abs(p[0] - camera.x)).toBeLessThanOrEqual(box / 2 + 1e-6);
          expect(Math.abs(p[1] - camera.y)).toBeLessThanOrEqual(box / 2 + 1e-6);
          // on the drop's world lattice: a whole number of periods away
          // from the position seen from the origin
          const q = rainDropPosition(drop, box, time, wind, cameras[0]);
          for (let a = 0; a < 3; a++) {
            const periods = (p[a] - q[a]) / box;
            expect(Math.abs(periods - Math.round(periods))).toBeLessThan(1e-6);
          }
        }
      }
    }
  });

  it('keeps drops in place as the camera moves, away from the box rim', () => {
    const wind = rainWind(4217);
    const { box } = RAIN_LAYERS[1];
    const drops = rainDrops(4217, 1, 400);
    const a = { x: -12, y: 20, z: -62 };
    const b = { x: -9.5, y: 21, z: -66 }; // the next frame of a fast flight
    for (let i = 0; i < drops.length; i += 4) {
      const drop = drops.subarray(i, i + 4);
      const p = rainDropPosition(drop, box, 7, wind, a);
      const q = rainDropPosition(drop, box, 7, wind, b);
      // The shader fades drops out from 0.6 of the half box. Within the
      // visible sphere of both cameras, a drop does not jump.
      const visible = (c: typeof a, r: number[]) =>
        Math.hypot(r[0] - c.x, r[1] - c.y, r[2] - c.z) < 0.95 * (box / 2);
      if (visible(a, p) && visible(b, q)) for (let k = 0; k < 3; k++) expect(q[k]).toBeCloseTo(p[k], 9);
    }
  });
});

describe('rain shelters', () => {
  it('covers every expressway deck near the camera, on both axes', () => {
    for (const seed of [9746, 4217]) {
      for (let cx = -8; cx <= 8; cx++) {
        for (let cz = -8; cz <= 8; cz++) {
          const x = cx * CELL_SIZE,
            z = cz * CELL_SIZE;
          const shelters = sheltersNear(seed, x, z, CELL_SIZE * 1.5);
          for (const s of roadsAt(seed, x, z).filter((r) => r.height)) {
            // the deck's centre line in this cell
            const px = s.east ? x : x - ROAD_WIDTH / 2;
            const pz = s.east ? z - ROAD_WIDTH / 2 : z;
            const cover = shelters.find(
              (h) => Math.abs(px - h.cx) <= h.hx && Math.abs(pz - h.cz) <= h.hz && h.top === s.height,
            );
            expect(cover, `${seed} ${x},${z}`).toBeDefined();
          }
          // and nothing over ordinary streets
          for (const h of shelters) {
            const line = (h.hx < h.hz ? h.cx : h.cz) + ROAD_WIDTH / 2;
            expect(Math.abs(line / CELL_SIZE - Math.round(line / CELL_SIZE))).toBeLessThan(1e-9);
          }
        }
      }
    }
  });

  it('covers the street under skybridges, centred on the road', () => {
    const seed = 9746;
    const noise = createDistrictNoise(seed);
    const districtAt = (x: number, z: number) => districtKindAt(noise, x, z);
    let bridges = 0;
    for (let cx = -12; cx <= 12; cx++) {
      for (let cz = -12; cz <= 12; cz++) {
        const x = cx * CELL_SIZE,
          z = cz * CELL_SIZE;
        for (const p of landmarkAt(seed, x, z, districtAt(x, z)).filter((p) => p.model === 'span')) {
          bridges++;
          const shelters = sheltersNear(seed, p.x, p.z, CELL_SIZE, districtAt).filter((s) => s.top > 30);
          const s = shelters.find((s) => Math.abs(s.top - (p.y + 5)) < 1e-9);
          expect(s).toBeDefined();
          // the span's middle lies over the road between the two lots
          const across = s!.hx > s!.hz ? s!.cx : s!.cz;
          expect(((across + ROAD_WIDTH / 2) / CELL_SIZE) % 1).toBeCloseTo(0, 9);
        }
      }
    }
    expect(bridges).toBeGreaterThan(5);
  });
});
