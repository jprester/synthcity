// Builds geometry from a building plan (src/generation/buildingPlan.ts).
//
// One merged, indexed geometry per building and detail level, drawn with the
// shared facade material (src/rendering/facade.ts): one draw call per tower.
// Every vertex carries its surface role; glazed runs also carry their bay
// grid and occupancy zone, so the shader draws windows exactly where the plan
// put them. Opaque surfaces get world-scale panel coordinates.

import { BufferAttribute, BufferGeometry } from 'three';
import { ROLES, WINDOW_KINDS, type SurfaceRole } from '../generation/buildingFamilies.ts';
import {
  FACES,
  type Face,
  type Tier,
  faceFrame,
  faceAlong,
  faceNormal,
  zonesForRun,
  type BuildingPlan,
  type FacadeRun,
  type Cylinder,
  type Prism,
  type Rect,
  type Solid,
  type Wedge,
} from '../generation/buildingPlan.ts';

// Attributes (all float):
//   aRole   role id (ROLES)
//   aUv     facade coordinates in metres: along the face, up from the run base
//   aGrid   glass: bay pitch, floor height, margin, bays; opaque: panel width, height
//   aZone   glass: first floor id of the run, busy, warmth, zone seed
//   aWin    glass: sill, head, recess, window kind; opaque: 0
//   aStyle  palette, wear, building seed, run id (or -1)
export const BUILDING_ATTRIBUTES = ['aRole', 'aUv', 'aGrid', 'aZone', 'aWin', 'aStyle'] as const;

// Panel sizes of opaque roles (width, height), metres.
const PANELS: Record<SurfaceRole, [number, number]> = {
  glass: [1, 1],
  furnace: [2.2, 4.2],
  plate: [11, 8.4],
  channel: [1, 1.2],
  metal: [1.5, 1.4],
  concrete: [3, 1.5],
  louver: [1.2, 0.3],
  roof: [6, 6],
  soffit: [1.2, 1.2],
  lamp: [1, 1],
  canopy: [1, 1],
  beacon: [1, 1],
  shutter: [4, 0.16],
  frame: [0.5, 4],
  accent: [1, 1],
  pipe: [2, 3],
  panel: [1.2, 1.1],
  plant: [1, 1],
  tile: [1.2, 1.2],
  timber: [0.6, 2.2],
};

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// Sweep half a corner, the straight section and half the next corner.
// The cap and glazing use identical vertices, including at the quarter seams.
// `step` 5 keeps only the ends and the middle of each corner, for far off.
export function perimeter(t: Tier, face: Face, step: 1 | 5 = 1) {
  const r = t.radius!;
  const { origin, length } = faceFrame(t.rect, face);
  const [ax, az] = faceAlong(face),
    [nx, nz] = faceNormal(face);
  const points: [number, number][] = [];
  for (let i = -5; i <= 5; i += step) {
    const angle = (i * Math.PI) / 20;
    const u = (i <= 0 ? r : length - r) + r * Math.sin(angle);
    const v = r * (Math.cos(angle) - 1);
    points.push([origin[0] + ax * u + nx * v, origin[1] + az * u + nz * v]);
    if (i === 0 && length > 2 * r + 0.00001)
      points.push([origin[0] + ax * (length - r), origin[1] + az * (length - r)]);
  }
  return points;
}

// Vertex and index storage, shared by all builds and grown as needed. A tower
// has up to 100,000 vertices; collecting them in plain arrays took up to 30 ms
// and 50 MB of garbage, a visible stutter when one is built in flight.
const buffers = {
  positions: new Float32Array(0),
  normals: new Float32Array(0),
  role: new Uint8Array(0),
  uv: new Float32Array(0),
  grid: new Float32Array(0),
  zone: new Float32Array(0),
  win: new Float32Array(0),
  style: new Float32Array(0),
  index: new Uint32Array(0),
};

function grown<T extends Float32Array | Uint8Array | Uint32Array>(old: T, length: number): T {
  const array = new (old.constructor as new (length: number) => T)(length);
  array.set(old);
  return array;
}

function reserve(vertices: number, indices: number): void {
  if (vertices > buffers.role.length) {
    const n = Math.max(vertices, buffers.role.length * 2, 16384);
    buffers.positions = grown(buffers.positions, n * 3);
    buffers.normals = grown(buffers.normals, n * 3);
    buffers.role = grown(buffers.role, n);
    buffers.uv = grown(buffers.uv, n * 2);
    buffers.grid = grown(buffers.grid, n * 4);
    buffers.zone = grown(buffers.zone, n * 4);
    buffers.win = grown(buffers.win, n * 4);
    buffers.style = grown(buffers.style, n * 4);
  }
  if (indices > buffers.index.length) {
    buffers.index = grown(buffers.index, Math.max(indices, buffers.index.length * 2, 24576));
  }
}

