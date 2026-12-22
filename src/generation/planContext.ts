// Shared building-plan data types and the plan context every family uses
// (SynthCity 2.0 architecture system). Plain data, no three.js.
//
// Local coordinates: Y up, origin at the centre of the lot at street level.
// The front (street side, entrance) faces +z. Every value is a hash of
// (seed, lot position, purpose, integer ids): never traversal order, time or
// Math.random().

import { hashFloat, type Seed } from '../hash.ts';
import {
  FAMILIES,
  PALETTES,
  intRange,
  lerpRange,
  type FamilyName,
  type FamilySpec,
  type FloorUse,
  type SurfaceRole,
  type WindowKind,
} from './buildingFamilies.ts';

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

// 0: +z (front), 1: +x, 2: -z (back), 3: -x
export type Face = 0 | 1 | 2 | 3;
export const FACES: readonly Face[] = [0, 1, 2, 3];

// outward normal of a face (x, z)
export function faceNormal(face: Face): [number, number] {
  return (
    [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ] as const
  )[face] as [number, number];
}
// Horizontal direction of increasing u along a face: to the right when looking
// at the face from outside (up x normal).
export function faceAlong(face: Face): [number, number] {
  const [nx, nz] = faceNormal(face);
  return [nz, -nx];
}

export type TierKind = 'lobby' | 'podium' | 'section' | 'mechanical' | 'core' | 'bridge' | 'mass' | 'terrace';

export interface Tier {
  radius?: number; // rounded footprint corners in metres
  id: number;
  kind: TierKind;
  rect: Rect;
  y0: number;
  y1: number;
  firstFloor: number;
  floors: number;
  floorHeight: number;
  soffit: boolean; // draw the underside (it may overhang the tier below)
  stack: number; // tiers of one stack sit on each other (0 podium, 1 and 2 blades, 3 core, 4+ bridges)
  faces: readonly Face[]; // the faces that are drawn (the others touch a neighbour)
}

export interface Floor {
  index: number;
  y0: number;
  height: number;
  use: FloorUse;
  tier: number;
}

// A group of floors with one occupancy level and light colour.
export interface Zone {
  firstFloor: number;
  floors: number;
  use: FloorUse;
  busy: number; // share of lit suites, 0..1
  warmth: number; // 0 cool white .. 1 warm amber
  seed: number; // integer, for the shader's suite and room hashes
}

// One uninterrupted planar glazed region. origin is its left-bottom corner on
// the frame plane (seen from outside); u runs along `along`, v up.
export interface FacadeRun {
  id: number;
  tier: number;
  face: Face;
  origin: [number, number, number];
  along: [number, number];
  normal: [number, number];
  length: number;
  y0: number;
  floorHeight: number;
  firstFloor: number;
  floors: number;
  bays: number;
  pitch: number;
  margin: number; // solid width before the first bay (corner pier included)
  sill: number; // spandrel below the glass, per floor
  head: number; // spandrel above the glass, per floor
  kind: WindowKind;
}

// An opaque face of a tier (no windows).
export interface Wall {
  tier: number;
  face: Face;
  role: SurfaceRole;
  origin: [number, number, number];
  along: [number, number];
  normal: [number, number];
  length: number;
  y0: number;
  height: number;
}

// An axis-aligned box in local coordinates.
export interface Solid {
  role: SurfaceRole;
  tag: string; // pier, fin, parapet, canopy, plant, ...
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  top?: SurfaceRole; // role of the top face (default: role)
  bottom?: boolean; // draw the underside
  detail?: number; // lowest detail level that draws it (0: always)
}

// A sloping roof volume: the top rises from yLow on one side to yHigh on the
// opposite (high) face.
export interface Wedge {
  role: SurfaceRole;
  rect: Rect;
  y0: number;
  yLow: number;
  yHigh: number;
  high: Face;
}

// A cylinder or frustum (pipes, stacks, tanks): from the centre of its
// start cap along the axis. Open ends draw their inside instead of a cap.
export interface Cylinder {
  role: SurfaceRole;
  tag: string;
  axis: 'x' | 'y' | 'z';
  x: number;
  y: number;
  z: number;
  length: number;
  r0: number; // radius at the start
  r1: number; // radius at the end
  sides: number;
  open?: boolean; // the end is open (a stack): draw the inner wall and a dark floor
  dish?: boolean; // a thin bowl: the end is open and the inside follows the outside
  inner?: SurfaceRole; // role of the inside of an open end (default louver)
  detail?: number;
}

