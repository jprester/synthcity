// The vehicles of the flying traffic: aircraft for the streets, not flying
// road cars. Private craft are wedges, gliders and streamliners with big
// framed canopies and lit engines; police spinners, passenger shuttles and
// cargo lifters fly among them. Each is one merged geometry in metres, nose
// toward +z (VehicleShape.ts); a few variants per kind differ in paint, trim
// light and fittings.

import type { BufferGeometry, MeshStandardMaterial, Texture } from 'three';
import type { Vehicle } from '../generation/traffic.ts';
import { BLINK, vehicleMaterial } from '../rendering/vehicles.ts';
import { VehicleShape, type Look, type V3 } from './VehicleShape.ts';

const scaled = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
const SEAM = { paint: [0.004, 0.004, 0.005] as V3, width: 0.016 };
const DARK: Look = { paint: [0.03, 0.033, 0.04], rough: 0.55, metal: 0.3, edge: SEAM };
const METAL: Look = { paint: [0.17, 0.175, 0.185], rough: 0.36, metal: 0.85, edge: SEAM };
const HEAD: Look = { paint: [0.5, 0.5, 0.5], glow: [1.9, 2, 2.2] };
const TAIL: Look = { paint: [0.2, 0.01, 0.01], glow: [2.2, 0.06, 0.035] };

const painted = (paint: V3): Look => ({ paint, rough: 0.3, metal: 0.45, edge: SEAM });
const glass = (frame: V3, width = 0.055): Look => ({
  paint: [0.008, 0.011, 0.014],
  rough: 0.08,
  metal: 0,
  edge: { paint: frame, width },
});
const lamp = (glow: V3, level = 1): Look => ({ paint: [0.1, 0.1, 0.1], glow: scaled(glow, level) });

// hull paint, second tone, window frames
const LIVERIES: { body: V3; second: V3; frame: V3 }[] = [
  { body: [0.2, 0.21, 0.23], second: [0.05, 0.055, 0.065], frame: [0.03, 0.032, 0.036] }, // silver over graphite
  { body: [0.2, 0.09, 0.065], second: [0.035, 0.035, 0.045], frame: [0.62, 0.2, 0.03] }, // copper, orange frames
  { body: [0.17, 0.018, 0.016], second: [0.06, 0.05, 0.05], frame: [0.05, 0.02, 0.02] }, // oxblood
  { body: [0.015, 0.1, 0.075], second: [0.11, 0.115, 0.125], frame: [0.28, 0.3, 0.31] }, // emerald and steel
  { body: [0.29, 0.28, 0.255], second: [0.2, 0.21, 0.23], frame: [0.08, 0.08, 0.085] }, // bone
  { body: [0.028, 0.038, 0.08], second: [0.15, 0.155, 0.165], frame: [0.03, 0.03, 0.04] }, // midnight and silver
];
// engines and trim light
const ENGINES: V3[] = [
  [0.05, 0.42, 1.2],
  [1.2, 0.36, 0.05],
  [0.03, 0.75, 0.7],
  [1.1, 0.06, 0.42],
  [0.05, 0.42, 1.2],
  [0.35, 0.14, 1.15],
];

interface Colours {
  body: Look;
  shade: Look; // the body's paint on another panel: joins it with a seam
  second: Look;
  glass: Look;
  light: V3;
  variant: number;
}

