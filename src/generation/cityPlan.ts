// The SynthCity 2.0 city: every block holds one planned building (corporate,
// industrial or residential, by district) drawn from a finite catalogue of
// plans, so far and near versions instance well. A block picks its plan's
// family, height class, variant and turn from hashes of its position; the
// renderer varies window occupancy per instance, so repeated plans never
// light the same rooms. Plain data, no three.js.

import { hashFloat, type Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import type { ShownAd } from './adVariety.ts';
import { FAMILY_NAMES, type FamilyName } from './buildingFamilies.ts';
import { generateBuildingPlan, type BuildingPlan, type FacadeRun, type Wall } from './buildingPlan.ts';
import { planPrototype, type LandmarkModel } from './families/prototypes.ts';
import { FACES, faceAlong, faceFrame, faceNormal, type AdBay, type Rect } from './planContext.ts';
import { NEIGHBOURHOOD_SIZE, districtStyleAt, type DistrictKind, type DistrictStyle } from './districts.ts';
import {
  dropOverlappingSigns,
  placeSigns,
  type FacadeRect,
  type NeonSlot,
  type SignObject,
  type SignWalls,
} from './signs.ts';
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
  anchored: [18, 26, 36, 48],
  monolith: [60, 80, 105],
  machine: [48, 66, 88],
  spire: [26, 36, 48, 62, 78, 94],
  colossus: [92, 112, 134, 156, 178],
  emporium: [6, 8, 11],
};
export const VARIANTS = 6;
// the lot every catalogue plan is drawn for: a block less its sidewalks
export const PLAN_LOT = CITY_BLOCK_SIZE - 16;

export interface CatalogueEntry {
  family: FamilyName;
  heightClass: number;
  variant: number;
  landmark?: LandmarkModel;
  towerBase?: boolean; // its low version, with a deck for towers (cityBlock.ts)
}

export const catalogueKey = (e: CatalogueEntry) =>
  `${e.family}:${e.heightClass}:${e.variant}${e.towerBase ? ':base' : ''}${e.landmark ? ':' + e.landmark : ''}`;

// The plan of a catalogue entry, for the world seed. Catalogue plans hash a
// position of their own, far from any block.
export function cataloguePlan(seed: Seed, e: CatalogueEntry): BuildingPlan {
  const f = FAMILY_NAMES.indexOf(e.family);
  const input = {
    seed,
    lotX: -1e6 - e.variant * 7919,
    lotZ: -1e6 - (f * 16 + e.heightClass) * 104729,
    width: PLAN_LOT,
    depth: PLAN_LOT,
    family: e.family,
    overrides: {
      denseBlock: true,
      floors: HEIGHT_CLASSES[e.family][e.heightClass],
      towerBase: e.towerBase,
    },
  };
  return e.landmark
    ? planPrototype({ ...input, overrides: { ...input.overrides, silhouette: 'broad' } }, e.landmark)
    : generateBuildingPlan(input);
}

