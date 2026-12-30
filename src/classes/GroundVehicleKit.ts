// The models of the vehicles on the roads (generation/groundTraffic.ts), in
// metres, nose toward +z, standing on y = 0. All of them are packed into one
// texture, a row of texels per kind and attribute, from which the vertex shader
// (rendering/groundVehicles.ts) takes the model of the kind each car is: one
// mesh of blank vertices per road segment draws any mix of them.
//
// A paint of [BODY, k, 0] or [SECOND, k, 0] is the car's own colour times k; a
// glow of [HEAD, k, 0] or [TAIL, k, 0] its head or tail lamps.

import { DataTexture, FloatType, NearestFilter, RGBAFormat, type BufferGeometry } from 'three';
import { GROUND_KINDS } from '../generation/groundTraffic.ts';
import { BLINK } from '../rendering/vehicles.ts';
import { VehicleShape, type Look, type V3 } from './VehicleShape.ts';

const [BODY, SECOND] = [-1, -2];
const [HEAD, TAIL] = [-1, -2];
export const TEXELS = 6; // rows per kind

const SEAM = { paint: [0.004, 0.004, 0.005] as V3, width: 0.014 };
const flat = (paint: V3, rough = 0.6, metal = 0.1): Look => ({ paint, rough, metal, edge: SEAM });
const own = (which: number, k = 1): Look => ({ paint: [which, k, 0], rough: 0.3, metal: 0.4, edge: SEAM });
const BLACK = flat([0.014, 0.015, 0.018]);
const TRIM = flat([0.035, 0.037, 0.043], 0.5, 0.4);
const STEEL = flat([0.2, 0.205, 0.215], 0.35, 0.85);
const SPOKE: Look = { paint: [0.11, 0.113, 0.12], rough: 0.4, metal: 0.8 };
const RUBBER: Look = { paint: [0.012, 0.012, 0.013], rough: 0.9 };
const GLASS: Look = {
  paint: [0.008, 0.011, 0.014],
  rough: 0.08,
  edge: { paint: [0.012, 0.012, 0.014], width: 0.045 },
};
const headlamp = (k = 1): Look => ({ paint: [0.3, 0.3, 0.3], glow: [HEAD, k, 0] });
const taillamp = (k = 1): Look => ({ paint: [0.12, 0.01, 0.01], glow: [TAIL, k, 0] });
const light = (r: number, g: number, b: number): Look => ({ paint: [0.05, 0.05, 0.05], glow: [r, g, b] });
const CYAN = light(0.05, 0.62, 0.8);
const AMBER = light(1.1, 0.42, 0.04);

// One cross-section of a body: how far along, the heights of its underside,
// belt (the widest line), shoulder (under the windows) and roof, and the half
// widths at the underside, belt, shoulder and roof edge.
type Section = [
  z: number,
  heights: [under: number, belt: number, shoulder: number, roof: number],
  widths: [under: number, belt: number, shoulder: number, roof: number],
];
interface Body {
  sections: Section[];
  crown?: number; // how much the roof bulges
  // looks per span between sections, from the nose
  side: (span: number) => Look; // above the shoulder: windows or panel
  top: (span: number) => Look; // the roof, windscreen, bonnet
  flank?: Look;
  sill?: Look; // below the belt
  smooth?: [number, number];
}

function body(s: VehicleShape, b: Body): void {
  const crown = b.crown ?? 0.05;
  const last = b.sections.length - 1;
  // between the ends the sills stand straight, so the wheels sit flush in them
  const half = (ws: Section[2], w: number, i: number) =>
    w === 0 && i > 0 && i < last ? ws[1] - 0.025 : ws[w];
  const pick = (h: number, w: number) => b.sections.map(([z, hs, ws], i): V3 => [half(ws, w, i), hs[h], z]);
  const middle = (h: number, up: number) => b.sections.map(([z, hs]): V3 => [0, hs[h] + up, z]);
  const flank = b.flank ?? own(BODY);
  const sill = b.sill ?? own(BODY, 0.55);
  s.hull(
    [middle(0, 0), pick(0, 0), pick(1, 1), pick(2, 2), pick(3, 3), middle(3, crown)],
    (span, line) =>
      line === 0 ? BLACK : line === 1 ? sill : line === 2 ? flank : line === 3 ? b.side(span) : b.top(span),
    {
      smooth: s.simple ? [1, 1] : (b.smooth ?? [2, 2]),
      creases: [1, 2, 3],
      nose: own(BODY, 0.9),
      tail: own(BODY, 0.9),
    },
  );
}