// A convex four-sided profile extruded along a horizontal axis (leaning
// buttresses, stair flights, sloped rails). axis 'z': profile points are
// (x, y) and the prism spans z in [a0, a1]; axis 'x': points are (z, y),
// spanning x in [a0, a1].
export interface Prism {
  role: SurfaceRole;
  tag: string;
  axis: 'x' | 'z';
  a0: number;
  a1: number;
  profile: [number, number][];
  detail?: number;
}

export interface RoofDeck {
  tier: number;
  rect: Rect;
  y: number;
}

export interface Beacon {
  x: number;
  y: number;
  z: number;
  phase: number;
}

// Light a lamp throws on the surfaces around it (plan space; painted into the
// sign light map, src/rendering/signLight.ts).
export interface PlanLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: [number, number, number]; // linear, scaled by its strength
  deck: Rect; // the roof it lights, and nothing beyond
}

// Steam or smoke rising from a roof (drawn by src/rendering/plumes.ts).
export interface PlanPlume {
  x: number;
  y: number;
  z: number;
  strength: number; // 0 (a wisp from a vent) to 1 (a cooling stack)
}

// A wall area reserved for a sign (opaque, never on glass).
export interface SignArea {
  face: Face;
  tier: number;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

// A place built for an ad (families/emporium.ts), its rect on the surface the
// ad sits on, along the tangent [-n.z, n.x]:
//   frame: a framed panel on a blank wall
//   blade: a projecting sign on arms (s0 = s1)
//   roof:  a billboard's space over a roof, standing at height base
export interface AdBay {
  kind: 'frame' | 'blade' | 'roof';
  rect: { n: [number, number]; d: number; s0: number; s1: number; y0: number; y1: number };
  base?: number;
}

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

// Towers stay this far inside their block: in front of it stand the planned
// building's street fronts (about 52 from the centre).
export const TOWER_LIMIT = 44;

export interface PlanOverrides {
  towerBase?: boolean; // the low base of towers: a flat deck within TOWER_LIMIT
  denseBlock?: boolean; // full-size city lot, as opposed to a standalone lab model
  floors?: number; // floors above the podium
  bayPitch?: number;
  recess?: number;
  silhouette?: 'narrow' | 'broad';
}

export interface PlanInput {
  seed: Seed;
  lotX: number; // integer lot position in the world (hash key)
  lotZ: number;
  width: number; // lot size (x)
  depth: number; // lot size (z)
  family: FamilyName;
  overrides?: PlanOverrides;
}

export interface BuildingPlan {
  family: FamilyName;
  seed: Seed;
  lot: { x: number; z: number; width: number; depth: number };
  silhouette: 'narrow' | 'broad';
  palette: number;
  recess: number;
  wear: number; // 0..1, glass dirt and panel weathering
  floorHeight: number;
  bayPitch: number;
  bounds: Bounds;
  tiers: Tier[];
  floors: Floor[];
  zones: Zone[];
  runs: FacadeRun[];
  walls: Wall[];
  solids: Solid[];
  wedges: Wedge[];
  cylinders: Cylinder[];
  prisms: Prism[];
  decks: RoofDeck[];
  beacons: Beacon[];
  lights: PlanLight[];
  plumes: PlanPlume[];
  height: number; // top of the bounds before the rooftop equipment (roofscape.ts)
  signs: SignArea[];
  adBays?: AdBay[];
  colliders: Bounds[];
  entrance: { face: Face; u: number; width: number; height: number };
  core?: Rect; // a tower base's deck, kept clear for the towers
}

export interface BayFit {
  bays: number;
  pitch: number;
  margin: number;
}

// Fit whole bays between two corner piers. The pitch may stretch or shrink by
// up to 8%; otherwise the remainder goes into the margins. Faces too narrow
// for two bays are solid (null).
export function fitBays(length: number, pier: number, pitch: number): BayFit | null {
  const available = length - 2 * pier;
  if (available < pitch * 1.8) return null;
  let bays = Math.max(1, Math.round(available / pitch));
  let fitted = available / bays;
  if (Math.abs(fitted - pitch) / pitch > 0.08) {
    bays = Math.floor(available / pitch);
    fitted = pitch;
  }
  if (bays < 2) return null;
  return { bays, pitch: fitted, margin: pier + (available - bays * fitted) / 2 };
}

export const rectWidth = (r: Rect) => r.x1 - r.x0;
export const rectDepth = (r: Rect) => r.z1 - r.z0;

// face length and the corner where u = 0 (seen from outside, left-bottom)
export function faceFrame(rect: Rect, face: Face): { origin: [number, number]; length: number } {
  switch (face) {
    case 0:
      return { origin: [rect.x0, rect.z1], length: rectWidth(rect) };
    case 1:
      return { origin: [rect.x1, rect.z1], length: rectDepth(rect) };
    case 2:
      return { origin: [rect.x1, rect.z0], length: rectWidth(rect) };
    case 3:
      return { origin: [rect.x0, rect.z0], length: rectDepth(rect) };
  }
}

export const inset = (r: Rect, d: number): Rect => ({
  x0: r.x0 + d,
  x1: r.x1 - d,
  z0: r.z0 + d,
  z1: r.z1 - d,
});

export function round(v: number, step: number): number {
  return Math.round(v / step) * step;
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
}

// The zones that cover a run, clipped to its floors.
export function zonesForRun(plan: BuildingPlan, run: FacadeRun): Zone[] {
  const end = run.firstFloor + run.floors;
  return plan.zones
    .filter((z) => z.firstFloor < end && z.firstFloor + z.floors > run.firstFloor)
    .map((z) => {
      const first = Math.max(z.firstFloor, run.firstFloor);
      return { ...z, firstFloor: first, floors: Math.min(z.firstFloor + z.floors, end) - first };
    });
}

// Rooftop plant units: tag, width, depth, height.
export type PlantUnit = [string, number, number, number];
export const PLANT_UNITS: readonly PlantUnit[] = [
  ['chiller', 4.6, 2.4, 2.5],
  ['fan', 2.6, 2.6, 2.2],
  ['tank', 3.2, 3.2, 3.6],
  ['duct', 7.5, 1.2, 1.3],
  ['cooler', 5.6, 2.8, 2.8],
];

// Everything a family module needs to write a plan: the plan being built,
// its family ranges, the lot hash and helpers that keep floors, tiers, runs
// and walls consistent.
export interface PlanContext {
  plan: BuildingPlan;
  spec: FamilySpec;
  h: (purpose: string, ...ids: number[]) => number;
  fh: number;
  pitch: number;
  pier: number;
  pierProud: number;
  sill: number;
  head: number;
  structural: number;
  finDepth: number;
  narrow: boolean;
  overrides: PlanOverrides;
  width: number;
  depth: number;
  solid(s: Solid): void;
  cylinder(c: Cylinder): void;
  prism(p: Prism): void;
  level(height: number, use: FloorUse, tier?: number): void;
  levelY(i: number): number;
  addTier(
    kind: TierKind,
    r: Rect,
    first: number,
    end: number,
    stack: number,
    faces?: readonly Face[],
    soffit?: boolean,
  ): Tier;
  addRun(
    tier: Tier,
    face: Face,
    kind: WindowKind,
    runPitch: number,
    runSill: number,
    runHead: number,
    runPier?: number,
  ): boolean;
  addWall(tier: Tier, face: Face, role: SurfaceRole): void;
  zoneFor(first: number, floors: number, use: FloorUse, busy: number, warmth: number): void;
  parapet(
    r: Rect,
    y0: number,
    height: number,
    sides: readonly boolean[],
    tag?: string,
    role?: SurfaceRole,
  ): void;
  band(
    r: Rect,
    out: number,
    y0: number,
    y1: number,
    tag: string,
    role?: SurfaceRole,
    sides?: readonly boolean[],
  ): void;
  railing(r: Rect, y0: number): void;
  placePlant(
    area: Rect,
    y0: number,
    tries: number,
    key: number,
    keepOut: Rect[],
    units?: readonly PlantUnit[],
  ): void;
}

export function createPlanContext(input: PlanInput): PlanContext {
  const { seed, lotX, lotZ, width, depth, overrides = {} } = input;
  const spec: FamilySpec = FAMILIES[input.family];
  const h = (purpose: string, ...ids: number[]) => hashFloat(seed, lotX, lotZ, 'plan:' + purpose, ...ids);

  const plan: BuildingPlan = {
    family: input.family,
    seed,
    lot: { x: lotX, z: lotZ, width, depth },
    silhouette: overrides.silhouette ?? (h('silhouette') < 0.5 ? 'narrow' : 'broad'),
    palette: spec.palettes[Math.floor(h('palette') * spec.palettes.length)],
    recess: overrides.recess ?? lerpRange(spec.recess, h('recess')),
    wear: h('wear'),
    floorHeight: round(lerpRange(spec.floorHeight, h('floor-height')), 0.05),
    bayPitch: overrides.bayPitch ?? lerpRange(spec.bayPitch, h('bay-pitch')),
    bounds: { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 },
    tiers: [],
    floors: [],
    zones: [],
    runs: [],
    walls: [],
    solids: [],
    wedges: [],
    cylinders: [],
    prisms: [],
    decks: [],
    beacons: [],
    lights: [],
    plumes: [],
    height: 0,
    signs: [],
    colliders: [],
    entrance: { face: 0 as Face, u: 0, width: 0, height: 0 },
  };
  if (plan.palette >= PALETTES.length) plan.palette = 0;
  if (overrides.towerBase)
    plan.core = { x0: -TOWER_LIMIT, x1: TOWER_LIMIT, z0: -TOWER_LIMIT, z1: TOWER_LIMIT };
  const pier = lerpRange(spec.pier, h('pier'));
  const solid = (s: Solid) => plan.solids.push(s);

  let y = 0;
  const level = (height: number, use: FloorUse, tier = -1) => {
    plan.floors.push({ index: plan.floors.length, y0: y, height, use, tier });
    y += height;
  };
  const levelY = (i: number) =>
    i < plan.floors.length ? plan.floors[i].y0 : plan.floors[i - 1].y0 + plan.floors[i - 1].height;

  const addTier = (
    kind: TierKind,
    r: Rect,
    first: number,
    end: number,
    stack: number,
    faces: readonly Face[] = FACES,
    soffit = false,
  ): Tier => {
    const tier: Tier = {
      id: plan.tiers.length,
      kind,
      rect: r,
      y0: levelY(first),
      y1: levelY(end),
      firstFloor: first,
      floors: end - first,
      floorHeight: (levelY(end) - levelY(first)) / (end - first),
      soffit,
      stack,
      faces,
    };
    plan.tiers.push(tier);
    for (let i = first; i < end; i++)
      if (plan.floors[i].tier < 0 || stack === 1) plan.floors[i].tier = tier.id;
    plan.colliders.push({ x0: r.x0, x1: r.x1, y0: tier.y0, y1: tier.y1, z0: r.z0, z1: r.z1 });
    return tier;
  };

  const zoneFor = (first: number, floors: number, use: FloorUse, busy: number, warmth: number) => {
    plan.zones.push({
      firstFloor: first,
      floors,
      use,
      busy,
      warmth,
      seed: Math.floor(h('zone-seed', first) * 65536),
    });
  };

  const addRun = (
    tier: Tier,
    face: Face,
    kind: WindowKind,
    runPitch: number,
    runSill: number,
    runHead: number,
    runPier = pier,
  ) => {
    const { origin, length } = faceFrame(tier.rect, face);
    const fit = fitBays(length, runPier, runPitch);
    if (!fit) return false;
    plan.runs.push({
      id: plan.runs.length,
      tier: tier.id,
      face,
      origin: [origin[0], tier.y0, origin[1]],
      along: faceAlong(face),
      normal: faceNormal(face),
      length,
      y0: tier.y0,
      floorHeight: tier.floorHeight,
      firstFloor: tier.firstFloor,
      floors: tier.floors,
      bays: fit.bays,
      pitch: fit.pitch,
      margin: fit.margin,
      sill: runSill,
      head: runHead,
      kind,
    });
    return true;
  };
  const addWall = (tier: Tier, face: Face, role: SurfaceRole) => {
    const { origin, length } = faceFrame(tier.rect, face);
    plan.walls.push({
      tier: tier.id,
      face,
      role,
      origin: [origin[0], tier.y0, origin[1]],
      along: faceAlong(face),
      normal: faceNormal(face),
      length,
      y0: tier.y0,
      height: tier.y1 - tier.y0,
    });
  };

  const parapet = (
    r: Rect,
    y0: number,
    height: number,
    sides: readonly boolean[],
    tag = 'parapet',
    role: SurfaceRole = 'metal',
  ) => {
    const t = 0.35;
    const boxes: [number, number, number, number][] = [
      [r.x0, r.x1, r.z1 - t, r.z1],
      [r.x1 - t, r.x1, r.z0, r.z1],
      [r.x0, r.x1, r.z0, r.z0 + t],
      [r.x0, r.x0 + t, r.z0, r.z1],
    ];
    boxes.forEach(([x0, x1, z0, z1], side) => {
      if (!sides[side]) return;
      const alongX = side % 2 === 0;
      // no parapet where a wall already rises from this edge: its face would
      // lie in the wall's plane and the two would fight in the depth buffer
      let open: [number, number][] = [alongX ? [x0, x1] : [z0, z1]];
      for (const { rect: q, y0: from, y1: to, radius } of plan.tiers) {
        if (radius || from > y0 + 0.01 || to < y0 + 0.01) continue;
        const gap = [r.z1 - q.z1, r.x1 - q.x1, q.z0 - r.z0, q.x0 - r.x0][side];
        if (Math.abs(gap) > 0.01) continue;
        const [a, b] = alongX ? [q.x0, q.x1] : [q.z0, q.z1];
        open = open.flatMap(([u, v]): [number, number][] =>
          b <= u || a >= v
            ? [[u, v]]
            : [
                [u, a],
                [b, v],
              ],
        );
      }
      for (const [u, v] of open)
        if (v - u > 0.05)
          solid({
            role,
            tag,
            ...(alongX ? { x0: u, x1: v, z0, z1 } : { x0, x1, z0: u, z1: v }),
            y0,
            y1: y0 + height,
            top: 'frame',
          });
    });
  };
  // a band round the outside of r, out metres proud, from y0 to y1. Only a
  // ring: the roof inside stays clear, so the band's top never lies a
  // hair above a roof (coplanar faces fight in the depth buffer at range).
  // sides: z1, x1, z0, x0, as for parapet.
  const band = (
    r: Rect,
    out: number,
    y0: number,
    y1: number,
    tag: string,
    role: SurfaceRole = 'metal',
    sides: readonly boolean[] = [true, true, true, true],
  ) => {
    const o = inset(r, -out);
    const boxes: [number, number, number, number][] = [
      [o.x0, o.x1, r.z1, o.z1],
      [r.x1, o.x1, r.z0, r.z1],
      [o.x0, o.x1, o.z0, r.z0],
      [o.x0, r.x0, r.z0, r.z1],
    ];
    boxes.forEach(([x0, x1, z0, z1], side) => {
      if (sides[side]) solid({ role, tag, x0, x1, y0, y1, z0, z1, top: 'frame', bottom: true });
    });
  };
  // posts and a top rail inside a low parapet
  const railing = (r: Rect, y0: number) => {
    const rr = inset(r, 0.5);
    const edges: [number, number, number, number][] = [
      [rr.x0, rr.z1, rr.x1, rr.z1],
      [rr.x1, rr.z1, rr.x1, rr.z0],
      [rr.x1, rr.z0, rr.x0, rr.z0],
      [rr.x0, rr.z0, rr.x0, rr.z1],
    ];
    for (const [x0, z0, x1, z1] of edges) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / 2.4));
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const px = x0 + (x1 - x0) * t;
        const pz = z0 + (z1 - z0) * t;
        solid({
          role: 'frame',
          tag: 'rail-post',
          x0: px - 0.05,
          x1: px + 0.05,
          y0,
          y1: y0 + 1.1,
          z0: pz - 0.05,
          z1: pz + 0.05,
          detail: 1,
        });
      }
      solid({
        role: 'frame',
        tag: 'rail',
        x0: Math.min(x0, x1) - 0.04,
        x1: Math.max(x0, x1) + 0.04,
        y0: y0 + 1.05,
        y1: y0 + 1.12,
        z0: Math.min(z0, z1) - 0.04,
        z1: Math.max(z0, z1) + 0.04,
        detail: 1,
      });
    }
  };

  const placePlant = (
    area: Rect,
    y0: number,
    tries: number,
    key: number,
    keepOut: Rect[],
    units: readonly PlantUnit[] = PLANT_UNITS,
  ) => {
    for (let i = 0; i < tries; i++) {
      const [tag, uw, ud, uh] = units[Math.floor(h('unit-kind', key, i) * units.length)];
      const rotate = h('unit-rot', key, i) < 0.5;
      const w = rotate ? ud : uw;
      const d = rotate ? uw : ud;
      if (w > area.x1 - area.x0 || d > area.z1 - area.z0) continue;
      const x = lerpRange([area.x0 + w / 2, area.x1 - w / 2], h('unit-x', key, i));
      const z = lerpRange([area.z0 + d / 2, area.z1 - d / 2], h('unit-z', key, i));
      const r: Rect = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
      if (keepOut.some((k) => overlaps(inset(k, -1.2), r))) continue;
      keepOut.push(r);
      solid({
        role: tag === 'tank' ? 'concrete' : 'metal',
        tag: 'plant-' + tag,
        ...r,
        y0,
        y1: y0 + uh,
        top: tag === 'fan' || tag === 'chiller' || tag === 'cooler' ? 'louver' : 'metal',
        detail: 1,
      });
    }
  };

  return {
    plan,
    spec,
    h,
    fh: plan.floorHeight,
    pitch: plan.bayPitch,
    pier,
    pierProud: 0.25 + 0.3 * h('pier-proud'),
    sill: lerpRange(spec.sill, h('sill')),
    head: lerpRange(spec.head, h('head')),
    structural: intRange(spec.structuralBays, h('structural')),
    finDepth: 0.6 + 0.6 * h('fin-depth'),
    narrow: plan.silhouette === 'narrow',
    overrides,
    width,
    depth,
    solid,
    cylinder: (c) => plan.cylinders.push(c),
    prism: (p) => plan.prisms.push(p),
    level,
    levelY,
    addTier,
    addRun,
    addWall,
    zoneFor,
    parapet,
    band,
    railing,
    placePlant,
  };
}