const NONE = [0, 0, 0, 0];

// read by the facade shader's vertex stage
export const Part = { always: -1, prop: -2, trim: -3 } as const;
type Part = (typeof Part)[keyof typeof Part];

// Writes into the shared buffers: finish one builder (geometry()) before
// starting the next.
class Builder {
  vertices = 0;
  indices = 0;
  // which of what is built now fades out with the distance (rendering/fade.ts),
  // in place of a facade run's id: these have none
  part: Part = Part.always;

  constructor(private readonly styleBase: [number, number, number]) {}

  private vertex(
    x: number,
    y: number,
    z: number,
    n: ArrayLike<number>,
    u: number,
    v: number,
    role: number,
    grid: ArrayLike<number>,
    zone: ArrayLike<number>,
    win: ArrayLike<number>,
    runId: number,
  ): void {
    const { positions, normals, uv, style } = buffers;
    const i = this.vertices++;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    normals[i * 3] = n[0];
    normals[i * 3 + 1] = n[1];
    normals[i * 3 + 2] = n[2];
    buffers.role[i] = role;
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
    for (let k = 0; k < 4; k++) {
      buffers.grid[i * 4 + k] = grid[k];
      buffers.zone[i * 4 + k] = zone[k];
      buffers.win[i * 4 + k] = win[k];
    }
    style[i * 4] = this.styleBase[0];
    style[i * 4 + 1] = this.styleBase[1];
    style[i * 4 + 2] = this.styleBase[2];
    style[i * 4 + 3] = runId;
  }

  // triangles of a convex polygon whose corners start at vertex base
  private fan(base: number, corners: number): void {
    for (let i = 1; i < corners - 1; i++) {
      buffers.index[this.indices++] = base;
      buffers.index[this.indices++] = base + i;
      buffers.index[this.indices++] = base + i + 1;
    }
  }

  // a quad from corner p (u = 0, v = 0) spanned by edge vectors a (u) and b (v)
  quad(
    p: [number, number, number],
    a: [number, number, number],
    b: [number, number, number],
    n: [number, number, number],
    uv0: [number, number],
    uvSize: [number, number],
    role: number,
    grid: number[],
    zone: number[],
    win: number[],
    runId: number,
  ): void {
    const base = this.vertices;
    reserve(base + 4, this.indices + 6);
    for (let i = 0; i < 4; i++) {
      const s = i === 1 || i === 2 ? 1 : 0;
      const t = i >= 2 ? 1 : 0;
      this.vertex(
        p[0] + a[0] * s + b[0] * t,
        p[1] + a[1] * s + b[1] * t,
        p[2] + a[2] * s + b[2] * t,
        n,
        uv0[0] + uvSize[0] * s,
        uv0[1] + uvSize[1] * t,
        role,
        grid,
        zone,
        win,
        runId,
      );
    }
    this.fan(base, 4);
  }

  // a convex polygon with world-scale panel coordinates on its own plane
  private panel(c: V3[], n: V3, role: SurfaceRole): void {
    const base = this.vertices;
    reserve(base + c.length, this.indices + (c.length - 2) * 3);
    const level = Math.abs(n[1]) > 0.5;
    const len = Math.hypot(n[0], n[2]) || 1;
    const ax = n[2] / len;
    const az = -n[0] / len;
    const grid = [...PANELS[role], 0, 0];
    for (const p of c) {
      const u = level ? p[0] : p[0] * ax + p[2] * az;
      this.vertex(p[0], p[1], p[2], n, u, level ? -p[2] : p[1], ROLES[role], grid, NONE, NONE, this.part);
    }
    this.fan(base, c.length);
  }

  // A planar quad from four corners (counter-clockwise seen from outside),
  // with world-scale panel coordinates projected on its own plane.
  quad4(c: [number, number, number][], n: [number, number, number], role: SurfaceRole): void {
    this.panel(c, n, role);
  }