// A wheel in its dark arch on both sides; x: the outer face.
function wheels(s: VehicleShape, x: number, radius: number, ...axles: number[]): void {
  const N = s.simple ? 8 : 12;
  for (const z of axles)
    for (const side of [1, -1]) {
      const disc = (r: number, at: number, n: number, turn = 0): V3[] =>
        Array.from({ length: n }, (_, i) => {
          const a = ((i + turn) / n) * Math.PI * 2;
          return [side * at, radius + r * Math.sin(a), z + r * Math.cos(a)];
        });
      // the arch: a dark patch just off the flank
      const arch = disc(radius * 1.2, x + 0.004, N).map((p): V3 => [p[0], Math.max(p[1], 0.17), p[2]]);
      const inside: V3 = [0, radius, z];
      if (s.simple) {
        s.poly(disc(radius * 1.12, x + 0.01, N), inside, RUBBER);
        s.poly(disc(radius * 0.6, x + 0.03, 6), inside, { ...TRIM, edge: undefined });
        continue;
      }
      s.poly(arch, inside, RUBBER);
      s.loft([disc(radius, x - 0.2, N), disc(radius, x + 0.012, N)], () => RUBBER, RUBBER);
      s.poly(disc(radius * 0.7, x + 0.018, 10), inside, { ...TRIM, edge: undefined });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.3;
        const at = (r: number, turn: number): V3 => [
          side * (x + 0.024),
          radius + r * radius * Math.sin(a + turn),
          z + r * radius * Math.cos(a + turn),
        ];
        s.poly([at(0.06, -1.6), at(0.66, -0.17), at(0.66, 0.17), at(0.06, 1.6)], inside, SPOKE);
      }
    }
}

// The rear: a black bumper, the number plate and, on tall bodies, a window.
function rear(s: VehicleShape, z: number, width: number, bumper: number, plate: number): void {
  s.box(0, bumper, -z, width, 0.17, 0.08, BLACK);
  s.box(0, plate, -z - 0.01, 0.46, 0.12, 0.04, flat([0.3, 0.3, 0.27]));
}

const mirrors = (s: VehicleShape, x: number, y: number, z: number) => s.pair(x, y, z, 0.2, 0.1, 0.09, BLACK);

// A saloon with a long glasshouse and a light bar at each end.
function sedan(s: VehicleShape): void {
  saloon(s, own(BODY), GLASS);
  s.box(0, 0.66, 2.33, 1.3, 0.035, 0.05, headlamp(0.45));
  s.pair(0.62, 0.62, 2.32, 0.36, 0.09, 0.1, headlamp());
  s.box(0, 0.8, -2.33, 1.5, 0.06, 0.06, taillamp());
  s.box(0, 0.45, 2.34, 1.05, 0.16, 0.05, BLACK);
}
function saloon(s: VehicleShape, doors: Look, glass: Look): void {
  const roof = own(BODY, 0.92);
  body(s, {
    sections: [
      [2.34, [0.3, 0.52, 0.64, 0.69], [0.68, 0.82, 0.74, 0.5]],
      [1.95, [0.2, 0.56, 0.75, 0.81], [0.84, 0.93, 0.84, 0.6]],
      [0.95, [0.17, 0.6, 0.87, 0.94], [0.88, 0.95, 0.88, 0.68]],
      [0.12, [0.17, 0.62, 0.91, 1.33], [0.88, 0.95, 0.88, 0.6]],
      [-0.95, [0.17, 0.64, 0.94, 1.34], [0.88, 0.95, 0.88, 0.6]],
      [-1.72, [0.2, 0.66, 0.96, 1.02], [0.86, 0.94, 0.86, 0.64]],
      [-2.34, [0.38, 0.66, 0.9, 0.95], [0.72, 0.87, 0.8, 0.58]],
    ],
    side: (i) => (i > 1 && i < 5 ? glass : own(BODY)),
    top: (i) => (i === 2 || i === 4 ? glass : i === 3 ? roof : own(BODY)),
    flank: doors,
  });
  wheels(s, 0.955, 0.33, 1.42, -1.4);
  mirrors(s, 0.99, 0.98, 0.62);
  rear(s, 2.35, 1.4, 0.44, 0.62);
}

