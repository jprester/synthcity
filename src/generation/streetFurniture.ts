// Street furniture: what stands on a block's pavements. Transit stops, vending
// machines, utility cabinets, benches, bollards and railings, as plain data.
//
// Each side of a block has its own frame. The outward normal n points at the
// road and the tangent is t = (n.z, -n.x). A spot is (s, d): s along t from the
// middle of the side (the curb runs from -66 to 66), d inward from the curb.
//
//   world = block centre + n * (CURB - d) + t * s
//
// A prop's own front is its +z and its width runs along +x. Facing the road it
// is turned by yaw = atan2(n.x, n.z), which also lays its +x along t.
//
// Across the pavement there are two bands, with a clear walking corridor round
// the yellow guide strip (d = 2.85) between them:
//
//   KERB  slim things at the curb: on the road side of every utility cover
//         (d >= 1.13) and, like everything, out of the corners, where the
//         ramps, crossings and signals are. Lamp and signal posts stand on the
//         road, not on the pavement.
//   DEEP  everything else. No planned building comes closer than 10 m to the
//         curb at street level (test/streetFurniture.test.ts checks the
//         catalogue), so a prop here never meets a wall, an entrance or a shop
//         sign, and the furniture doesn't depend on which building stands there.

import { hashFloat, type Seed } from '../hash.ts';
import type { DistrictKind } from './districts.ts';
import { ROAD_HALF } from './roads.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE } from './world.ts';

export const PAVEMENT_HEIGHT = 0.22;
export const CURB = CELL_SIZE / 2 - ROAD_HALF; // from the block centre
export const CORNER = 8; // kept clear at both ends of a side
export const KERB = [0.35, 1.1] as const;
export const CORRIDOR = [1.85, 3.85] as const;
export const DEEP = [3.9, 9] as const;
const GAP = 1.2; // between two groups, along the pavement
const REACH = CURB - CORNER;

// Footprint of each prop in metres: across its front, and deep. Roofs and
// other overhangs included.
export const PROPS = {
  shelter: { width: 4.9, depth: 1.96, height: 2.85 },
  totem: { width: 0.62, depth: 0.3, height: 2.7 },
  vending: { width: 1, depth: 0.84, height: 1.98 },
  bin: { width: 0.56, depth: 0.52, height: 1.05 },
  bench: { width: 1.9, depth: 0.62, height: 0.85 },
  cabinet: { width: 1.56, depth: 0.76, height: 1.72 },
  junction: { width: 0.86, depth: 0.4, height: 1.3 },
  bollard: { width: 0.26, depth: 0.26, height: 0.98 },
  railing: { width: 2.2, depth: 0.16, height: 1.02 },
} as const;
export type PropKey = keyof typeof PROPS;
export const PROP_KEYS = Object.keys(PROPS) as PropKey[];

// the props that keep a simple version further out; the rest are only near
export const MAJOR: readonly PropKey[] = ['shelter', 'vending', 'cabinet'];

export type Tone = 'graphite' | 'steel' | 'bronze' | 'olive' | 'rust' | 'teal' | 'red' | 'cream' | 'hazard';
export type Glow = 'warm' | 'cool' | 'amber' | 'cyan' | 'magenta' | 'green';

export interface StreetProp {
  key: PropKey;
  id: string; // side:group:piece, stable whatever else is drawn
  x: number;
  z: number;
  yaw: number; // radians about y; the front faces (sin yaw, cos yaw)
  tone: Tone;
  glow: Glow;
  lit: boolean; // its panel or lamp works
  variation: number; // 0..1: which panel art, wear
  side: number; // 0..3
  s0: number; // the footprint in the side's frame, turned
  s1: number;
  d0: number;
  d1: number;
}

