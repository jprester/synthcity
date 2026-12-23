// The city's upper levels, for people on foot: bridges across the streets
// between tall buildings, and viaducts that run along a street high over it,
// turn off into a tower at either end and send walks into others on the way.
// Under a viaduct hangs a monorail (src/classes/SkywayKit.ts). Pure data: a skyway is made
// of pieces, each straight or a part of a circle (src/classes/SkywayKit.ts
// builds them).
//
// Heights are shared with two others. The flying traffic (traffic.ts) keeps
// to the middle of the streets at 40 + 200n over those running along z, and at
// 20 and 60 + 200n over those along x. The cruise (cruise.ts) keeps to two
// storeys, and changes between them only over open streets, which have no
// bridges.

import { hashFloat, type Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import type { FamilyName } from './buildingFamilies.ts';
import type { BuildingPlan } from './buildingPlan.ts';
import { cityBuildingAt, towersAt } from './cityBlock.ts';
import type { CatalogueEntry } from './cityPlan.ts';
import { districtKindAt, type DistrictKind } from './districts.ts';
import { roadsAt } from './roads.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, ROAD_WIDTH } from './world.ts';

type Plans = (e: CatalogueEntry) => BuildingPlan;
export type SkywayStyle = 'viaduct' | 'ramp' | 'deck' | 'truss' | 'tube';

// Lateral places are along the piece's local x: +x is to the right of someone
// looking back along it. A heading turns from +z towards +x.
export interface SkywayPiece {
  style: SkywayStyle;
  x: number; // where it starts, at road level
  y: number;
  z: number;
  heading: number; // radians
  curve: number; // 1 / radius, positive towards local +x; 0 is straight
  length: number;
  s: number; // distance along the whole road where it starts
  half: number; // half its width
  tint: number; // 0..1, one per skyway
  // stretches of its parapets, by side (local -x, +x)
  rails: [Stretch[], Stretch[]];
  portals: { at: 'start' | 'end' }[]; // openings in walls
  pylons: number[]; // distances along it
}
export type Stretch = [from: number, to: number];

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export const HALF: Record<SkywayStyle, number> = { viaduct: 7, ramp: 2.6, deck: 5, truss: 3, tube: 2.6 };
export const DEPTH = 2.6; // of the structure below the road
export const HEADROOM = 6.5; // of its lamps and portals above it
const INSIDE = 7; // how deep a building must at least be behind the wall
export const HANG = 5; // of the monorail under a viaduct's structure
export const depthOf = (style: SkywayStyle) => DEPTH + (style === 'viaduct' ? HANG : 0);
// By the axis it runs along: its trains pass over the flying traffic below, and
// that of the crossing streets passes over its lamps.
const VIADUCT_HEIGHT = { z: 52.5, x: 73 };
const BEND = 19; // radius of a viaduct's turn into a tower
const RAMP_BEND = 18;

// where bridges go, by height: between the traffic's lanes and the cruise's storeys
const LEVELS: readonly (readonly [number, number])[] = [
  [67, 85],
  [155, 178],
  [190, 207],
  [271, 285],
  [395, 409],
  [472, 540],
];
const BRIDGES: Record<DistrictKind, number> = {
  downtown: 0.8, // chance per level where buildings stand on both sides
  neon: 0.45,
  mixed: 0.1,
  residential: 0.03,
  industrial: 0.06,
};
const OPEN_STREETS = 0.34;
const VIADUCTS = 0.42; // of the streets through a district that has them
const WINDOW = 9; // blocks; a viaduct stays within one stretch of its street
const MIN_SPAN = 20;
const MAX_SPAN = 84;

// Families whose walls are plain enough to land on.
const HOSTS = new Set<FamilyName>([
  'spire',
  'colossus',
  'corporate',
  'office',
  'residential',
  'anchored',
  'midrise',
]);

// Streets are numbered; street n's middle is at n * CELL_SIZE - ROAD_WIDTH / 2.
// axis: the direction it runs in.
export type Axis = 'x' | 'z';
export const isOpenStreet = (seed: Seed, axis: Axis, line: number) =>
  hashFloat(seed, line, 'open-street-' + axis) < OPEN_STREETS;

/*----- the buildings on a block, as boxes -----*/

interface Volume extends Box {
  host: boolean;
  radius: number;
}
interface World {
  volumes: Map<string, Volume[]>;
  runs: Map<string, SkywayPiece[]>;
  bridges: Map<string, SkywayPiece[]>;
}
const KEPT = 3000;
const worlds = new WeakMap<Perlin, World>();
function remember<T>(map: Map<string, T>, key: string, make: () => T): T {
  let value = map.get(key);
  if (value === undefined) {
    value = make();
    if (map.size >= KEPT) map.delete(map.keys().next().value!);
    map.set(key, value);
  }
  return value;
}
function worldOf(noise: Perlin): World {
  let w = worlds.get(noise);
  if (!w) worlds.set(noise, (w = { volumes: new Map(), runs: new Map(), bridges: new Map() }));
  return w;
}

function volumesAt(seed: Seed, noise: Perlin, i: number, j: number, plans: Plans): Volume[] {
  return remember(worldOf(noise).volumes, `${seed},${i},${j}`, () => {
    const [x, z] = [i * CELL_SIZE, j * CELL_SIZE];
    const towers = towersAt(seed, noise, x, z);
    const { building } = cityBuildingAt(seed, noise, x, z, towers);
    return [building, ...towers].flatMap((b) => {
      const plan = plans(b);
      const a = (b.rotation * Math.PI) / 180;
      const [cos, sin] = [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
      return plan.tiers.map((t): Volume => {
        const xs = [t.rect.x0 * cos + t.rect.z0 * sin, t.rect.x1 * cos + t.rect.z1 * sin];
        const zs = [t.rect.z0 * cos - t.rect.x0 * sin, t.rect.z1 * cos - t.rect.x1 * sin];
        // nothing passes close over a low building's roof and its equipment
        const top = b.kind === 'planned' && t.y1 > plan.height - 12 ? plan.height + 9 : t.y1;
        return {
          x0: b.x + Math.min(...xs),
          x1: b.x + Math.max(...xs),
          z0: b.z + Math.min(...zs),
          z1: b.z + Math.max(...zs),
          y0: t.y0,
          y1: top,
          host: HOSTS.has(b.family) && !b.landmark,
          radius: t.radius ?? 0,
        };
      });
    });
  });
}

// The wall a road at height y meets, coming from the street at place c along
// it, half wide: its distance across, or null where there is none to land on.
// dir: which way across it looks (+1 to higher coordinates).
function wallAt(
  volumes: readonly Volume[],
  axis: Axis,
  dir: 1 | -1,
  y: number,
  c: number,
  half: number,
  depth = DEPTH,
) {
  const [a0, a1, b0, b1] =
    axis === 'z' ? (['x0', 'x1', 'z0', 'z1'] as const) : (['z0', 'z1', 'x0', 'x1'] as const);
  let nearest: Volume | null = null;
  const front = (v: Volume) => (dir > 0 ? v[a0] : -v[a1]);
  for (const v of volumes) {
    if (v.y1 < y - depth - 1 || v.y0 > y + HEADROOM + 1) continue;
    if (v[b1] < c - half - 1.5 || v[b0] > c + half + 1.5) continue;
    if (!nearest || front(v) < front(nearest)) nearest = v;
  }
  if (!nearest || !nearest.host) return null;
  const v = nearest;
  if (v.y0 > y - depth - 1 || v.y1 < y + HEADROOM + 1) return null;
  if (v[b0] + v.radius > c - half - 1.5 || v[b1] - v.radius < c + half + 1.5) return null;
  if (v[a1] - v[a0] < INSIDE + 3) return null; // it would come out at the back
  return dir > 0 ? v[a0] : v[a1];
}

/*----- bridges -----*/

const rail = (length: number): [Stretch[], Stretch[]] => [[[0, length]], [[0, length]]];

// The bridges over the street west (axis z) or north (axis x) of block i, j.
function bridgesOver(seed: Seed, noise: Perlin, axis: Axis, i: number, j: number, plans: Plans) {
  return remember(worldOf(noise).bridges, `${seed},${axis},${i},${j}`, () => {
    const out: SkywayPiece[] = [];
    const [line, block] = axis === 'z' ? [i, j] : [j, i];
    if (isOpenStreet(seed, axis, line)) return out;
    const h = (purpose: string, ...ids: number[]) =>
      hashFloat(seed, line, block, 'skybridge-' + axis + purpose, ...ids);
    const middle = CITY_BLOCK_SIZE / 2;
    const kind = districtKindAt(noise, i * CELL_SIZE + middle, j * CELL_SIZE + middle);
    const near = volumesAt(seed, noise, i, j, plans);
    const far =
      axis === 'z' ? volumesAt(seed, noise, i - 1, j, plans) : volumesAt(seed, noise, i, j - 1, plans);
    const viaduct = viaductOver(seed, noise, axis, line, block, plans).length > 0;
    const street = line * CELL_SIZE - ROAD_WIDTH / 2;
    LEVELS.forEach(([low, high], level) => {
      if (h('level', level) >= BRIDGES[kind] || out.length >= 4) return;
      // the lowest over a street with a viaduct rise clear of it
      const floor = viaduct && axis === 'x' ? Math.max(low, VIADUCT_HEIGHT.x + 11) : low;
      if (floor > high) return;
      const r = h('style', level);
      const style: SkywayStyle = r < 0.5 ? 'deck' : r < 0.76 ? 'truss' : 'tube';
      const half = HALF[style];
      for (let attempt = 0; attempt < 8; attempt++) {
        const y = Math.round(floor + (high - floor) * h('height', level, attempt));
        const c = block * CELL_SIZE + 14 + 100 * h('place', level, attempt);
        const to = wallAt(near, axis, 1, y, c, half);
        const from = wallAt(far, axis, -1, y, c, half);
        if (to === null || from === null) continue;
        const span = to - from;
        if (span < MIN_SPAN || span > MAX_SPAN || from > street || to < street) continue;
        const tint = h('tint', level);
        const place = (y: number, style: SkywayStyle): SkywayPiece => ({
          style,
          x: axis === 'z' ? from : c,
          z: axis === 'z' ? c : from,
          y,
          heading: axis === 'z' ? Math.PI / 2 : 0,
          curve: 0,
          length: span,
          s: 1000 * tint,
          half: HALF[style],
          tint,
          rails: rail(span),
          portals: [{ at: 'start' }, { at: 'end' }],
          pylons: [],
        });
        out.push(place(y, style));
        // now and then a second one right over it
        const over = y + 13;
        if (
          style !== 'tube' &&
          over <= high &&
          h('double', level) < 0.6 &&
          wallAt(near, axis, 1, over, c, half) === to &&
          wallAt(far, axis, -1, over, c, half) === from
        )
          out.push(place(over, style));
        break;
      }
    });
    return out;
  });
}

/*----- viaducts -----*/

// Follows a road piece by piece.
class Pen {
  pieces: SkywayPiece[] = [];
  x: number;
  y: number;
  z: number;
  heading: number;
  readonly style: SkywayStyle;
  readonly tint: number;
  s = 0;
  constructor(style: SkywayStyle, tint: number, x: number, y: number, z: number, heading: number) {
    this.style = style;
    this.tint = tint;
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading;
  }
  draw(length: number, curve = 0): SkywayPiece {
    const piece: SkywayPiece = {
      style: this.style,
      x: this.x,
      y: this.y,
      z: this.z,
      heading: this.heading,
      curve,
      length,
      s: this.s,
      half: HALF[this.style],
      tint: this.tint,
      rails: rail(length),
      portals: [],
      pylons: [],
    };
    this.pieces.push(piece);
    const end = pointOn(piece, length);
    this.x = end.x;
    this.z = end.z;
    this.heading = end.heading;
    this.s += length;
    return piece;
  }
}

// The place s along a piece, aside from its middle.
export function pointOn(p: SkywayPiece, s: number, aside = 0): { x: number; z: number; heading: number } {
  const turn = p.curve * s;
  const lx = (p.curve ? (1 - Math.cos(turn)) / p.curve : 0) + aside * Math.cos(turn);
  const lz = (p.curve ? Math.sin(turn) / p.curve : s) - aside * Math.sin(turn);
  const [cos, sin] = [Math.cos(p.heading), Math.sin(p.heading)];
  return { x: p.x + lx * cos + lz * sin, z: p.z - lx * sin + lz * cos, heading: p.heading + turn };
}

// Is a road free of buildings all the way, up to its last metres?
function isFree(pieces: readonly SkywayPiece[], volumes: readonly Volume[]): boolean {
  return pieces.every((p) => {
    for (let s = 0; s <= p.length; s += 2) {
      if (p.portals.some((q) => (q.at === 'end' ? p.length - s : s) < 2)) continue;
      for (const aside of [-p.half, 0, p.half]) {
        const at = pointOn(p, s, aside);
        for (const v of volumes)
          if (
            at.x > v.x0 - 1 &&
            at.x < v.x1 + 1 &&
            at.z > v.z0 - 1 &&
            at.z < v.z1 + 1 &&
            v.y1 > p.y - depthOf(p.style) - 1 &&
            v.y0 < p.y + HEADROOM
          )
            return false;
      }
    }
    return true;
  });
}

interface Exit {
  side: 1 | -1; // across the street
  c: number; // where along the street its road meets the wall
  wall: number; // across coordinate
}

// The viaduct over a street's stretch, whole; empty for most.
function viaductAlong(seed: Seed, noise: Perlin, axis: Axis, line: number, part: number, plans: Plans) {
  return remember(worldOf(noise).runs, `${seed},${axis},${line},${part}`, () => {
    const h = (purpose: string, ...ids: number[]) =>
      hashFloat(seed, line, part, 'viaduct-' + axis + purpose, ...ids);
    if (h('') >= VIADUCTS) return [];
    // the low expressways and their pylons have the street to themselves
    const corner = line * CELL_SIZE;
    const [cx, cz] = axis === 'z' ? [corner, 0] : [0, corner];
    if (roadsAt(seed, cx, cz).some((r) => r.height && r.east === (axis === 'x'))) return [];

    const street = corner - ROAD_WIDTH / 2;
    const y = VIADUCT_HEIGHT[axis];
    const first = part * WINDOW;
    const cell = (block: number, side: 1 | -1): [number, number] =>
      axis === 'z' ? [side > 0 ? line : line - 1, block] : [block, side > 0 ? line : line - 1];
    const volumes = (block: number, side: 1 | -1) => volumesAt(seed, noise, ...cell(block, side), plans);
    const busy = (block: number) =>
      ([1, -1] as const).some((side) => {
        const [i, j] = cell(block, side);
        const kind = districtKindAt(
          noise,
          i * CELL_SIZE + CITY_BLOCK_SIZE / 2,
          j * CELL_SIZE + CITY_BLOCK_SIZE / 2,
        );
        return kind === 'downtown' || kind === 'neon';
      });
    // where a road of a style can leave for a tower on a block
    const exits = (block: number, style: 'viaduct' | 'ramp', reach: number): Exit[] => {
      const out: Exit[] = [];
      for (let n = 0; n < 12; n++) {
        const side = h('side', block, n) < 0.5 ? 1 : -1;
        const c = block * CELL_SIZE + 24 + 80 * h('exit', block, n);
        const wall = wallAt(volumes(block, side), axis, side, y, c, HALF[style], depthOf(style));
        if (wall !== null && Math.abs(wall - street) > reach + 3) out.push({ side, c, wall });
      }
      return out;
    };
    // the longest stretch of tall districts, with a tower to end in on both ends
    let best: [number, number] = [0, -1];
    for (let a = 0, b = 0; b <= WINDOW; b++) {
      if (b < WINDOW && busy(first + b)) continue;
      if (b - a > best[1] - best[0] + 1) best = [a, b - 1];
      a = b + 1;
    }
    let [a, b] = [first + best[0], first + best[1]];

    // Directions: along the street and across it, in the world and as headings.
    const point = (across: number, along: number) => (axis === 'z' ? [across, along] : [along, across]);
    const forward = axis === 'z' ? 0 : Math.PI / 2;
    const acrossHeading = (side: 1 | -1) => (axis === 'z' ? (side * Math.PI) / 2 : side > 0 ? 0 : Math.PI);
    // turning from the street towards a side, a heading grows or falls
    const turnTo = (side: 1 | -1) => (axis === 'z' ? side : -side) as 1 | -1;
    const quarter = Math.PI / 2;

    const starting = (e: Exit) => {
      const [x, z] = point(e.wall, e.c);
      const pen = new Pen('viaduct', h('tint'), x, y, z, acrossHeading(-e.side as 1 | -1));
      pen.draw(Math.abs(e.wall - street) - BEND).portals.push({ at: 'start' });
      pen.draw(BEND * quarter, turnTo(e.side) / BEND);
      return pen;
    };
    let pen: Pen | null = null;
    for (; b - a >= 2 && !pen; pen ? 0 : a++)
      for (const e of exits(a, 'viaduct', BEND)) {
        const draft = starting(e);
        if (!isFree(draft.pieces, volumes(a, e.side))) continue;
        pen = draft;
        break;
      }
    if (!pen) return [];
    const from = axis === 'z' ? pen.z : pen.x;
    // the far end
    let ending: { e: Exit; pieces: SkywayPiece[] } | null = null;
    for (; b - a >= 1 && !ending; b--)
      for (const e of exits(b, 'viaduct', BEND)) {
        const [x, z] = point(street, e.c - BEND);
        const tail = new Pen('viaduct', pen.tint, x, y, z, forward);
        tail.s = pen.s + e.c - BEND - from;
        tail.draw(BEND * quarter, turnTo(e.side) / BEND);
        tail.draw(Math.abs(e.wall - street) - BEND).portals.push({ at: 'end' });
        if (!isFree(tail.pieces, volumes(b, e.side))) continue;
        ending = { e, pieces: tail.pieces };
        break;
      }
    if (!ending) return [];
    const to = ending.e.c - BEND;
    if (to - from < 1.5 * CELL_SIZE) return [];

    // ramps off it, at most one to a block, always leaving forwards
    const ramps: { at: number; side: 1 | -1; pieces: SkywayPiece[] }[] = [];
    const half = HALF.viaduct;
    const aside = half - HALF.ramp; // where a ramp's middle starts
    for (let block = Math.ceil(from / CELL_SIZE); (block + 1) * CELL_SIZE < to; block++) {
      if (h('ramp', block) >= 0.6) continue;
      for (const e of exits(block, 'ramp', aside + RAMP_BEND)) {
        const at = e.c - RAMP_BEND;
        if (at < from + 5 || at + 20 > to) continue;
        const [x, z] = point(street + e.side * aside, at);
        // its road starts just under the viaduct's
        const ramp = new Pen('ramp', pen.tint, x, y - 0.06, z, forward);
        const bend = ramp.draw(RAMP_BEND * quarter, turnTo(e.side) / RAMP_BEND);
        ramp.draw(Math.abs(e.wall - street) - aside - RAMP_BEND).portals.push({ at: 'end' });
        if (!isFree(ramp.pieces, volumes(block, e.side))) continue;
        // its outer parapet begins where it has left the viaduct
        const leaves = Math.acos((aside + RAMP_BEND - half) / (RAMP_BEND + HALF.ramp));
        bend.rails[turnTo(e.side) > 0 ? 0 : 1][0][0] = leaves * RAMP_BEND;
        ramps.push({ at, side: e.side, pieces: ramp.pieces });
        break;
      }
    }

    // the street's stretch, cut where the blocks meet
    const gap = Math.sqrt((RAMP_BEND + HALF.ramp) ** 2 - (aside + RAMP_BEND - half) ** 2);
    for (let at = from; at < to - 0.01;) {
      const next = Math.min(
        to,
        (Math.floor((at + ROAD_WIDTH / 2 + 0.01) / CELL_SIZE) + 1) * CELL_SIZE - ROAD_WIDTH / 2,
      );
      const piece = pen.draw(next - at);
      for (const r of ramps) {
        const [g0, g1] = [r.at - at, r.at + gap - at];
        const edge = turnTo(r.side) > 0 ? 1 : 0;
        piece.rails[edge] = piece.rails[edge].flatMap(([r0, r1]): Stretch[] =>
          g1 <= r0 || g0 >= r1
            ? [[r0, r1]]
            : (
                [
                  [r0, g0],
                  [g1, r1],
                ] as Stretch[]
              ).filter(([u, v]) => v - u > 0.05),
        );
      }
      // pylons stand beside the lanes of the street, clear of the crossings
      for (let n = Math.floor(at / CELL_SIZE); n * CELL_SIZE < next + CELL_SIZE; n++)
        for (const dz of [-38, 38]) {
          const place = n * CELL_SIZE - ROAD_WIDTH / 2 + dz;
          if (place >= at && place < next) piece.pylons.push(place - at);
        }
      at = next;
    }
    pen.pieces.push(...ending.pieces, ...ramps.flatMap((r) => r.pieces));
    return pen.pieces;
  });
}

// The parts of a viaduct along a street beside one block.
function viaductOver(seed: Seed, noise: Perlin, axis: Axis, line: number, block: number, plans: Plans) {
  const low = block * CELL_SIZE - ROAD_WIDTH / 2;
  return [0, 1].flatMap((n) => {
    // a piece begins in the block's cell; the last crossing of a stretch may
    // lie in the next one
    const part = Math.floor((block - n) / WINDOW);
    if (n && part === Math.floor(block / WINDOW)) return [];
    return viaductAlong(seed, noise, axis, line, part, plans).filter((p) => {
      const mid = pointOn(p, p.length / 2);
      const along = axis === 'z' ? mid.z : mid.x;
      return along >= low && along < low + CELL_SIZE;
    });
  });
}

/*----- what the city asks for -----*/

// The skyways that the block at corner (x, z) builds: those over the streets on
// its west and north side.
export function skywaysAt(seed: Seed, noise: Perlin, x: number, z: number, plans: Plans): SkywayPiece[] {
  const [i, j] = [Math.round(x / CELL_SIZE), Math.round(z / CELL_SIZE)];
  return [
    ...bridgesOver(seed, noise, 'z', i, j, plans),
    ...bridgesOver(seed, noise, 'x', i, j, plans),
    ...viaductOver(seed, noise, 'z', i, j, plans),
    ...viaductOver(seed, noise, 'x', j, i, plans),
  ];
}

// The space taken by the skyways that touch a block, for its signs to keep out of.
export function skywayBoxesAround(seed: Seed, noise: Perlin, x: number, z: number, plans: Plans): Box[] {
  return [
    ...skywaysAt(seed, noise, x, z, plans),
    ...skywaysAt(seed, noise, x + CELL_SIZE, z, plans),
    ...skywaysAt(seed, noise, x, z + CELL_SIZE, plans),
  ].map(boxOf);
}

export function boxOf(p: SkywayPiece): Box {
  const xs: number[] = [];
  const zs: number[] = [];
  for (const s of [0, p.length / 2, p.length])
    for (const aside of [-p.half - 1, p.half + 1]) {
      const at = pointOn(p, s, aside);
      xs.push(at.x);
      zs.push(at.z);
    }
  return {
    x0: Math.min(...xs),
    x1: Math.max(...xs),
    y0: p.y - depthOf(p.style) - 1,
    y1: p.y + HEADROOM + 1,
    z0: Math.min(...zs),
    z1: Math.max(...zs),
  };
}