// The upright city cab: tall glass, a lit sign on the roof, a band of a second
// colour along the doors.
function cab(s: VehicleShape): void {
  body(s, {
    sections: [
      [2.24, [0.32, 0.54, 0.76, 0.82], [0.72, 0.82, 0.76, 0.56]],
      [1.95, [0.22, 0.58, 0.84, 0.9], [0.8, 0.87, 0.81, 0.62]],
      [0.95, [0.19, 0.62, 0.93, 0.99], [0.83, 0.88, 0.83, 0.68]],
      [0.42, [0.19, 0.62, 0.95, 1.5], [0.83, 0.88, 0.83, 0.64]],
      [-1.25, [0.19, 0.62, 0.96, 1.51], [0.83, 0.88, 0.83, 0.64]],
      [-1.75, [0.22, 0.64, 0.97, 1.03], [0.82, 0.88, 0.82, 0.66]],
      [-2.24, [0.36, 0.64, 0.92, 0.97], [0.72, 0.82, 0.77, 0.6]],
    ],
    side: (i) => (i > 1 && i < 5 ? GLASS : own(BODY)),
    top: (i) => (i === 2 || i === 4 ? GLASS : own(BODY)),
    sill: own(SECOND),
    smooth: [2, 1],
  });
  wheels(s, 0.885, 0.32, 1.4, -1.35);
  mirrors(s, 0.92, 1.04, 0.72);
  rear(s, 2.25, 1.4, 0.42, 0.66);
  s.box(0, 1.62, -0.2, 0.62, 0.04, 0.24, BLACK);
  s.box(0, 1.71, -0.2, 0.56, 0.15, 0.17, light(1.15, 0.86, 0.36));
  s.pair(0.58, 0.68, 2.25, 0.3, 0.16, 0.08, headlamp());
  s.box(0, 0.68, 2.25, 0.72, 0.13, 0.05, BLACK);
  s.pair(0.66, 0.8, -2.23, 0.2, 0.22, 0.07, taillamp());
  s.box(0, 1.4, 0.55, 0.34, 0.08, 0.04, light(0.9, 0.05, 0.03)); // vacant: the lamp behind the screen
}

// A tall little city car, nearly a bubble.
function compact(s: VehicleShape): void {
  body(s, {
    sections: [
      [1.74, [0.34, 0.58, 0.76, 0.82], [0.56, 0.7, 0.62, 0.42]],
      [1.36, [0.22, 0.6, 0.88, 0.98], [0.74, 0.82, 0.74, 0.54]],
      [0.52, [0.18, 0.62, 0.95, 1.55], [0.78, 0.83, 0.77, 0.56]],
      [-0.6, [0.18, 0.62, 0.96, 1.6], [0.78, 0.83, 0.77, 0.58]],
      [-1.45, [0.24, 0.62, 0.98, 1.5], [0.74, 0.81, 0.74, 0.55]],
      [-1.74, [0.36, 0.62, 0.96, 1.06], [0.62, 0.74, 0.69, 0.52]],
    ],
    crown: 0.07,
    side: (i) => (i > 0 && i < 4 ? GLASS : own(BODY)),
    top: (i) => (i === 1 || i === 4 ? GLASS : i > 1 ? own(SECOND) : own(BODY)),
    smooth: [3, 2],
  });
  wheels(s, 0.835, 0.3, 1.14, -1.14);
  mirrors(s, 0.86, 1.02, 0.86);
  rear(s, 1.75, 1.2, 0.42, 0.68);
  // round eyes in a dark face
  s.box(0, 0.72, 1.71, 0.96, 0.17, 0.1, BLACK);
  s.pair(0.42, 0.72, 1.74, 0.17, 0.13, 0.07, headlamp());
  s.pair(0.57, 0.86, -1.74, 0.12, 0.26, 0.07, taillamp());
}

