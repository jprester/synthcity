// Ads: in the places built for them, on blank walls near the street, on low
// roofs, and as see-through films on towers; at the art's own shape, never
// overlapping. Shop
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
import { generateCityBlock } from '../src/generation/cityBlock.ts';
import { DISTRICT_STYLES } from '../src/generation/districts.ts';
import { AD_ATLASES, artRect } from '../src/rendering/adArt.ts';
import { CELL_SIZE, createDistrictNoise } from '../src/generation/world.ts';

const SEED = 9746;
// every film that may hang does
const STYLE = { ...DISTRICT_STYLES.neon, film: 1, holo: 0, mediaWall: 0 };
// and a district where every tower face has a floating ad
const HOLO_STYLE = { ...DISTRICT_STYLES.neon, film: 0, lightShow: 0, holo: 1, mediaWall: 0 };
const EPS = 1e-6;

// the lowest and tallest plan of every family, turned each way, in a
// sign-heavy district
const all = FAMILY_NAMES.flatMap((family, f) =>
  [0, HEIGHT_CLASSES[family].length - 1].flatMap((heightClass, c) => {
    const plan = cataloguePlan(SEED, { family, heightClass, variant: 1 });
    return [0, 90, 180, 270].map((rotation, r) => {
      const building = { x: 1000 + (f * 8 + c * 4 + r) * CELL_SIZE, z: -500, rotation };
      const signs: SignObject[] = [];
      placeSigns(signs, building, SEED, STYLE, cachedSignWalls(plan));
      return { plan, building, signs };
    });
  }),
);
const flat = all.map((c) => ({
  ...c,
  signs: c.signs.filter((s) => s.atlas !== 'neon' && s.mount !== 'logo'),
}));

