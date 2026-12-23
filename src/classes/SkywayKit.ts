// Builds the skyways (src/generation/skyways.ts): for each block one mesh of
// all its walks, railings, trusses, tubes, lamps and portals, with a simpler one
// for the flight to collide with; the plants, and the monorail under the viaducts.

import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Sphere,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { DEPTH, HANG, pointOn, type SkywayPiece } from '../generation/skyways.ts';
import { CELL_SIZE } from '../generation/world.ts';
import { hashFloat } from '../hash.ts';
import { LAMP_HEIGHT, LAMP_PITCH, PART, skywayMaterial } from '../rendering/skyways.ts';
import { DARK, MONORAIL, MONORAIL_FLOOR, SHELL, STEEL, monorailMaterial } from '../rendering/monorail.ts';
import type { InstanceHandle, InstancesLike } from './WorldContext.ts';

type P3 = [aside: number, h: number, s: number]; // a place on a piece
const RAIL = 1.08; // height of a railing
const TRACK = 2.2; // the monorail's beams, off a viaduct's middle
const BEAM = 1; // their height
const SOFFIT = 0.62; // width of the underside, of the deck's
const ARC_STEP = 2.4;

// Collects faces given by places along a piece, bent as the piece bends.
class Sweep {
  position: number[] = [];
  normal: number[] = [];
  place: number[] = [];
  look: number[] = [];
  private p!: SkywayPiece;
  private lamps = 1;
  floor = 0; // heights that the shader sees count from here
  readonly ox: number;
  readonly oz: number;
  constructor(ox: number, oz: number) {
    this.ox = ox;
    this.oz = oz;
  }

  start(p: SkywayPiece): void {
    this.p = p;
    this.lamps = Math.max(1, Math.round(p.length / LAMP_PITCH));
  }

  lampPlaces(): number[] {
    return Array.from({ length: this.lamps }, (_, i) => ((i + 0.5) * this.p.length) / this.lamps);
  }

  private world([aside, h, s]: P3): [number, number, number] {
    // beyond its ends a piece goes on straight
    const on = Math.min(Math.max(s, 0), this.p.length);
    const at = pointOn(this.p, on, aside);
    return [
      at.x + (s - on) * Math.sin(at.heading) - this.ox,
      this.p.y + h,
      at.z + (s - on) * Math.cos(at.heading) - this.oz,
    ];
  }