// A low wedge with a blade of light across the nose and an open tail.
function coupe(s: VehicleShape): void {
  body(s, {
    sections: [
      [2.24, [0.18, 0.36, 0.46, 0.49], [0.8, 0.9, 0.76, 0.5]],
      [1.75, [0.14, 0.46, 0.62, 0.66], [0.9, 0.98, 0.82, 0.56]],
      [0.8, [0.13, 0.52, 0.76, 0.8], [0.92, 0.95, 0.84, 0.62]],
      [-0.14, [0.13, 0.54, 0.8, 1.08], [0.92, 0.95, 0.84, 0.52]],
      [-0.9, [0.13, 0.58, 0.85, 1.09], [0.92, 0.98, 0.88, 0.52]],
      [-1.9, [0.18, 0.64, 0.9, 0.95], [0.9, 0.99, 0.9, 0.6]],
      [-2.24, [0.36, 0.64, 0.88, 0.92], [0.82, 0.92, 0.86, 0.62]],
    ],
    crown: 0.03,
    side: (i) => (i === 2 || i === 3 ? GLASS : own(BODY)),
    top: (i) => (i === 2 ? GLASS : i === 3 ? BLACK : i === 4 ? { ...GLASS } : own(BODY)),
    sill: BLACK,
    smooth: [2, 1],
  });
  wheels(s, 0.99, 0.34, 1.38, -1.38);
  s.box(0, 0.46, 2.24, 1.62, 0.035, 0.07, headlamp(1.15));
  s.box(0, 0.79, -2.24, 1.72, 0.045, 0.06, taillamp(1.2));
  s.box(0, 0.34, -2.22, 1.3, 0.2, 0.1, BLACK);
  s.fins([[0.9, 0.93, -1.7], [0.9, 0.92, -2.24], [0.86, 1.1, -2.34], [0.86, 1.1, -2.05]], 0.04, BLACK); // prettier-ignore
  s.box(0, 1.12, -2.2, 1.74, 0.035, 0.26, own(BODY));
  s.pair(1, 0.2, 0, 0.035, 0.03, 1.8, light(0.03, 0.34, 0.5)); // light under the doors
}

// A tall family car with clad wheel arches and roof rails.
function crossover(s: VehicleShape): void {
  body(s, {
    sections: [
      [2.38, [0.38, 0.68, 0.84, 0.9], [0.74, 0.88, 0.8, 0.56]],
      [2, [0.28, 0.7, 0.95, 1.02], [0.88, 0.97, 0.88, 0.66]],
      [1.05, [0.25, 0.74, 1.04, 1.11], [0.92, 0.98, 0.91, 0.7]],
      [0.3, [0.25, 0.74, 1.07, 1.62], [0.92, 0.98, 0.91, 0.66]],
      [-1.5, [0.25, 0.76, 1.12, 1.62], [0.92, 0.98, 0.9, 0.66]],
      [-2.2, [0.3, 0.76, 1.12, 1.3], [0.9, 0.96, 0.88, 0.66]],
      [-2.38, [0.46, 0.74, 1.02, 1.08], [0.78, 0.9, 0.84, 0.64]],
    ],
    side: (i) => (i > 1 && i < 5 ? GLASS : own(BODY)),
    top: (i) => (i === 2 || i === 4 ? GLASS : i === 3 ? TRIM : own(BODY)),
    sill: BLACK,
  });
  wheels(s, 0.99, 0.38, 1.46, -1.42);
  mirrors(s, 1.02, 1.16, 0.74);
  rear(s, 2.38, 1.5, 0.52, 0.8);
  s.pair(0.64, 1.68, -0.6, 0.05, 0.05, 1.9, STEEL);
  s.pair(0.66, 0.9, 2.37, 0.34, 0.05, 0.08, headlamp());
  s.pair(0.72, 0.68, 2.36, 0.12, 0.16, 0.08, headlamp(0.7));
  s.box(0, 0.74, 2.38, 0.96, 0.24, 0.05, BLACK);
  s.box(0, 1.03, -2.37, 1.56, 0.05, 0.06, taillamp());
  s.pair(0.78, 0.92, -2.37, 0.1, 0.24, 0.08, taillamp());
}