// A wedge with one long framed canopy, and on some angled tail plates, 7.4 m.
function wedge(s: VehicleShape, c: Colours): void {
  const { body, shade, second, light, variant } = c;
  const screen = glass(c.glass.edge!.paint);
  s.hull(
    [
      keel([3.5, 0.16], [2.2, -0.08], [0.6, -0.2], [-1.3, -0.12], [-2.7, 0.2], [-3.5, 0.5]),
      line(
        [0.8, 0.16, 3.5],
        [1, -0.06, 2.2],
        [1.14, -0.18, 0.6],
        [1.15, -0.1, -1.3],
        [1.05, 0.2, -2.7],
        [0.95, 0.5, -3.5],
      ),
      line(
        [0.98, 0.3, 3.62],
        [1.3, 0.34, 2.1],
        [1.52, 0.42, 0.5],
        [1.56, 0.56, -1.4],
        [1.4, 0.74, -2.8],
        [1.2, 0.8, -3.7],
      ),
      line(
        [0.9, 0.42, 3.45],
        [1.12, 0.62, 2],
        [1.26, 0.8, 0.4],
        [1.24, 1.04, -1.4],
        [1.2, 1.12, -2.8],
        [1.12, 1.04, -3.6],
      ),
      line(
        [0.6, 0.46, 3.4],
        [0.86, 0.72, 1.9],
        [0.74, 1.36, -0.1],
        [0.72, 1.5, -1.5],
        [0.9, 1.32, -2.8],
        [0.95, 1.12, -3.6],
      ),
      keel([3.4, 0.48], [1.85, 0.78], [-0.15, 1.44], [-1.5, 1.57], [-2.8, 1.38], [-3.6, 1.16]),
    ],
    (st, l) => {
      if (l === 0) return DARK;
      if (l === 1) return st === 0 || st > 3 ? DARK : second;
      if (l === 2) return st > 2 ? second : body;
      if (l === 3) return st === 1 || st === 2 ? screen : st > 2 ? second : body;
      return st === 1 ? c.glass : st === 0 ? shade : st === 2 ? body : DARK;
    },
    { tail: DARK },
  );
  // side strakes ending in the engines, and the lit slots in nose and tail
  s.engines(1.42, 0.3, -2.7, 0.62, 0.5, 2.2, METAL, light);
  s.fins(
    [
      [1.3, -0.02, 1.7],
      [1.62, 0.02, 0.2],
      [1.66, 0.06, -1.5],
      [1.2, 0.02, -1.5],
    ],
    0.07,
    DARK,
  );
  s.pair(0.62, 0.35, 3.52, 0.5, 0.055, 0.16, HEAD);
  s.box(0, 0.93, -3.64, 2, 0.07, 0.1, TAIL);
  if (variant % 2 === 0) {
    s.fins(
      [
        [1.24, 1.2, -2.5],
        [1.2, 1.16, -3.7],
        [2.2, 0.14, -4.3],
        [2.2, 0.18, -3.3],
      ],
      0.1,
      body,
      DARK,
    );
    s.fins(
      [
        [2.13, 0.32, -3.36],
        [2.13, 0.3, -4.2],
        [2.2, 0.22, -4.2],
        [2.2, 0.24, -3.36],
      ],
      0.12,
      lamp(light, 0.7),
    );
  } else {
    s.fins(
      [
        [0.98, 1.2, -2.6],
        [0.98, 1.1, -3.6],
        [1.12, 1.78, -4.1],
        [1.12, 1.8, -3.6],
      ],
      0.07,
      body,
      DARK,
    );
    s.box(0, 1.6, -2.35, 0.7, 0.14, 1, DARK);
  }
}

// A smooth hull under a canopy that sweeps from the nose over the seats, with
// a metal tail, 8 m.
function glider(s: VehicleShape, c: Colours): void {
  const { body, second, light } = c;
  const sill = { ...second };
  s.hull(
    [
      keel([4, 0.42], [2.7, 0.02], [0.8, -0.22], [-1.4, -0.2], [-2.7, -0.02], [-3.7, 0.3]),
      line(
        [0.3, 0.42, 4],
        [0.86, 0.1, 2.7],
        [1.06, -0.12, 0.8],
        [1.08, -0.1, -1.4],
        [1, 0.06, -2.7],
        [0.86, 0.34, -3.6],
      ),
      line(
        [0.42, 0.52, 4.05],
        [1.12, 0.46, 2.7],
        [1.44, 0.48, 0.8],
        [1.48, 0.62, -1.4],
        [1.36, 0.74, -2.7],
        [1.2, 0.84, -3.9],
      ),
      line(
        [0.3, 0.58, 4],
        [0.94, 0.72, 2.5],
        [1.24, 0.86, 0.7],
        [1.3, 1.14, -1.2],
        [1.24, 1.22, -2.6],
        [1.12, 1.2, -3.9],
      ),
      line(
        [0.16, 0.6, 3.95],
        [0.56, 0.98, 2.3],
        [0.78, 1.42, 0.5],
        [0.84, 1.58, -1.2],
        [0.84, 1.52, -2.6],
        [0.78, 1.36, -4],
      ),
      keel([3.95, 0.61], [2.2, 1.06], [0.45, 1.56], [-1.2, 1.72], [-2.6, 1.64], [-4, 1.44]),
    ],
    (st, l) => {
      if (st === 4) return l < 2 ? DARK : METAL;
      if (l === 0) return DARK;
      if (l === 1) return second;
      if (l === 2) return st === 0 ? sill : body;
      if (st === 0) return body;
      return st === 3 || (l === 4 && st === 2) ? body : c.glass;
    },
    { smooth: [4, 3], creases: [2, 1], tail: DARK },
  );
  // the light ring in the open tail
  s.pair(0.62, 1.06, -3.92, 0.72, 0.07, 0.12, TAIL);
  s.box(0, 0.6, -3.76, 1.1, 0.12, 0.14, lamp(light));
  s.pair(0.34, 0.52, 4, 0.34, 0.05, 0.14, HEAD);
  s.engines(1.2, 0.02, -1.8, 0.44, 0.36, 2.5, METAL, light);
  s.engines(1.12, -0.06, 1.5, 0.32, 0.26, 1.3, DARK, light);
}

