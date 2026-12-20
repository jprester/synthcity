// Procedural building plans (SynthCity 2.0): pure data, no stubs.
import { beforeAll, describe, it, expect } from 'vitest';
import {
  FACES,
  faceFrame,
  fitBays,
  generateBuildingPlan,
  zonesForRun,
  type BuildingPlan,
  type PlanInput,
  type Rect,
} from '../src/generation/buildingPlan.ts';
import { FAMILY_NAMES, ROLES } from '../src/generation/buildingFamilies.ts';
import { buildBuildingGeometry } from '../src/classes/BuildingKit.ts';

const lot = (
  seed: number | string,
  lotX = 64,
  lotZ = 64,
  family: PlanInput['family'] = 'corporate',
): PlanInput => ({
  seed,
  lotX,
  lotZ,
  width: 112,
  depth: 112,
  family,
});
const SEEDS = [9746, 6362, 4217, 5794, 1, 77, 31337];
const LOTS: [number, number][] = [
  [64, 64],
  [-88, 216],
  [-1000, -1520],
  [3104, -456],
];
const EPS = 1e-6;

const inside = (inner: Rect, outer: Rect, margin = 0) =>
  inner.x0 >= outer.x0 + margin - EPS &&
  inner.x1 <= outer.x1 - margin + EPS &&
  inner.z0 >= outer.z0 + margin - EPS &&
  inner.z1 <= outer.z1 - margin + EPS;

let cachedPlans: BuildingPlan[] | undefined;

function plans(): BuildingPlan[] {
  if (cachedPlans) return cachedPlans;
  const out: BuildingPlan[] = [];
  for (const family of FAMILY_NAMES)
    for (const seed of SEEDS)
      for (const [x, z] of LOTS) out.push(generateBuildingPlan(lot(seed, x, z, family)));
  return (cachedPlans = out);
}

describe('fitBays', () => {
  it('fits whole bays between the piers and centres the remainder', () => {
    for (let length = 10; length < 90; length += 0.7) {
      for (const pitch of [2.8, 3.3, 4.2]) {
        const fit = fitBays(length, 1.5, pitch);
        if (!fit) {
          expect(length - 3).toBeLessThan(pitch * 2 * 1.08 + EPS);
          continue;
        }
        expect(Number.isInteger(fit.bays)).toBe(true);
        expect(fit.bays).toBeGreaterThanOrEqual(2);
        expect(Math.abs(fit.pitch - pitch) / pitch).toBeLessThanOrEqual(0.08 + EPS);
        expect(fit.margin).toBeGreaterThanOrEqual(1.5 - EPS);
        expect(2 * fit.margin + fit.bays * fit.pitch).toBeCloseTo(length, 6);
      }
    }
  });
});