// A one-box van: windows in front, panels behind, a sliding door.
function van(s: VehicleShape): void {
  body(s, {
    sections: [
      [2.48, [0.34, 0.66, 0.96, 1.02], [0.76, 0.86, 0.82, 0.68]],
      [2.2, [0.24, 0.7, 1.08, 1.2], [0.86, 0.94, 0.9, 0.74]],
      [1.55, [0.22, 0.74, 1.12, 1.92], [0.9, 0.96, 0.93, 0.76]],
      [0.6, [0.22, 0.74, 1.12, 1.98], [0.9, 0.96, 0.93, 0.78]],
      [-1.1, [0.22, 0.74, 1.12, 1.98], [0.9, 0.96, 0.93, 0.78]],
      [-2.36, [0.26, 0.74, 1.12, 1.94], [0.88, 0.95, 0.92, 0.77]],
      [-2.48, [0.38, 0.74, 1.12, 1.84], [0.82, 0.9, 0.87, 0.72]],
    ],
    side: (i) => (i === 1 || i === 2 ? GLASS : i === 0 ? own(BODY) : own(BODY, i === 3 ? 1 : 0.98)),
    top: (i) => (i === 1 ? GLASS : own(BODY)),
    smooth: [1, 2],
  });
  wheels(s, 0.965, 0.33, 1.62, -1.55);
  mirrors(s, 1.02, 1.3, 1.75);
  rear(s, 2.49, 1.66, 0.46, 0.8);
  s.box(0, 1.1, -2.49, 0.02, 1.3, 0.03, BLACK); // between its doors
  s.pair(0.66, 0.84, 2.46, 0.26, 0.18, 0.1, headlamp());
  s.box(0, 0.78, 2.47, 0.86, 0.2, 0.05, BLACK);
  s.pair(0.81, 1.12, -2.47, 0.1, 0.46, 0.09, taillamp());
  s.pair(0.36, 1.44, -2.49, 0.6, 0.44, 0.04, GLASS);
  s.pair(0.955, 1.13, -0.4, 0.03, 0.04, 2.5, STEEL); // the door's rail
  s.box(0, 2.1, -0.8, 1.1, 0.16, 1, TRIM); // cooler on the roof
}

// A work truck with an open bed: tools under a net, beacons over the cab.
function pickup(s: VehicleShape): void {
  body(s, {
    sections: [
      [2.68, [0.42, 0.72, 0.92, 0.97], [0.8, 0.92, 0.86, 0.66]],
      [2.3, [0.32, 0.74, 1.02, 1.07], [0.9, 0.99, 0.93, 0.74]],
      [1.2, [0.3, 0.76, 1.06, 1.12], [0.94, 1, 0.94, 0.76]],
      [0.56, [0.3, 0.76, 1.08, 1.68], [0.94, 1, 0.94, 0.7]],
      [-0.4, [0.3, 0.76, 1.08, 1.68], [0.94, 1, 0.94, 0.7]],
      [-0.58, [0.3, 0.76, 1.04, 1.08], [0.94, 1, 0.94, 0.8]],
    ],
    side: (i) => (i === 2 || i === 3 ? GLASS : own(BODY)),
    top: (i) => (i === 2 || i === 4 ? GLASS : own(BODY)),
    smooth: [1, 1],
    sill: BLACK,
  });
  // the bed
  s.box(0, 0.62, -1.64, 1.9, 0.24, 2.1, BLACK);
  s.pair(0.96, 0.87, -1.64, 0.08, 0.5, 2.1, own(BODY));
  s.box(0, 0.87, -2.66, 1.92, 0.5, 0.08, own(BODY));
  s.box(-0.3, 0.98, -1.2, 0.9, 0.5, 0.8, flat([0.13, 0.1, 0.05]));
  s.box(0.45, 0.92, -1.9, 0.6, 0.4, 0.9, STEEL);
  s.box(-0.36, 0.9, -2.1, 0.7, 0.34, 0.6, flat([0.05, 0.09, 0.08]));
  wheels(s, 1.005, 0.4, 1.72, -1.62);
  mirrors(s, 1.06, 1.16, 0.92);
  s.box(0, 1.8, 0.3, 1.1, 0.06, 0.12, headlamp(0.5));
  s.pair(0.72, 0.86, 2.66, 0.28, 0.14, 0.1, headlamp());
  s.box(0, 0.8, 2.68, 1, 0.2, 0.06, BLACK);
  s.pair(0.9, 0.9, -2.71, 0.12, 0.34, 0.04, taillamp());
}