// A closed streamliner: two tones meeting mid-body, narrow windows, 8.4 m.
function streamliner(s: VehicleShape, c: Colours): void {
  const { body, shade, second, light } = c;
  s.hull(
    [
      keel([4.1, 0.3], [3, 0.06], [1.2, -0.12], [-0.8, -0.14], [-2.8, 0], [-4, 0.42]),
      line(
        [0.7, 0.3, 4.05],
        [0.98, 0.06, 3],
        [1.18, -0.08, 1.2],
        [1.36, -0.08, -0.8],
        [1.36, 0.06, -2.8],
        [0.94, 0.44, -4],
      ),
      line(
        [0.82, 0.44, 4.2],
        [1.1, 0.5, 3],
        [1.3, 0.66, 1.2],
        [1.62, 0.7, -0.8],
        [1.64, 0.74, -2.8],
        [1.14, 0.8, -4.1],
      ),
      line(
        [0.7, 0.54, 4.1],
        [0.92, 0.76, 2.9],
        [1.08, 1.02, 1.1],
        [1.22, 1.16, -0.8],
        [1.24, 1.16, -2.6],
        [0.92, 1, -4],
      ),
      line(
        [0.4, 0.58, 4.05],
        [0.56, 0.86, 2.8],
        [0.74, 1.46, 0.6],
        [0.86, 1.72, -0.8],
        [0.84, 1.6, -2.4],
        [0.6, 1.12, -3.9],
      ),
      keel([4.05, 0.6], [2.75, 0.9], [0.5, 1.58], [-0.8, 1.86], [-2.4, 1.74], [-3.9, 1.18]),
    ],
    (st, l) => {
      if (l === 0) return DARK;
      const paint = st > 1 ? body : second;
      if (l === 3 && (st === 1 || st === 2)) return c.glass;
      if (l === 4 && st === 1) return c.glass;
      if (l === 4 && st === 3) return shade;
      return paint;
    },
    { smooth: [4, 3], creases: [1], tail: DARK },
  );
  s.pair(0.55, 0.95, -4, 0.5, 0.06, 0.12, TAIL);
  s.pair(0.52, 0.47, 4.12, 0.46, 0.05, 0.14, HEAD);
  s.box(0, 0.62, -4.02, 1, 0.12, 0.14, lamp(light));
  s.fins(
    [
      [1.44, 0.22, 0.6],
      [1.62, 0.26, -0.8],
      [1.62, 0.3, -2.8],
      [1.5, 0.25, -2.8],
    ],
    0.06,
    lamp(light, 0.6),
  );
}

