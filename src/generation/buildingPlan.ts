// Procedural building plans (SynthCity 2.0 architecture system).
//
// generateBuildingPlan turns (seed, lot, family) into plain data: tiers,
// floors, facade runs with whole numbers of bays, opaque walls, structural
// solids, roof decks, rooftop plant, beacons, sign areas and collision boxes.
// BuildingKit builds geometry from it; the facade shader draws windows from
// the same runs, so every window sits where the plan says.
//
// Local coordinates: Y up, origin at the centre of the lot at street level.
// The front (street side, entrance) faces +z. Every value is a hash of
// (seed, lot position, purpose, integer ids): never traversal order, time or
// Math.random(). No three.js.

import { hashFloat, type Seed } from '../hash.ts';
import {
  FAMILIES,
  PALETTES,
  intRange,
  lerpRange,
  weighted,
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

export type TierKind = 'lobby' | 'podium' | 'section' | 'mechanical' | 'core' | 'bridge';

export interface Tier {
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

// A wall area reserved for a sign (opaque, never on glass).
export interface SignArea {
  face: Face;
  tier: number;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export interface PlanOverrides {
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
  decks: RoofDeck[];
  beacons: Beacon[];
  signs: SignArea[];
  colliders: Bounds[];
  entrance: { face: Face; u: number; width: number; height: number };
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

const rectWidth = (r: Rect) => r.x1 - r.x0;
const rectDepth = (r: Rect) => r.z1 - r.z0;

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

const inset = (r: Rect, d: number): Rect => ({ x0: r.x0 + d, x1: r.x1 - d, z0: r.z0 + d, z1: r.z1 - d });

// Corporate tower (docs/concepts/architecture-01/corporate.png): two unequal
// glazed blades over a stone colonnade lobby, a recessed dark core between
// them carrying the only red line, glazed bridges across the slot, louver
// belts at shared levels and a sloping metal crown on the taller blade.
// Industrial and residential families reuse it until Milestone 2 gives them
// their own massing.
export function generateBuildingPlan(input: PlanInput): BuildingPlan {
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
    decks: [],
    beacons: [],
    signs: [],
    colliders: [],
    entrance: { face: 0 as Face, u: 0, width: 0, height: 0 },
  };
  if (plan.palette >= PALETTES.length) plan.palette = 0;
  const fh = plan.floorHeight;
  const pitch = plan.bayPitch;
  const pier = lerpRange(spec.pier, h('pier'));
  const pierProud = 0.25 + 0.3 * h('pier-proud');
  const sill = lerpRange(spec.sill, h('sill'));
  const head = lerpRange(spec.head, h('head'));
  const structural = intRange(spec.structuralBays, h('structural'));
  const finDepth = 0.6 + 0.6 * h('fin-depth');
  const narrow = plan.silhouette === 'narrow';
  const solid = (s: Solid) => plan.solids.push(s);

  /*----- massing -----*/

  const shaftW = Math.min(lerpRange(narrow ? spec.narrowShaft : spec.broadShaft, h('shaft-w')), width - 14);
  const shaftD = Math.min(shaftW * (0.5 + 0.22 * h('shaft-d')), depth - 26);
  const podW = Math.min(width, Math.max(shaftW + 12, width * (0.84 + 0.14 * h('podium-w'))));
  const podD = Math.min(depth, Math.max(shaftD + 20, depth * (0.7 + 0.2 * h('podium-d'))));
  const podium: Rect = { x0: -podW / 2, x1: podW / 2, z0: -podD / 2, z1: podD / 2 };
  const sx = (h('shaft-x') - 0.5) * (podW - shaftW - 12) * 0.6;
  const sz = -(0.2 + 0.4 * h('shaft-z')) * (podD - shaftD - 12);
  const shaft: Rect = { x0: sx - shaftW / 2, x1: sx + shaftW / 2, z0: sz - shaftD / 2, z1: sz + shaftD / 2 };
  // blades and the slot between them; the taller blade A is left or right
  const slotW = 5 + 3.5 * h('slot-w');
  const aW = (shaftW - slotW) * (0.5 + 0.14 * h('blade-split'));
  const aLeft = h('blade-side') < 0.5;
  const ax0 = aLeft ? shaft.x0 : shaft.x1 - aW;
  const bladeA: Rect = { x0: ax0, x1: ax0 + aW, z0: shaft.z0, z1: shaft.z1 };
  const bladeB: Rect = aLeft
    ? { x0: bladeA.x1 + slotW, x1: shaft.x1, z0: shaft.z0, z1: shaft.z1 }
    : { x0: shaft.x0, x1: bladeA.x0 - slotW, z0: shaft.z0, z1: shaft.z1 };
  const slot: Rect = aLeft
    ? { x0: bladeA.x1, x1: bladeB.x0, z0: shaft.z0, z1: shaft.z1 }
    : { x0: bladeB.x1, x1: bladeA.x0, z0: shaft.z0, z1: shaft.z1 };
  const coreRecess = 4 + 3.5 * h('core-recess');

  /*----- levels: one floor list shared by every stack -----*/

  const lobbyH = lerpRange(spec.lobbyHeight, h('lobby-h'));
  const podiumFloors = intRange(spec.podiumFloors, h('podium-floors'));
  const podiumFh = round(fh * 1.1, 0.05);
  const beltFh = round(fh * 1.2, 0.05);
  const officeLevels = Math.max(12, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  let y = 0;
  const level = (height: number, use: FloorUse, tier = -1) => {
    plan.floors.push({ index: plan.floors.length, y0: y, height, use, tier });
    y += height;
  };
  level(lobbyH, 'lobby');
  for (let i = 0; i < podiumFloors; i++) level(podiumFh, 'podium');
  const shaftStart = plan.floors.length;
  // louver belts at shared levels: the first after 10-16 office floors
  let untilBelt = 10 + Math.floor(h('belt-first') * 7);
  for (let office = 0, belts = 0; office < officeLevels;) {
    if (untilBelt === 0 && officeLevels - office > 6) {
      const n = intRange(spec.mechanicalFloors, h('belt-floors', belts));
      for (let i = 0; i < n; i++) level(beltFh, 'mechanical');
      belts++;
      untilBelt = 12 + Math.floor(h('belt-gap', belts) * 9);
      continue;
    }
    level(fh, 'office');
    office++;
    untilBelt--;
  }
  const levels = plan.floors.length;
  const topA = levels;
  let topB = shaftStart + Math.round((levels - shaftStart) * (0.6 + 0.22 * h('blade-b-height')));
  while (topB < topA - 2 && plan.floors[topB - 1].use === 'mechanical') topB++;
  const topCore = Math.min(topA - 3, topB + 2);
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

  const lobby = addTier('lobby', podium, 0, 1, 0);
  const podiumTier = podiumFloors > 0 ? addTier('podium', podium, 1, shaftStart, 0) : null;
  const podiumTop = levelY(shaftStart);

  // blades: office sections between belts; belts are recessed louver bands
  const sections: Tier[] = [];
  const belts: Tier[] = [];
  const bladeTiers = (r: Rect, top: number, stack: number, inner: Face) => {
    const out: Tier[] = [];
    let i = shaftStart;
    while (i < top) {
      const use = plan.floors[i].use;
      let j = i;
      while (j < top && plan.floors[j].use === use) j++;
      if (use === 'mechanical') {
        const t = addTier('mechanical', inset(r, 0.6), i, j, stack);
        belts.push(t);
        out.push(t);
      } else {
        const t = addTier('section', r, i, j, stack, FACES, i > shaftStart);
        sections.push(t);
        out.push(t);
      }
      i = j;
    }
    return { tiers: out, inner };
  };
  const innerA: Face = aLeft ? 1 : 3;
  const innerB: Face = aLeft ? 3 : 1;
  const stackA = bladeTiers(bladeA, topA, 1, innerA);
  const stackB = bladeTiers(bladeB, topB, 2, innerB);
  const core = addTier(
    'core',
    { x0: slot.x0, x1: slot.x1, z0: shaft.z0 + 0.5, z1: shaft.z1 - coreRecess },
    shaftStart,
    topCore,
    3,
    [0, 2],
  );
  // glazed bridges across the slot, flush with the blade fronts
  const bridges: Tier[] = [];
  const bridgeCount = 1 + Math.floor(h('bridges') * 2.5);
  for (let k = 0; k < bridgeCount; k++) {
    const span = topB - shaftStart - 8;
    if (span < 4) break;
    const first = shaftStart + 4 + Math.floor(((k + 0.25 + 0.5 * h('bridge-at', k)) / bridgeCount) * span);
    const floors = h('bridge-floors', k) < 0.6 ? 1 : 2;
    let ok = true;
    for (let i = first; i < first + floors; i++) if (plan.floors[i]?.use !== 'office') ok = false;
    if (
      !ok ||
      bridges.some((b) => b.firstFloor <= first + floors + 1 && first <= b.firstFloor + b.floors + 1)
    )
      continue;
    bridges.push(
      addTier(
        'bridge',
        { x0: slot.x0, x1: slot.x1, z0: core.rect.z1, z1: shaft.z1 - 0.6 },
        first,
        first + floors,
        4 + k,
        [0],
        true,
      ),
    );
  }

  /*----- occupancy zones (by level) -----*/

  const occupancy = spec.occupancy;
  const zoneFor = (first: number, floors: number, use: FloorUse, busy: number, warmth: number) =>
    plan.zones.push({
      firstFloor: first,
      floors,
      use,
      busy,
      warmth,
      seed: Math.floor(h('zone-seed', first) * 65536),
    });
  zoneFor(0, 1, 'lobby', 1, 0.62);
  if (podiumFloors > 0) zoneFor(1, podiumFloors, 'podium', 0.3 + 0.3 * h('podium-busy'), 0.55);
  {
    const executive = 3 + Math.floor(h('exec') * 3);
    let f = shaftStart;
    while (f < levels) {
      const use = plan.floors[f].use;
      if (use === 'mechanical') {
        let j = f;
        while (j < levels && plan.floors[j].use === 'mechanical') j++;
        zoneFor(f, j - f, 'mechanical', 0, 0);
        f = j;
        continue;
      }
      let end = f;
      while (end < levels && plan.floors[end].use !== 'mechanical') end++;
      const execStart = Math.max(f, levels - executive);
      const n = Math.min(Math.min(end, execStart) - f, intRange(occupancy.groupFloors, h('group', f)));
      if (n <= 0) {
        // the crown stays mostly dark
        zoneFor(f, end - f, 'executive', 0.06 + 0.14 * h('exec-busy'), 0.85);
        f = end;
        continue;
      }
      zoneFor(
        f,
        n,
        'office',
        weighted(occupancy.busy, h('busy', f)),
        lerpRange(occupancy.warmth, h('warmth', f)),
      );
      f += n;
    }
  }
  for (const zone of plan.zones) {
    for (let i = 0; i < zone.floors; i++) plan.floors[zone.firstFloor + i].use = zone.use;
  }

  /*----- facades -----*/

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

  // lobby: tall glazing behind a stone colonnade, a service wall at the back
  const lobbyPitch = Math.max(5.5, pitch * 2);
  for (const face of FACES) {
    if (face === 2 || !addRun(lobby, face, 'lobby', lobbyPitch, 0.02, 1.4, 1.2))
      addWall(lobby, face, 'concrete');
  }
  if (podiumTier) {
    const signSide: Face = h('sign-side') < 0.5 ? 1 : 3;
    for (const face of FACES) {
      if (
        face === 2 ||
        face === signSide ||
        !addRun(podiumTier, face, 'podium', lobbyPitch / 2, 0.9, 0.9, 1.2)
      ) {
        addWall(podiumTier, face, 'concrete');
        if (face !== 2) {
          const { length } = faceFrame(podium, face);
          plan.signs.push({
            face,
            tier: podiumTier.id,
            u0: length * 0.2,
            u1: length * 0.8,
            y0: podiumTier.y0 + 0.8,
            y1: podiumTier.y1 - 0.8,
          });
        }
      }
    }
  }
  for (const tier of sections)
    for (const face of FACES)
      if (!addRun(tier, face, 'office', pitch, sill, head)) addWall(tier, face, 'metal');
  for (const tier of belts) for (const face of FACES) addWall(tier, face, 'louver');
  for (const face of core.faces) addWall(core, face, 'metal');
  for (const bridge of bridges) {
    if (!addRun(bridge, 0, 'office', pitch * 0.75, 0.15, head, 0.5)) addWall(bridge, 0, 'metal');
  }

  /*----- structure: colonnade, piers, fins, slab edges -----*/

  // stone columns in front of the lobby glass, on the lobby grid
  for (const run of plan.runs.filter((r) => r.tier === lobby.id)) {
    for (let b = 0; b <= run.bays; b++) {
      const u = run.margin + b * run.pitch;
      const [ax, az] = run.along;
      const [nx, nz] = run.normal;
      const cx = run.origin[0] + ax * u + nx * 0.5;
      const cz = run.origin[2] + az * u + nz * 0.5;
      const w = 1.15;
      const d = 1.6;
      solid({
        role: 'concrete',
        tag: 'column',
        x0: cx - (Math.abs(ax) * w + Math.abs(nx) * d) / 2,
        x1: cx + (Math.abs(ax) * w + Math.abs(nx) * d) / 2,
        y0: 0,
        y1: lobby.y1,
        z0: cz - (Math.abs(az) * w + Math.abs(nz) * d) / 2,
        z1: cz + (Math.abs(az) * w + Math.abs(nz) * d) / 2,
      });
    }
  }
  // stone entablature over the colonnade
  solid({
    role: 'concrete',
    tag: 'entablature',
    x0: podium.x0 - 1.4,
    x1: podium.x1 + 1.4,
    y0: lobby.y1 - 0.1,
    y1: lobby.y1 + 1.5,
    z0: podium.z0 - 0.3,
    z1: podium.z1 + 1.4,
    top: 'roof',
    bottom: true,
  });
  // corner piers, every-bay fins and slab edges on the blades
  for (const tier of sections) {
    const r = tier.rect;
    for (const [x0, x1, z0, z1] of [
      [r.x0 - pierProud, r.x0 + pier, r.z0 - pierProud, r.z0 + pier],
      [r.x1 - pier, r.x1 + pierProud, r.z0 - pierProud, r.z0 + pier],
      [r.x0 - pierProud, r.x0 + pier, r.z1 - pier, r.z1 + pierProud],
      [r.x1 - pier, r.x1 + pierProud, r.z1 - pier, r.z1 + pierProud],
    ] as const) {
      solid({
        role: 'metal',
        tag: 'pier',
        x0,
        x1,
        y0: tier.y0,
        y1: tier.y1 + 0.03,
        z0,
        z1,
        bottom: tier.soffit,
      });
    }
  }
  for (const run of plan.runs) {
    const tier = plan.tiers[run.tier];
    if (tier.kind !== 'section') continue;
    const [ax, az] = run.along;
    const [nx, nz] = run.normal;
    for (let b = 1; b < run.bays; b++) {
      const major = b % structural === 0;
      const u = run.margin + b * run.pitch;
      const w = major ? 0.45 : 0.16;
      const out = major ? finDepth : 0.38;
      const cx = run.origin[0] + ax * u;
      const cz = run.origin[2] + az * u;
      const p0 = [cx - (ax * w) / 2 - nx * 0.1, cz - (az * w) / 2 - nz * 0.1];
      const p1 = [cx + (ax * w) / 2 + nx * out, cz + (az * w) / 2 + nz * out];
      solid({
        role: 'frame',
        tag: major ? 'fin' : 'mullion-fin',
        x0: Math.min(p0[0], p1[0]),
        x1: Math.max(p0[0], p1[0]),
        y0: tier.y0,
        y1: tier.y1 + 0.03,
        z0: Math.min(p0[1], p1[1]),
        z1: Math.max(p0[1], p1[1]),
        bottom: tier.soffit,
        detail: major ? 0 : 1,
      });
    }
  }
  for (const tier of sections) {
    for (let i = 1; i < tier.floors; i++) {
      const yy = tier.y0 + i * tier.floorHeight;
      const r = inset(tier.rect, -0.16);
      solid({ role: 'frame', tag: 'slab-edge', ...r, y0: yy - 0.04, y1: yy + 0.2, bottom: true, detail: 1 });
    }
  }
  // belts: a heavy slab band under and over each louver belt
  for (const belt of belts) {
    const r = inset(belt.rect, -0.85);
    solid({
      role: 'metal',
      tag: 'belt-band',
      ...r,
      y0: belt.y0 - 0.02,
      y1: belt.y0 + 0.55,
      top: 'frame',
      bottom: true,
    });
    solid({
      role: 'metal',
      tag: 'belt-band',
      ...r,
      y0: belt.y1 - 0.5,
      y1: belt.y1 + 0.02,
      top: 'frame',
      bottom: true,
    });
  }
  // bridges: frame bands at the floor and roof of each
  for (const bridge of bridges) {
    const r = { ...bridge.rect, z1: bridge.rect.z1 + 0.25 };
    solid({
      role: 'frame',
      tag: 'bridge-band',
      ...r,
      y0: bridge.y0 - 0.45,
      y1: bridge.y0 + 0.08,
      bottom: true,
    });
    solid({ role: 'frame', tag: 'bridge-band', ...r, y0: bridge.y1 - 0.08, y1: bridge.y1 + 0.45 });
  }
  // the red line, confined to the core's face
  {
    const cx = (slot.x0 + slot.x1) / 2;
    const z = core.rect.z1;
    solid({
      role: 'frame',
      tag: 'core-rib',
      x0: cx - 0.45,
      x1: cx + 0.45,
      y0: core.y0,
      y1: core.y1 + 0.5,
      z0: z - 0.1,
      z1: z + 0.35,
    });
    solid({
      role: 'accent',
      tag: 'red-line',
      x0: cx - 0.12,
      x1: cx + 0.12,
      y0: core.y0 + 2,
      y1: core.y1 - 1,
      z0: z,
      z1: z + 0.42,
    });
  }

  /*----- entrance -----*/

  {
    const { length } = faceFrame(podium, 0);
    const run = plan.runs.find((r) => r.tier === lobby.id && r.face === 0);
    let u = (slot.x0 + slot.x1) / 2 - podium.x0;
    if (run) u = run.margin + (Math.floor((u - run.margin) / run.pitch) + 0.5) * run.pitch;
    u = Math.max(8, Math.min(length - 8, u));
    const w = run ? run.pitch - 1.3 : 6;
    const ch = Math.min(lobbyH - 2, 4.6);
    plan.entrance = { face: 0, u, width: w, height: ch };
    const x = podium.x0 + u;
    const z = podium.z1 + 1.2;
    const canopyDepth = 4 + 2 * h('canopy');
    solid({
      role: 'metal',
      tag: 'canopy',
      x0: x - w / 2 - 2,
      x1: x + w / 2 + 2,
      y0: ch,
      y1: ch + 0.45,
      z0: z - 0.3,
      z1: z + canopyDepth,
      top: 'roof',
      bottom: true,
    });
    solid({
      role: 'lamp',
      tag: 'canopy-light',
      x0: x - w / 2 - 1.7,
      x1: x + w / 2 + 1.7,
      y0: ch - 0.06,
      y1: ch,
      z0: z + canopyDepth - 0.7,
      z1: z + canopyDepth - 0.35,
    });
  }
  {
    // service doors at the back of the lobby
    const { length } = faceFrame(podium, 2);
    for (let i = 0; i < 2; i++) {
      const u = length * (0.25 + 0.4 * i + 0.1 * h('dock', i));
      const x = podium.x1 - u;
      solid({
        role: 'shutter',
        tag: 'dock-door',
        x0: x - 2.1,
        x1: x + 2.1,
        y0: 0,
        y1: 4.4,
        z0: podium.z0 - 0.12,
        z1: podium.z0 + 0.05,
      });
      solid({
        role: 'lamp',
        tag: 'dock-light',
        x0: x - 0.5,
        x1: x + 0.5,
        y0: 4.9,
        y1: 5.05,
        z0: podium.z0 - 0.5,
        z1: podium.z0,
      });
    }
  }

  /*----- roofs -----*/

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
      if (sides[side]) solid({ role, tag, x0, x1, y0, y1: y0 + height, z0, z1, top: 'frame' });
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

  // podium roof
  plan.decks.push({ tier: (podiumTier ?? lobby).id, rect: podium, y: podiumTop });
  if (podiumTier) parapet(podium, podiumTop, 1.1, [true, true, true, true], 'parapet', 'concrete');
  // belt tops are covered by the next section; decks at the blade, core and bridge tops
  const topTierA = stackA.tiers[stackA.tiers.length - 1];
  const topTierB = stackB.tiers[stackB.tiers.length - 1];
  const roofA = topTierA.y1;
  const roofB = topTierB.y1;
  plan.decks.push(
    { tier: topTierB.id, rect: bladeB, y: roofB },
    { tier: core.id, rect: core.rect, y: core.y1 },
  );
  parapet(bladeB, roofB, 0.45, [true, true, true, true]);
  railing(bladeB, roofB);
  parapet(core.rect, core.y1, 1.0, [true, false, true, false]);

  // the sloping crown on blade A: rises toward the front or the outer side
  const crownH = lerpRange(spec.crown, h('crown-h')) * (narrow ? 1.2 : 1);
  const crownHigh: Face = h('crown-side') < 0.6 ? 0 : aLeft ? 3 : 1;
  plan.wedges.push({
    role: 'frame',
    rect: inset(bladeA, -0.2),
    y0: roofA,
    yLow: roofA + 2.5,
    yHigh: roofA + crownH,
    high: crownHigh,
  });
  plan.colliders.push({ ...bladeA, y0: roofA, y1: roofA + crownH });
  {
    // beacon at the crown's tip
    const r = bladeA;
    const tip: [number, number] =
      crownHigh === 0 ? [aLeft ? r.x0 : r.x1, r.z1] : [crownHigh === 1 ? r.x1 : r.x0, r.z1];
    plan.beacons.push({ x: tip[0], y: roofA + crownH + 0.6, z: tip[1], phase: h('beacon', 0) });
  }

  // plant, access room and mast on blade B; corner beacons
  const keepOut: Rect[] = [];
  const access: Rect = (() => {
    const w = 4.2,
      d = 3.4;
    const x = aLeft ? bladeB.x1 - 2.4 - w / 2 : bladeB.x0 + 2.4 + w / 2;
    const z = bladeB.z0 + 2.4 + d / 2;
    return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  })();
  solid({
    role: 'concrete',
    tag: 'plant-access',
    ...access,
    y0: roofB,
    y1: roofB + 3.2,
    top: 'roof',
    detail: 0,
  });
  solid({
    role: 'lamp',
    tag: 'access-light',
    x0: (access.x0 + access.x1) / 2 - 0.3,
    x1: (access.x0 + access.x1) / 2 + 0.3,
    y0: roofB + 2.5,
    y1: roofB + 2.65,
    z0: access.z1,
    z1: access.z1 + 0.25,
  });
  keepOut.push(access);
  // mast: a plinth, a shaft and two arms
  const mx = (bladeB.x0 + bladeB.x1) / 2 + (aLeft ? 3 : -3);
  const mz = (bladeB.z0 + bladeB.z1) / 2 + 2;
  const mastH = 16 + 20 * h('mast-h');
  const plinth: Rect = { x0: mx - 1.4, x1: mx + 1.4, z0: mz - 1.4, z1: mz + 1.4 };
  solid({ role: 'metal', tag: 'mast-plinth', ...plinth, y0: roofB, y1: roofB + 3 });
  solid({
    role: 'frame',
    tag: 'mast',
    x0: mx - 0.45,
    x1: mx + 0.45,
    y0: roofB + 3,
    y1: roofB + 3 + mastH * 0.55,
    z0: mz - 0.45,
    z1: mz + 0.45,
  });
  solid({
    role: 'frame',
    tag: 'mast',
    x0: mx - 0.2,
    x1: mx + 0.2,
    y0: roofB + 3 + mastH * 0.55,
    y1: roofB + 3 + mastH,
    z0: mz - 0.2,
    z1: mz + 0.2,
  });
  for (const f of [0.4, 0.7]) {
    solid({
      role: 'frame',
      tag: 'mast-arm',
      x0: mx - 2,
      x1: mx + 2,
      y0: roofB + 3 + mastH * f,
      y1: roofB + 3.18 + mastH * f,
      z0: mz - 0.1,
      z1: mz + 0.1,
      detail: 1,
    });
  }
  plan.beacons.push({ x: mx, y: roofB + 3.6 + mastH, z: mz, phase: h('beacon', 1) });
  keepOut.push(inset(plinth, -0.5));
  for (const [i, [bx, bz]] of [
    [bladeB.x0 + 0.6, bladeB.z1 - 0.6],
    [bladeB.x1 - 0.6, bladeB.z1 - 0.6],
  ].entries()) {
    plan.beacons.push({ x: bx, y: roofB + 1.2, z: bz, phase: h('beacon', 2 + i) });
    keepOut.push({ x0: bx - 2, x1: bx + 2, z0: bz - 2, z1: bz + 2 });
  }
  const units: [string, number, number, number][] = [
    ['chiller', 4.6, 2.4, 2.5],
    ['fan', 2.6, 2.6, 2.2],
    ['tank', 3.2, 3.2, 3.6],
    ['duct', 7.5, 1.2, 1.3],
    ['cooler', 5.6, 2.8, 2.8],
  ];
  const placePlant = (area: Rect, y0: number, tries: number, key: number) => {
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
  placePlant(inset(bladeB, 2.2), roofB, 16, 0);
  placePlant(inset(core.rect, 1.2), core.y1, 4, 1);

  /*----- bounds -----*/

  const b = plan.bounds;
  b.x0 = Math.min(podium.x0, ...plan.solids.map((s) => s.x0)) - 0.5;
  b.x1 = Math.max(podium.x1, ...plan.solids.map((s) => s.x1)) + 0.5;
  b.z0 = Math.min(podium.z0, ...plan.solids.map((s) => s.z0)) - 0.5;
  b.z1 = Math.max(podium.z1, ...plan.solids.map((s) => s.z1)) + 0.5;
  b.y0 = 0;
  b.y1 =
    Math.max(roofA + crownH, ...plan.solids.map((s) => s.y1), ...plan.beacons.map((s) => s.y + 0.5)) + 0.5;
  return plan;
}

function round(v: number, step: number): number {
  return Math.round(v / step) * step;
}

function overlaps(a: Rect, b: Rect): boolean {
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
