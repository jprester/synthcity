// Built vehicles of the flying traffic (docs/concepts/generated-01): a police
// interceptor, a cargo hauler and a lit bus. Each is one merged geometry in
// metres, nose toward +z, with its colours and lights in vertex attributes;
// a few variants per kind differ in paint and blink phase.

import { BufferGeometry, Float32BufferAttribute, type MeshPhongMaterial } from 'three';
import { SPECIAL_VARIANTS, type SpecialVehicle } from '../generation/traffic.ts';
import { BLINK, vehicleMaterial } from '../rendering/vehicles.ts';

type V3 = readonly [number, number, number];
interface Look {
  paint: V3;
  glow?: V3;
  blink?: number;
}

const BODY: Look = { paint: [0.12, 0.13, 0.15] };
const DARK: Look = { paint: [0.035, 0.038, 0.045] };
const FRAME: Look = { paint: [0.16, 0.16, 0.16] };
const GLASS: Look = { paint: [0.015, 0.02, 0.025] };
const HEAD: Look = { paint: [0.5, 0.5, 0.5], glow: [1.5, 1.6, 1.8] };
const TAIL: Look = { paint: [0.2, 0.01, 0.01], glow: [1.8, 0.05, 0.03] };

class Shape {
  positions: number[] = [];
  normals: number[] = [];
  paint: number[] = [];
  glow: number[] = [];
  blink: number[] = [];

  constructor(readonly phase: number) {}

  // a flat convex polygon, turned to face away from `inside`
  poly(points: V3[], inside: V3, look: Look): void {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    n = n.map((q) => q / l);
    const out = n[0] * (a[0] - inside[0]) + n[1] * (a[1] - inside[1]) + n[2] * (a[2] - inside[2]);
    if (out < 0) {
      points = [...points].reverse();
      n = n.map((q) => -q);
    }
    for (let i = 1; i < points.length - 1; i++)
      for (const p of [points[0], points[i], points[i + 1]]) {
        this.positions.push(...p);
        this.normals.push(...n);
        this.paint.push(...look.paint);
        this.glow.push(...(look.glow ?? [0, 0, 0]));
        this.blink.push(look.blink ?? BLINK.steady, this.phase);
      }
  }