// Two engine booms in front of a small cabin, light running along them, 7.6 m.
function catamaran(s: VehicleShape, c: Colours): void {
  const { body, shade, second, light } = c;
  s.hull(
    [
      keel([1.9, 0.1], [0.9, -0.14], [-1, -0.16], [-2.6, 0.1], [-3.6, 0.5]),
      line([1.2, 0.1, 1.9], [1.3, -0.12, 0.9], [1.36, -0.14, -1], [1.25, 0.12, -2.6], [0.95, 0.52, -3.6]),
      line([1.42, 0.44, 1.9], [1.5, 0.46, 0.9], [1.58, 0.5, -1], [1.46, 0.66, -2.6], [1.05, 0.86, -3.7]),
      line([1.34, 0.7, 1.9], [1.36, 0.78, 0.8], [1.36, 0.94, -1], [1.28, 1.1, -2.6], [0.98, 1.06, -3.6]),
      line([0.86, 0.74, 1.8], [0.94, 0.94, 0.7], [0.68, 1.56, -0.8], [0.76, 1.42, -2.5], [0.8, 1.12, -3.6]),
      keel([1.8, 0.76], [0.65, 0.98], [-0.8, 1.64], [-2.5, 1.5], [-3.6, 1.16]),
    ],
    (st, l) => {
      if (l === 0) return DARK;
      if (l === 1) return st === 0 ? second : body;
      if (l === 2) return st === 1 ? glass(c.glass.edge!.paint, 0.1) : body;
      if (l === 3) return st === 1 || st === 2 ? c.glass : body;
      return st === 0 ? DARK : st === 1 ? c.glass : st === 2 ? shade : body;
    },
    { tail: DARK },
  );
  // the booms, and the engine block between them
  const boom = (z: number, k: number, y = 0): V3[] => [
    [1.12 - 0.3 * k, -0.06 + y, z],
    [1.12 + 0.24 * k, -0.06 + y, z],
    [1.12 + 0.38 * k, 0.14 + y, z],
    [1.12 + 0.34 * k, 0.6, z],
    [1.12 + 0.2 * k, 0.72, z],
    [1.12 - 0.26 * k, 0.72, z],
  ];
  const mirror = (ring: V3[]) => ring.map((p): V3 => [-p[0], p[1], p[2]]);
  for (const side of [(r: V3[]) => r, mirror]) {
    s.loft([boom(1.85, 1), boom(3.1, 0.98), boom(3.14, 0.9)].map(side), () => body, DARK);
    s.loft([boom(3.14, 0.86, 0.02), boom(3.3, 0.86, 0.02)].map(side), () => DARK, DARK);
    s.loft([boom(3.3, 1, -0.02), boom(3.72, 0.96, 0), boom(3.84, 0.8, 0.06)].map(side), () => shade, DARK);
  }
  s.box(0, 0.32, 2.45, 1.6, 0.4, 1.2, DARK);
  s.pair(0.36, 0.44, 2.6, 0.4, 0.34, 1.3, METAL);
  s.pair(1.13, 0.34, 3.85, 0.34, 0.5, 0.05, lamp(light));
  s.pair(1.13, 0.34, 3.88, 0.2, 0.34, 0.04, DARK);
  s.pair(1.13, 0.34, 3.9, 0.05, 0.24, 0.05, HEAD);
  // the light line: along the shoulder, then down the flank
  s.fins(
    [
      [1.5, 0.6, 1.8],
      [1.49, 0.67, 1.8],
      [1.45, 0.67, 3.08],
      [1.48, 0.6, 3.08],
    ],
    0.05,
    lamp(light, 0.8),
  );
  s.fins(
    [
      [1.49, 0.62, 2.7],
      [1.49, 0.62, 3.06],
      [1.52, 0.08, 2.95],
      [1.52, 0.08, 2.5],
    ],
    0.04,
    lamp(light, 0.8),
  );
  s.engines(0.62, 0.62, -3.4, 0.62, 0.42, 1, METAL, light);
  s.pair(1.2, 0.92, -3.42, 0.3, 0.09, 0.3, TAIL);
}

