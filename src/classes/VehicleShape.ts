// Builds one vehicle's geometry, nose toward +z, in metres. Hulls are given by
// their character lines (keel, chine, belt, window sill, roof rail, spine)
// running from nose to tail; the faces between them are flat or smoothed.
// Colours, gloss, lights and the seams between panels go into vertex
// attributes read by src/rendering/vehicles.ts.

import { BufferGeometry, Float32BufferAttribute } from 'three';
import { BLINK } from '../rendering/vehicles.ts';

export type V3 = readonly [number, number, number];
export interface Look {
  paint: V3;
  rough?: number;
  metal?: number;
  glow?: V3;
  blink?: number;
  edge?: { paint: V3; width: number }; // the seam or frame along the panel's borders
}

const NO_EDGE = 99; // metres: a border without a seam
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const flip = (p: V3): V3 => [-p[0], p[1], p[2]];
const middle = (ps: readonly V3[]): V3 =>
  [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length) as unknown as V3;

// distance from p to the line a-b (0 borders: a border of no length)
function lineDistance(p: V3, a: V3, b: V3): number {
  const d = sub(b, a);
  const l = Math.hypot(...d);
  return l < 1e-4 ? NO_EDGE : Math.hypot(...cross(sub(p, a), d)) / l;
}

const spline = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
const spline3 = (a: V3, b: V3, c: V3, d: V3, t: number) =>
  [0, 1, 2].map((k) => spline(a[k], b[k], c[k], d[k], t)) as unknown as V3;

export interface HullOptions {
  smooth?: [along: number, around: number]; // subdivisions per panel; flat faces without
  creases?: number[]; // lines that stay sharp on a smoothed hull
  nose?: Look; // the end faces
  tail?: Look;
}

export class VehicleShape {
  private positions: number[] = [];
  private normals: number[] = [];
  private paint: number[] = [];
  private surface: number[] = [];
  private glow: number[] = [];
  private blink: number[] = [];
  private panel: number[] = [];
  private edge: number[] = [];

  // simple: for a model seen from afar, without its small boxes
  constructor(
    readonly phase: number,
    readonly simple = false,
  ) {}

  private vertex(p: V3, n: V3, look: Look, borders: readonly number[]): void {
    this.positions.push(...p);
    this.normals.push(...n);
    this.paint.push(...look.paint);
    this.surface.push(look.rough ?? 0.5, look.metal ?? 0);
    this.glow.push(...(look.glow ?? [0, 0, 0]));
    this.blink.push(look.blink ?? BLINK.steady, this.phase);
    this.panel.push(...borders);
    this.edge.push(...(look.edge?.paint ?? [0, 0, 0]), look.edge?.width ?? 0);
  }

  private triangle(ps: V3[], ns: V3[], look: Look, borders: (readonly number[])[]): void {
    if (Math.hypot(...cross(sub(ps[1], ps[0]), sub(ps[2], ps[0]))) < 1e-7) return;
    for (let i = 0; i < 3; i++) this.vertex(ps[i], ns[i], look, borders[i]);
  }