  // corners counterclockwise from outside; not bent
  quad(part: number, a: P3, b: P3, c: P3, d: P3): void {
    const w = [a, b, c, d].map((q) => this.world(q));
    const u = w[1].map((v, i) => v - w[0][i]);
    const v = w[3].map((q, i) => q - w[0][i]); // (a triangle's third corner is given twice)
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map((q) => q / l);
    const places = [a, b, c, d];
    for (const i of c === d ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]) {
      const [aside, h, s] = places[i];
      this.position.push(...w[i]);
      this.normal.push(...n);
      this.place.push(aside, this.p.s + s, h - this.floor, (s / this.p.length) * this.lamps);
      this.look.push(part, this.p.half, this.p.tint);
    }
  }

  // a line across the road from a to b, drawn out along it; its outside is to
  // the left of a → b, seen looking along the road with +x to the right
  strip(part: number, a: [number, number], b: [number, number], from = 0, to = this.p.length): void {
    const steps = this.p.curve ? Math.max(1, Math.ceil((to - from) / ARC_STEP)) : 1;
    for (let i = 0; i < steps; i++) {
      const s0 = from + ((to - from) * i) / steps;
      const s1 = from + ((to - from) * (i + 1)) / steps;
      this.quad(part, [...a, s0], [...a, s1], [...b, s1], [...b, s0]);
    }
  }

  // closed outline across the road, clockwise seen as above
  hull(part: number, outline: [number, number][], from = 0, to = this.p.length): void {
    outline.forEach((a, i) => this.strip(part, a, outline[(i + 1) % outline.length], from, to));
    if (outline.length !== 4) return;
    const [a, b, c, d] = outline;
    this.quad(part, [...a, from], [...b, from], [...c, from], [...d, from]);
    this.quad(part, [...d, to], [...c, to], [...b, to], [...a, to]);
  }

  // x0 < x1 aside, y0 < y1 up, along from..to
  box(part: number, x0: number, x1: number, y0: number, y1: number, from: number, to: number): void {
    this.hull(
      part,
      [
        [x0, y0],
        [x0, y1],
        [x1, y1],
        [x1, y0],
      ],
      from,
      to,
    );
  }

  // a slanting bar in the plane of a truss
  bar(x: number, w: number, h0: number, s0: number, h1: number, s1: number, t: number): void {
    const l = Math.hypot(h1 - h0, s1 - s0);
    const [dh, ds] = [((s1 - s0) / l) * t, (-(h1 - h0) / l) * t];
    const side = (at: number): P3[] => [
      [at, h0 + dh, s0 + ds],
      [at, h1 + dh, s1 + ds],
      [at, h1 - dh, s1 - ds],
      [at, h0 - dh, s0 - ds],
    ];
    const [a, b] = [side(x - w), side(x + w)];
    this.quad(PART.steel, a[0], a[1], a[2], a[3]);
    this.quad(PART.steel, b[3], b[2], b[1], b[0]);
    this.quad(PART.steel, b[0], b[1], a[1], a[0]);
    this.quad(PART.steel, a[3], a[2], b[2], b[3]);
  }

  // a clump of leaves: an uneven octahedron
  leaves(x: number, h: number, s: number, size: number, turn: number): void {
    const a = turn * Math.PI;
    const ring = [0, 1, 2, 3].map((i): P3 => {
      const b = a + (i * Math.PI) / 2;
      const r = size * (0.85 + 0.3 * Math.sin(turn * 40 + i * 2.4));
      return [x + r * Math.cos(b), h + size * 0.2 * Math.sin(turn * 23 + i * 1.9), s + r * Math.sin(b)];
    });
    const top: P3 = [x, h + size * 0.8, s];
    const low: P3 = [x, h - size * 0.55, s];
    ring.forEach((q, i) => {
      const next = ring[(i + 1) % 4];
      this.quad(PART.leaf, next, q, top, top);
      this.quad(PART.leaf, q, next, low, low);
    });
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('place', new Float32BufferAttribute(this.place, 4));
    g.setAttribute('look', new Float32BufferAttribute(this.look, 3));
    return g;
  }
}

function buildPiece(out: Sweep, p: SkywayPiece): void {
  out.start(p);
  if (p.style === 'tube') buildTube(out, p);
  else buildWalk(out, p);
  for (const { at } of p.portals) buildPortal(out, p, at);
}

// A promenade, open to the sky or inside a truss. Under a viaduct run the beams
// of the monorail.
function buildWalk(out: Sweep, p: SkywayPiece): void {
  const w = p.half;
  const L = p.length;
  const { concrete, steel, edge, lamp, walk, beacon, rail } = PART;
  const viaduct = p.style === 'viaduct';
  const depth = viaduct ? DEPTH : 1.5;
  const lip = viaduct ? 1 : 0.7; // height of its side
  out.strip(walk, [-w, 0], [w, 0]);
  // the underside: a haunched box
  const inner = w * SOFFIT;
  out.strip(concrete, [w, -lip], [inner, -depth]);
  out.strip(concrete, [inner, -depth], [-inner, -depth]);
  out.strip(concrete, [-inner, -depth], [-w, -lip]);
  out.strip(concrete, [w, 0], [w, -lip]);
  out.strip(concrete, [-w, -lip], [-w, 0]);
  const ribs = Math.max(1, Math.round(L / 6));
  if (p.style !== 'ramp')
    for (let i = 0; i < ribs; i++) {
      const s = ((i + 0.5) * L) / ribs;
      out.box(concrete, -w + 0.3, w - 0.3, -depth * 0.7, -lip * 0.9, s - 0.15, s + 0.15);
    }
  p.rails.forEach((stretches, side) => {
    const k = side ? 1 : -1;
    const across = (a: number, b: number): [number, number] => (k > 0 ? [a, b] : [-b, -a]);
    for (const [from, to] of stretches) {
      // frosted glass on a kerb, under a handrail
      out.box(concrete, ...across(w - 0.22, w + 0.1), -lip - 0.1, 0.14, from, to);
      out.box(rail, ...across(w - 0.09, w - 0.03), 0.14, RAIL, from, to);
      out.box(steel, ...across(w - 0.13, w + 0.01), RAIL, RAIL + 0.07, from, to);
      const face = k * (w + 0.12);
      const line: [[number, number], [number, number]] = [
        [face, -0.36],
        [face, -0.46],
      ];
      out.strip(edge, line[side ? 0 : 1], line[side ? 1 : 0], from, to);
    }
    if (p.style === 'truss') return;
    for (const s of out.lampPlaces()) {
      if (!stretches.some(([from, to]) => s > from + 0.3 && s < to - 0.3)) continue;
      out.box(steel, ...across(w - 0.36, w - 0.26), 0, LAMP_HEIGHT, s - 0.05, s + 0.05);
      out.box(steel, ...across(w - 1.15, w - 0.26), LAMP_HEIGHT, LAMP_HEIGHT + 0.08, s - 0.09, s + 0.09);
      out.box(lamp, ...across(w - 1.1, w - 0.45), LAMP_HEIGHT - 0.07, LAMP_HEIGHT, s - 0.07, s + 0.07);
    }
  });
  if (viaduct) buildTrack(out, L);
  buildGarden(out, p);
  if (p.style === 'truss') buildTruss(out, p);
  if (p.portals.length === 2)
    for (const x of [-w - 0.24, w + 0.24])
      out.box(beacon, x - 0.12, x + 0.12, -lip + 0.02, -lip + 0.26, L / 2 - 0.12, L / 2 + 0.12);
  // pylons stand on the street, outside its lanes
  for (const s of p.pylons) {
    for (const k of [-1, 1]) {
      const x = k * (w + 1.1);
      out.box(concrete, x - 0.6, x + 0.6, -p.y, -0.7, s - 1.4, s + 1.4);
    }
    // the arms that carry it lie within its depth: trains pass below
    out.box(concrete, -w - 1.7, w + 1.7, -DEPTH + 0.05, -1.1, s - 1.2, s + 1.2);
  }
}