// The hull of the police spinner and its civil sister: a long low nose, a high
// wrap-around canopy and a stepped tail over the engines, 8 m.
function spinnerHull(s: VehicleShape, c: Colours, door: Look): void {
  const { body, shade, second, light } = c;
  s.hull(
    [
      keel([3.8, 0], [2.6, -0.16], [0.8, -0.16], [-0.8, 0], [-2.2, 0.26], [-3.8, 0.62]),
      line(
        [0.86, 0, 3.8],
        [1.06, -0.14, 2.6],
        [1.2, -0.12, 0.8],
        [1.2, 0.04, -0.8],
        [1.12, 0.3, -2.2],
        [0.96, 0.64, -3.8],
      ),
      line(
        [1.02, 0.24, 3.95],
        [1.34, 0.3, 2.5],
        [1.6, 0.38, 0.7],
        [1.66, 0.56, -0.9],
        [1.6, 0.78, -2.4],
        [1.34, 0.98, -4],
      ),
      line(
        [0.92, 0.42, 3.7],
        [1.16, 0.62, 2.3],
        [1.34, 0.82, 0.6],
        [1.36, 0.96, -0.9],
        [1.34, 1.18, -2.4],
        [1.22, 1.22, -4],
      ),
      line(
        [0.7, 0.5, 3.6],
        [0.9, 0.84, 2.1],
        [0.86, 1.5, 0.2],
        [0.88, 1.66, -0.9],
        [0.94, 1.56, -2.4],
        [1, 1.32, -4],
      ),
      keel([3.6, 0.54], [2.05, 0.92], [0.1, 1.6], [-0.9, 1.76], [-2.4, 1.66], [-4, 1.4]),
    ],
    (st, l) => {
      if (l === 0) return DARK;
      if (l === 1) return st === 2 ? second : body;
      if (l === 2) return st === 1 || st === 2 ? door : body;
      if (l === 3) return st === 1 || st === 2 ? c.glass : st === 0 ? body : second;
      return st === 0 ? shade : st === 1 ? c.glass : st === 2 ? door : second;
    },
    { tail: DARK },
  );
  s.engines(1.34, 0.54, -2.9, 0.56, 0.5, 2, DARK, light);
  s.engines(1.2, 0.06, 2.1, 0.4, 0.34, 1.4, DARK, light);
  s.fins(
    [
      [1.35, 1.17, -2.6],
      [1.29, 1.16, -4],
      [1.62, 1.62, -4.5],
      [1.5, 1.52, -3.9],
    ],
    0.09,
    body,
    DARK,
  );
  s.box(0, 0.34, 3.86, 1.75, 0.05, 0.12, HEAD);
  s.pair(0.78, 0.22, 3.88, 0.24, 0.09, 0.12, HEAD);
  s.pair(0.62, 1.12, -3.98, 0.84, 0.07, 0.1, TAIL);
  s.pair(0.5, 1.75, -1.9, 0.07, 0.07, 1.8, METAL); // roof rails
}

function police(s: VehicleShape, light: V3): void {
  const body = painted([0.035, 0.04, 0.075]);
  const c: Colours = {
    body,
    shade: { ...body },
    second: painted([0.05, 0.055, 0.08]),
    glass: glass([0.06, 0.065, 0.08]),
    light,
    variant: 0,
  };
  spinnerHull(s, c, { ...painted([0.27, 0.28, 0.3]), metal: 0.15 });
  // the light bar: red and blue halves take turns
  s.box(0, 1.8, -0.55, 1.7, 0.09, 0.36, DARK);
  s.box(-0.44, 1.9, -0.55, 0.76, 0.13, 0.28, {
    paint: [0.2, 0.02, 0.02],
    glow: [5, 0.12, 0.08],
    blink: BLINK.policeA,
  });
  s.box(0.44, 1.9, -0.55, 0.76, 0.13, 0.28, {
    paint: [0.02, 0.04, 0.2],
    glow: [0.12, 0.5, 6],
    blink: BLINK.policeB,
  });
  s.engines(0.28, 1.8, -1.9, 0.18, 0.18, 1.3, DARK, [0, 0, 0]); // sensors
}