// A driverless courier: a box on small wheels with a face of light.
function courier(s: VehicleShape): void {
  const w = [0.55, 0.66, 0.68, 0.6] as const;
  body(s, {
    sections: [
      [1.42, [0.36, 0.62, 1.3, 1.5], [0.48, 0.58, 0.56, 0.44]],
      [1.2, [0.24, 0.62, 1.42, 1.66], [...w]],
      [0, [0.22, 0.62, 1.44, 1.7], [...w]],
      [-1.24, [0.24, 0.62, 1.42, 1.66], [...w]],
      [-1.42, [0.36, 0.62, 1.32, 1.54], [0.5, 0.6, 0.6, 0.5]],
    ],
    side: () => own(BODY),
    top: () => own(BODY),
    sill: TRIM,
    smooth: [2, 2],
  });
  wheels(s, 0.67, 0.25, 0.92, -0.92);
  s.box(0, 1, 1.4, 0.84, 0.42, 0.06, GLASS);
  s.box(0, 0.98, 1.43, 0.66, 0.05, 0.03, CYAN);
  s.pair(0.36, 0.66, 1.4, 0.16, 0.07, 0.07, headlamp(0.8));
  s.pair(0.69, 1.3, 0, 0.03, 0.04, 2.1, CYAN);
  // the lockers
  for (const z of [-0.62, 0, 0.62]) s.pair(0.675, 0.94, z, 0.035, 0.56, 0.56, own(SECOND));
  s.pair(0.46, 0.76, -1.42, 0.14, 0.08, 0.06, taillamp());
  s.box(0, 1.84, 0.7, 0.22, 0.16, 0.22, BLACK); // its eyes
  s.box(0, 1.94, 0.7, 0.05, 0.05, 0.05, AMBER);
}

// The cab over the wheels of the trucks: from z up to its nose at front.
function cabOver(s: VehicleShape, front: number, back: number, top: number, w: number): void {
  body(s, {
    sections: [
      [front, [0.42, 0.8, 1.2, 1.26], [w - 0.2, w - 0.1, w - 0.12, w - 0.26]],
      [front - 0.18, [0.34, 0.8, 1.26, 1.4], [w - 0.08, w, w - 0.02, w - 0.18]],
      [front - 0.5, [0.34, 0.8, 1.28, top], [w - 0.06, w, w - 0.02, w - 0.16]],
      [front - 1.15, [0.34, 0.8, 1.28, top + 0.05], [w - 0.06, w, w - 0.02, w - 0.16]],
      [back, [0.34, 0.8, 1.28, top], [w - 0.06, w, w - 0.02, w - 0.14]],
    ],
    side: (i) => (i === 1 || i === 2 ? GLASS : own(BODY)),
    top: (i) => (i < 2 ? GLASS : own(BODY)),
    sill: BLACK,
    smooth: [1, 1],
  });
  s.pair(w - 0.28, 0.76, front, 0.32, 0.14, 0.1, headlamp());
  s.box(0, 0.98, front - 0.02, (w - 0.3) * 1.5, 0.2, 0.06, BLACK);
  s.pair(w + 0.1, 1.5, front - 0.3, 0.1, 0.42, 0.14, BLACK);
  for (const x of [0, 0.5]) s.pair(x + 0.12, top + 0.08, front - 0.62, 0.12, 0.05, 0.06, AMBER);
}