// The beams that the monorail hangs from: hollow, with a slot below.
function buildTrack(out: Sweep, L: number): void {
  const { steel, track, edge } = PART;
  for (const k of [-1, 1]) {
    const x = k * TRACK;
    const [y0, y1] = [-DEPTH - BEAM, -DEPTH + 0.05];
    out.box(track, x - 0.5, x - 0.1, y0, y1, 0, L);
    out.box(track, x + 0.1, x + 0.5, y0, y1, 0, L);
    out.box(steel, x - 0.62, x + 0.62, y0 + 0.1, y0 + 0.24, 0, L);
    const face = x + k * 0.52;
    out.strip(edge, [face, k > 0 ? y0 + 0.72 : y0 + 0.66], [face, k > 0 ? y0 + 0.66 : y0 + 0.72]);
  }
}

// Where planters stand: down the middle of a wide bridge, or in two rows that
// take turns on a viaduct's straights.
function planters(p: SkywayPiece): [aside: number, s: number][] {
  const viaduct = p.style === 'viaduct';
  if (p.curve || (!viaduct && p.style !== 'deck')) return [];
  const pitch = viaduct ? 11 : 9;
  const count = Math.max(0, Math.floor((p.length - 12) / pitch));
  return Array.from({ length: count }, (_, i) => [
    viaduct ? (i % 2 ? 2.7 : -2.7) : 0,
    p.length / 2 + (i - (count - 1) / 2) * pitch,
  ]);
}

// The planters, with benches along them. What grows in them is planting().
function buildGarden(out: Sweep, p: SkywayPiece): void {
  const { concrete, steel, edge } = PART;
  for (const [mid, s] of planters(p)) {
    out.box(concrete, mid - 0.95, mid + 0.95, 0, 0.55, s - 2.3, s + 2.3);
    for (const k of [-1, 1]) {
      out.box(steel, mid + k * 1.3 - 0.27, mid + k * 1.3 + 0.27, 0.38, 0.46, s - 1.9, s + 1.9);
      const x = mid + k * 0.97;
      out.strip(edge, [x, k > 0 ? 0.2 : 0.12], [x, k > 0 ? 0.12 : 0.2], s - 2.2, s + 2.2);
    }
  }
}

