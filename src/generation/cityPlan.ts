// The SynthCity 2.0 city: every block holds one planned building (corporate,
// industrial or residential, by district) drawn from a finite catalogue of
// plans, so far and near versions instance well. A block picks its plan's
// family, height class, variant and turn from hashes of its position; the
// renderer varies window occupancy per instance, so repeated plans never
// light the same rooms. Plain data, no three.js.

import { hashFloat, type Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import { FAMILY_NAMES, type FamilyName } from './buildingFamilies.ts';
import { generateBuildingPlan, type BuildingPlan, type FacadeRun, type Wall } from './buildingPlan.ts';
import type { GroundObject } from './cityBlock.ts';
import { districtStyleAt, type DistrictKind, type DistrictStyle } from './districts.ts';
import { placeSigns, type FacadeRect, type SignObject, type SignWalls } from './signs.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, districtAt, pick } from './world.ts';

// floors per height class, lowest first
export const HEIGHT_CLASSES: Record<FamilyName, readonly number[]> = {
  drum: [42, 60, 78, 96],
  galleria: [9, 13, 18],
  corporate: [22, 32, 44, 58, 80, 105],
  industrial: [10, 14, 20],
  residential: [16, 24, 34, 46],
  office: [16, 24, 32, 42],
  midrise: [7, 10, 13, 17],
  megatower: [70, 90, 115],
  walkup: [3, 4, 5, 7],
  arcade: [1, 2, 3, 4],
  cluster: [7, 10, 14, 20],
  hybrid: [18, 26, 36, 48],
};
export const VARIANTS = 6;
// the lot every catalogue plan is drawn for: a block less its sidewalks
export const PLAN_LOT = CITY_BLOCK_SIZE - 16;
// sign sizes on planned buildings, relative to the original models' scale
export const SIGN_SCALE = 0.45;

export interface CatalogueEntry {
  family: FamilyName;
  heightClass: number;
  variant: number;
}

export const catalogueKey = (e: CatalogueEntry) => `${e.family}:${e.heightClass}:${e.variant}`;

// The plan of a catalogue entry, for the world seed. Catalogue plans hash a
// position of their own, far from any block.
export function cataloguePlan(seed: Seed, e: CatalogueEntry): BuildingPlan {
  const f = FAMILY_NAMES.indexOf(e.family);
  return generateBuildingPlan({
    seed,
    lotX: -1e6 - e.variant * 7919,
    lotZ: -1e6 - (f * 16 + e.heightClass) * 104729,
    width: PLAN_LOT,
    depth: PLAN_LOT,
    family: e.family,
    overrides: { floors: HEIGHT_CLASSES[e.family][e.heightClass] },
  });
}

// family shares by district kind
const FAMILY_MIX: Record<DistrictKind, Partial<Record<FamilyName, number>>> = {
  downtown: { corporate: 0.36, office: 0.2, residential: 0.08, midrise: 0.1, hybrid: 0.26 },
  neon: {
    corporate: 0.1,
    office: 0.04,
    industrial: 0.02,
    residential: 0.07,
    midrise: 0.07,
    arcade: 0.04,
    cluster: 0.34,
    hybrid: 0.32,
  },
  industrial: {
    corporate: 0.04,
    office: 0.04,
    industrial: 0.55,
    residential: 0.06,
    midrise: 0.08,
    walkup: 0.03,
    arcade: 0.04,
    cluster: 0.1,
    hybrid: 0.06,
  },
  residential: {
    corporate: 0.01,
    office: 0.01,
    residential: 0.07,
    midrise: 0.04,
    walkup: 0.05,
    cluster: 0.52,
    hybrid: 0.3,
  },
  mixed: {
    corporate: 0.05,
    office: 0.04,
    industrial: 0.05,
    residential: 0.06,
    midrise: 0.04,
    walkup: 0.03,
    arcade: 0.04,
    cluster: 0.4,
    hybrid: 0.29,
  },
};
// height bias by district kind, in classes
const HEIGHT_BIAS: Record<DistrictKind, number> = {
  downtown: 0.2,
  neon: 0.1,
  industrial: 0,
  residential: -0.05,
  mixed: -0.1,
};

export interface PlannedBuildingObject extends CatalogueEntry {
  kind: 'planned';
  x: number; // lot centre, world units
  z: number;
  rotation: number; // degrees about y (0, 90, 180 or 270); the plan's front faces (sin, cos)
  variation: number; // 0..1, per-instance seed for window occupancy
}

export type PlannedBlockObject = PlannedBuildingObject | GroundObject | SignObject;

// What stands on the block at corner (x, z), or null for an open plaza.
const LOW_DISTRICTS = new Set<DistrictKind>(['residential', 'mixed']);
const INFILL_MIX: Partial<Record<FamilyName, number>> = { cluster: 0.8, walkup: 0.1, arcade: 0.1 };

// Megatowers are landmarks, kept apart: each 3×3 group of blocks has one
// candidate block, which becomes a megatower by its district's chance.
const LANDMARK_CHANCE: Partial<Record<DistrictKind, number>> = { downtown: 0.4, neon: 0.15 };
function isLandmark(seed: Seed, x: number, z: number, kind: DistrictKind): boolean {
  const chance = LANDMARK_CHANCE[kind] ?? 0;
  if (chance === 0) return false;
  const i = Math.round(x / CELL_SIZE);
  const j = Math.round(z / CELL_SIZE);
  const gi = Math.floor(i / 3);
  const gj = Math.floor(j / 3);
  const slot = Math.floor(hashFloat(seed, gi, gj, 'city:landmark-slot') * 9);
  if ((i - gi * 3) * 3 + (j - gj * 3) !== slot) return false;
  return hashFloat(seed, gi, gj, 'city:landmark') < chance;
}

export function plannedBuildingAt(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
): { building: PlannedBuildingObject; district: DistrictStyle } | null {
  const h = (purpose: string) => hashFloat(seed, x, z, 'city:' + purpose);
  const district = districtStyleAt(noise, x, z);
  const density = districtAt(noise, x, z);
  // half the empty lots of the low districts take a low cluster, walk-up or arcade
  const infill = density < district.emptyBelow;
  if (infill && (!LOW_DISTRICTS.has(district.kind) || h('infill') >= 0.5)) return null;
  const landmark = !infill && isLandmark(seed, x, z, district.kind);
  const mix = infill ? INFILL_MIX : landmark ? { megatower: 1 } : FAMILY_MIX[district.kind];
  const shares = FAMILY_NAMES.map((f) => mix[f] ?? 0);
  let r = h('family') * shares.reduce((a, b) => a + b, 0);
  let family: FamilyName = FAMILY_NAMES[0];
  for (const [i, share] of shares.entries()) {
    family = FAMILY_NAMES[i];
    if (r < share) break;
    r -= share;
  }
  // Substitute within existing types to preserve other families and landmarks.
  const shape = h('curved');
  if (family === 'corporate' && shape < 0.32) family = 'drum';
  if (
    (family === 'midrise' || family === 'office') &&
    shape < (district.kind === 'neon' ? 0.36 : 0.13) &&
    district.kind !== 'residential'
  )
    family = 'galleria';
  const classes = HEIGHT_CLASSES[family].length;
  const t = (density - district.emptyBelow) / Math.max(1e-6, 1 - district.emptyBelow);
  // skewed, so the tallest classes stand out as peaks over the district
  const tall = Math.min(Math.max(0.5 * t + 0.5 * h('height') + HEIGHT_BIAS[district.kind], 0), 0.999);
  const heightClass = infill ? 0 : Math.min(classes - 1, Math.floor(tall ** 1.6 * classes));
  return {
    district,
    building: {
      kind: 'planned',
      family,
      heightClass,
      variant: Math.floor(h('variant') * VARIANTS),
      x: x + CITY_BLOCK_SIZE / 2,
      z: z + CITY_BLOCK_SIZE / 2,
      rotation: pick([0, 90, 180, 270], h('rotation')),
      variation: h('variation'),
    },
  };
}

// The block at corner (x, z): ground, its building and the signs on it.
// plans: the catalogue plan of an entry (cached by the caller).
export function generatePlannedBlock(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
  plans: (e: CatalogueEntry) => BuildingPlan,
): PlannedBlockObject[] {
  const objects: PlannedBlockObject[] = [];
  const found = plannedBuildingAt(seed, noise, x, z);
  if (found) {
    const { building, district } = found;
    objects.push(building);
    const plan = plans(building);
    const signs: SignObject[] = [];
    const host = {
      model: catalogueKey(building),
      x: building.x,
      z: building.z,
      rotation: building.rotation,
      scaleY: 1,
    };
    // a block without the district's ads roll keeps only its big screens;
    // the shopping street always has ads, and three times the neon, and the
    // small street buildings always have their shop signs
    const shopping = plan.family === 'arcade';
    const bannersOnly =
      !shopping && !FABRIC.has(plan.family) && hashFloat(seed, x, z, 'city:ads') >= district.bigAdChance;
    const style = shopping
      ? {
          ...district,
          neonSigns: district.neonSigns * 3,
          posterChance: Math.min(1, district.posterChance * 1.5),
        }
      : district;
    placeSigns(signs, host, seed, style, bannersOnly, null, signWalls(plan), SIGN_SCALE);
    objects.push(...signs);
  }
  objects.push({
    kind: 'ground',
    model: 'ground',
    material: 'ground',
    x: x + CITY_BLOCK_SIZE / 2,
    z: z + CITY_BLOCK_SIZE / 2,
  });
  return objects;
}

// the families of small street buildings, whose windowed upper floors also
// carry neon (signWalls)
const FABRIC = new Set<FamilyName>(['cluster', 'hybrid', 'walkup']);

// How far signs stand clear of a plan's surfaces: glazed runs carry fins (up
// to 1.2 m), piers and slab edges in front of the glass; solid walls only
// shallow trim. Signs then hang SIGN_LAYOUT.offset beyond this.
const RUN_CLEARANCE = 1.6;
const WALL_CLEARANCE = 0.4;
// how far a roof sign stands back from the roof's edge (behind the parapet;
// the sign hangs SIGN_LAYOUT.offset in front of its rect)
const ROOF_SETBACK = 2;

// A wall or glazed run as a sign rectangle (plan space), pushed out by clear.
function rectOf(
  face: {
    origin: [number, number, number];
    along: [number, number];
    normal: [number, number];
    length: number;
  },
  y0: number,
  y1: number,
  clear: number,
): FacadeRect {
  const [nx, nz] = face.normal;
  const [ox, , oz] = face.origin;
  const t = [-nz, nx];
  const s0 = t[0] * ox + t[1] * oz;
  const s1 = t[0] * (ox + face.along[0] * face.length) + t[1] * (oz + face.along[1] * face.length);
  return { n: [nx, nz], d: nx * ox + nz * oz + clear, s0: Math.min(s0, s1), s1: Math.max(s0, s1), y0, y1 };
}

// Where signs may go on a plan: posters and neon on opaque walls and on the
// street-level glazing; big screens on tall opaque walls, on the upper side
// faces of corporate blades and on the faces of residential towers. Signs
// must look out over open air (volumes; see placeSigns), so walls facing
// another part of the building, like the gap between two towers, stay bare.
export function signWalls(plan: BuildingPlan): SignWalls {
  const rects: FacadeRect[] = [];
  const banners: FacadeRect[] = [];
  const screens: FacadeRect[] = [];
  const ground = new Set(
    plan.tiers.filter((t) => t.kind === 'lobby' || t.kind === 'podium').map((t) => t.id),
  );
  for (const wall of plan.walls as Wall[]) {
    const height = wall.height;
    if (plan.tiers[wall.tier].radius || wall.role === 'furnace') continue; // a glowing seam, never covered
    if (plan.family === 'megatower' && plan.tiers[wall.tier].kind === 'core' && height > 40) {
      // the megatower's spine: one tall screen
      screens.push(rectOf(wall, wall.y0, wall.y0 + height, WALL_CLEARANCE));
      continue;
    }
    if (wall.length < 6 || height < 3) continue;
    const rect = rectOf(wall, wall.y0, wall.y0 + height, WALL_CLEARANCE);
    rects.push(rect);
    if (height > 40 && wall.length > 12) banners.push(rect);
  }
  const neon: FacadeRect[] = [];
  const fabric = FABRIC.has(plan.family);
  for (const run of plan.runs as FacadeRun[]) {
    const rect = rectOf(run, run.y0, run.y0 + run.floors * run.floorHeight, RUN_CLEARANCE);
    if (ground.has(run.tier)) rects.push(rect);
    // the small street buildings' upper floors: neon and blades over the windows
    else if (fabric && run.kind !== 'stair') neon.push(rect);
  }
  if (plan.family === 'corporate') {
    // the blades' side faces above the podium, as one tall screen wall per face
    for (const face of [1, 3] as const) {
      const runs = plan.runs.filter(
        (r) => r.face === face && plan.tiers[r.tier].stack === 1 && plan.tiers[r.tier].kind === 'section',
      );
      if (runs.length === 0) continue;
      const y0 = Math.min(...runs.map((r) => r.y0));
      const y1 = Math.max(...runs.map((r) => r.y0 + r.floors * r.floorHeight));
      if (y1 - y0 > 60) screens.push(rectOf(runs[0], y0 + (y1 - y0) * 0.35, y1, RUN_CLEARANCE));
    }
  }
  if (plan.family === 'residential' || plan.family === 'office' || plan.family === 'megatower') {
    // the towers' faces, one screen wall per face; placeSigns keeps only
    // those that look out over open air, not at the other tower
    for (const tier of plan.tiers) {
      if (tier.kind !== 'section' || tier.y1 - tier.y0 <= 60) continue;
      for (const face of tier.faces) {
        const run = plan.runs.find((r) => r.tier === tier.id && r.face === face);
        if (run) screens.push(rectOf(run, tier.y0 + (tier.y1 - tier.y0) * 0.35, tier.y1, RUN_CLEARANCE));
      }
    }
  }
  const volumes = plan.tiers.map((t) => ({ ...t.rect, y0: t.y0, y1: t.y1 }));
  // the small street buildings' roof edges, for a sign standing on the roof:
  // each stack's top tier, on its windowed faces, set back behind the parapet
  const roofs: FacadeRect[] = [];
  if (fabric) {
    for (const tier of plan.tiers) {
      if (plan.tiers.some((t) => t.stack === tier.stack && t.y1 > tier.y1)) continue;
      for (const run of plan.runs as FacadeRun[]) {
        if (run.tier !== tier.id || run.kind === 'stair' || run.length < 8) continue;
        roofs.push(rectOf(run, tier.y1, tier.y1 + 12, -ROOF_SETBACK));
      }
    }
  }
  return { height: plan.bounds.y1, rects, banners, screens, volumes, neon, roofs };
}