// A delivery truck: a box behind the cab, with a lit panel on its side.
function truck(s: VehicleShape): void {
  cabOver(s, 3.38, 1.72, 2.1, 1.02);
  s.box(0, 0.62, -0.9, 1.5, 0.3, 5, BLACK);
  s.box(0, 1.86, -0.9, 2.18, 2.16, 4.94, own(SECOND));
  s.pair(1.1, 2.86, -0.9, 0.05, 0.08, 4.98, STEEL);
  s.pair(1.1, 0.82, -0.9, 0.05, 0.08, 4.98, STEEL);
  s.pair(1.1, 1.95, -0.7, 0.03, 0.8, 2.6, own(BODY));
  s.pair(1.115, 1.42, -0.7, 0.02, 0.05, 2.6, CYAN);
  s.box(0, 2.62, 1.68, 1.5, 0.5, 0.5, TRIM); // chiller
  for (let i = -1; i < 2; i++) s.box(i * 0.68, 1.86, -3.39, 0.64, 1.9, 0.04, STEEL); // the shutter
  wheels(s, 1.03, 0.42, 2.42, -2.2);
  s.pair(0.86, 0.72, -3.38, 0.26, 0.12, 0.08, taillamp());
  s.pair(0.98, 2.84, -3.4, 0.12, 0.05, 0.05, taillamp(0.7));
}

// A city bus: rows of lit windows, doors, its line in lights over the screen.
function bus(s: VehicleShape): void {
  const L = 4.03;
  const pane = (k: number): Look => ({ ...GLASS, glow: [0.075 * k * k, 0.05 * k * k, 0.026 * k * k] });
  const zs = [L, L - 0.24, 2.9, 1.9, 0.9, -0.1, -1.1, -2.1, -3.1, -L + 0.14, -L];
  const lit = [0, 0.7, 1, 0.8, 1.05, 0.7, 0.95, 0.75, 0.9];
  body(s, {
    sections: zs.map((z, i): Section => {
      const end = i === 0 || i === zs.length - 1;
      return end
        ? [z, [0.42, 0.95, 1.32, 2.72], [1.05, 1.12, 1.12, 0.98]]
        : [z, [0.32, 0.95, 1.22, 2.62], [1.14, 1.21, 1.21, 1.13]];
    }),
    crown: 0.14,
    side: (i) => (i === 0 ? GLASS : i < 9 ? pane(lit[i]) : own(BODY)),
    top: (i) => (i > 2 && i < 7 ? TRIM : own(BODY)),
    sill: own(SECOND),
    smooth: [1, 1],
  });
  s.box(0, 1.86, L + 0.01, 2.02, 1.3, 0.05, { ...GLASS, glow: [0.012, 0.009, 0.006] });
  s.box(0, 2.66, L - 0.02, 1.7, 0.24, 0.1, BLACK);
  s.box(-0.1, 2.66, L + 0.045, 1.1, 0.12, 0.02, AMBER);
  s.box(0.68, 2.66, L + 0.045, 0.2, 0.14, 0.02, AMBER);
  s.pair(0.88, 0.8, L, 0.3, 0.16, 0.08, headlamp());
  s.pair(1.0, 1.3, -L - 0.01, 0.12, 0.6, 0.05, taillamp());
  s.box(0, 1.98, -L - 0.01, 1.7, 0.8, 0.05, pane(0.6));
  rear(s, L + 0.01, 2.1, 0.55, 0.78);
  s.box(0, 1.2, -L - 0.01, 1.4, 0.36, 0.05, BLACK);
  s.pair(1.225, 0.62, 0, 0.02, 0.05, 7.4, CYAN);
  s.box(0, 2.92, -1.6, 1.5, 0.24, 2.6, TRIM);
  s.box(0, 2.9, 2.4, 1.2, 0.18, 1.2, TRIM);
  wheels(s, 1.22, 0.46, 2.5, -2.3);
}

// The expressway's hauler: a tall cab and a row of sealed containers.
function hauler(s: VehicleShape): void {
  cabOver(s, 4.7, 2.75, 2.75, 1.16);
  s.box(0, 0.72, -1, 1.3, 0.34, 7.3, BLACK);
  for (const [z, look] of [
    [0.9, own(SECOND)],
    [-2.95, own(SECOND, 0.7)],
  ] as const) {
    const ring = (zz: number, k: number): V3[] => [
      [-0.95 * k, 0.95, zz],
      [0.95 * k, 0.95, zz],
      [1.2 * k, 1.25, zz],
      [1.2 * k, 2.85, zz],
      [0.95 * k, 3.15, zz],
      [-0.95 * k, 3.15, zz],
      [-1.2 * k, 2.85, zz],
      [-1.2 * k, 1.25, zz],
    ];
    s.loft(
      [ring(z + 1.78, 0.94), ring(z + 1.6, 1), ring(z - 1.6, 1), ring(z - 1.78, 0.94)],
      () => look,
      TRIM,
    );
    for (const d of [-1.05, 0, 1.05]) s.pair(1.205, 2.05, z + d, 0.05, 1.7, 0.1, STEEL);
    s.pair(1.215, 1.32, z, 0.03, 0.06, 2.8, AMBER);
  }
  wheels(s, 1.17, 0.48, 3.7, -1.5, -2.65, -3.8);
  s.pair(0.9, 0.78, -4.68, 0.34, 0.14, 0.08, taillamp());
  s.pair(1, 3.05, -4.72, 0.16, 0.06, 0.05, taillamp(0.7));
}