  // a body lofted through rings of equal length; each face takes the look at
  // (segment, side), the two ends the last argument
  loft(rings: V3[][], look: (segment: number, side: number) => Look, ends: Look): void {
    const centre = (ps: V3[]): V3 =>
      [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length) as unknown as V3;
    for (let s = 0; s < rings.length - 1; s++) {
      const inside = centre([...rings[s], ...rings[s + 1]]);
      const n = rings[s].length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        // two triangles: the four corners need not lie in one plane
        const [a, b, c, d] = [rings[s][i], rings[s][j], rings[s + 1][j], rings[s + 1][i]];
        this.poly([a, b, c], inside, look(s, i));
        this.poly([a, c, d], inside, look(s, i));
      }
    }
    const middle = centre(rings.flat());
    this.poly(rings[0], middle, ends);
    this.poly(rings[rings.length - 1], middle, ends);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, look: Look): void {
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

  // a round thruster housing with a glowing ring and nozzle, on both sides
  thrusters(x: number, y: number, z: number, r: number, h: number, body: Look, light: V3): void {
    const glow: Look = { paint: [0.1, 0.1, 0.1], glow: light };
    for (const sx of [x, -x]) {
      const ring = (rr: number, yy: number): V3[] =>
        Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return [sx + Math.cos(a) * rr, yy, z + Math.sin(a) * rr] as const;
        });
      this.loft(
        [
          ring(r * 0.7, y + h * 0.5),
          ring(r, y + h * 0.25),
          ring(r, y - h * 0.15),
          ring(r * 1.01, y - h * 0.22),
          ring(r * 0.8, y - h * 0.5),
        ],
        (s) => (s === 2 ? glow : body),
        body,
      );
      this.poly(ring(r * 0.62, y - h * 0.52), [sx, y, z], {
        paint: glow.paint,
        glow: [light[0] * 1.3, light[1] * 1.3, light[2] * 1.3],
      });
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    g.setAttribute('paint', new Float32BufferAttribute(this.paint, 3));
    g.setAttribute('glow', new Float32BufferAttribute(this.glow, 3));
    g.setAttribute('blink', new Float32BufferAttribute(this.blink, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// a cross-section: straight sides, the top narrower than the belt line
const section = (z: number, half: number, top: number, y0: number, belt: number, y1: number): V3[] => [
  [-half * 0.82, y0, z],
  [half * 0.82, y0, z],
  [half, belt, z],
  [top, y1, z],
  [-top, y1, z],
  [-half, belt, z],
];

function police(phase: number): BufferGeometry {
  const s = new Shape(phase);
  // the wedge: a low nose rising to a high tail, about 7.6 m long
  s.loft(
    [
      section(3.8, 1.25, 1.1, 0.12, 0.3, 0.4),
      section(2.2, 1.65, 1.3, 0, 0.5, 0.72),
      section(-2.2, 1.75, 1.35, 0, 0.62, 0.98),
      section(-3.8, 1.5, 1.25, 0.2, 0.7, 0.95),
    ],
    () => BODY,
    DARK,
  );
  // the cabin: raked glass front and back, dark side glass
  s.loft(
    [
      section(1.9, 1.15, 1.05, 0.6, 0.68, 0.76),
      section(0.3, 1.2, 0.85, 0.7, 0.95, 1.5),
      section(-0.9, 1.2, 0.85, 0.75, 0.98, 1.52),
      section(-2.8, 1.1, 0.95, 0.85, 0.95, 1.02),
    ],
    (seg, side) => (side === 3 && seg === 1 ? BODY : GLASS),
    GLASS,
  );
  // white door panels, the mark of a patrol car
  s.pair(1.69, 0.42, -0.2, 0.06, 0.34, 1.9, { paint: [0.55, 0.57, 0.6] });
  s.pair(1.3, 0.62, -3, 0.5, 0.35, 1.5, DARK);
  s.thrusters(1.55, -0.05, 2.2, 0.55, 0.55, DARK, [0.06, 0.3, 1.2]);
  s.thrusters(1.6, -0.05, -2.4, 0.62, 0.6, DARK, [0.06, 0.3, 1.2]);
  s.pair(0.85, 0.34, 3.72, 0.7, 0.07, 0.2, HEAD);
  s.pair(0.9, 0.72, -3.8, 0.8, 0.08, 0.12, TAIL);
  // the light bar: red and blue halves take turns
  s.box(0, 1.56, -0.3, 1.9, 0.08, 0.34, DARK);
  s.box(-0.5, 1.67, -0.3, 0.86, 0.15, 0.3, {
    paint: [0.2, 0.02, 0.02],
    glow: [5, 0.12, 0.08],
    blink: BLINK.policeA,
  });
  s.box(0.5, 1.67, -0.3, 0.86, 0.15, 0.3, {
    paint: [0.02, 0.04, 0.2],
    glow: [0.12, 0.5, 6],
    blink: BLINK.policeB,
  });
  return s.geometry();
}

const CONTAINERS: V3[] = [
  [0.2, 0.05, 0.035],
  [0.045, 0.085, 0.14],
  [0.24, 0.15, 0.035],
  [0.05, 0.12, 0.09],
  [0.17, 0.17, 0.16],
  [0.2, 0.09, 0.03],
];

function hauler(variant: number, phase: number): BufferGeometry {
  const s = new Shape(phase);
  const amber: Look = { paint: [0.3, 0.12, 0.02], glow: [2, 0.75, 0.08] };
  // spine and frame, about 19 m long
  s.box(0, -0.1, -1.6, 1.9, 0.7, 15, DARK);
  s.pair(1.62, 0.2, -1.8, 0.16, 0.3, 14.6, FRAME);
  // three containers in their frames, with ribbed sides
  for (let i = 0; i < 3; i++) {
    const z = 3 - i * 4.75;
    const look: Look = { paint: CONTAINERS[(variant * 2 + i * (variant + 1)) % CONTAINERS.length] };
    s.box(0, 1.75, z, 3, 2.8, 4.45, look);
    const rib: Look = { paint: look.paint.map((c) => c * 0.6) as unknown as V3 };
    for (let r = 0; r < 7; r++) s.pair(1.53, 1.75, z - 1.8 + r * 0.6, 0.06, 2.5, 0.24, rib);
    for (const e of [-2.3, 2.3]) s.pair(1.55, 1.75, z + e, 0.16, 3, 0.16, FRAME);
    s.pair(1.6, 0.42, z, 0.06, 0.08, 1.1, amber);
  }
  // the blunt cab
  s.loft(
    [
      section(5.5, 1.6, 1.45, -0.3, 1.3, 2.9),
      section(7.6, 1.6, 1.35, -0.3, 1.25, 2.75),
      section(8.5, 1.5, 1.25, -0.1, 1.15, 1.35),
    ],
    (seg, side) => (seg === 1 && side === 3 ? GLASS : BODY),
    DARK,
  );
  s.pair(1.5, 1.9, 6.9, 0.12, 0.7, 1, GLASS);
  s.box(0, 0.1, 8.5, 2.8, 0.5, 0.35, FRAME);
  s.pair(1, 0.62, 8.5, 0.6, 0.16, 0.14, HEAD);
  s.pair(1.1, 3.02, 6.4, 0.3, 0.22, 0.3, { ...amber, glow: [4, 1.4, 0.1], blink: BLINK.hazard });
  s.pair(1.1, 0.5, -9.15, 0.5, 0.18, 0.12, TAIL);
  s.box(0, 0.5, -9.15, 0.9, 0.07, 0.1, amber);
  for (const z of [6.2, -1.6, -8]) s.thrusters(2.15, -0.15, z, 0.78, 1, FRAME, [0.9, 0.4, 0.12]);
  return s.geometry();
}

const BUS_LIGHTS: V3[] = [
  [0.03, 0.75, 0.85],
  [0.9, 0.06, 0.5],
  [0.06, 0.8, 0.25],
  [0.9, 0.38, 0.04],
];

function bus(variant: number, phase: number): BufferGeometry {
  const s = new Shape(phase);
  const trim: Look = { paint: [0.05, 0.05, 0.05], glow: BUS_LIGHTS[variant % BUS_LIGHTS.length] };
  const warm = (level: number): Look => ({
    paint: [0.1, 0.08, 0.05],
    glow: [0.15 * level, 0.08 * level, 0.028 * level],
  });
  // the long rounded body, about 15 m
  s.loft(
    [
      section(7.5, 1.35, 1.15, 0.1, 0.9, 2.5),
      section(6.9, 1.55, 1.35, -0.1, 1, 2.95),
      section(-6.9, 1.55, 1.35, -0.1, 1, 2.95),
      section(-7.5, 1.35, 1.15, 0.1, 0.9, 2.6),
    ],
    () => BODY,
    DARK,
  );
  // the window band: lit panes between dark posts, some rows dimmer
  for (let i = 0; i < 9; i++) {
    const z = 5.4 - i * 1.4;
    // uneven, as through scratched glass with people standing in the way
    const level = 0.35 + 0.65 * Math.abs(Math.sin(i * 2.3 + variant * 1.7));
    for (const x of [1, -1]) {
      // the wall leans in above the belt line; the panes follow it
      const at = (y: number) => x * (1.57 - ((y - 1) / 1.95) * 0.2);
      const pane = (y0: number, y1: number, look: Look) =>
        s.poly(
          [
            [at(y0), y0, z - 0.62],
            [at(y0), y0, z + 0.62],
            [at(y1), y1, z + 0.62],
            [at(y1), y1, z - 0.62],
          ],
          [0, 1.5, z],
          look,
        );
      pane(1.15, 1.5, warm(level * 0.3)); // seats and passengers shade the lower part
      pane(1.5, 2.45, warm(level));
    }
  }
  s.box(0, 1.55, 7.42, 2.2, 1.1, 0.22, warm(0.4)); // the windscreen, lit from the cabin
  s.box(0, 2.35, 7.4, 1.7, 0.3, 0.24, { paint: [0.2, 0.15, 0.05], glow: [0.4, 0.2, 0.04] }); // destination panel
  s.pair(1.6, 0.35, 0, 0.06, 0.09, 12.4, trim);
  s.box(0, 3.05, -1, 1.7, 0.22, 8, DARK);
  s.pair(0.95, 0.5, 7.5, 0.45, 0.14, 0.12, HEAD);
  s.pair(0.95, 0.6, -7.5, 0.5, 0.14, 0.12, TAIL);
  for (const z of [5.6, -5.6]) s.thrusters(1.95, 0, z, 0.66, 0.95, DARK, trim.glow!);
  return s.geometry();
}

export class VehicleKit {
  readonly material: MeshPhongMaterial;
  private geometries = new Map<string, BufferGeometry>();

  constructor(time: { readonly value: number }) {
    this.material = vehicleMaterial(time);
  }

  geometry({ kind, variant }: SpecialVehicle): BufferGeometry {
    const key = `${kind}:${variant}`;
    let g = this.geometries.get(key);
    if (!g) {
      const phase = variant * (1.37 + SPECIAL_VARIANTS * 0.01);
      g =
        kind === 'police' ? police(phase) : kind === 'hauler' ? hauler(variant, phase) : bus(variant, phase);
      this.geometries.set(key, g);
    }
    return g;
  }

  dispose(): void {
    for (const g of this.geometries.values()) g.dispose();
    this.material.dispose();
  }
}