// A passenger shuttle: a smooth hull with a lit window strip, on two engine
// sponsons, 15 m.
function shuttle(s: VehicleShape, c: Colours): void {
  const { second, light, variant } = c;
  // dark metal, the livery only along the skirt
  const body = painted([0.075, 0.08, 0.09]);
  const skirt = variant % 2 ? c.body : second;
  // the panes: uneven, as with people standing in the way
  const panes = Array.from({ length: 12 }, (_, i): Look => {
    const level = 0.35 + 0.65 * Math.abs(Math.sin(i * 2.3 + variant * 1.7));
    return { ...glass([0.02, 0.022, 0.026], 0.09), glow: scaled([0.13, 0.072, 0.027], level) };
  });
  const zs = [7.4, 6.2, 4.6, 3.2, 1.8, 0.4, -1, -2.4, -3.8, -5.2, -6.6, -7.6];
  const width = [0.5, 1.05, 1.42, 1.55, 1.6, 1.6, 1.6, 1.6, 1.58, 1.5, 1.3, 0.95];
  const rise = [0.9, 0.52, 0.2, 0.06, 0, 0, 0, 0, 0.05, 0.2, 0.52, 0.95]; // the belly
  const top = [1.3, 1.95, 2.55, 2.8, 2.88, 2.9, 2.9, 2.9, 2.86, 2.76, 2.5, 2.1];
  const at = (x: number, t: number) =>
    zs.map((z, i): V3 => [width[i] * x, rise[i] + (top[i] - rise[i]) * t, z]);
  s.hull(
    [at(0, 0), at(0.72, 0.02), at(1, 0.34), at(1, 0.5), at(0.9, 0.74), at(0.42, 0.97), at(0, 1)],
    (st, l) => {
      if (l === 0) return DARK;
      if (l === 1) return skirt;
      if (l === 2) return body;
      if (l === 3) return st === 0 ? c.glass : st < 10 ? panes[st] : body;
      if (l === 4) return st < 2 ? c.glass : body;
      return st === 0 ? c.glass : st > 3 && st < 8 ? DARK : body;
    },
    { smooth: [2, 2], creases: [1], nose: DARK, tail: DARK },
  );
  s.fins(
    [
      [1.5, 0.3, 2],
      [1.5, 0.3, -5.6],
      [2.2, 0.2, -5.2],
      [2.2, 0.2, 0.6],
    ],
    0.16,
    second,
    DARK,
  );
  s.engines(2.2, 0.22, -2.6, 0.72, 0.62, 5, METAL, light);
  s.pair(1.56, 0.84, -0.6, 0.12, 0.06, 7.6, lamp(light, 0.7));
  s.pair(0.36, 0.98, 7.3, 0.42, 0.08, 0.3, HEAD);
  s.pair(0.6, 1.5, -7.56, 0.5, 0.1, 0.12, TAIL);
  s.box(0, 2.98, -4.6, 0.9, 0.24, 2.6, DARK);
  s.box(0, 3.2, -5.4, 0.08, 0.6, 0.08, METAL);
  s.box(0, 3.52, -5.4, 0.12, 0.1, 0.12, { ...lamp([4, 0.2, 0.1]), blink: BLINK.hazard });
}

const CARGO: V3[] = [
  [0.24, 0.06, 0.035],
  [0.05, 0.1, 0.17],
  [0.28, 0.17, 0.035],
  [0.06, 0.14, 0.1],
  [0.2, 0.2, 0.19],
];