// Police: the saloon in two tones, with a push bar and blue and red light.
function patrol(s: VehicleShape): void {
  saloon(s, flat([0.5, 0.51, 0.53], 0.35, 0.15), GLASS);
  s.box(0, 1.45, -0.35, 1.2, 0.05, 0.3, BLACK);
  s.box(-0.32, 1.53, -0.35, 0.54, 0.11, 0.24, {
    paint: [0.2, 0.02, 0.02],
    glow: [3.4, 0.09, 0.06],
    blink: BLINK.policeA,
  });
  s.box(0.32, 1.53, -0.35, 0.54, 0.11, 0.24, {
    paint: [0.02, 0.04, 0.2],
    glow: [0.09, 0.36, 4.2],
    blink: BLINK.policeB,
  });
  s.pair(0.62, 0.62, 2.32, 0.36, 0.1, 0.1, headlamp());
  s.pair(0.34, 0.6, 2.42, 0.06, 0.5, 0.06, STEEL);
  s.box(0, 0.72, 2.42, 1.2, 0.06, 0.06, STEEL);
  s.box(0, 0.5, 2.42, 1.2, 0.06, 0.06, STEEL);
  s.box(0, 0.8, -2.33, 1.5, 0.07, 0.06, taillamp());
  s.pair(0.965, 0.75, -0.3, 0.02, 0.07, 1.9, light(0.05, 0.25, 0.9));
}

const BUILDS: Record<string, (s: VehicleShape) => void> = {
  ...{ sedan, cab, compact, coupe, crossover, van, pickup, courier, truck, bus, hauler, patrol },
};

export function groundVehicle(name: string, simple = false): BufferGeometry {
  const s = new VehicleShape(0, simple);
  BUILDS[name](s);
  return s.geometry();
}

export interface GroundModels {
  texture: DataTexture; // the full models by kind, then the simple ones
  // of the largest full and the largest simple model; the others are padded
  // with nothing
  vertices: number;
  simple: number;
}

let packed: GroundModels | null = null;
export function groundModels(): GroundModels {
  if (packed) return packed;
  const models = [false, true].flatMap((far) => GROUND_KINDS.map((k) => groundVehicle(k.name, far)));
  const size = (from: number) =>
    Math.max(...models.slice(from, from + GROUND_KINDS.length).map((g) => g.getAttribute('position').count));
  const [vertices, simple] = [size(0), size(GROUND_KINDS.length)];
  const data = new Float32Array(vertices * TEXELS * models.length * 4);
  models.forEach((g, m) => {
    const read = (name: string, i: number, k: number) =>
      g.getAttribute(name).array[i * g.getAttribute(name).itemSize + k];
    const row = (r: number, i: number, values: number[]) =>
      data.set(values, ((m * TEXELS + r) * vertices + i) * 4);
    for (let i = 0; i < g.getAttribute('position').count; i++) {
      const v = (name: string, n: number) => Array.from({ length: n }, (_, k) => read(name, i, k));
      const [rough, metal] = v('surface', 2);
      row(0, i, [...v('position', 3), rough]);
      row(1, i, [...v('normal', 3), metal]);
      row(2, i, [...v('paint', 3), read('blink', i, 0)]);
      row(3, i, [...v('glow', 3), 0]);
      row(4, i, v('panel', 4));
      row(5, i, v('edge', 4));
    }
    g.dispose();
  });
  const texture = new DataTexture(data, vertices, TEXELS * models.length, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return (packed = { texture, vertices, simple });
}
