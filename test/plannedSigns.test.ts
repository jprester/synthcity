// Planned-building shop signs: neon slots come from the plan's own facade
// data, so they stay on solid surfaces and within street-level scale.
import { describe, it, expect } from 'vitest';
import {
  catalogueKey,
  cataloguePlan,
  generatePlannedBlock,
  signWalls,
  SHOP_BAND,
  type CatalogueEntry,
} from '../src/generation/cityPlan.ts';
import { FAMILY_NAMES, WINDOW_KINDS, type FamilyName } from '../src/generation/buildingFamilies.ts';
import { createDistrictNoise, CELL_SIZE } from '../src/generation/world.ts';
import { SHOP_SIGNS, signsOverlap, type SignObject, type SignWalls } from '../src/generation/signs.ts';
import type { BuildingPlan, FacadeRun } from '../src/generation/buildingPlan.ts';

const SEED = 9746;
const EPS = 1e-6;

const entries: CatalogueEntry[] = (FAMILY_NAMES as readonly FamilyName[]).map((family) => ({
  family,
  heightClass: 1,
  variant: 0,
}));
const plans = new Map(entries.map((entry) => [catalogueKey(entry), cataloguePlan(SEED, entry)]));
const plan = (entry: CatalogueEntry) => plans.get(catalogueKey(entry))!;

function wallsOf(entry: CatalogueEntry): SignWalls {
  return signWalls(plan(entry));
}

describe('planned shop sign slots', () => {
  it('gives every family well-formed slots within the shop band', () => {
    for (const entry of entries) {
      const slots = wallsOf(entry).neonSlots;
      expect(slots, entry.family).toBeDefined();
      expect(slots!.length, entry.family).toBeGreaterThan(0);
      for (const slot of slots!) {
        const r = slot.rect;
        expect(r.s0, entry.family).toBeLessThanOrEqual(r.s1);
        expect(r.y0, entry.family).toBeGreaterThanOrEqual(0);
        expect(r.y1, entry.family).toBeGreaterThan(r.y0);
        expect(r.y1, entry.family).toBeLessThanOrEqual(SHOP_BAND + 4 + EPS);
        for (const v of [r.s0, r.s1, r.d, r.y0, r.y1]) expect(Number.isFinite(v)).toBe(true);
        if (slot.kind === 'blade') {
          expect(r.s1).toBe(r.s0);
          expect(r.y1 - r.y0).toBeGreaterThanOrEqual(3);
        } else {
          expect(r.s1).toBeGreaterThan(r.s0);
        }
      }
    }
  });

  it('keeps band slots off every real window opening in their facade', () => {
    // The same test the shader uses to lay out a window: bay pitch, margins,
    // mullions, sill and head. A slot band must not intersect any of them.
    let bands = 0;
    for (const entry of entries) {
      const building = plan(entry);
      for (const slot of wallsOf(entry).neonSlots!) {
        if (slot.kind !== 'band') continue;
        bands++;
        const r = slot.rect;
        for (const run of building.runs as FacadeRun[]) {
          if (Math.abs(run.normal[0] - r.n[0]) > 1e-4 || Math.abs(run.normal[1] - r.n[1]) > 1e-4) continue;
          const runD = run.normal[0] * run.origin[0] + run.normal[1] * run.origin[2];
          // slots sit on the most proud part in front of their run, at most
          // MAX_REACH (1.2 m) beyond the glass plane
          if (r.d < runD - EPS || r.d > runD + 1.25) continue;
          const along = (u: number) =>
            -run.normal[1] * (run.origin[0] + run.along[0] * u) +
            run.normal[0] * (run.origin[2] + run.along[1] * u);
          const mull = WINDOW_KINDS[run.kind] === 1 ? 0.09 : 0.075;
          for (let k = 0; k < run.floors; k++) {
            for (let i = 0; i < run.bays; i++) {
              const s0 = along(run.margin + i * run.pitch + mull);
              const s1 = along(run.margin + i * run.pitch + run.pitch - mull);
              const y0 = run.y0 + k * run.floorHeight + run.sill;
              const y1 = run.y0 + (k + 1) * run.floorHeight - run.head;
              const overlaps =
                Math.min(r.s1, Math.max(s0, s1)) - Math.max(r.s0, Math.min(s0, s1)) > EPS &&
                Math.min(r.y1, y1) - Math.max(r.y0, y0) > EPS;
              expect(overlaps, `${entry.family} ${slot.kind} ${r.s0.toFixed(1)},${r.y0.toFixed(1)}`).toBe(
                false,
              );
            }
          }
        }
      }
    }
    expect(bands).toBeGreaterThan(100);
  });
});

describe('planned shop sign placement', () => {
  const noise = createDistrictNoise(SEED);
  const cache = new Map<string, BuildingPlan>();
  const plansFor = (entry: CatalogueEntry) => {
    const key = catalogueKey(entry);
    if (!cache.has(key)) cache.set(key, cataloguePlan(SEED, entry));
    return cache.get(key)!;
  };
  // commercial buildings' columns of tenant signs climb higher (signs.test.ts)
  const signs: (SignObject & { block: string; tenant: boolean })[] = [];
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const objects = generatePlannedBlock(SEED, noise, i * CELL_SIZE, j * CELL_SIZE, plansFor);
      const tenant = objects.some((o) => o.kind === 'planned' && !!plansFor(o).adBays);
      for (const o of objects) if (o.kind === 'sign') signs.push({ ...o, block: `${i},${j}`, tenant });
    }

  it('places shop neon at street scale and keeps it below the band', () => {
    let blades = 0;
    let walls = 0;
    for (const sign of signs) {
      if (sign.atlas !== 'neon' || (sign.mount !== 'wall' && sign.mount !== 'blade')) continue;
      if (sign.mount === 'blade' && sign.tenant) continue;
      const top = sign.y + sign.height / 2;
      const bottom = sign.y - sign.height / 2;
      expect(bottom).toBeGreaterThanOrEqual(0);
      if (sign.mount === 'blade') {
        blades++;
        expect(sign.height).toBeGreaterThanOrEqual(SHOP_SIGNS.blade.height[0] - EPS);
        expect(sign.height).toBeLessThanOrEqual(SHOP_SIGNS.blade.height[1] + EPS);
        expect(sign.width / sign.height).toBeLessThanOrEqual(SHOP_SIGNS.blade.maxAspect + EPS);
        expect(top).toBeLessThanOrEqual(SHOP_BAND + 4 + EPS);
      } else {
        walls++;
        expect(top).toBeLessThanOrEqual(SHOP_BAND + EPS);
        expect(sign.height).toBeLessThanOrEqual(SHOP_SIGNS.band.maxHeight + SHOP_SIGNS.wall.long[1] + EPS);
        expect(sign.width).toBeLessThanOrEqual(SHOP_SIGNS.band.maxWidth[1] + EPS);
      }
    }
    expect(walls).toBeGreaterThan(100);
    expect(blades).toBeGreaterThan(20);
  });

  it('never overlaps two signs from the same block', () => {
    const byBlock = new Map<string, typeof signs>();
    for (const sign of signs) {
      const b = byBlock.get(sign.block) ?? [];
      b.push(sign);
      byBlock.set(sign.block, b);
    }
    for (const [block, list] of byBlock) {
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++)
          expect(signsOverlap(list[i], list[j]), `${block}: ${list[i].mount} / ${list[j].mount}`).toBe(false);
    }
  });
});