// The plan's bounding box: tiers, crowns, solids, cylinders, prisms and
// beacons, with a half-metre margin.
export function finishBounds(plan: BuildingPlan): void {
  const xs: number[] = [];
  const zs: number[] = [];
  const ys: number[] = [];
  const add = (x0: number, x1: number, y1: number, z0: number, z1: number) => {
    xs.push(x0, x1);
    zs.push(z0, z1);
    ys.push(y1);
  };
  for (const t of plan.tiers) add(t.rect.x0, t.rect.x1, t.y1, t.rect.z0, t.rect.z1);
  for (const w of plan.wedges) add(w.rect.x0, w.rect.x1, w.yHigh, w.rect.z0, w.rect.z1);
  for (const s of plan.solids) add(s.x0, s.x1, s.y1, s.z0, s.z1);
  for (const c of plan.cylinders) {
    const r = Math.max(c.r0, c.r1);
    const e = [c.axis === 'x' ? c.length : 0, c.axis === 'y' ? c.length : 0, c.axis === 'z' ? c.length : 0];
    add(c.x - r, c.x + r + e[0], c.y + e[1] + (c.axis === 'y' ? 0 : r), c.z - r, c.z + r + e[2]);
  }
  for (const p of plan.prisms) {
    const us = p.profile.map((q) => q[0]);
    const top = Math.max(...p.profile.map((q) => q[1]));
    if (p.axis === 'z') add(Math.min(...us), Math.max(...us), top, p.a0, p.a1);
    else add(p.a0, p.a1, top, Math.min(...us), Math.max(...us));
  }
  for (const b of plan.beacons) add(b.x, b.x, b.y + 0.5, b.z, b.z);
  const b = plan.bounds;
  b.x0 = Math.min(...xs) - 0.5;
  b.x1 = Math.max(...xs) + 0.5;
  b.z0 = Math.min(...zs) - 0.5;
  b.z1 = Math.max(...zs) + 0.5;
  b.y0 = 0;
  b.y1 = Math.max(...ys) + 0.5;
}