  // a flat convex polygon, turned to face away from `inside`
  poly(points: readonly V3[], inside: V3, look: Look): void {
    let n: V3 = [0, 0, 0];
    for (let i = 1; i < points.length - 1; i++) {
      const c = cross(sub(points[i], points[0]), sub(points[i + 1], points[0]));
      n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
    }
    if (Math.hypot(...n) < 1e-8) return;
    n = unit(n);
    if (dot(n, sub(points[0], inside)) < 0) {
      points = [...points].reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    const sides = points.length;
    const borders = points.map((p) =>
      [0, 1, 2, 3].map((e) =>
        sides > 4 || e >= sides ? NO_EDGE : lineDistance(p, points[e], points[(e + 1) % sides]),
      ),
    );
    for (let i = 1; i < sides - 1; i++)
      this.triangle([points[0], points[i], points[i + 1]], [n, n, n], look, [
        borders[0],
        borders[i],
        borders[i + 1],
      ]);
  }

  // Both halves of a hull from its right-hand character lines, listed from the
  // keel up to the spine, each with one point per station from nose to tail.
  // `look(station, line)` paints the panel behind that station and above that
  // line; neighbours returning the same Look object join without a seam.
  hull(
    lines: readonly (readonly V3[])[],
    look: (station: number, line: number) => Look,
    options: HullOptions = {},
  ): void {
    const [along, around] = options.smooth ?? [1, 1];
    const [S, L] = [lines[0].length - 1, lines.length - 1];
    const sharp = new Set([...(options.creases ?? []), ...(lines[0][0][0] > 0 ? [0] : [])]);
    // lines are continued past the ends, and mirrored past the keel and spine
    const control = (s: number, l: number): V3 => {
      if (l < 0) return flip(lines[1][s]);
      if (l > L) return flip(lines[L - 1][s]);
      return lines[l][s];
    };
    const onLine = (l: number, s: number, t: number): V3 =>
      t === 0
        ? control(s, l)
        : spline3(
            control(Math.max(s - 1, 0), l),
            control(s, l),
            control(s + 1, l),
            control(Math.min(s + 2, S), l),
            t,
          );
    const at = (l: number, u: number, s: number, t: number): V3 => {
      const row = (k: number) => (s === S ? control(S, k) : onLine(k, s, t));
      if (u === 0) return row(l);
      return spline3(
        row(sharp.has(l) ? l : l - 1),
        row(l),
        row(l + 1),
        row(sharp.has(l + 1) ? l + 1 : l + 2),
        u,
      );
    };
    const grid: V3[][] = []; // [around][along]
    for (let l = 0; l <= L; l++)
      for (let u = 0; u < (l < L ? around : 1); u++)
        grid.push(
          Array.from({ length: S * along + 1 }, (_, i) =>
            at(l, u / around, Math.floor(i / along), (i % along) / along),
          ),
        );
    const face = (r: number, i: number): V3 =>
      cross(sub(grid[r + 1][i + 1], grid[r][i]), sub(grid[r + 1][i], grid[r][i + 1]));
    const normal = (r: number, i: number, below: boolean): V3 => {
      // the faces around a grid point, not reaching over a crease
      const crease = r % around === 0 && sharp.has(r / around);
      let n: V3 = [0, 0, 0];
      for (const rr of crease ? [below ? r - 1 : r] : [r - 1, r])
        for (const ii of [i - 1, i]) {
          if (ii < 0 || ii >= S * along) continue;
          const mirrored = rr < 0 || rr >= grid.length - 1;
          const f = face(rr < 0 ? 0 : Math.min(rr, grid.length - 2), ii);
          n = [n[0] + (mirrored ? -f[0] : f[0]), n[1] + f[1], n[2] + f[2]];
        }
      return unit(n);
    };
    for (let l = 0; l < L; l++)
      for (let s = 0; s < S; s++) {
        const paint = look(s, l);
        const same = (ss: number, ll: number) =>
          ll < 0 || ll >= L || (ss >= 0 && ss < S && look(ss, ll) === paint);
        const border = [same(s, l - 1), same(s, l + 1), same(s - 1, l), same(s + 1, l)];
        const [r0, i0] = [l * around, s * along];
        const borders = (r: number, i: number, p: V3) => [
          border[0] ? NO_EDGE : lineDistance(p, grid[r0][i], grid[r0][i < i0 + along ? i + 1 : i - 1]),
          border[1]
            ? NO_EDGE
            : lineDistance(p, grid[r0 + around][i], grid[r0 + around][i < i0 + along ? i + 1 : i - 1]),
          border[2] ? NO_EDGE : lineDistance(p, grid[r][i0], grid[r < r0 + around ? r + 1 : r - 1][i0]),
          border[3]
            ? NO_EDGE
            : lineDistance(p, grid[r][i0 + along], grid[r < r0 + around ? r + 1 : r - 1][i0 + along]),
        ];
        for (let r = r0; r < r0 + around; r++)
          for (let i = i0; i < i0 + along; i++) {
            const corners: [number, number][] = [
              [r, i],
              [r, i + 1],
              [r + 1, i + 1],
              [r + 1, i],
            ];
            const ps = corners.map(([a, b]) => grid[a][b]);
            const flat = unit(face(r, i));
            const ns = corners.map(([a, b]) => (options.smooth ? normal(a, b, a > r) : flat));
            const bs = corners.map(([a, b]) => borders(a, b, grid[a][b]));
            for (const [a, b, c] of [
              [0, 1, 2],
              [0, 2, 3],
            ]) {
              this.triangle([ps[a], ps[b], ps[c]], [ns[a], ns[b], ns[c]], paint, [bs[a], bs[b], bs[c]]);
              const m = [ps[a], ps[c], ps[b]].map(flip);
              this.triangle(m, [ns[a], ns[c], ns[b]].map(flip), paint, [bs[a], bs[c], bs[b]]);
            }
          }
      }
    // the ends, as fans around their middle
    const inside = middle(grid.flat());
    for (const [i, end] of [
      [0, options.nose ?? look(0, 0)],
      [S * along, options.tail ?? look(S - 1, 0)],
    ] as const) {
      const rim = grid.map((row) => row[i]);
      const c = middle([...rim, ...rim.map(flip)]);
      const plain = { ...end, edge: undefined };
      for (let r = 0; r < rim.length - 1; r++) {
        this.poly([c, rim[r], rim[r + 1]], inside, plain);
        this.poly([c, flip(rim[r]), flip(rim[r + 1])], inside, plain);
      }
    }
  }

  // a body through rings of equal length
  loft(rings: readonly (readonly V3[])[], look: (segment: number, side: number) => Look, ends: Look): void {
    for (let s = 0; s < rings.length - 1; s++) {
      const inside = middle([...rings[s], ...rings[s + 1]]);
      const n = rings[s].length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.poly([rings[s][i], rings[s][j], rings[s + 1][j], rings[s + 1][i]], inside, look(s, i));
      }
    }
    const inside = middle(rings.flat());
    this.poly(rings[0], inside, ends);
    this.poly(rings[rings.length - 1], inside, ends);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, look: Look): void {
    if (this.simple && !look.glow && [w, h, d].sort((a, b) => b - a)[1] < 0.16) return;
    const ring = (zz: number): V3[] => [
      [x - w / 2, y - h / 2, zz],
      [x + w / 2, y - h / 2, zz],
      [x + w / 2, y + h / 2, zz],
      [x - w / 2, y + h / 2, zz],
    ];
    this.loft([ring(z - d / 2), ring(z + d / 2)], () => look, look);
  }