// One planter's low planting and its tree or two, round the origin; a few
// kinds, shared by the whole city.
const PLANTINGS = 6;
function planting(kind: number): BufferGeometry {
  const out = new Sweep(0, 0);
  const h = (purpose: string, n = 0) => hashFloat(kind, n, 'skyway-' + purpose);
  out.start({
    ...{ style: 'deck', x: 0, y: 0, z: 0, heading: 0, curve: 0, length: LAMP_PITCH, s: 0 },
    ...{ half: 5, tint: 0, rails: [[], []], portals: [], pylons: [] },
  });
  for (let n = 0; n < 7; n++)
    out.leaves(
      0.5 * (h('bush-x', n) - 0.5),
      0.65,
      -1.8 + 0.6 * n,
      0.38 + 0.2 * h('bush', n),
      h('bush-turn', n),
    );
  for (const at of kind % 2 ? [-1.1, 1.2] : [0.3 * (h('at') - 0.5)]) {
    const n = at > 0 ? 1 : 0;
    const tall = 2.5 + 1.1 * h('tall', n);
    out.box(PART.bark, -0.07, 0.07, 0.5, tall, at - 0.07, at + 0.07);
    // a round crown of clumps
    const crown = 0.95 + 0.35 * h('crown', n);
    const clumps = 10;
    for (let q = 0; q < clumps; q++) {
      const v = 1 - (2 * (q + 0.5)) / clumps;
      const a = q * 2.4 + 6 * h('crown-turn', n);
      const reach = crown * Math.sqrt(1 - v * v) * (0.75 + 0.4 * h('leaf-x', 20 * n + q));
      out.leaves(
        reach * Math.cos(a),
        tall + 0.35 + 0.8 * crown * v,
        at + reach * Math.sin(a),
        0.48 + 0.24 * h('leaf', 20 * n + q),
        h('leaf-turn', 20 * n + q),
      );
    }
  }
  return out.geometry();
}

function buildTruss(out: Sweep, p: SkywayPiece): void {
  const { steel, lamp } = PART;
  const w = p.half;
  const L = p.length;
  const top = 3.9;
  const bays = Math.max(2, Math.round(L / 4.6));
  const post = (i: number) => Math.min(Math.max((i * L) / bays, 0.25), L - 0.25);
  for (const k of [-1, 1]) {
    const x = k * (w + 0.02);
    out.box(steel, x - 0.18, x + 0.18, top, top + 0.4, 0, L);
    for (let i = 0; i <= bays; i++) {
      out.box(steel, x - 0.12, x + 0.12, 0, top, post(i) - 0.14, post(i) + 0.14);
      if (i === bays) continue;
      if (i % 2) out.bar(x, 0.09, top, post(i), 0.1, post(i + 1), 0.12);
      else out.bar(x, 0.09, 0.1, post(i), top, post(i + 1), 0.12);
    }
  }
  // a roof, with a slot of sky along either edge
  out.box(steel, -w * 0.72, w * 0.72, top + 0.22, top + 0.34, 0, L);
  for (let i = 0; i <= bays; i++) out.box(steel, -w, w, top + 0.02, top + 0.24, post(i) - 0.1, post(i) + 0.1);
  for (const s of out.lampPlaces())
    for (const x of [-w * 0.45, w * 0.45])
      out.box(lamp, x - 0.08, x + 0.08, top - 0.02, top + 0.06, s - 1.3, s + 1.3);
}

function buildTube(out: Sweep, p: SkywayPiece): void {
  const w = p.half;
  const L = p.length;
  const { concrete, steel, glass, edge, beacon } = PART;
  out.box(concrete, -w - 0.15, w + 0.15, -1.1, 0.4, 0, L);
  out.box(steel, -w * 0.5, w * 0.5, -1.7, -1.1, 0, L);
  out.box(steel, -w - 0.25, w + 0.25, 3.4, 4, 0, L);
  out.strip(glass, [-w, 0.4], [-w, 3.4]);
  out.strip(glass, [w, 3.4], [w, 0.4]);
  out.strip(edge, [w + 0.17, -0.3], [w + 0.17, -0.42]);
  out.strip(edge, [-w - 0.17, -0.42], [-w - 0.17, -0.3]);
  const frames = Math.max(2, Math.round(L / 9.6));
  for (let i = 0; i <= frames; i++) {
    const s = Math.min(Math.max((i * L) / frames, 0.3), L - 0.3);
    for (const k of [-1, 1])
      out.box(steel, k * (w + 0.2) - 0.17, k * (w + 0.2) + 0.17, -1.1, 4, s - 0.22, s + 0.22);
  }
  out.box(beacon, -0.2, 0.2, -2.05, -1.7, L / 2 - 0.2, L / 2 + 0.2);
}