// A cargo lifter: a flat armoured back with the bridge at the front, four
// engines on outriggers, its load slung underneath, 17 m.
function lifter(s: VehicleShape, c: Colours): void {
  const { variant, light } = c;
  const body = painted(
    (
      [
        [0.2, 0.2, 0.19],
        [0.15, 0.1, 0.04],
        [0.1, 0.12, 0.13],
      ] as V3[]
    )[variant % 3],
  );
  body.rough = 0.55;
  const plate = { ...body, paint: scaled(body.paint, 0.7) };
  const amber = lamp([2, 0.75, 0.08]);
  s.hull(
    [
      keel([8, 1.1], [6.6, 0.8], [4.4, 1.1], [0, 1.2], [-4.4, 1.2], [-7.6, 1.5]),
      line([1, 1.1, 8], [1.6, 0.8, 6.6], [2, 1.1, 4.4], [2, 1.2, 0], [2, 1.2, -4.4], [1.5, 1.5, -7.6]),
      line(
        [1.2, 1.5, 8.2],
        [1.95, 1.5, 6.6],
        [2.7, 1.7, 4.2],
        [2.9, 1.75, 0],
        [2.8, 1.75, -4.6],
        [2, 1.9, -8],
      ),
      line(
        [1.05, 1.8, 7.9],
        [1.6, 2.2, 6.2],
        [2.1, 2.4, 4],
        [2.2, 2.45, 0],
        [2.1, 2.45, -4.6],
        [1.6, 2.4, -7.8],
      ),
      line([0.8, 1.9, 7.8], [1, 2.75, 5.8], [1.1, 3, 4], [1.1, 2.85, 0], [1.1, 2.8, -4.6], [1, 2.5, -7.8]),
      keel([7.8, 1.92], [5.8, 2.8], [4, 3.1], [0, 2.9], [-4.6, 2.85], [-7.8, 2.55]),
    ],
    (st, l) => {
      if (l === 0) return DARK;
      if ((l === 3 || l === 4) && st === 0) return c.glass;
      if (l === 3 && st === 1) return glass(c.glass.edge!.paint, 0.18);
      if (l === 4) return st === 2 ? DARK : plate;
      return (st + l) % 2 ? body : plate;
    },
    { tail: DARK },
  );
  // the load: two or three sealed pods between clamps
  const pods = variant % 2 ? 3 : 2;
  const length = 9.6 / pods;
  for (let i = 0; i < pods; i++) {
    const z = 4.1 - length * (i + 0.5);
    const paint = CARGO[(variant * 2 + i * (variant + 1)) % CARGO.length];
    const load: Look = { paint, rough: 0.6, metal: 0.2, edge: { ...SEAM, width: 0.05 } };
    const ring = (zz: number, k: number): V3[] => [
      [-1.35 * k, -1.35, zz],
      [1.35 * k, -1.35, zz],
      [1.8 * k, -0.85, zz],
      [1.8 * k, 0.8, zz],
      [1.4 * k, 1.2, zz],
      [-1.4 * k, 1.2, zz],
      [-1.8 * k, 0.8, zz],
      [-1.8 * k, -0.85, zz],
    ];
    const half = length / 2 - 0.12;
    s.loft(
      [
        ring(z + half, 0.93),
        ring(z + half - 0.25, 1),
        ring(z, 1),
        ring(z - half + 0.25, 1),
        ring(z - half, 0.93),
      ],
      () => load,
      DARK,
    );
    s.pair(1.84, 0.1, z, 0.1, 1.9, 0.3, METAL);
    s.pair(1.84, 0.62, z + length * 0.25, 0.06, 0.1, 0.8, amber);
  }
  // outriggers and engines
  for (const z of [3.4, -5]) {
    s.pair(2.9, 1.7, z, 1.1, 0.32, 1.1, DARK);
    s.engines(3.6, 1.55, z, 1.25, 1.2, 3.6, body, light);
    s.pair(3.6, 0.9, z, 0.6, 0.06, 1.8, lamp(light, 0.6));
  }
  s.box(0, 3.1, -2.6, 1.3, 0.4, 2.6, DARK);
  s.pair(0.55, 3.02, -6, 0.4, 0.4, 1.8, METAL);
  s.pair(0.72, 1.3, 8.12, 0.6, 0.12, 0.16, HEAD);
  s.pair(0.9, 2.1, -7.95, 0.8, 0.14, 0.14, TAIL);
  s.pair(2.05, 2.5, 4, 0.18, 0.16, 0.18, { ...lamp([4, 1.4, 0.1]), blink: BLINK.hazard });
  s.pair(2.05, 2.52, -4.6, 0.18, 0.16, 0.18, { ...lamp([4, 1.4, 0.1]), blink: BLINK.hazard });
}

function line(...points: V3[]): V3[] {
  return points;
}
// a line in the plane of symmetry, from (z, y)
function keel(...points: [z: number, y: number][]): V3[] {
  return points.map(([z, y]) => [0, y, z]);
}

const BUILDS: Record<Vehicle['kind'], (s: VehicleShape, c: Colours) => void> = {
  wedge,
  glider,
  streamliner,
  catamaran,
  spinner: (s, c) => spinnerHull(s, c, c.shade),
  police: (s) => police(s, ENGINES[0]),
  shuttle,
  lifter,
};

export class VehicleKit {
  readonly material: MeshStandardMaterial;
  private geometries = new Map<string, BufferGeometry>();

  constructor(time: { readonly value: number }, environment: Texture | null = null) {
    this.material = vehicleMaterial(time, environment);
    this.material.name = 'vehicles';
  }

  geometry({ kind, variant }: Vehicle): BufferGeometry {
    const key = `${kind}:${variant}`;
    let g = this.geometries.get(key);
    if (!g) {
      const s = new VehicleShape(variant * 1.41);
      const livery = LIVERIES[variant % LIVERIES.length];
      const body = painted(livery.body);
      BUILDS[kind](s, {
        body,
        shade: { ...body },
        second: painted(livery.second),
        glass: glass(livery.frame),
        light: ENGINES[variant % ENGINES.length],
        variant,
      });
      g = s.geometry();
      g.name = key;
      this.geometries.set(key, g);
    }
    return g;
  }

  dispose(): void {
    for (const g of this.geometries.values()) g.dispose();
    this.material.dispose();
  }
}
