// Wall signs: placed on a plan's sign walls at the art's own shape, big
// screens on tall buildings, posters in the middle, never overlapping. Shop
// neon is covered in plannedSigns.test.ts.
import { describe, it, expect } from 'vitest';
import { SIGN_LAYOUT, placeSigns, signsOverlap } from '../src/generation/signs.ts';
import type { SignObject } from '../src/generation/signs.ts';
import { FAMILY_NAMES } from '../src/generation/buildingFamilies.ts';
import {
  HEIGHT_CLASSES,
  cachedSignWalls,
  catalogueKey,
  cataloguePlan,
  type CatalogueEntry,
} from '../src/generation/cityPlan.ts';
import type { BuildingPlan } from '../src/generation/buildingPlan.ts';
import { generateHybridBlock } from '../src/generation/hybridCity.ts';
import { DISTRICT_STYLES } from '../src/generation/districts.ts';
import { AD_ATLASES, artRect } from '../src/rendering/adArt.ts';
import { CELL_SIZE, createDistrictNoise } from '../src/generation/world.ts';

const SEED = 9746;
const SCALE = 0.7; // the tall city's slender towers
const EPS = 1e-6;

// the lowest and tallest plan of every family, turned each way, in a
// sign-heavy district
const all = FAMILY_NAMES.flatMap((family, f) =>
  [0, HEIGHT_CLASSES[family].length - 1].flatMap((heightClass, c) => {
    const plan = cataloguePlan(SEED, { family, heightClass, variant: 1 });
    return [0, 90, 180, 270].map((rotation, r) => {
      const building = { x: 1000 + (f * 8 + c * 4 + r) * CELL_SIZE, z: -500, rotation };
      const signs: SignObject[] = [];
      placeSigns(signs, building, SEED, DISTRICT_STYLES.neon, false, cachedSignWalls(plan), SCALE);
      return { plan, building, signs };
    });
  }),
);
const flat = all.map((c) => ({ ...c, signs: c.signs.filter((s) => s.atlas !== 'neon') }));