describe('generateBuildingPlan', { timeout: 30_000 }, () => {
  // Build the 336-plan fixture once with a budget for slow CI runners; the
  // individual sweep tests below then only inspect the cached plans.
  beforeAll(() => {
    plans();
  }, 30_000);

  it('is repeatable whatever was generated before', () => {
    const first = generateBuildingPlan(lot(9746));
    // generate other lots in a shuffled order in between
    for (const [x, z] of [...LOTS].reverse()) generateBuildingPlan(lot(6362, x, z));
    expect(generateBuildingPlan(lot(9746))).toEqual(first);
  });

  it('treats numeric and string seeds alike', () => {
    const a = generateBuildingPlan(lot(9746));
    const b = generateBuildingPlan(lot('9746'));
    expect({ ...b, seed: 9746 }).toEqual(a);
  });

  it('varies with the seed and the lot', () => {
    const heights = new Set(SEEDS.map((s) => generateBuildingPlan(lot(s)).bounds.y1.toFixed(2)));
    expect(heights.size).toBeGreaterThan(SEEDS.length / 2);
    const a = generateBuildingPlan(lot(9746, 64, 64));
    const b = generateBuildingPlan(lot(9746, -88, 64));
    expect(a).not.toEqual(b);
  });

  it('applies overrides as complete floors and fitted bays', () => {
    const p = generateBuildingPlan({ ...lot(9746), overrides: { floors: 40, bayPitch: 3.3, recess: 0.3 } });
    const sectionFloors = p.tiers
      .filter((t) => t.kind === 'section' && t.stack === 1)
      .reduce((n, t) => n + t.floors, 0);
    expect(sectionFloors).toBe(40);
    expect(p.recess).toBe(0.3);
    for (const run of p.runs.filter((r) => p.tiers[r.tier].kind === 'section')) {
      expect(Math.abs(run.pitch - 3.3) / 3.3).toBeLessThanOrEqual(0.08 + EPS);
    }
  });

  it('keeps everything inside the lot and stacks tiers inside each other', () => {
    for (const p of plans()) {
      const lotRect = {
        x0: -p.lot.width / 2,
        x1: p.lot.width / 2,
        z0: -p.lot.depth / 2,
        z1: p.lot.depth / 2,
      };
      // every tier stays on the lot; corporate towers rise from their podium
      const podium = p.family === 'corporate' ? p.tiers[0].rect : lotRect;
      for (const t of p.tiers) {
        expect(inside(t.rect, lotRect)).toBe(true);
        expect(inside(t.rect, podium)).toBe(true);
        expect(t.y1).toBeGreaterThan(t.y0);
      }
      // buttresses, stairs, pipes and tanks stay on the lot too
      for (const q of p.prisms) {
        for (const [u] of q.profile) {
          if (q.axis === 'z') expect(Math.abs(u)).toBeLessThanOrEqual(p.lot.width / 2 + EPS);
          else expect(Math.abs(u)).toBeLessThanOrEqual(p.lot.depth / 2 + EPS);
        }
      }
      for (const c of p.cylinders) {
        expect(Math.abs(c.x)).toBeLessThan(p.lot.width / 2);
        expect(Math.abs(c.z)).toBeLessThan(p.lot.depth / 2);
        expect(c.length).toBeGreaterThan(0);
      }
      // within a stack each tier starts where the one below ends
      const stacks = new Map<number, typeof p.tiers>();
      for (const t of p.tiers) stacks.set(t.stack, [...(stacks.get(t.stack) ?? []), t]);
      for (const tiers of stacks.values()) {
        for (let i = 1; i < tiers.length; i++) expect(tiers[i].y0).toBeCloseTo(tiers[i - 1].y1, 6);
      }
      // tiers of different stacks never overlap in plan at the same height
      for (const a of p.tiers) {
        for (const b of p.tiers) {
          if (a.stack === b.stack || a.stack === 0 || b.stack === 0) continue;
          const apart =
            a.rect.x1 <= b.rect.x0 + EPS ||
            b.rect.x1 <= a.rect.x0 + EPS ||
            a.rect.z1 <= b.rect.z0 + EPS ||
            b.rect.z1 <= a.rect.z0 + EPS ||
            a.y1 <= b.y0 + EPS ||
            b.y1 <= a.y0 + EPS;
          expect(apart).toBe(true);
        }
      }
      // the canopy may reach over the sidewalk, nothing goes past the street
      for (const s of p.solids) {
        expect(s.x0).toBeGreaterThan(-p.lot.width / 2 - 2);
        expect(s.x1).toBeLessThan(p.lot.width / 2 + 2);
        expect(s.z0).toBeGreaterThan(-p.lot.depth / 2 - 2);
        expect(s.z1).toBeLessThan(p.lot.depth / 2 + 8);
      }
    }
  });

  it('gives every floor a whole slot and continuous elevations', () => {
    for (const p of plans()) {
      p.floors.forEach((f, i) => {
        expect(f.index).toBe(i);
        if (i > 0) expect(f.y0).toBeCloseTo(p.floors[i - 1].y0 + p.floors[i - 1].height, 6);
      });
      // zones cover every floor exactly once
      const covered = new Array(p.floors.length).fill(0);
      for (const z of p.zones) for (let i = 0; i < z.floors; i++) covered[z.firstFloor + i]++;
      expect(covered.every((c) => c === 1)).toBe(true);
    }
  });

  it('fits whole bays on every run, and floor bands meet around corners', () => {
    for (const p of plans()) {
      for (const run of p.runs) {
        expect(Number.isInteger(run.bays)).toBe(true);
        expect(2 * run.margin + run.bays * run.pitch).toBeCloseTo(run.length, 6);
        expect(run.sill + run.head).toBeLessThan(run.floorHeight);
        const tier = p.tiers[run.tier];
        expect(run.y0).toBe(tier.y0);
        expect(run.floorHeight).toBe(tier.floorHeight);
        expect(run.length).toBeCloseTo(faceFrame(tier.rect, run.face).length, 6);
        // zones split the run into whole floors
        const zones = zonesForRun(p, run);
        expect(zones.reduce((n, z) => n + z.floors, 0)).toBe(run.floors);
      }
      // each drawn tier face is either glazed or a wall, never both
      for (const tier of p.tiers) {
        for (const face of FACES) {
          const glazed = p.runs.filter((r) => r.tier === tier.id && r.face === face).length;
          const walls = p.walls.filter((w) => w.tier === tier.id && w.face === face).length;
          expect(glazed + walls).toBe(tier.faces.includes(face) ? 1 : 0);
        }
      }
    }
  });

  it('keeps rooftop plant on its deck, clear of each other and of the beacons', () => {
    for (const p of plans()) {
      const plant = p.solids.filter((s) => s.tag.startsWith('plant-'));
      expect(plant.length).toBeGreaterThan(0);
      for (const unit of plant) {
        const deck = p.decks.find((d) => Math.abs(d.y - unit.y0) < EPS && inside(unit, d.rect, 1));
        expect(deck).toBeDefined();
      }
      for (let i = 0; i < plant.length; i++) {
        for (let j = i + 1; j < plant.length; j++) {
          const a = plant[i],
            b = plant[j];
          if (a.y1 <= b.y0 || b.y1 <= a.y0) continue; // a terrace under an overhang
          expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0).toBe(true);
        }
        for (const beacon of p.beacons) {
          const u = plant[i];
          const clear =
            beacon.x < u.x0 - 1 ||
            beacon.x > u.x1 + 1 ||
            beacon.z < u.z0 - 1 ||
            beacon.z > u.z1 + 1 ||
            beacon.y > u.y1;
          expect(clear).toBe(true);
        }
      }
      for (const beacon of p.beacons) expect(beacon.y).toBeLessThanOrEqual(p.bounds.y1 + EPS);
      // the red line stays on the core
      const core = p.tiers.find((t) => t.kind === 'core')!;
      for (const red of p.solids.filter((s) => s.role === 'accent')) {
        expect(red.x0).toBeGreaterThanOrEqual(core.rect.x0 - EPS);
        expect(red.x1).toBeLessThanOrEqual(core.rect.x1 + EPS);
      }
    }
  });

  it('furnishes the roofs clear of the walls that rise past them, some lit', () => {
    let lit = 0;
    for (const p of plans()) {
      const items = p.solids.filter((s) => s.tag.startsWith('roof-'));
      for (const s of items) {
        // nothing sticks into a tier
        const hit = p.tiers.find(
          (t) =>
            s.x1 > t.rect.x0 + EPS &&
            s.x0 < t.rect.x1 - EPS &&
            s.z1 > t.rect.z0 + EPS &&
            s.z0 < t.rect.z1 - EPS &&
            s.y1 > t.y0 + EPS &&
            s.y0 < t.y1 - EPS,
        );
        expect(hit, `${p.family} ${s.tag}`).toBeUndefined();
      }
      if (p.lights.length) lit++;
      for (const l of p.lights) {
        expect([l.x, l.y, l.z, l.radius, ...l.color].every(Number.isFinite)).toBe(true);
        expect(Math.abs(l.x)).toBeLessThan(p.lot.width / 2 + 2);
        expect(Math.abs(l.z)).toBeLessThan(p.lot.depth / 2 + 2);
      }
    }
    expect(lit).toBeGreaterThan(plans().length / 2);
  });

  it('lets steam off some roofs, from above the deck and within the lot', () => {
    const all = plans();
    for (const p of all) {
      for (const s of p.plumes) {
        expect([s.x, s.y, s.z].every(Number.isFinite)).toBe(true);
        expect(s.strength).toBeGreaterThan(0);
        expect(s.strength).toBeLessThanOrEqual(1);
        expect(Math.abs(s.x)).toBeLessThan(p.lot.width / 2 + 2);
        expect(Math.abs(s.z)).toBeLessThan(p.lot.depth / 2 + 2);
        expect(s.y).toBeGreaterThan(5);
      }
    }
    const steaming = all.filter((p) => p.plumes.length).length;
    expect(steaming).toBeGreaterThan(0);
    expect(steaming).toBeLessThan(all.length);
  });

  it('reserves sign areas on opaque walls only', () => {
    for (const p of plans()) {
      for (const sign of p.signs) {
        expect(p.runs.some((r) => r.tier === sign.tier && r.face === sign.face)).toBe(false);
        expect(p.walls.some((w) => w.tier === sign.tier && w.face === sign.face)).toBe(true);
        expect(sign.u1).toBeGreaterThan(sign.u0);
        expect(sign.y1).toBeGreaterThan(sign.y0);
      }
    }
  });
});

