// Builds geometry from a building plan (src/generation/buildingPlan.ts).
//
// One merged, indexed geometry per building and detail level, drawn with the
// shared facade material (src/rendering/facade.ts): one draw call per tower.
// Every vertex carries its surface role; glazed runs also carry their bay
// grid and occupancy zone, so the shader draws windows exactly where the plan
// put them. Opaque surfaces get world-scale panel coordinates.

import { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute } from 'three';
import { ROLES, WINDOW_KINDS, type SurfaceRole } from '../generation/buildingFamilies.ts';
import {
  faceNormal,
  zonesForRun,
  type BuildingPlan,
  type FacadeRun,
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
  metal: [1.5, 1.4],
  concrete: [3, 1.5],
  louver: [1.2, 0.3],
  roof: [6, 6],
  soffit: [1.2, 1.2],
  lamp: [1, 1],
  beacon: [1, 1],
  shutter: [4, 0.16],
  frame: [0.5, 4],
  accent: [1, 1],
};

class Builder {
  positions: number[] = [];
  normals: number[] = [];
  role: number[] = [];
  uv: number[] = [];
  grid: number[] = [];
  zone: number[] = [];
  win: number[] = [];
  style: number[] = [];
  index: number[] = [];

  constructor(private readonly styleBase: [number, number, number]) {}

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
    const base = this.positions.length / 3;
    const corners: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    for (const [s, t] of corners) {
      this.positions.push(p[0] + a[0] * s + b[0] * t, p[1] + a[1] * s + b[1] * t, p[2] + a[2] * s + b[2] * t);
      this.normals.push(...n);
      this.role.push(role);
      this.uv.push(uv0[0] + uvSize[0] * s, uv0[1] + uvSize[1] * t);
      this.grid.push(...grid);
      this.zone.push(...zone);
      this.win.push(...win);
      this.style.push(...this.styleBase, runId);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // A planar quad from four corners (counter-clockwise seen from outside),
  // with world-scale panel coordinates projected on its own plane.
  quad4(c: [number, number, number][], n: [number, number, number], role: SurfaceRole): void {
    const base = this.positions.length / 3;
    const level = Math.abs(n[1]) > 0.5;
    const len = Math.hypot(n[0], n[2]) || 1;
    const along: [number, number] = [n[2] / len, -n[0] / len];
    for (const p of c) {
      this.positions.push(...p);
      this.normals.push(...n);
      this.role.push(ROLES[role]);
      this.uv.push(level ? p[0] : p[0] * along[0] + p[2] * along[1], level ? -p[2] : p[1]);
      this.grid.push(...PANELS[role], 0, 0);
      this.zone.push(0, 0, 0, 0);
      this.win.push(0, 0, 0, 0);
      this.style.push(...this.styleBase, -1);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
    this.quad4(order, [(n[0] / l) * up, (n[1] / l) * up, (n[2] / l) * up], 'louver');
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
      [...PANELS[role], 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      -1,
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
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        -1,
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
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        -1,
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
    if (s.bottom) this.flat(s, s.y0, false, s.role === 'lamp' ? 'lamp' : 'soffit');
  }

  run(plan: BuildingPlan, run: FacadeRun): void {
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
        [0, v0],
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
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    g.setAttribute('aRole', new Float32BufferAttribute(this.role, 1));
    g.setAttribute('aUv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aGrid', new Float32BufferAttribute(this.grid, 4));
    g.setAttribute('aZone', new Float32BufferAttribute(this.zone, 4));
    g.setAttribute('aWin', new Float32BufferAttribute(this.win, 4));
    g.setAttribute('aStyle', new Float32BufferAttribute(this.style, 4));
    g.setIndex(new Uint32BufferAttribute(this.index, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// Detail levels: 0 silhouette (tiers, walls, roofs, piers, parapets),
// 1 adds fins and rooftop plant.
export function buildBuildingGeometry(plan: BuildingPlan, detail = 1): BufferGeometry {
  const seed = typeof plan.seed === 'number' ? plan.seed : Number(plan.seed) || 0;
  const b = new Builder([plan.palette, plan.wear, (seed % 997) + plan.lot.x * 0.013 + plan.lot.z * 0.007]);
  for (const run of plan.runs) b.run(plan, run);
  for (const wall of plan.walls) {
    const [ax, az] = wall.along;
    const x1 = wall.origin[0] + ax * wall.length;
    const z1 = wall.origin[2] + az * wall.length;
    b.wall(wall.origin[0], wall.origin[2], x1, z1, wall.y0, wall.y0 + wall.height, wall.normal, wall.role);
  }
  for (const tier of plan.tiers) {
    b.flat(tier.rect, tier.y1, true, 'roof');
    if (tier.soffit) b.flat(tier.rect, tier.y0, false, 'soffit');
  }
  for (const wedge of plan.wedges) b.wedge(wedge);
  for (const solid of plan.solids) if ((solid.detail ?? 0) <= detail) b.box(solid);
  for (const beacon of plan.beacons) {
    const s = 0.45;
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
  }
  return b.geometry();
}