// family shares by district kind
const FAMILY_MIX: Record<DistrictKind, Partial<Record<FamilyName, number>>> = {
  downtown: { corporate: 0.36, office: 0.2, residential: 0.08, midrise: 0.1, anchored: 0.26 },
  neon: {
    corporate: 0.1,
    office: 0.04,
    industrial: 0.02,
    residential: 0.07,
    midrise: 0.07,
    arcade: 0.04,
    cluster: 0.34,
    anchored: 0.32,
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
    anchored: 0.06,
  },
  residential: {
    corporate: 0.01,
    office: 0.01,
    residential: 0.07,
    midrise: 0.04,
    walkup: 0.05,
    cluster: 0.52,
    anchored: 0.3,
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
    anchored: 0.29,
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

// the block's pavement; model and material are asset keys (AssetManager)
export interface GroundObject {
  kind: 'ground';
  model: string;
  material: string;
  x: number;
  z: number;
}

export type PlannedBlockObject = PlannedBuildingObject | GroundObject | SignObject;

// Even the quietest streets have buildings. Keep these valleys low.
const INFILL_MIX: Partial<Record<FamilyName, number>> = {
  cluster: 0.6,
  walkup: 0.18,
  arcade: 0.1,
  midrise: 0.12,
};

// Landmarks are kept apart: each 3×3 group of blocks has one candidate block,
// which becomes a landmark by its district's chance.
const LANDMARK_CHANCE: Partial<Record<DistrictKind, number>> = {
  downtown: 0.5,
  neon: 0.22,
  industrial: 0.12,
};
const LANDMARK_MIX: Partial<Record<DistrictKind, Partial<Record<FamilyName, number>>>> = {
  downtown: { megatower: 0.36, monolith: 0.34, machine: 0.3 },
  neon: { megatower: 0.3, monolith: 0.2, machine: 0.5 },
  industrial: { monolith: 0.6, machine: 0.4 },
};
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

// Advertising gathers where the crowds are. Each neighbourhood (4×4 blocks) may
// have one great crossing, and the four blocks that meet at it are commercial.
export const CROSSING_CHANCE: Record<DistrictKind, number> = {
  neon: 1,
  downtown: 0.75,
  mixed: 0.4,
  residential: 0.08,
  industrial: 0,
};
export function isCommercial(seed: Seed, x: number, z: number, district: DistrictStyle): boolean {
  const i = Math.floor(x / NEIGHBOURHOOD_SIZE);
  const j = Math.floor(z / NEIGHBOURHOOD_SIZE);
  if (hashFloat(seed, i, j, 'crossing') < CROSSING_CHANCE[district.kind]) {
    // the crossing's block to the north-west: 0..2, so all four are in here
    const a = Math.floor(hashFloat(seed, i, j, 'crossing-x') * 3);
    const b = Math.floor(hashFloat(seed, i, j, 'crossing-z') * 3);
    const u = Math.round((x - i * NEIGHBOURHOOD_SIZE) / CELL_SIZE);
    const v = Math.round((z - j * NEIGHBOURHOOD_SIZE) / CELL_SIZE);
    if (u - a >= 0 && u - a <= 1 && v - b >= 0 && v - b <= 1) return true;
  }
  return hashFloat(seed, x, z, 'commercial') < district.commercial;
}

// Media walls are landmarks, so no two stand on neighbouring blocks: they keep
// to every other block, as on a chessboard, and to MEDIA_WALL_SHARE of those.
const MEDIA_WALL_SHARE = 0.7;
export function mayHaveMediaWall(seed: Seed, x: number, z: number): boolean {
  if ((Math.round(x / CELL_SIZE) + Math.round(z / CELL_SIZE)) % 2) return false;
  return hashFloat(seed, x, z, 'media-wall-block') < MEDIA_WALL_SHARE;
}

export function plannedBuildingAt(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
): { building: PlannedBuildingObject; district: DistrictStyle } {
  const h = (purpose: string) => hashFloat(seed, x, z, 'city:' + purpose);
  const district = districtStyleAt(noise, x, z);
  const density = districtAt(noise, x, z);
  const infill = density < district.emptyBelow;
  const landmark = !infill && isLandmark(seed, x, z, district.kind);
  const mix = infill ? INFILL_MIX : landmark ? LANDMARK_MIX[district.kind]! : FAMILY_MIX[district.kind];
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
  if (!infill && !landmark && isCommercial(seed, x, z, district)) family = 'emporium';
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
  found = plannedBuildingAt(seed, noise, x, z), // cityBlock.ts chooses its own
  shown: readonly ShownAd[] = [], // ads on the blocks around it
): PlannedBlockObject[] {
  const objects: PlannedBlockObject[] = [];
  const { building, district } = found;
  objects.push(building);
  const plan = plans(building);
  const signs: SignObject[] = [];
  const host = {
    x: building.x,
    z: building.z,
    rotation: building.rotation,
  };
  // a block without the district's ads roll has none; commercial blocks, the
  // small street buildings and the shopping street always do, and the shopping
  // street has three times the neon
  const shopping = plan.family === 'arcade';
  const quiet =
    !shopping &&
    !plan.adBays &&
    !FABRIC.has(plan.family) &&
    hashFloat(seed, x, z, 'city:ads') >= district.bigAdChance;
  const mediaWall = mayHaveMediaWall(seed, x, z) ? district.mediaWall : 0;
  const style = shopping
    ? {
        ...district,
        mediaWall,
        neonSigns: district.neonSigns * 3,
        posterChance: Math.min(1, district.posterChance * 1.5),
        roofBoards: district.roofBoards * 2,
      }
    : { ...district, mediaWall };
  if (!quiet) placeSigns(signs, host, seed, style, cachedSignWalls(plan), shown);
  objects.push(...dropOverlappingSigns(signs));
  objects.push({
    kind: 'ground',
    model: 'ground',
    material: 'ground',
    x: x + CITY_BLOCK_SIZE / 2,
    z: z + CITY_BLOCK_SIZE / 2,
  });
  return objects;
}

// A plan's sign walls are worked out once: plans repeat across the city
// (a finite catalogue) and finding the neon slots walks all of a plan's solids.
const SIGN_WALLS = new WeakMap<BuildingPlan, SignWalls>();
export function cachedSignWalls(plan: BuildingPlan): SignWalls {
  let walls = SIGN_WALLS.get(plan);
  if (!walls) SIGN_WALLS.set(plan, (walls = signWalls(plan)));
  return walls;
}

// the families of small street buildings, whose windowed upper floors also
// carry neon (signWalls)
const FABRIC = new Set<FamilyName>(['cluster', 'anchored', 'walkup']);

// landmarks whose shafts carry armour plates instead of signs
const ARMOURED = new Set<FamilyName>(['monolith', 'machine']);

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

// Office families whose lower floors may carry a film. Nobody lives behind an ad.
const FILM_TOWERS = new Set<FamilyName>(['corporate', 'office']);
// Low commercial and street buildings whose roofs may carry a billboard.
const BOARD_ROOFS = new Set<FamilyName>(['cluster', 'anchored', 'walkup', 'midrise']);

// Where signs may go on a plan (see SignWalls). Signs must look out over open
// air (volumes; see placeSigns), so walls facing another part of the building,
// like the gap between two towers, stay bare.
export function signWalls(plan: BuildingPlan): SignWalls {
  const rects: FacadeRect[] = [];
  const screens: FacadeRect[] = [];
  const ground = new Set(
    plan.tiers.filter((t) => t.kind === 'lobby' || t.kind === 'podium').map((t) => t.id),
  );
  for (const wall of plan.walls as Wall[]) {
    if (plan.adBays) break; // its ads have places of their own
    if (plan.tiers[wall.tier].radius || wall.role === 'furnace') continue; // a glowing seam, never covered
    // armour stands in front of these walls: no signs on the landmark's shaft
    if (ARMOURED.has(plan.family) && !ground.has(wall.tier)) continue;
    if (wall.length < 6 || wall.height < 3) continue;
    rects.push(rectOf(wall, wall.y0, wall.y0 + wall.height, WALL_CLEARANCE));
  }
  if (FILM_TOWERS.has(plan.family)) {
    // the towers' faces, one per face; placeSigns keeps only those that look
    // out over open air, not at the other tower
    for (const tier of plan.tiers) {
      if (tier.kind !== 'section' || tier.y1 - tier.y0 <= 45) continue;
      for (const face of tier.faces) {
        const run = plan.runs.find((r) => r.tier === tier.id && r.face === face);
        if (run) screens.push(rectOf(run, tier.y0, tier.y1, RUN_CLEARANCE));
      }
    }
  }
  if (plan.family === 'spire' || plan.family === 'colossus') {
    // Whole faces of the tall city's towers: a film may hang across the plant
    // belts, which lie a little behind the glass.
    const faces = new Map<string, FacadeRect>();
    for (const run of plan.runs as FacadeRun[]) {
      const tier = plan.tiers[run.tier];
      if (tier.radius) continue;
      const rect = rectOf(run, tier.y0, tier.y1, RUN_CLEARANCE);
      const key = [tier.stack, run.face, rect.d, rect.s0, rect.s1].join();
      const below = faces.get(key);
      if (below) below.y1 = rect.y1;
      else faces.set(key, rect);
    }
    screens.push(...[...faces.values()].filter((r) => r.y1 - r.y0 > 45));
  }
  // the screen round a tower's roof, between its light and its top rail
  const crowns: FacadeRect[] = [];
  const screen = plan.solids.filter((o) => o.tag === 'screen');
  const around = (r: Rect, y0: number, y1: number) =>
    FACES.map((face) => {
      const { origin, length } = faceFrame(r, face);
      const side = {
        origin: [origin[0], 0, origin[1]] as [number, number, number],
        along: faceAlong(face),
        normal: faceNormal(face),
        length,
      };
      return rectOf(side, y0, y1, 0);
    });
  if (screen.length) {
    const r = {
      x0: Math.min(...screen.map((o) => o.x0)),
      x1: Math.max(...screen.map((o) => o.x1)),
      z0: Math.min(...screen.map((o) => o.z0)),
      z1: Math.max(...screen.map((o) => o.z1)),
    };
    crowns.push(...around(r, screen[0].y0 + 1.2, screen[0].y1 - 1.2));
  }
  // or the edge of a tower's plain roof, for letters standing on it: a slim
  // rect a little over the roof, clear of the ribs that end in teeth there
  const edges: FacadeRect[] = [];
  if (!screen.length && (plan.family === 'spire' || plan.family === 'colossus')) {
    const highest = plan.tiers.reduce((a, b) => (b.y1 > a.y1 ? b : a));
    if (!highest.radius) edges.push(...around(highest.rect, highest.y1, highest.y1 + 1));
  }
  const volumes = plan.tiers.map((t) => ({ ...t.rect, y0: t.y0, y1: t.y1 }));
  // low buildings' roof edges, for a sign standing on the roof:
  // each stack's top tier, on its windowed faces, set back behind the parapet
  const roofs: FacadeRect[] = [];
  if (BOARD_ROOFS.has(plan.family)) {
    for (const tier of plan.tiers) {
      if (plan.tiers.some((t) => t.stack === tier.stack && t.y1 > tier.y1)) continue;
      for (const run of plan.runs as FacadeRun[]) {
        if (run.tier !== tier.id || run.kind === 'stair' || run.length < 8) continue;
        roofs.push(rectOf(run, tier.y1, tier.y1 + 12, -ROOF_SETBACK));
      }
    }
  }
  const slots = neonSlots(
    // rooftop equipment never moves a sign
    { ...plan, solids: plan.solids.filter((s) => !s.tag.startsWith('roof-')) },
    ground,
  );
  return {
    height: plan.height,
    rects,
    screens,
    volumes,
    roofs,
    crowns,
    edges,
    bays: plan.adBays,
    neonSlots: plan.adBays
      ? slots.filter((slot) => !plan.adBays!.some((bay) => crowds(bay, slot.rect)))
      : slots,
  };
}

// is a neon slot over a place built for an ad, or beside its projecting sign?
function crowds({ kind, rect: a }: AdBay, b: FacadeRect): boolean {
  if (a.n[0] !== b.n[0] || a.n[1] !== b.n[1] || Math.abs(a.d - b.d) > 3) return false;
  const m = kind === 'blade' ? 2 : 0.4;
  return a.s0 < b.s1 + m && b.s0 < a.s1 + m && a.y0 < b.y1 + 0.3 && b.y0 < a.y1 + 0.3;
}

// Shop signs keep to the street: nothing above this height (metres).
export const SHOP_BAND = 16;
// a sign over a part that sticks out further than this would float: skip
const MAX_REACH = 1.2;

// The plan's solids standing on a face (plane offset d along n) up to
// SHOP_BAND, in the face's frame: how far out (o), along it (t0, t1), and
// their heights. reach() then tells how far they stand out over a stretch of
// the face: the surface a sign there must sit on.
interface FacePart {
  o: number;
  t0: number;
  t1: number;
  y0: number;
  y1: number;
}
function faceParts(plan: BuildingPlan, [nx, nz]: [number, number], d: number): FacePart[] {
  const parts: FacePart[] = [];
  for (const b of plan.solids) {
    if (b.y0 >= SHOP_BAND + 4) continue;
    let oMin = Infinity,
      oMax = -Infinity,
      tMin = Infinity,
      tMax = -Infinity;
    for (const x of [b.x0, b.x1])
      for (const z of [b.z0, b.z1]) {
        const o = nx * x + nz * z - d;
        const t = -nz * x + nx * z;
        oMin = Math.min(oMin, o);
        oMax = Math.max(oMax, o);
        tMin = Math.min(tMin, t);
        tMax = Math.max(tMax, t);
      }
    // only parts on this face: from just behind it to a few metres out
    if (oMax <= 0.01 || oMin > 3) continue;
    parts.push({ o: oMax, t0: tMin, t1: tMax, y0: b.y0, y1: b.y1 });
  }
  return parts;
}
function reach(parts: FacePart[], s0: number, s1: number, y0: number, y1: number) {
  let out = 0;
  for (const p of parts) if (p.y1 > y0 && p.y0 < y1 && p.t1 > s0 && p.t0 < s1) out = Math.max(out, p.o);
  return out;
}

// Where neon shop signs may go on a plan, the way they sit on real streets
// (see NeonSlot): the solid band over the ground floor's shop glass, the
// spandrels between the lower floors, blades on the piers between window
// bays, and walls without windows; all low on the building, never over glass.
function neonSlots(plan: BuildingPlan, ground: Set<number>): NeonSlot[] {
  const slots: NeonSlot[] = [];
  let surface = 0;
  // the parts on each face, found once per face plane
  const faces = new Map<string, FacePart[]>();
  const partsOn = (n: [number, number], d: number) => {
    const key = `${n[0].toFixed(4)},${n[1].toFixed(4)},${d.toFixed(2)}`;
    let parts = faces.get(key);
    if (!parts) faces.set(key, (parts = faceParts(plan, n, d)));
    return parts;
  };
  // the face's tangent coordinate of a point u along a run or wall
  const along = (
    f: { origin: [number, number, number]; along: [number, number]; normal: [number, number] },
    u: number,
  ) => -f.normal[1] * (f.origin[0] + f.along[0] * u) + f.normal[0] * (f.origin[2] + f.along[1] * u);
  const plane = (f: { origin: [number, number, number]; normal: [number, number] }) =>
    f.normal[0] * f.origin[0] + f.normal[1] * f.origin[2];
  const rect = (
    n: [number, number],
    d: number,
    s0: number,
    s1: number,
    y0: number,
    y1: number,
  ): FacadeRect => ({
    n,
    d,
    s0: Math.min(s0, s1),
    s1: Math.max(s0, s1),
    y0,
    y1,
  });
  // a horizontal band over a stretch of a face, on whatever stands out most
  const band = (
    n: [number, number],
    d: number,
    s0: number,
    s1: number,
    y0: number,
    y1: number,
    id: number,
    fascia: boolean,
  ) => {
    const lo = Math.min(s0, s1);
    const hi = Math.max(s0, s1);
    const r = reach(partsOn(n, d), lo, hi, y0 + 0.05, y1 - 0.05);
    if (r > MAX_REACH) return;
    slots.push({ kind: 'band', fascia, surface: id, rect: rect(n, d + r, lo, hi, y0, y1) });
  };
  for (const run of plan.runs as FacadeRun[]) {
    if (run.kind === 'stair' || run.y0 >= SHOP_BAND) continue;
    const id = surface++;
    const d = plane(run);
    const n = run.normal;
    const u0 = run.margin;
    const u1 = run.margin + run.bays * run.pitch;
    // the solid band over the shop glass, in shop-wide stretches (on the
    // entrance's face, one stretch is centred over the entrance)
    if (ground.has(run.tier) && run.y0 < 1 && run.head >= 0.7) {
      const top = run.y0 + run.floorHeight;
      const shop = Math.max(1, Math.round(6 / run.pitch)) * run.pitch;
      for (let u = u0; u + 0.5 * shop <= u1; u += shop)
        band(n, d, along(run, u), along(run, Math.min(u + shop, u1)), top - run.head, top, id, true);
    }
    // the spandrels between the lower floors
    for (let k = 1; k <= run.floors; k++) {
      const y = run.y0 + k * run.floorHeight;
      if (y + run.sill > SHOP_BAND) break;
      if (run.head + run.sill < 0.7 || k === run.floors) continue; // the top one is the roof's edge
      band(n, d, along(run, u0), along(run, u1), y - run.head, y + run.sill, id, false);
    }
    // blades on the piers between bays (and the corners), from the first
    // floor up, standing on whatever is out front there
    const y0 = run.y0 + (ground.has(run.tier) && run.y0 < 1 ? run.floorHeight : 0);
    const y1 = Math.min(run.y0 + run.floors * run.floorHeight, SHOP_BAND + 4);
    if (y1 - y0 < 3) continue;
    for (let i = 0; i <= run.bays; i++) {
      const s = along(
        run,
        i === 0 ? run.margin / 2 : i === run.bays ? u1 + (run.length - u1) / 2 : run.margin + i * run.pitch,
      );
      const r = reach(partsOn(n, d), s - 0.4, s + 0.4, y0, y1);
      if (r > MAX_REACH + 0.6) continue;
      slots.push({ kind: 'blade', fascia: false, surface: id, rect: rect(n, d + r, s, s, y0, y1) });
    }
  }
  // walls without windows: flat signs of any shape
  for (const wall of plan.walls as Wall[]) {
    if (wall.role === 'furnace' || plan.tiers[wall.tier].radius || wall.length < 3) continue;
    const y0 = Math.max(wall.y0, 2.5);
    const y1 = Math.min(wall.y0 + wall.height, SHOP_BAND);
    if (y1 - y0 < 2) continue;
    const d = plane(wall);
    const s0 = along(wall, 0);
    const s1 = along(wall, wall.length);
    const r = reach(partsOn(wall.normal, d), Math.min(s0, s1), Math.max(s0, s1), y0, y1);
    if (r > MAX_REACH) continue;
    slots.push({
      kind: 'wall',
      fascia: false,
      surface: surface++,
      rect: rect(wall.normal, d + r, s0, s1, y0, y1),
    });
  }
  return slots;
}
