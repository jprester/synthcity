// Builds the skyways (src/generation/skyways.ts): for each block one mesh of
// all its walks, railings, trusses, tubes, trees, lamps and portals, which is
// also what the flight collides with.

import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, type Material } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { DEPTH, pointOn, type SkywayPiece } from '../generation/skyways.ts';
import { hashFloat } from '../hash.ts';
import { LAMP_HEIGHT, LAMP_PITCH, PART, skywayMaterial } from '../rendering/skyways.ts';
import type { InstanceHandle, InstancesLike } from './WorldContext.ts';

type P3 = [aside: number, h: number, s: number]; // a place on a piece
const RAIL = 1.08; // height of a railing
const TRACK = { beam: 1.75, bed: 3.5 }; // off a viaduct's middle: a guide beam, the edge of its bed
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
      this.place.push(aside, this.p.s + s, h, (s / this.p.length) * this.lamps);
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
    const ring = [0, 1, 2, 3, 4].map((i): P3 => {
      const b = a + (i * 2 * Math.PI) / 5;
      const r = size * (0.85 + 0.3 * Math.sin(turn * 40 + i * 2.4));
      return [x + r * Math.cos(b), h + size * 0.2 * Math.sin(turn * 23 + i * 1.9), s + r * Math.sin(b)];
    });
    const top: P3 = [x, h + size * 0.8, s];
    const low: P3 = [x, h - size * 0.55, s];
    ring.forEach((q, i) => {
      const next = ring[(i + 1) % 5];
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

// A promenade, open to the sky or inside a truss. A viaduct has a walk on
// either side of a track bed with two guide beams, ready for a monorail.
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
  if (p.style === 'deck') buildGarden(out, p);
  if (p.style === 'truss') buildTruss(out, p);
  if (p.portals.length === 2)
    for (const x of [-w - 0.24, w + 0.24])
      out.box(beacon, x - 0.12, x + 0.12, -lip + 0.02, -lip + 0.26, L / 2 - 0.12, L / 2 + 0.12);
  // pylons stand on the street, outside its lanes
  for (const s of p.pylons) {
    for (const k of [-1, 1]) {
      const x = k * (w + 1.1);
      out.box(concrete, x - 0.6, x + 0.6, -p.y, -DEPTH - 0.4, s - 1.4, s + 1.4);
    }
    out.box(concrete, -w - 1.7, w + 1.7, -DEPTH - 1.5, -DEPTH + 0.05, s - 1.5, s + 1.5);
  }
}

// The guide beams, on short piers, between low walls that keep the walks apart.
function buildTrack(out: Sweep, L: number): void {
  const { concrete, rail, steel, track } = PART;
  for (const k of [-1, 1]) {
    const x = k * TRACK.beam;
    out.box(track, x - 0.4, x + 0.4, 0.22, 1.15, 0, L);
    out.box(steel, x - 0.52, x + 0.52, 0.5, 0.62, 0, L);
    const piers = Math.max(1, Math.round(L / 5));
    for (let i = 0; i < piers; i++) {
      const s = ((i + 0.5) * L) / piers;
      out.box(concrete, x - 0.55, x + 0.55, 0, 0.3, s - 0.4, s + 0.4);
    }
    const wall = k * TRACK.bed;
    out.box(concrete, wall - 0.12, wall + 0.12, 0, 0.3, 0, L);
    out.box(rail, wall - 0.03, wall + 0.03, 0.3, RAIL, 0, L);
    out.box(steel, wall - 0.06, wall + 0.06, RAIL, RAIL + 0.06, 0, L);
  }
}

// Trees in planters down the middle of a wide bridge, with benches along them.
function buildGarden(out: Sweep, p: SkywayPiece): void {
  const { concrete, steel, edge } = PART;
  const count = Math.floor((p.length - 12) / 9);
  for (let i = 0; i < count; i++) {
    const h = (purpose: string, n = 0) => hashFloat(p.tint, i, n, 'skyway-' + purpose);
    const s = p.length / 2 + (i - (count - 1) / 2) * 9;
    out.box(concrete, -0.95, 0.95, 0, 0.55, s - 2.3, s + 2.3);
    for (const k of [-1, 1]) {
      out.box(steel, k * 1.3 - 0.27, k * 1.3 + 0.27, 0.38, 0.46, s - 1.9, s + 1.9);
      const x = k * 0.97;
      out.strip(edge, [x, k > 0 ? 0.2 : 0.12], [x, k > 0 ? 0.12 : 0.2], s - 2.2, s + 2.2);
    }
    // low planting, and a tree or two
    for (let n = 0; n < 9; n++)
      out.leaves(
        0.5 * (h('bush-x', n) - 0.5),
        0.65,
        s - 1.9 + 0.47 * n,
        0.32 + 0.2 * h('bush', n),
        h('bush-turn', n),
      );
    for (const at of h('trees') < 0.45 ? [-1.1, 1.2] : [0.3 * (h('at') - 0.5)]) {
      const n = at > 0 ? 1 : 0;
      const tall = 2.5 + 1.1 * h('tall', n);
      out.box(PART.bark, -0.07, 0.07, 0.5, tall, s + at - 0.07, s + at + 0.07);
      // a round crown of many small clumps
      const crown = 0.95 + 0.35 * h('crown', n);
      for (let q = 0; q < 13; q++) {
        const v = 1 - (2 * (q + 0.5)) / 13;
        const a = q * 2.4 + 6 * h('crown-turn', n);
        const reach = crown * Math.sqrt(1 - v * v) * (0.75 + 0.4 * h('leaf-x', 20 * n + q));
        out.leaves(
          reach * Math.cos(a),
          tall + 0.35 + 0.8 * crown * v,
          s + at + reach * Math.sin(a),
          0.42 + 0.22 * h('leaf', 20 * n + q),
          h('leaf-turn', 20 * n + q),
        );
      }
    }
  }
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

// The frame round the opening where a road enters a wall: it stands proud of
// the wall's ribs, with the mouth of the tunnel painted on a plane inside it.
function buildPortal(out: Sweep, p: SkywayPiece, at: 'start' | 'end'): void {
  const tube = p.style === 'tube';
  const viaduct = p.style === 'viaduct';
  const w = p.half + (tube ? 0.35 : 0.15);
  // (the shader knows the mouths' heights)
  const [post, top, base] = tube ? [0.7, 4.1, -2] : viaduct ? [1.1, 6, -DEPTH - 1] : [0.7, 4.5, -2];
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
  // brackets carrying the road
  for (const k of [-1, 1]) {
    const x = k * p.half * 0.45;
    const under = viaduct ? -DEPTH : -1.5;
    out.box(concrete, x - 0.4, x + 0.4, under - 2.2, under + 0.02, ...span(-1, 2.6));
    out.box(concrete, x - 0.4, x + 0.4, under - 1, under + 0.02, ...span(2.6, 5));
  }
  const s = at === 'start' ? 1.75 : p.length - 1.75;
  const mouth: P3[] = [
    [-w, 0.01, s],
    [w, 0.01, s],
    [w, top, s],
    [-w, top, s],
  ];
  if (at === 'start') out.quad(portal, mouth[0], mouth[1], mouth[2], mouth[3]);
  else out.quad(portal, mouth[1], mouth[0], mouth[3], mouth[2]);
  // a line of light round its front
  const f = at === 'start' ? depth + 0.02 : p.length - depth - 0.02;
  const bar = (x0: number, x1: number, y0: number, y1: number) => {
    const q: P3[] = [
      [x0, y0, f],
      [x1, y0, f],
      [x1, y1, f],
      [x0, y1, f],
    ];
    if (at === 'start') out.quad(edge, q[0], q[1], q[2], q[3]);
    else out.quad(edge, q[1], q[0], q[3], q[2]);
  };
  bar(-w - 0.25, -w - 0.1, 0.4, top + 0.25);
  bar(w + 0.1, w + 0.25, 0.4, top + 0.25);
  bar(-w - 0.1, w + 0.1, top + 0.1, top + 0.25);
}

export interface BlockSkyways {
  handles: InstanceHandle[];
  proxy: Mesh<BufferGeometry, Material> | null;
}

export class SkywayKit {
  readonly material: Material;
  readonly pool: InstancesLike;
  constructor(pool: InstancesLike, time: { readonly value: number }) {
    this.pool = pool;
    this.material = skywayMaterial(time);
  }

  // x, z: the block's corner
  add(pieces: readonly SkywayPiece[], x: number, z: number): BlockSkyways {
    if (!pieces.length) return { handles: [], proxy: null };
    const sweep = new Sweep(x, z);
    for (const p of pieces) buildPiece(sweep, p);
    const geometry = sweep.geometry();
    geometry.boundsTree = new MeshBVH(geometry);
    const matrix = new Matrix4().makeTranslation(x, 0, z);
    const handles = [this.pool.add(geometry, this.material, matrix)];
    const proxy = new Mesh(geometry, this.material);
    proxy.matrixAutoUpdate = false;
    proxy.matrix.copy(matrix);
    proxy.position.setFromMatrixPosition(matrix);
    proxy.updateMatrixWorld(true);
    return { handles, proxy };
  }

  // after its handles have been removed from the pool
  release(built: BlockSkyways): void {
    if (!built.proxy) return;
    this.pool.releaseUnused?.(built.proxy.geometry);
    built.proxy.geometry.dispose();
  }
}