// What the flight collides with: the same shapes, much simplified.
function buildSolid(out: Sweep, p: SkywayPiece): void {
  out.start(p);
  const w = p.half;
  const L = p.length;
  const { concrete } = PART;
  if (p.style === 'tube') out.box(concrete, -w - 0.3, w + 0.3, -1.7, 4, 0, L);
  else {
    out.box(concrete, -w - 0.1, w + 0.1, p.style === 'viaduct' ? -DEPTH - BEAM : -1.5, 0, 0, L);
    p.rails.forEach((stretches, side) => {
      for (const [from, to] of stretches)
        out.box(concrete, side ? w - 0.1 : -w - 0.1, side ? w + 0.1 : -w + 0.1, 0, RAIL, from, to);
    });
    if (p.style === 'truss') out.box(concrete, -w - 0.2, w + 0.2, 3.9, 4.3, 0, L);
  }
  for (const s of p.pylons)
    for (const k of [-1, 1]) {
      const x = k * (w + 1.1);
      out.box(concrete, x - 0.6, x + 0.6, -p.y, -0.7, s - 1.4, s + 1.4);
    }
  for (const { at } of p.portals) buildPortal(out, p, at);
}

// The frame round the opening where a road enters a wall: it stands proud of
// the wall's ribs, with the mouth of the tunnel painted on a plane inside it.
function buildPortal(out: Sweep, p: SkywayPiece, at: 'start' | 'end'): void {
  const tube = p.style === 'tube';
  const viaduct = p.style === 'viaduct';
  const w = p.half + (tube ? 0.35 : 0.15);
  // (the shader knows the mouths' heights)
  const [post, top, base] = tube
    ? [0.7, 4.1, -2]
    : viaduct
      ? [1.1, 4.5, -DEPTH - HANG - 0.8]
      : [0.7, 4.5, -2];
  const depth = 2.6;
  // from the wall outwards, along the road
  const span = (a: number, b: number): [number, number] =>
    at === 'start' ? [a, b] : [p.length - b, p.length - a];
  const { concrete, edge, portal } = PART;
  for (const k of [-1, 1]) {
    const [x0, x1] = k > 0 ? [w, w + post] : [-w - post, -w];
    out.box(concrete, x0, x1, base, top + 1.1, ...span(-1, depth));
  }
  out.box(concrete, -w, w, top, top + 1.1, ...span(-1, depth));
  if (tube) return;
  // brackets carrying it
  if (!viaduct)
    for (const k of [-1, 1]) {
      const x = k * p.half * 0.45;
      out.box(concrete, x - 0.4, x + 0.4, -3.7, -1.48, ...span(-1, 2.6));
      out.box(concrete, x - 0.4, x + 0.4, -2.5, -1.48, ...span(2.6, 5));
    }
  // facing out along the road, at a distance from the wall
  const face = (part: number, x0: number, x1: number, y0: number, y1: number, d: number) => {
    const s = at === 'start' ? d : p.length - d;
    const q: P3[] = [
      [x0, y0, s],
      [x1, y0, s],
      [x1, y1, s],
      [x0, y1, s],
    ];
    if (at === 'start') out.quad(part, q[0], q[1], q[2], q[3]);
    else out.quad(part, q[1], q[0], q[3], q[2]);
  };
  const front = depth + 0.02;
  face(portal, -w, w, 0.01, top, 1.75);
  // a line of light round its front
  face(edge, -w - 0.25, -w - 0.1, 0.4, top + 0.25, front);
  face(edge, w + 0.1, w + 0.25, 0.4, top + 0.25, front);
  face(edge, -w - 0.1, w + 0.1, top + 0.1, top + 0.25, front);
  if (!viaduct) return;
  // below, the monorail's
  const floor = -DEPTH - HANG;
  out.box(concrete, -w, w, floor - 0.8, floor, ...span(-1, depth));
  out.floor = floor;
  face(portal, -w, w, floor, -DEPTH + 0.1, 1.75);
  out.floor = 0;
  face(edge, -w - 0.25, -w - 0.1, floor - 0.25, -DEPTH - 0.4, front);
  face(edge, w + 0.1, w + 0.25, floor - 0.25, -DEPTH - 0.4, front);
  face(edge, -w - 0.1, w + 0.1, floor - 0.25, floor - 0.1, front);
}

/*----- the monorail -----*/

const LONGEST = CELL_SIZE + 2 * MONORAIL.car; // piece of a viaduct