  // A convex planar polygon, turned to face away from `inside`, with
  // world-scale panel coordinates on its plane.
  poly(c: V3[], inside: V3, role: SurfaceRole): void {
    const e1 = sub(c[1], c[0]);
    const e2 = sub(c[2], c[0]);
    let n = cross(e1, e2);
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const centre = c.reduce(
      (a, p) => [a[0] + p[0] / c.length, a[1] + p[1] / c.length, a[2] + p[2] / c.length],
      [0, 0, 0] as V3,
    );
    if (dot(n, sub(centre, inside)) < 0) {
      c = [...c].reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    this.panel(c, n, role);
  }

  prism(p: Prism): void {
    const at = (q: [number, number], a: number): V3 => (p.axis === 'z' ? [q[0], q[1], a] : [a, q[1], q[0]]);
    const mid = (p.a0 + p.a1) / 2;
    const cu = p.profile.reduce((s, q) => s + q[0], 0) / p.profile.length;
    const cy = p.profile.reduce((s, q) => s + q[1], 0) / p.profile.length;
    const inside = at([cu, cy], mid);
    const n = p.profile.length;
    for (let i = 0; i < n; i++) {
      const q0 = p.profile[i];
      const q1 = p.profile[(i + 1) % n];
      this.poly([at(q0, p.a0), at(q1, p.a0), at(q1, p.a1), at(q0, p.a1)], inside, p.role);
    }
    this.poly(
      p.profile.map((q) => at(q, p.a0)),
      inside,
      p.role,
    );
    this.poly(
      p.profile.map((q) => at(q, p.a1)),
      inside,
      p.role,
    );
  }

  cylinder(c: Cylinder): void {
    // local frame: axis a, radial u and v
    const a: V3 = c.axis === 'x' ? [1, 0, 0] : c.axis === 'y' ? [0, 1, 0] : [0, 0, 1];
    const u: V3 = c.axis === 'y' ? [1, 0, 0] : [0, 1, 0];
    const v = cross(a, u);
    const ring = (t: number, r: number): V3[] => {
      const out: V3[] = [];
      for (let i = 0; i < c.sides; i++) {
        const ang = ((i + 0.5) / c.sides) * Math.PI * 2;
        const cs = Math.cos(ang) * r;
        const sn = Math.sin(ang) * r;
        out.push([
          c.x + a[0] * t + u[0] * cs + v[0] * sn,
          c.y + a[1] * t + u[1] * cs + v[1] * sn,
          c.z + a[2] * t + u[2] * cs + v[2] * sn,
        ]);
      }
      return out;
    };
    const r0 = ring(0, c.r0);
    const r1 = ring(c.length, c.r1);
    const centre = (t: number): V3 => [c.x + a[0] * t, c.y + a[1] * t, c.z + a[2] * t];
    for (let i = 0; i < c.sides; i++) {
      const j = (i + 1) % c.sides;
      const q = [r0[i], r0[j], r1[j], r1[i]];
      // the side's inside point: on the axis level with the face
      this.poly(q, centre(c.length / 2), c.role);
    }
    this.poly(r0, centre(c.length), c.role);
    if (c.dish) {
      // the bowl's inside: the same faces, seen from the axis
      for (let i = 0; i < c.sides; i++) {
        const j = (i + 1) % c.sides;
        const q = [r0[i], r0[j], r1[j], r1[i]];
        const m = q.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4], [0, 0, 0] as V3);
        const out = sub(m, centre(c.length));
        this.poly(q, [m[0] + out[0], m[1] + out[1], m[2] + out[2]], c.role);
      }
      this.poly(r0, centre(-1), c.role);
      return;
    }
    if (!c.open) {
      this.poly(r1, centre(0), c.role);
      return;
    }
    // an open end: the inner wall down to a dark floor
    const depth = Math.min(c.length * 0.4, Math.max(c.r1, 1.5));
    const inner = c.inner ?? 'louver';
    const ri = ring(c.length - depth, c.r1 * 0.97 + c.r0 * 0.03);
    const r1i = ring(c.length, c.r1 * 0.97);
    for (let i = 0; i < c.sides; i++) {
      const j = (i + 1) % c.sides;
      const q = [ri[i], ri[j], r1i[j], r1i[i]];
      const m = q.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4], [0, 0, 0] as V3);
      const axisP = centre(c.length - depth / 2);
      // inside point pushed past the face, away from the axis
      const out = sub(m, axisP);
      this.poly(q, [m[0] + out[0], m[1] + out[1], m[2] + out[2]], inner);
    }
    this.poly(ri, centre(c.length), inner);
    // the rim: a thin ring between the outer and inner edge
    for (let i = 0; i < c.sides; i++) {
      const j = (i + 1) % c.sides;
      this.poly([r1[i], r1[j], r1i[j], r1i[i]], centre(c.length - 1), c.role);
    }
  }

  // A sloping crown: vertical sides cut by a plane rising toward the high face.
  wedge(w: Wedge): void {
    const r = w.rect;
    // top height at a corner
    const [hx, hz] = faceNormal(w.high);
    const t = (x: number, z: number) => {
      const s =
        hx !== 0
          ? hx > 0
            ? (x - r.x0) / (r.x1 - r.x0)
            : (r.x1 - x) / (r.x1 - r.x0)
          : hz > 0
            ? (z - r.z0) / (r.z1 - r.z0)
            : (r.z1 - z) / (r.z1 - r.z0);
      return w.yLow + (w.yHigh - w.yLow) * s;
    };
    const corners: [number, number][] = [
      [r.x0, r.z1],
      [r.x1, r.z1],
      [r.x1, r.z0],
      [r.x0, r.z0],
    ];
    // sides, each seen from outside: +z, +x, -z, -x
    const normals: [number, number, number][] = [
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, -1],
      [-1, 0, 0],
    ];
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = corners[i];
      const [x1, z1] = corners[(i + 1) % 4];
      this.quad4(
        [
          [x0, w.y0, z0],
          [x1, w.y0, z1],
          [x1, t(x1, z1), z1],
          [x0, t(x0, z0), z0],
        ],
        normals[i],
        w.role,
      );
    }
    // the sloping top
    const p = corners.map(([x, z]): [number, number, number] => [x, t(x, z), z]);
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const e2 = [p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]];
    const n: [number, number, number] = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const l = Math.hypot(...n);
    // corners run counter-clockwise from above; the normal must point up
    const up = n[1] < 0 ? -1 : 1;
    const order = up > 0 ? p : [...p].reverse();
    // The sloping top is a roof plane, not a louver bank. Drawing it with
    // the louver metal made the crown pick up the environment like polished
    // steel; the roof role keeps it a matte, textured surface.
    this.quad4(order, [(n[0] / l) * up, (n[1] / l) * up, (n[2] / l) * up], 'roof');
  }

  // A vertical opaque face from (x0, z0) to (x1, z1) seen from outside along
  // the normal; u is world-scale (continuous around corners).
  wall(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y0: number,
    y1: number,
    n: [number, number],
    role: SurfaceRole,
  ): void {
    const along: [number, number] = [n[1], -n[0]];
    const u0 = x0 * along[0] + z0 * along[1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    this.quad(
      [x0, y0, z0],
      [x1 - x0, 0, z1 - z0],
      [0, y1 - y0, 0],
      [n[0], 0, n[1]],
      [u0, y0],
      [len, y1 - y0],
      ROLES[role],
      // glowing seams shade from the face's start and width
      [...PANELS[role], ...(role === 'furnace' || role === 'channel' ? [u0, len] : [0, 0])],
      NONE,
      NONE,
      this.part,
    );
  }

  // a horizontal face over a rectangle, facing up (or down)
  flat(r: Rect, y: number, up: boolean, role: SurfaceRole): void {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (up) {
      this.quad(
        [r.x0, y, r.z1],
        [w, 0, 0],
        [0, 0, -d],
        [0, 1, 0],
        [r.x0, -r.z1],
        [w, d],
        ROLES[role],
        [...PANELS[role], 0, 0],
        NONE,
        NONE,
        this.part,
      );
    } else {
      this.quad(
        [r.x0, y, r.z0],
        [w, 0, 0],
        [0, 0, d],
        [0, -1, 0],
        [r.x0, r.z0],
        [w, d],
        ROLES[role],
        [...PANELS[role], 0, 0],
        NONE,
        NONE,
        this.part,
      );
    }
  }

  // the outward faces of a rectangle's sides, seen from outside
  sides(r: Rect, y0: number, y1: number, role: SurfaceRole): void {
    this.wall(r.x0, r.z1, r.x1, r.z1, y0, y1, [0, 1], role);
    this.wall(r.x1, r.z1, r.x1, r.z0, y0, y1, [1, 0], role);
    this.wall(r.x1, r.z0, r.x0, r.z0, y0, y1, [0, -1], role);
    this.wall(r.x0, r.z0, r.x0, r.z1, y0, y1, [-1, 0], role);
  }

  box(s: Solid): void {
    this.sides(s, s.y0, s.y1, s.role);
    this.flat(s, s.y1, true, s.top ?? s.role);
    if (s.bottom) this.flat(s, s.y0, false, s.role === 'lamp' || s.role === 'canopy' ? s.role : 'soffit');
  }

  curved(plan: BuildingPlan, t: Tier, step: 1 | 5 = 1) {
    const outline: V3[] = [];
    for (const face of FACES) {
      const ps = perimeter(t, face, step);
      const run = plan.runs.find((r) => r.tier === t.id && r.face === face);
      const wall = plan.walls.find((w) => w.tier === t.id && w.face === face);
      const lengths = ps.slice(1).map(([x, z], i) => Math.hypot(x - ps[i][0], z - ps[i][1]));
      // the fine outline's length, so every level lays out the same windows
      const fine = step === 1 ? ps : perimeter(t, face);
      const length = fine
        .slice(1)
        .reduce((a, [x, z], i) => a + Math.hypot(x - fine[i][0], z - fine[i][1]), 0);
      let offset = 0;
      for (const [i, len] of lengths.entries()) {
        const [x, z] = ps[i],
          [xx, zz] = ps[i + 1];
        outline.push([x, t.y1, z]);
        const along: [number, number] = [(xx - x) / len, (zz - z) / len];
        const normal: [number, number] = [-along[1], along[0]];
        if (run) {
          const bays = Math.max(2, Math.round((length - 2 * run.margin) / run.pitch));
          this.run(
            plan,
            {
              ...run,
              origin: [x, t.y0, z],
              along,
              normal,
              length: len,
              bays,
              pitch: (length - 2 * run.margin) / bays,
            },
            offset,
          );
        } else if (wall) {
          // Recessed red trim on the gallery's projecting fascia.
          if (plan.family === 'galleria' && face !== 2) {
            this.wall(x, z, xx, zz, t.y0, t.y0 + 0.26, normal, 'frame');
            this.wall(x, z, xx, zz, t.y0 + 0.26, t.y0 + 0.37, normal, 'accent');
            this.wall(x, z, xx, zz, t.y0 + 0.37, t.y1, normal, wall.role);
          } else this.wall(x, z, xx, zz, t.y0, t.y1, normal, wall.role);
        }
        offset += len;
      }
    }
    const inside: V3 = [0, (t.y0 + t.y1) / 2, 0];
    this.poly(outline, inside, 'roof');
    if (t.soffit)
      this.poly(
        outline.map(([x, , z]) => [x, t.y0, z]),
        inside,
        'soffit',
      );
  }

  run(plan: BuildingPlan, run: FacadeRun, offset = 0): void {
    const [ax, az] = run.along;
    const [nx, nz] = run.normal;
    const grid = [run.pitch, run.floorHeight, run.margin, run.bays];
    const win = [run.sill, run.head, plan.recess, WINDOW_KINDS[run.kind]];
    // one quad per occupancy zone; v stays measured from the run base so
    // floor ids are continuous
    for (const zone of zonesForRun(plan, run)) {
      const v0 = (zone.firstFloor - run.firstFloor) * run.floorHeight;
      const height = zone.floors * run.floorHeight;
      this.quad(
        [run.origin[0], run.y0 + v0, run.origin[2]],
        [ax * run.length, 0, az * run.length],
        [0, height, 0],
        [nx, 0, nz],
        [offset, v0],
        [run.length, height],
        ROLES.glass,
        grid,
        [run.firstFloor, zone.busy, zone.warmth, zone.seed],
        win,
        run.id,
      );
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    const n = this.vertices;
    const set = (name: string, array: Float32Array | Uint8Array, size: number) =>
      g.setAttribute(name, new BufferAttribute(array.slice(0, n * size), size));
    set('position', buffers.positions, 3);
    set('normal', buffers.normals, 3);
    set('aRole', buffers.role, 1);
    set('aUv', buffers.uv, 2);
    set('aGrid', buffers.grid, 4);
    set('aZone', buffers.zone, 4);
    set('aWin', buffers.win, 4);
    set('aStyle', buffers.style, 4);
    // 16-bit indices where they fit (65535 is reserved for primitive restart)
    const index = buffers.index.subarray(0, this.indices);
    g.setIndex(new BufferAttribute(n > 65535 ? index.slice() : new Uint16Array(index), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// Detail levels: 0 silhouette (tiers, walls, roofs, piers, parapets),
// 1 adds fins, rooftop plant and small props (detail 1 solids, prisms and
// cylinders); distant cylinders get at most 8 sides.
// -1, for buildings over a kilometre away, also drops whatever is thinner than
// a pixel there (trim, ribs, parapets, pipes). Lights and masts always stay.
export type BuildingDetail = -1 | 0 | 1;
const PIXEL = 1.3; // metres a pixel covers at 1.2 km (1080p)
const GLOWS = new Set<SurfaceRole>(['lamp', 'canopy', 'accent', 'furnace', 'channel', 'beacon', 'glass']);

function showsFarOff(s: Solid): boolean {
  if (GLOWS.has(s.role) || s.tag.includes('mast')) return true;
  const [, middle] = [s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0].sort((a, b) => a - b);
  return middle >= PIXEL;
}

// The landmark shells and exposed trusses extend beyond the occupied
// tiers. Reuse their triangles so the gaps between braces stay flyable.
export function appendLandmarkCollision(plan: BuildingPlan, positions: number[]): void {
  const b = new Builder([0, 0, 0]);
  for (const w of plan.wedges) b.wedge(w);
  for (const p of plan.prisms) b.prism(p);
  for (const s of plan.solids)
    if (s.tag === 'shell' || s.tag === 'neck' || s.tag === 'jamb' || s.tag === 'lintel') b.box(s);
  for (let i = 0; i < b.indices; i++) {
    const j = buffers.index[i] * 3;
    positions.push(buffers.positions[j], buffers.positions[j + 1], buffers.positions[j + 2]);
  }
}

export function buildBuildingGeometry(plan: BuildingPlan, detail: number = 1): BufferGeometry {
  const seed = typeof plan.seed === 'number' ? plan.seed : Number(plan.seed) || 0;
  const b = new Builder([plan.palette, plan.wear, (seed % 997) + plan.lot.x * 0.013 + plan.lot.z * 0.007]);
  for (const run of plan.runs) if (!plan.tiers[run.tier].radius) b.run(plan, run);
  for (const wall of plan.walls) {
    if (plan.tiers[wall.tier].radius) continue;
    const [ax, az] = wall.along;
    const x1 = wall.origin[0] + ax * wall.length;
    const z1 = wall.origin[2] + az * wall.length;
    b.wall(wall.origin[0], wall.origin[2], x1, z1, wall.y0, wall.y0 + wall.height, wall.normal, wall.role);
  }
  for (const tier of plan.tiers) {
    if (tier.radius) {
      b.curved(plan, tier, detail < 0 ? 5 : 1);
      continue;
    }
    b.flat(tier.rect, tier.y1, true, 'roof');
    if (tier.soffit) b.flat(tier.rect, tier.y0, false, 'soffit');
  }
  for (const wedge of plan.wedges) b.wedge(wedge);
  const level = Math.max(detail, 0);
  const part = (d: number | undefined, trim: boolean) => (d ? Part.prop : trim ? Part.trim : Part.always);
  for (const solid of plan.solids) {
    const trim = !showsFarOff(solid);
    if ((solid.detail ?? 0) > level || (detail < 0 && trim)) continue;
    b.part = part(solid.detail, trim);
    b.box(solid);
  }
  for (const prism of plan.prisms) {
    if ((prism.detail ?? 0) > level) continue;
    b.part = part(prism.detail, false);
    b.prism(prism);
  }
  for (const cyl of plan.cylinders) {
    if ((cyl.detail ?? 0) > level) continue;
    const trim = !GLOWS.has(cyl.role) && cyl.axis !== 'y' && 2 * Math.max(cyl.r0, cyl.r1) < PIXEL;
    if (detail < 0 && trim) continue;
    b.part = part(cyl.detail, trim);
    // distant pipes and tanks keep their outline with fewer sides
    const sides = Math.min(cyl.sides, detail < 0 ? 6 : detail < 1 ? 8 : cyl.sides);
    b.cylinder(sides < cyl.sides ? { ...cyl, sides } : cyl);
  }
  b.part = Part.always;
  for (const beacon of plan.beacons) {
    // An obstruction light: small up close, so bloom gives it its size. Its
    // vertices carry its centre and half-size (aGrid), so the shader can
    // keep it from shrinking under a pixel and vanishing far off.
    const s = 0.22;
    const first = b.vertices;
    b.box({
      role: 'beacon',
      tag: 'beacon',
      x0: beacon.x - s,
      x1: beacon.x + s,
      y0: beacon.y - s,
      y1: beacon.y + s,
      z0: beacon.z - s,
      z1: beacon.z + s,
      bottom: true,
    });
    for (let i = first; i < b.vertices; i++) buffers.grid.set([beacon.x, beacon.y, beacon.z, s], i * 4);
  }
  return b.geometry();
}