// a sign's centre and outward normal back in its plan's own space
function inPlan(sign: SignObject, b: (typeof all)[number]['building']) {
  const angle = (b.rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turn = (x: number, z: number) => [c * x - s * z, s * x + c * z];
  return { p: turn(sign.x - b.x, sign.z - b.z), n: turn(Math.sin(sign.yaw), Math.cos(sign.yaw)) };
}

describe('wall signs', () => {
  it('keeps every ad at its art aspect, on one of the plan’s places for it', () => {
    const count: Record<string, number> = {};
    for (const { plan, building, signs } of flat) {
      const walls = cachedSignWalls(plan);
      for (const sign of signs) {
        count[sign.mount] = (count[sign.mount] ?? 0) + 1;
        const art = AD_ATLASES[sign.atlas].entries[sign.art];
        expect(sign.width / sign.height).toBeCloseTo(art.aspect, 6);
        const { p, n } = inPlan(sign, building);
        const bays = plan.adBays?.map((b) => b.rect);
        // roof boards stand above their edge, not within a rect
        const rects =
          sign.mount === 'film'
            ? walls.screens
            : sign.mount === 'roof'
              ? [...(bays ?? []), ...(walls.roofs ?? [])].map((r) => ({ ...r, y1: r.y1 + 30 }))
              : (bays ?? walls.rects);
        const fits = rects.some((r) => {
          const along = -r.n[1] * p[0] + r.n[0] * p[1];
          const out = r.n[0] * p[0] + r.n[1] * p[1] - r.d;
          return (
            r.n[0] * n[0] + r.n[1] * n[1] > 1 - 1e-4 &&
            out > 0 &&
            out < SIGN_LAYOUT.offset + 1e-3 &&
            along - sign.width / 2 >= r.s0 - EPS &&
            along + sign.width / 2 <= r.s1 + EPS &&
            sign.y - sign.height / 2 >= r.y0 - EPS &&
            sign.y + sign.height / 2 <= r.y1 + EPS
          );
        });
        expect(fits, `${plan.family} r${building.rotation} ${sign.mount}`).toBe(true);
      }
    }
    expect(count.wall).toBeGreaterThan(50);
    expect(count.film).toBeGreaterThan(5);
    expect(count.roof).toBeGreaterThan(5);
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

  it('floats see-through ads clear of the towers’ walls, away from other signs', () => {
    let count = 0;
    for (const { plan, building } of all) {
      const walls = cachedSignWalls(plan);
      const signs: SignObject[] = [];
      placeSigns(signs, building, SEED, HOLO_STYLE, walls);
      const holos = signs.filter((s) => s.mount === 'holo');
      const { gap, height, perBuilding, minWidth } = SIGN_LAYOUT.holo;
      expect(holos.length).toBeLessThanOrEqual(perBuilding);
      expect(new Set(holos.map((s) => s.yaw)).size).toBe(holos.length); // one per face
      for (const sign of holos) {
        count++;
        expect(sign.effect).toBe('holo');
        expect(sign.switches).toBe(false);
        const art = AD_ATLASES[sign.atlas].entries[sign.art];
        expect(sign.width / sign.height).toBeCloseTo(art.aspect, 6);
        expect(sign.height).toBeLessThanOrEqual(height[1] + EPS);
        expect(sign.width).toBeGreaterThanOrEqual(minWidth);
        const { p, n } = inPlan(sign, building);
        const fits = walls.screens.some((r) => {
          const along = -r.n[1] * p[0] + r.n[0] * p[1];
          const out = r.n[0] * p[0] + r.n[1] * p[1] - r.d;
          return (
            r.n[0] * n[0] + r.n[1] * n[1] > 1 - 1e-4 &&
            out >= gap[0] - EPS &&
            out <= gap[1] + EPS &&
            along - sign.width / 2 >= r.s0 - EPS &&
            along + sign.width / 2 <= r.s1 + EPS &&
            sign.y - sign.height / 2 >= r.y0 - EPS &&
            sign.y + sign.height / 2 <= r.y1 + EPS
          );
        });
        expect(fits, `${plan.family} r${building.rotation}`).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(20);
  });

  it('builds a media wall into one face of a tower, or two at a corner, with no other light on it', () => {
    let count = 0;
    for (const { plan, building } of all) {
      const walls = cachedSignWalls(plan);
      const signs: SignObject[] = [];
      placeSigns(signs, building, SEED, { ...STYLE, lightShow: 1, holo: 1, mediaWall: 1 }, walls);
      const found = signs.filter((s) => s.mount === 'led');
      expect(found.length).toBeLessThanOrEqual(2);
      if (found.length > 1) {
        expect(found[0].art).toBe(found[1].art);
        expect(Math.abs(Math.cos(found[0].yaw - found[1].yaw))).toBeLessThan(0.1);
      }
      for (const sign of found) {
        count++;
        const { width, height } = SIGN_LAYOUT.led;
        expect(signs.some((s) => s.mount === 'film' || s.mount === 'holo')).toBe(false);
        expect(sign.effect).toBe('led');
        expect(sign.width / sign.height).toBeCloseTo(AD_ATLASES[sign.atlas].entries[sign.art].aspect, 6);
        expect(sign.width).toBeGreaterThanOrEqual(width[0]);
        expect(sign.height).toBeLessThanOrEqual(height[1] + EPS);
        const { p, n } = inPlan(sign, building);
        const fits = walls.screens.some((r) => {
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
        expect(fits, `${plan.family} r${building.rotation}`).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(10);
  });

  it('puts one company’s logo on a tower’s crown, on it or standing on its rail', () => {
    const { slim, standing, minHeight } = SIGN_LAYOUT.logo;
    const seen = new Set<string>();
    let onRail = 0;
    for (const { plan, building } of all) {
      const walls = cachedSignWalls(plan);
      const crowns = walls.crowns?.length ? walls.crowns : (walls.edges ?? []);
      for (const kind of ['downtown', 'neon', 'industrial', 'residential', 'mixed'] as const) {
        const signs: SignObject[] = [];
        placeSigns(signs, building, SEED, DISTRICT_STYLES[kind], cachedSignWalls(plan));
        const logos = signs.filter((s) => s.mount === 'logo');
        expect(logos.length).toBeLessThanOrEqual(crowns.length);
        const names = new Set(logos.map((s) => AD_ATLASES.logos.entries[s.art].id.split('-')[0]));
        expect(names.size).toBeLessThanOrEqual(1);
        for (const n of names) seen.add(n);
        for (const sign of logos) {
          const { p, n } = inPlan(sign, building);
          const r = crowns.find((c) => c.n[0] * n[0] + c.n[1] * n[1] > 0.99)!;
          const along = -r.n[1] * p[0] + r.n[0] * p[1];
          expect(sign.height).toBeGreaterThanOrEqual(minHeight);
          expect(sign.width).toBeLessThanOrEqual(r.s1 - r.s0);
          expect(along).toBeCloseTo((r.s0 + r.s1) / 2, 4);
          if (r.y1 - r.y0 < slim) {
            onRail++;
            expect(sign.y - sign.height / 2).toBeGreaterThan(r.y1);
            expect(sign.height).toBeLessThanOrEqual(standing[1] + EPS);
          } else {
            expect(sign.y - sign.height / 2).toBeGreaterThanOrEqual(r.y0 - EPS);
            expect(sign.y + sign.height / 2).toBeLessThanOrEqual(r.y1 + EPS);
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThan(3);
    expect(onRail).toBeGreaterThan(0);
  });

  it('keeps opaque ads low, and only see-through films on towers', () => {
    const { film, poster, roof, show } = SIGN_LAYOUT;
    for (const { plan, signs } of flat)
      for (const sign of signs) {
        const top = sign.y + sign.height / 2;
        if (sign.atlas === 'videos') expect(sign.effect).toBe('none'); // the video moves; no zoom on top
        if (sign.mount === 'film') {
          expect(plan.height).toBeGreaterThanOrEqual(film.minBuilding);
          expect(sign.switches).toBe(false);
          if (sign.atlas === 'lightshow') {
            expect(sign.effect).toBe('show');
            expect(sign.width).toBeLessThanOrEqual(show.maxWidth + EPS);
            // up where the skyline sees it, and down much of the tower
            expect(top).toBeGreaterThan(plan.height * 0.5);
            expect(sign.height).toBeGreaterThanOrEqual(show.minHeight);
            continue;
          }
          expect(sign.height).toBeLessThanOrEqual(film.height[1] + EPS);
          expect(sign.height).toBeGreaterThanOrEqual(film.height[0] - EPS);
          expect(sign.width).toBeGreaterThanOrEqual(film.minWidth - EPS);
          // clear glass where the art is dark
          expect(AD_ATLASES[sign.atlas].entries[sign.art].edge).toBeLessThan(0.05);
        } else if (plan.adBays) expect(top).toBeLessThan(plan.height + 15);
        else if (sign.mount === 'roof') expect(sign.base).toBeLessThanOrEqual(roof.heights[1]);
        else expect(top).toBeLessThanOrEqual(poster.zone[1] + EPS);
      }
  });

  it('fills commercial buildings with ads, clear of their windows', () => {
    for (const { plan, signs } of all) {
      if (!plan.adBays) continue;
      expect(plan.family).toBe('emporium');
      const ads = signs.filter((s) => s.atlas !== 'neon');
      expect(ads.length).toBeGreaterThan(15);
      expect(ads.length).toBeGreaterThan(plan.adBays.filter((b) => b.kind !== 'blade').length * 0.8);
      for (const { kind, rect } of plan.adBays) {
        if (kind !== 'frame') continue;
        for (const run of plan.runs) {
          if (run.normal[0] !== rect.n[0] || run.normal[1] !== rect.n[1]) continue;
          const tier = plan.tiers[run.tier];
          const d = run.normal[0] * run.origin[0] + run.normal[1] * run.origin[2];
          const s = -run.normal[1] * run.origin[0] + run.normal[0] * run.origin[2];
          const e = s + (-run.normal[1] * run.along[0] + run.normal[0] * run.along[1]) * run.length;
          const over =
            Math.abs(d - rect.d) < 2 &&
            Math.min(rect.s1, Math.max(s, e)) - Math.max(rect.s0, Math.min(s, e)) > EPS &&
            Math.min(rect.y1, tier.y1) - Math.max(rect.y0, tier.y0) > EPS;
          expect(over).toBe(false);
        }
      }
    }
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
          const objects = generateCityBlock(seed, noise, i * CELL_SIZE, j * CELL_SIZE, plans);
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
      placeSigns(out, b, seed, STYLE, cachedSignWalls(plan));
      return out;
    };
    expect(place(9746)).toEqual(place(9746));
    expect(place(9746)).not.toEqual(place(6362));
  });
});