// Every car that a piece may need: one train a track (they keep further apart
// than a piece is long), of short cars that hang from the beam. The shader
// (monorail.ts) puts each in its place. Along a car, +z is the way it goes.
function trainGeometry(): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const car: number[] = [];
  const kind: number[] = [];
  const { height, width, car: length, cars, joint, nose } = MONORAIL;
  const half = (length - joint) / 2;
  const roof = MONORAIL_FLOOR + height;
  type V = [number, number, number];
  let own = [0, 0];
  const corner = (part: number, p: V, n: V) => {
    position.push(...p);
    normal.push(...n);
    car.push(...own);
    kind.push(part);
  };
  const box = (part: number, x: number, y0: number, y1: number, z: number, w: number, d: number) => {
    const g = new BoxGeometry(2 * w, y1 - y0, 2 * d).translate(x, (y0 + y1) / 2, z).toNonIndexed();
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < p.count; i++)
      corner(part, [p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)]);
  };

  // The shell across: a rounded box, fuller at the shoulders than at the foot.
  const AROUND = 20;
  const belt = 0.34; // height, as a share, that the noses close towards
  const shell = (a: number, t: number): V => {
    const round = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
    const x = (width / 2) * round(Math.cos(a), 0.42);
    const y = 0.5 + 0.5 * round(Math.sin(a), 0.42);
    const lean = 1 - 0.09 * (1 - y) ** 2 - 0.05 * y ** 3;
    // t: along the nose. The brow slopes back, the chin and sides stay full.
    const close = (e: number) => Math.max(0, 1 - t ** e) ** (1 / e);
    const up = y > belt ? belt + (y - belt) * close(1.9) : belt - (belt - y) * close(3);
    return [x * lean * close(2.7), MONORAIL_FLOOR + height * up, half - nose + nose * t];
  };
  const NOSE = [0, 0.18, 0.36, 0.52, 0.66, 0.78, 0.88, 0.95, 0.988, 1];
  const surface = (end: 1 | -1, a: number, t: number): [V, V] => {
    const e = 0.004;
    const p = shell(a, t);
    const [a0, a1] = [shell(a - e, t), shell(a + e, t)];
    const [t0, t1] = [shell(a, Math.max(0, t - e)), shell(a, Math.min(0.9999, t + e))];
    const u = a1.map((v, i) => v - a0[i]);
    const v = t1.map((q, i) => q - t0[i]);
    let n: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    n = l > 1e-12 && t < 1 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 1];
    if (t === 0) n = [n[0] / Math.hypot(n[0], n[1]), n[1] / Math.hypot(n[0], n[1]), 0];
    return [
      [p[0], p[1], p[2] * end],
      [n[0], n[1], n[2] * end],
    ];
  };

  for (const track of [1, -1])
    for (let n = 0; n < cars; n++) {
      own = [track * TRACK, n];
      const angle = (k: number) => ((k + 0.5) * 2 * Math.PI) / AROUND;
      const face = (a: [V, V], b: [V, V], c: [V, V], d: [V, V]) => {
        for (const [p, q] of [a, b, c, a, c, d]) corner(SHELL, p, q);
      };
      for (const end of [1, -1] as const) {
        const pointed = end > 0 ? n === 0 : n === cars - 1;
        for (let k = 0; k < AROUND; k++) {
          const [a, b] = [angle(k), angle(k + 1)];
          // a quad between two places along, whichever way it faces
          const span = (p0: [V, V], p1: [V, V], q1: [V, V], q0: [V, V]) =>
            end > 0 ? face(p0, p1, q1, q0) : face(p0, q0, q1, p1);
          const move = ([p, q]: [V, V], z: number): [V, V] => [[p[0], p[1], z], q];
          // half of the straight part
          const [s, r] = [surface(end, a, 0), surface(end, b, 0)];
          const straight = end * (pointed ? half - nose : half);
          span(move(s, 0), move(r, 0), move(r, straight), move(s, straight));
          if (pointed)
            for (let i = 0; i + 1 < NOSE.length; i++)
              span(
                surface(end, a, NOSE[i]),
                surface(end, b, NOSE[i]),
                surface(end, b, NOSE[i + 1]),
                surface(end, a, NOSE[i + 1]),
              );
        }
        if (!pointed)
          box(DARK, 0, MONORAIL_FLOOR + 0.12, roof - 0.12, end * (half - 0.03), width * 0.45, 0.04);
      }
      // the bellows to the next car
      if (n < cars - 1) box(DARK, 0, MONORAIL_FLOOR + 0.3, roof - 0.3, -length / 2, width * 0.4, joint / 2);
      // the bogies in the beam, and what the car hangs by
      for (const z of [-length * 0.27, length * 0.27]) {
        box(STEEL, 0, roof - 0.06, -DEPTH - BEAM + 0.3, z, 0.08, 0.42);
        box(STEEL, 0, roof - 0.06, roof + 0.14, z, 0.55, 0.8);
        for (const x of [-0.4, 0.4]) box(DARK, x, roof + 0.14, roof + 0.3, z, 0.07, 0.6);
      }
      // cooling on the roof, gear under the floor
      box(DARK, 0, roof - 0.06, roof + 0.13, 0, 0.8, 0.95);
      for (const z of [-1.5, 1.2]) box(DARK, 0, MONORAIL_FLOOR - 0.14, MONORAIL_FLOOR + 0.05, z, 0.72, 0.8);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('car', new Float32BufferAttribute(car, 2));
  g.setAttribute('kind', new Float32BufferAttribute(kind, 1));
  // wherever the shader may put them
  g.boundingSphere = new Sphere(new Vector3(0, -DEPTH - 3, CELL_SIZE / 2), LONGEST / 2 + 8);
  return g;
}