describe('buildBuildingGeometry', () => {
  for (const seed of [9746, 4217]) {
    it(`builds finite, indexed geometry without glazing on level faces (seed ${seed})`, () => {
      const p = generateBuildingPlan(lot(seed));
      for (const detail of [0, 1]) {
        const g = buildBuildingGeometry(p, detail);
        const pos = g.getAttribute('position');
        const normal = g.getAttribute('normal');
        const role = g.getAttribute('aRole');
        const index = g.getIndex()!;
        expect(role.array).toBeInstanceOf(Uint8Array);
        expect(role.normalized).toBe(false);
        expect(Math.max(...Object.values(ROLES))).toBeLessThan(256);
        if (pos.count < 65536) expect(index.array).toBeInstanceOf(Uint16Array);
        for (const name of ['position', 'normal', 'aUv', 'aGrid', 'aZone', 'aWin', 'aStyle']) {
          const a = g.getAttribute(name).array as Float32Array;
          expect(a.every(Number.isFinite)).toBe(true);
        }
        for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(pos.count);
        let glass = 0;
        for (let i = 0; i < pos.count; i++) {
          const isGlass = role.getX(i) === ROLES.glass;
          if (isGlass) {
            glass++;
            // roofs, decks and soffits are never glazed
            expect(Math.abs(normal.getY(i))).toBeLessThan(0.01);
          }
        }
        expect(glass).toBeGreaterThan(0);
        // the box stays within the plan's bounds
        g.computeBoundingBox();
        expect(g.boundingBox!.max.y).toBeLessThanOrEqual(p.bounds.y1 + 1);
      }
    });
  }

  it('keeps detail levels on the same plan: level 0 is a subset of level 1', () => {
    const p = generateBuildingPlan(lot(9746));
    const far = buildBuildingGeometry(p, 0);
    const near = buildBuildingGeometry(p, 1);
    expect(far.getAttribute('position').count).toBeLessThan(near.getAttribute('position').count);
    const glassCount = (g: typeof far) => {
      const role = g.getAttribute('aRole');
      let n = 0;
      for (let i = 0; i < role.count; i++) if (role.getX(i) === ROLES.glass) n++;
      return n;
    };
    expect(glassCount(far)).toBe(glassCount(near));
  });
});