// a sign's centre and outward normal back in its plan's own space
function inPlan(sign: SignObject, b: (typeof all)[number]['building']) {
  const angle = (b.rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turn = (x: number, z: number) => [c * x - s * z, s * x + c * z];
  return { p: turn(sign.x - b.x, sign.z - b.z), n: turn(Math.sin(sign.yaw), Math.cos(sign.yaw)) };
}

describe('wall signs', () => {
  it('keeps every poster and screen at its art aspect, on one of the plan’s sign walls', () => {
    let checked = 0;
    for (const { plan, building, signs } of flat) {
      const walls = cachedSignWalls(plan);
      for (const sign of signs) {
        checked++;
        const art = AD_ATLASES[sign.atlas].entries[sign.art];
        const aspect = sign.width / sign.height;
        if (sign.atlas === 'videos') {
          // a video is shown whole or cropped at the sides
          expect(aspect).toBeLessThanOrEqual(art.aspect + EPS);
          expect(aspect).toBeGreaterThanOrEqual(art.aspect * SIGN_LAYOUT.videoCrop - EPS);
        } else expect(aspect).toBeCloseTo(art.aspect, 6);
        const { p, n } = inPlan(sign, building);
        const rects = sign.mount === 'banner' ? [...walls.screens, ...walls.banners] : walls.rects;
        const fits = rects.some((r) => {
          const along = -r.n[1] * p[0] + r.n[0] * p[1];
          const out = r.n[0] * p[0] + r.n[1] * p[1] - r.d;
          return (
            r.n[0] * n[0] + r.n[1] * n[1] > 1 - 1e-4 &&
            Math.abs(out - SIGN_LAYOUT.offset) < 1e-3 &&
            along - sign.width / 2 >= r.s0 - EPS &&
            along + sign.width / 2 <= r.s1 + EPS &&
            sign.y - sign.height / 2 >= r.y0 - EPS &&
            sign.y + sign.height / 2 <= r.y1 + EPS
          );
        });
        expect(fits, `${plan.family} r${building.rotation} ${sign.mount}`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('looks out over open air, not into another part of its building', () => {
    for (const { plan, building, signs } of flat) {
      for (const sign of signs) {
        const { p, n } = inPlan(sign, building);
        for (let d = 0.5; d < 15; d += 0.5) {
          const [x, z] = [p[0] + n[0] * d, p[1] + n[1] * d];
          const inside = cachedSignWalls(plan).volumes.some(
            (v) => x > v.x0 && x < v.x1 && z > v.z0 && z < v.z1 && sign.y > v.y0 && sign.y < v.y1,
          );
          expect(inside, `${plan.family} r${building.rotation} ${sign.mount}`).toBe(false);
        }
      }
    }
  });

  it('hangs screens on tall buildings only and posters in the middle band', () => {
    let screens = 0;
    for (const { plan, signs } of flat) {
      const { height } = plan;
      for (const sign of signs) {
        const top = sign.y + sign.height / 2;
        const bottom = sign.y - sign.height / 2;
        const { banner, poster } = SIGN_LAYOUT;
        const zone = sign.mount === 'banner' ? banner.zone : poster.zone;
        expect(bottom).toBeGreaterThanOrEqual(height * zone[0] - EPS);
        expect(top).toBeLessThanOrEqual(height * zone[1] + EPS);
        if (sign.mount !== 'banner') continue;
        screens++;
        expect(height).toBeGreaterThanOrEqual(banner.minBuilding * SCALE);
        expect(sign.height).toBeLessThanOrEqual(banner.maxHeight * SCALE + EPS);
        if (sign.atlas === 'videos') expect(sign.effect).toBe('none'); // the video moves; no zoom on top
      }
    }
    expect(screens).toBeGreaterThan(20);
  });

  it('shows the middle of the art on a narrower or wider sign', () => {
    const art = {
      ...AD_ATLASES.videos.entries[0],
      uv: [0.2, 0.1, 0.4, 0.5] as [number, number, number, number],
    };
    expect(artRect(art, art.aspect)).toEqual(art.uv);
    const narrow = artRect(art, art.aspect / 2); // half the width, centred
    expect(narrow[0]).toBeCloseTo(0.25, 9);
    expect(narrow[2]).toBeCloseTo(0.35, 9);
    expect([narrow[1], narrow[3]]).toEqual([0.1, 0.5]);
    const wide = artRect(art, art.aspect * 2); // half the height, centred
    expect(wide[1]).toBeCloseTo(0.2, 9);
    expect(wide[3]).toBeCloseTo(0.4, 9);
  });

  // signs on one plane that overlap flicker (z-fighting)
  it('never overlaps signs on a block with towers', () => {
    for (const seed of [9746, 6362]) {
      const noise = createDistrictNoise(seed);
      const cache = new Map<string, BuildingPlan>();
      const plans = (e: CatalogueEntry) => {
        const key = catalogueKey(e);
        if (!cache.has(key)) cache.set(key, cataloguePlan(seed, e));
        return cache.get(key)!;
      };
      for (let i = -5; i <= 5; i++) {
        for (let j = -5; j <= 5; j++) {
          const objects = generateHybridBlock(seed, noise, i * CELL_SIZE, j * CELL_SIZE, plans);
          if (!objects.some((o) => o.kind === 'tower')) continue;
          const signs = objects.filter((o) => o.kind === 'sign');
          for (let a = 0; a < signs.length; a++)
            for (let b = a + 1; b < signs.length; b++)
              expect(signsOverlap(signs[a], signs[b]), `seed ${seed} block ${i},${j}`).toBe(false);
        }
      }
    }
  }, 30000);

  it('is deterministic per seed and building', () => {
    const plan = cataloguePlan(SEED, { family: 'spire', heightClass: 4, variant: 0 });
    const place = (seed: number) => {
      const out: SignObject[] = [];
      const b = { x: 304, z: 608, rotation: 90 };
      placeSigns(out, b, seed, DISTRICT_STYLES.neon, false, cachedSignWalls(plan), SCALE);
      return out;
    };
    expect(place(9746)).toEqual(place(9746));
    expect(place(9746)).not.toEqual(place(6362));
  });
});