export interface StreetSide {
  n: readonly [number, number];
  t: readonly [number, number];
}
// west, east, north (-z), south
export const SIDES: readonly StreetSide[] = (
  [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const
).map((n) => ({ n, t: [n[1], -n[0]] }));

// (x, z): the block's corner
export function pavementPoint(
  x: number,
  z: number,
  side: number,
  s: number,
  d: number,
): readonly [number, number] {
  const { n, t } = SIDES[side];
  const half = CITY_BLOCK_SIZE / 2;
  return [x + half + n[0] * (CURB - d) + t[0] * s, z + half + n[1] * (CURB - d) + t[1] * s];
}

type GroupKind = 'vending' | 'service' | 'rest' | 'kiosk';

interface StreetStyle {
  quiet: number; // chance that a side has no group (stops aside)
  groups: number; // most groups on a side, the stop included
  busy: number; // chance that a candidate spot is taken
  stop: number; // chance that a scheduled stop exists
  mix: Record<GroupKind, number>;
  kerb: number; // chance of each run of posts or railing
  railing: number; // share of those that are railings
  tones: readonly Tone[];
  machines: readonly Tone[];
  glows: readonly Glow[];
  works: number; // share of panels and lamps still lit
}

const STYLES: Record<DistrictKind, StreetStyle> = {
  neon: {
    quiet: 0.12,
    groups: 3,
    busy: 0.66,
    stop: 0.85,
    mix: { vending: 0.42, service: 0.18, rest: 0.18, kiosk: 0.22 },
    kerb: 0.18,
    railing: 0.3,
    tones: ['graphite', 'teal', 'steel'],
    machines: ['red', 'teal', 'graphite', 'cream'],
    glows: ['magenta', 'cyan', 'cool', 'warm'],
    works: 0.9,
  },
  downtown: {
    quiet: 0.2,
    groups: 2,
    busy: 0.6,
    stop: 0.95,
    mix: { vending: 0.12, service: 0.14, rest: 0.46, kiosk: 0.28 },
    kerb: 0.24,
    railing: 0.12,
    tones: ['steel', 'graphite'],
    machines: ['graphite', 'steel'],
    glows: ['cool'],
    works: 0.97,
  },
  residential: {
    quiet: 0.3,
    groups: 2,
    busy: 0.55,
    stop: 0.75,
    mix: { vending: 0.34, service: 0.3, rest: 0.36, kiosk: 0 },
    kerb: 0.18,
    railing: 0.5,
    tones: ['olive', 'bronze', 'graphite'],
    machines: ['cream', 'red', 'olive'],
    glows: ['warm'],
    works: 0.8,
  },
  industrial: {
    quiet: 0.22,
    groups: 2,
    busy: 0.6,
    stop: 0.4,
    mix: { vending: 0.1, service: 0.86, rest: 0.04, kiosk: 0 },
    kerb: 0.3,
    railing: 0.75,
    tones: ['olive', 'rust', 'graphite'],
    machines: ['rust', 'olive'],
    glows: ['amber'],
    works: 0.7,
  },
  mixed: {
    quiet: 0.28,
    groups: 2,
    busy: 0.52,
    stop: 0.7,
    mix: { vending: 0.3, service: 0.34, rest: 0.26, kiosk: 0.1 },
    kerb: 0.18,
    railing: 0.4,
    tones: ['graphite', 'rust', 'teal', 'steel'],
    machines: ['cream', 'teal', 'red', 'rust'],
    glows: ['warm', 'cool', 'amber'],
    works: 0.75,
  },
};

// A transit line runs along some streets and stops at every third block, at
// another one in each direction. Keyed by the street, so it holds for the
// whole street however far apart its blocks are generated.
const STOP_EVERY = 3;
export function transitStopAt(seed: Seed, x: number, z: number, side: number): boolean {
  const { n } = SIDES[side];
  const i = Math.round(x / CELL_SIZE);
  const j = Math.round(z / CELL_SIZE);
  const axis = n[0] ? 'south' : 'east';
  // the road west or north of a block shares its index; the others are the next
  const line = (n[0] ? i : j) + (n[0] + n[1] > 0 ? 1 : 0);
  if (hashFloat(seed, line, axis, 'furniture:route') >= 0.6) return false;
  const phase = Math.floor(hashFloat(seed, line, axis, 'furniture:route-phase') * STOP_EVERY);
  const along = (n[0] ? j : i) + phase + (n[0] + n[1] > 0 ? 1 : 0);
  return ((along % STOP_EVERY) + STOP_EVERY) % STOP_EVERY === 0;
}

// where a side's groups may stand: well apart, then moved a little by hash
const SPOTS = [-46, -23, 0, 23, 46];

// a piece of a group, in the side's frame
interface Piece {
  key: PropKey;
  name: string;
  s: number;
  d: number;
  turn?: number; // radians on top of facing the road
  tone?: Tone;
  glow?: Glow;
  lit?: boolean;
}

// The furniture of the block at corner (x, z).
export function streetFurniture(seed: Seed, x: number, z: number, district: DistrictKind): StreetProp[] {
  const style = STYLES[district];
  const props: StreetProp[] = [];
  for (let side = 0; side < 4; side++) {
    const h = (...purpose: (string | number)[]) => hashFloat(seed, x, z, side, 'furniture', ...purpose);
    const choose = <T>(list: readonly T[], ...purpose: (string | number)[]): T =>
      list[Math.floor(h(...purpose) * list.length)];
    const { n } = SIDES[side];
    const facing = Math.atan2(n[0], n[1]);
    const taken: [number, number][] = []; // along the deep band
    const kerbside: [number, number][] = []; // along the curb, boarding areas too

    const resolve = (group: string, p: Piece): StreetProp => {
      const { width, depth } = PROPS[p.key];
      const turn = p.turn ?? 0;
      const c = Math.abs(Math.cos(turn));
      const k = Math.abs(Math.sin(turn));
      const hs = (width * c + depth * k) / 2;
      const hd = (width * k + depth * c) / 2;
      const [px, pz] = pavementPoint(x, z, side, p.s, p.d);
      return {
        key: p.key,
        id: `${side}:${group}:${p.name}`,
        x: px,
        z: pz,
        yaw: facing + turn,
        tone: p.tone ?? choose(style.tones, group, 'tone'),
        glow: p.glow ?? choose(style.glows, group, 'glow'),
        lit: p.lit ?? h(group, p.name, 'works') < style.works,
        variation: h(group, p.name, 'look'),
        side,
        s0: p.s - hs,
        s1: p.s + hs,
        d0: p.d - hd,
        d1: p.d + hd,
      };
    };
    const within = (p: StreetProp) => {
      const band = p.d0 < CORRIDOR[0] ? KERB : DEEP;
      return Math.min(p.s0, -p.s1) >= -REACH && p.d0 >= band[0] - 1e-6 && p.d1 <= band[1] + 1e-6;
    };
    const free = (spans: [number, number][], s0: number, s1: number) =>
      spans.every(([a, b]) => s1 + GAP <= a || s0 - GAP >= b);
    // all of a group, or none of it
    const place = (group: string, pieces: Piece[], boarding?: [number, number]): boolean => {
      const all = pieces.map((p) => resolve(group, p));
      if (!all.every(within)) return false;
      const span = (list: StreetProp[]): [number, number] => [
        Math.min(...list.map((p) => p.s0)),
        Math.max(...list.map((p) => p.s1)),
      ];
      const deep = all.filter((p) => p.d0 >= CORRIDOR[1]);
      const kerb = all.filter((p) => p.d0 < CORRIDOR[0]);
      const deepSpan = deep.length ? span(deep) : null;
      const kerbSpans = kerb.length ? [span(kerb)] : [];
      if (boarding) kerbSpans.push(boarding);
      if (deepSpan && !free(taken, ...deepSpan)) return false;
      if (!kerbSpans.every((k) => free(kerbside, ...k))) return false;
      if (deepSpan) taken.push(deepSpan);
      kerbside.push(...kerbSpans);
      props.push(...all);
      return true;
    };

    // 1. the stop
    let groups = 0;
    if (transitStopAt(seed, x, z, side) && h('stop') < style.stop) {
      const s = (h('stop', 'half') < 0.5 ? -1 : 1) * (15 + 10 * h('stop', 'along'));
      const end = h('stop', 'end') < 0.5 ? -1 : 1;
      const d = DEEP[0] + PROPS.shelter.depth / 2 + 0.15;
      const pieces: Piece[] = [
        { key: 'shelter', name: 'shelter', s, d },
        // the route marker at the curb shows its faces along the street
        { key: 'totem', name: 'marker', s: s + end * 4.2, d: 0.73, turn: Math.PI / 2 },
      ];
      if (h('stop', 'bin') < 0.75) pieces.push({ key: 'bin', name: 'bin', s: s - end * 3.1, d: d + 0.45 });
      // the curb stays open from end to end of the shelter
      if (place('stop', pieces, [s - 3, s + 3])) groups++;
    }

    // 2. groups behind the walking corridor
    const quiet = h('quiet') < style.quiet;
    for (const kind of ['vending', 'service', 'kiosk', 'rest'] as const) {
      for (const [slot, spot] of SPOTS.entries()) {
        if (quiet || groups >= style.groups || h(slot, 'busy') >= style.busy) continue;
        if (kindOf(style.mix, h(slot, 'kind')) !== kind) continue;
        const s = spot + 8 * (h(slot, 'along') - 0.5);
        const group = `${kind}${slot}`;
        const pieces = GROUPS[kind](s, (...p) => h(group, ...p), style);
        if (place(group, pieces)) groups++;
      }
    }

    // 3. runs of posts or railing at the curb
    for (const [slot, spot] of [-50, -30, -8, 8, 30, 50].entries()) {
      const group = `kerb${slot}`;
      if (h(group) >= style.kerb * (quiet ? 0.5 : 1)) continue;
      const s = spot + 5 * (h(group, 'along') - 0.5);
      const rail = h(group, 'railing') < style.railing;
      const count = rail ? 1 + Math.floor(h(group, 'count') * 2) : 3 + Math.floor(h(group, 'count') * 3);
      const pitch = rail ? PROPS.railing.width : 1.5;
      const tone: Tone = district === 'industrial' && h(group, 'hazard') < 0.6 ? 'hazard' : style.tones[0];
      place(
        group,
        Array.from({ length: count }, (_, i) => ({
          key: rail ? ('railing' as const) : ('bollard' as const),
          name: String(i),
          s: s + (i - (count - 1) / 2) * pitch,
          d: 0.72,
          tone,
        })),
      );
    }
  }
  return props;
}

function kindOf(mix: Record<GroupKind, number>, v: number): GroupKind {
  let r = v;
  const kinds = Object.keys(mix) as GroupKind[];
  for (const kind of kinds) {
    if (r < mix[kind]) return kind;
    r -= mix[kind];
  }
  return kinds[0];
}

// One readable activity each, at s along the side.
type Hash = (...purpose: (string | number)[]) => number;
const GROUPS: Record<GroupKind, (s: number, h: Hash, style: StreetStyle) => Piece[]> = {
  // buying a drink: one to three machines side by side, and a bin
  vending(s, h, style) {
    const count = 1 + Math.floor(h('count') * 2.6);
    const d = 4.5 + 2.4 * h('depth');
    const pieces: Piece[] = [];
    for (let i = 0; i < count; i++) {
      pieces.push({
        key: 'vending',
        name: `machine${i}`,
        s: s + (i - (count - 1) / 2) * 1.06,
        d,
        tone: style.machines[Math.floor(h('machine', i) * style.machines.length)],
        glow: style.glows[Math.floor(h('light', i) * style.glows.length)],
      });
    }
    if (h('bin') < 0.8) {
      const end = h('end') < 0.5 ? -1 : 1;
      pieces.push({ key: 'bin', name: 'bin', s: s + end * (count * 0.53 + 0.7), d: d + 0.1 });
    }
    return pieces;
  },
  // a utility node: one or two power cabinets and a junction box with its vent
  service(s, h) {
    const d = 5 + 2.8 * h('depth');
    const end = h('end') < 0.5 ? -1 : 1;
    const pair = h('pair') < 0.55;
    const pieces: Piece[] = [{ key: 'cabinet', name: 'cabinet0', s, d }];
    if (pair) pieces.push({ key: 'cabinet', name: 'cabinet1', s: s + end * 1.78, d });
    if (h('junction') < 0.8)
      pieces.push({ key: 'junction', name: 'junction', s: s - end * (1.45 + 0.5 * h('gap')), d: d + 0.08 });
    return pieces;
  },
  // a place to sit: one or two benches and a bin
  rest(s, h) {
    const d = 4.6 + 1.6 * h('depth');
    const pair = h('pair') < 0.45;
    const pieces: Piece[] = (pair ? [-1.35, 1.35] : [0]).map((o, i) => ({
      key: 'bench',
      name: `bench${i}`,
      s: s + o,
      d,
    }));
    const end = h('end') < 0.5 ? -1 : 1;
    if (h('bin') < 0.8) pieces.push({ key: 'bin', name: 'bin', s: s + end * (pair ? 2.95 : 1.6), d });
    return pieces;
  },
  // finding the way: a lit map, with a bench beside it at times
  kiosk(s, h) {
    const d = 4.7 + h('depth');
    const pieces: Piece[] = [{ key: 'totem', name: 'map', s, d }];
    if (h('bench') < 0.5)
      pieces.push({ key: 'bench', name: 'bench', s: s + (h('end') < 0.5 ? -1.9 : 1.9), d: d + 0.3 });
    return pieces;
  },
};