export interface BlockSkyways {
  handles: InstanceHandle[];
  proxy: Mesh<BufferGeometry, Material> | null; // what the flight collides with
  drawn: BufferGeometry | null;
}

export class SkywayKit {
  readonly material: Material;
  readonly train: Material;
  private trains: BufferGeometry | null = null;
  private plants: BufferGeometry[] | null = null;
  readonly pool: InstancesLike;
  constructor(pool: InstancesLike, time: { readonly value: number }, environment: Texture | null = null) {
    this.pool = pool;
    this.material = skywayMaterial(time);
    this.train = monorailMaterial(time, environment);
  }

  // x, z: the block's corner
  add(pieces: readonly SkywayPiece[], x: number, z: number): BlockSkyways {
    if (!pieces.length) return { handles: [], proxy: null, drawn: null };
    const sweep = new Sweep(x, z);
    for (const p of pieces) buildPiece(sweep, p);
    const geometry = sweep.geometry();
    const matrix = new Matrix4().makeTranslation(x, 0, z);
    const handles = [this.pool.add(geometry, this.material, matrix)];
    for (const p of pieces) {
      if (p.style !== 'viaduct') continue;
      this.trains ??= trainGeometry();
      const frame = new Matrix4().makeRotationY(p.heading).setPosition(p.x, p.y, p.z);
      const past = (end: 'start' | 'end') => (p.portals.some((q) => q.at === end) ? MONORAIL.car / 2 + 1 : 0);
      const data = [p.curve, p.length, p.s, p.tint, past('start'), past('end')];
      handles.push(this.pool.add(this.trains, this.train, frame, undefined, data));
    }
    this.plants ??= Array.from({ length: PLANTINGS }, (_, i) => planting(i));
    for (const p of pieces)
      for (const [aside, s] of planters(p)) {
        const at = pointOn(p, s, aside);
        const kind = Math.floor(hashFloat(p.tint, Math.round(p.s), Math.round(s), 'planting') * PLANTINGS);
        const place = new Matrix4().makeRotationY(p.heading).setPosition(at.x, p.y, at.z);
        handles.push(this.pool.add(this.plants[kind], this.material, place));
      }
    const solid = new Sweep(x, z);
    for (const p of pieces) buildSolid(solid, p);
    const solidGeometry = solid.geometry();
    solidGeometry.boundsTree = new MeshBVH(solidGeometry);
    const proxy = new Mesh(solidGeometry, this.material);
    proxy.matrixAutoUpdate = false;
    proxy.matrix.copy(matrix);
    proxy.position.setFromMatrixPosition(matrix);
    proxy.updateMatrixWorld(true);
    return { handles, proxy, drawn: geometry };
  }

  // after its handles have been removed from the pool
  release(built: BlockSkyways): void {
    if (!built.drawn) return;
    this.pool.releaseUnused?.(built.drawn);
    built.drawn.dispose();
    built.proxy!.geometry.dispose();
  }
}