  pair(x: number, y: number, z: number, w: number, h: number, d: number, look: Look): void {
    this.box(x, y, z, w, h, d, look);
    this.box(-x, y, z, w, h, d, look);
  }

  // a plate on both sides: a flat outline given thickness along its normal
  fins(outline: readonly V3[], thickness: number, look: Look, rim = look): void {
    const n = unit(cross(sub(outline[1], outline[0]), sub(outline[2], outline[0])));
    const face = (side: number): V3[] =>
      outline.map((p) => [0, 1, 2].map((k) => p[k] + n[k] * side * thickness * 0.5) as unknown as V3);
    for (const turn of [(p: V3) => p, flip])
      this.loft([face(-1).map(turn), face(1).map(turn)], () => rim, look);
  }

  // An engine on both sides: a chamfered tube with a dark intake in front and
  // a lit nozzle behind, w by h by length, centred at (x, y, z).
  engines(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    length: number,
    look: Look,
    light: V3,
  ): void {
    const dark: Look = { paint: [0.01, 0.01, 0.012], rough: 0.8 };
    const band: Look = { ...look, paint: [look.paint[0] * 0.4, look.paint[1] * 0.4, look.paint[2] * 0.4] };
    for (const sx of [x, -x]) {
      const ring = (k: number, t: number): V3[] => {
        const [a, b] = [(w / 2) * k, (h / 2) * k];
        const c = Math.min(a, b) * 0.55;
        const zz = z + (t * length) / 2;
        return [
          [sx - a + c, y - b, zz],
          [sx + a - c, y - b, zz],
          [sx + a, y - b + c, zz],
          [sx + a, y + b - c, zz],
          [sx + a - c, y + b, zz],
          [sx - a + c, y + b, zz],
          [sx - a, y + b - c, zz],
          [sx - a, y - b + c, zz],
        ];
      };
      this.loft(
        [
          ring(0.8, 1),
          ring(1, 0.7),
          ring(1, 0.1),
          ring(0.93, 0.06),
          ring(0.93, -0.05),
          ring(1, -0.1),
          ring(1, -0.6),
          ring(0.74, -1),
        ],
        (s) => (s === 2 || s === 3 || s === 4 ? band : look),
        look,
      );
      const hub: V3 = [sx, y, z];
      this.poly(ring(0.66, 1.005), hub, dark);
      this.poly(ring(0.6, -1.005), hub, { paint: [0.1, 0.1, 0.1], glow: light });
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    const set = (name: string, data: number[], size: number) =>
      g.setAttribute(name, new Float32BufferAttribute(data, size));
    set('position', this.positions, 3);
    set('normal', this.normals, 3);
    set('paint', this.paint, 3);
    set('surface', this.surface, 2);
    set('glow', this.glow, 3);
    set('blink', this.blink, 2);
    set('panel', this.panel, 4);
    set('edge', this.edge, 4);
    g.computeBoundingSphere();
    return g;
  }
}
