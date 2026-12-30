// Street furniture (src/generation/streetFurniture.ts) as three.js objects:
// the shared prop meshes, one merged geometry per prop and detail level in one
// material, and each block's instances of them, which come and go with the
// camera's distance.

import { BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import {
  CURB,
  DEEP,
  MAJOR,
  PAVEMENT_HEIGHT,
  PROPS,
  PROP_KEYS,
  SIDES,
  pavementPoint,
  streetFurniture,
  type PropKey,
  type StreetProp,
} from '../generation/streetFurniture.ts';
import { shopLight, type StorefrontKit } from './StorefrontKit.ts';
import { storefronts, type Shop } from '../generation/storefronts.ts';
import type { PlannedBlockObject, PlannedBuildingObject } from '../generation/cityPlan.ts';
import { districtKindAt } from '../generation/districts.ts';
import { CITY_BLOCK_SIZE } from '../generation/world.ts';
import {
  FINISH,
  GLOWS,
  TONES,
  contactMaterial,
  furnitureMaterial,
  type Finish,
  type FurnitureMaterial,
} from '../rendering/streetFurniture.ts';
import type { InstanceHandle, WorldContext } from './WorldContext.ts';

type V3 = readonly [number, number, number];

interface Look {
  finish?: Finish;
  tint?: V3; // vertex colour; multiplies the paint
  front?: Finish; // the +z face
  back?: Finish;
  sides?: Finish; // the ±x faces
  under?: Finish; // the -y face
  bevel?: number; // a chamfer round the top
  bottom?: boolean; // draw the -y face (nobody sees it on the ground)
  shade?: number;
}

const WHITE: V3 = [1, 1, 1];
const DARK: V3 = [0.022, 0.025, 0.029];
const CONCRETE: V3 = [0.16, 0.165, 0.17];
const STEEL: V3 = [0.12, 0.13, 0.14];
const WOOD: V3 = [0.13, 0.075, 0.042];

// Panels use 0 to 1 over the face, everything else metres.
const UNIT = new Set<Finish>([FINISH.goods, FINISH.map, FINISH.pad]);

// Builds a merged mesh. Props stand on y = 0, centred on their footprint,
// with their front to +z.
class Mold {
  private position: number[] = [];
  private normal: number[] = [];
  private tint: number[] = [];
  private face: number[] = [];
  private index: number[] = [];

  // a, b, c, d counterclockwise seen from outside; u runs a to b, v a to d
  quad(a: V3, b: V3, c: V3, d: V3, finish: Finish, tint: V3 = WHITE, shade = 1, flat = false): void {
    const i = this.position.length / 3;
    const u = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const v = new Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const w = UNIT.has(finish) ? 1 : u.length();
    const h = UNIT.has(finish) ? 1 : v.length();
    const n = u.cross(v).normalize();
    for (const [p, s, t] of [
      [a, 0, 0],
      [b, w, 0],
      [c, w, h],
      [d, 0, h],
    ] as const) {
      this.position.push(...p);
      this.normal.push(n.x, n.y, n.z);
      this.tint.push(...tint);
      // darker towards the pavement, where little light gets in
      const contact = flat ? 1 : 0.5 + 0.5 * Math.min(1, p[1] / 0.35);
      this.face.push(finish, s, t, shade * contact);
    }
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  // w, h, d centred on (x, z) with its foot at y
  box(x: number, y: number, z: number, w: number, h: number, d: number, look: Look = {}): void {
    const { finish = FINISH.paint, tint = WHITE, bevel = 0, shade = 1 } = look;
    const x0 = x - w / 2,
      x1 = x + w / 2,
      z0 = z - d / 2,
      z1 = z + d / 2,
      y1 = y + h,
      e = y1 - bevel;
    const front = look.front ?? finish;
    const back = look.back ?? finish;
    const sides = look.sides ?? finish;
    this.quad([x0, y, z1], [x1, y, z1], [x1, e, z1], [x0, e, z1], front, tint, shade);
    this.quad([x1, y, z0], [x0, y, z0], [x0, e, z0], [x1, e, z0], back, tint, shade);
    this.quad([x1, y, z1], [x1, y, z0], [x1, e, z0], [x1, e, z1], sides, tint, shade);
    this.quad([x0, y, z0], [x0, y, z1], [x0, e, z1], [x0, e, z0], sides, tint, shade);
    const [a0, a1, b0, b1] = [x0 + bevel, x1 - bevel, z0 + bevel, z1 - bevel];
    this.quad([a0, y1, b1], [a1, y1, b1], [a1, y1, b0], [a0, y1, b0], finish, tint, shade);
    if (bevel) {
      this.quad([x0, e, z1], [x1, e, z1], [a1, y1, b1], [a0, y1, b1], finish, tint, shade);
      this.quad([x1, e, z0], [x0, e, z0], [a0, y1, b0], [a1, y1, b0], finish, tint, shade);
      this.quad([x1, e, z1], [x1, e, z0], [a1, y1, b0], [a1, y1, b1], finish, tint, shade);
      this.quad([x0, e, z0], [x0, e, z1], [a0, y1, b1], [a0, y1, b0], finish, tint, shade);
    }
    if (look.bottom)
      this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], look.under ?? finish, tint, shade);
  }

  // an upright post
  post(x: number, y: number, z: number, r: number, h: number, look: Look = {}, sides = 8, top = r): void {
    const { finish = FINISH.paint, tint = WHITE, shade = 1 } = look;
    const at = (i: number, radius: number, v: number): V3 => {
      const a = (i / sides) * Math.PI * 2;
      return [x + Math.sin(a) * radius, v, z + Math.cos(a) * radius];
    };
    for (let i = 0; i < sides; i++) {
      this.quad(at(i, r, y), at(i + 1, r, y), at(i + 1, top, y + h), at(i, top, y + h), finish, tint, shade);
      if (i % 2 === 0 && top > 0.01)
        this.quad(
          [x, y + h, z],
          at(i, top, y + h),
          at(i + 1, top, y + h),
          at(i + 2, top, y + h),
          finish,
          tint,
          shade,
        );
    }
  }

  build(name: string): BufferGeometry {
    const g = new BufferGeometry();
    g.name = name;
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('tint', new Float32BufferAttribute(this.tint, 3));
    g.setAttribute('face', new Float32BufferAttribute(this.face, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

const fixed = (tint: V3, more: Look = {}): Look => ({ finish: FINISH.fixed, tint, ...more });

// detail 1 near, 0 far (the major props only)
const MOLDS: Record<PropKey, (m: Mold, detail: 0 | 1) => void> = {
  // A thin roof on a back wall of dark glass and one lit end panel, open to
  // the road; a light slot under the roof and a long bench.
  shelter(m, detail) {
    const w = 4.5;
    const back = -0.72;
    const roof = 2.58;
    m.box(0, roof, 0, 4.9, 0.17, 1.9, { bevel: detail ? 0.045 : 0, bottom: true, tint: [0.8, 0.8, 0.8] });
    m.box(0, roof - 0.02, 0.1, 3.7, 0.03, 0.17, {
      finish: FINISH.fixed,
      tint: WHITE,
      bottom: true,
      under: FINISH.lamp,
    });
    // end panel: the line map faces both ways along the street
    const end = -w / 2 + 0.05;
    m.box(end, 0.38, -0.02, 0.13, 1.95, 1.18, { finish: FINISH.paint, bottom: true });
    for (const s of [-1, 1]) {
      const x = end + s * 0.07;
      const z0 = -0.02 + s * 0.52;
      const z1 = -0.02 - s * 0.52;
      m.quad([x, 0.48, z0], [x, 0.48, z1], [x, 2.22, z1], [x, 2.22, z0], FINISH.map);
    }
    if (!detail) {
      m.box(0, 0.3, back, w, 2.05, 0.06, fixed(DARK, { front: FINISH.glass, back: FINISH.glass }));
      for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) m.box(x, 0, back, 0.1, roof, 0.1);
      m.box(0.3, 0.4, -0.38, 3.1, 0.08, 0.44, fixed(WOOD));
      return;
    }
    // back wall: three panes between posts, over a kick plate
    for (let i = 0; i <= 3; i++) {
      const x = -w / 2 + 0.05 + (i * (w - 0.1)) / 3;
      m.box(x, 0.1, back, 0.09, roof - 0.1, 0.11);
      m.box(x, 0, back, 0.24, 0.1, 0.28, fixed(STEEL, { bevel: 0.03 }));
    }
    for (let i = 0; i < 3; i++) {
      const pane = (w - 0.1) / 3 - 0.1;
      const x = -w / 2 + 0.05 + ((i + 0.5) * (w - 0.1)) / 3;
      const glass = { front: FINISH.glass, back: FINISH.glass, bottom: true };
      m.box(x, 0.62, back, pane, 1.72, 0.03, fixed(DARK, glass));
      m.box(x, 0.2, back, pane, 0.36, 0.05, { back: FINISH.louvre });
      m.box(x, 2.36, back, pane + 0.02, 0.05, 0.06, fixed(STEEL));
    }
    m.box(0, roof - 0.16, back, w, 0.1, 0.1);
    // the front rests on one slender post each side, set back from the curb
    for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) {
      m.box(x, 0.06, 0.6, 0.075, roof - 0.06, 0.075);
      m.box(x, 0, 0.6, 0.2, 0.06, 0.2, fixed(STEEL));
      m.box(x, roof - 0.12, -0.05, 0.07, 0.12, 1.36, { bottom: true });
    }
    // fascia: a recessed dark band with the route's lit tab
    m.box(0, roof + 0.03, 0.955, 4.6, 0.1, 0.012, fixed(DARK));
    m.box(-1.75, roof + 0.045, 0.964, 0.62, 0.07, 0.012, { finish: FINISH.lamp, tint: [0.55, 0.55, 0.55] });
    // bench: slats on three brackets
    for (const x of [-1.05, 0.35, 1.75]) {
      m.box(x, 0, -0.42, 0.07, 0.4, 0.3, fixed(STEEL));
      m.box(x, 0.4, -0.38, 0.06, 0.04, 0.46, fixed(STEEL, { bottom: true }));
    }
    for (let i = 0; i < 3; i++)
      m.box(0.35, 0.44, -0.55 + i * 0.165, 3.1, 0.045, 0.135, fixed(WOOD, { bottom: true, bevel: 0.012 }));
    m.box(0.35, 0.82, back + 0.09, 3.1, 0.12, 0.035, fixed(WOOD, { bottom: true }));
    // drain at the back
    m.post(w / 2 - 0.2, 0, back - 0.1, 0.035, roof, fixed(STEEL), 6);
  },

  // a slim lit sign on a post: the stop's marker, or a map of the area
  totem(m) {
    m.box(0, 0, 0, 0.5, 0.06, 0.3, fixed(STEEL, { bevel: 0.02 }));
    m.box(0, 0.06, 0, 0.16, 0.95, 0.1);
    m.box(0, 0.95, 0, 0.6, 1.5, 0.13, { bevel: 0.03, bottom: true });
    for (const s of [-1, 1]) {
      const z = s * 0.069;
      m.quad(
        [-0.25 * s, 1.03, z],
        [0.25 * s, 1.03, z],
        [0.25 * s, 2.34, z],
        [-0.25 * s, 2.34, z],
        FINISH.map,
      );
    }
    // the head: a lit band all round under a cap
    m.box(0, 2.45, 0, 0.5, 0.14, 0.1, { finish: FINISH.lamp, tint: [0.22, 0.22, 0.22] });
    m.box(0, 2.59, 0, 0.62, 0.08, 0.17, { bevel: 0.03, bottom: true });
  },

  // a drinks machine: goods behind glass in a deep frame, a pay pad, a slot
  vending(m, detail) {
    const w = 0.96;
    const d = 0.72;
    const face = d / 2;
    if (!detail) {
      m.box(0, 0.05, 0, w, 1.9, d, {});
      const z = face + 0.012;
      m.quad([-0.4, 0.78, z], [0.22, 0.78, z], [0.22, 1.62, z], [-0.4, 1.62, z], FINISH.goods);
      m.quad(
        [-0.42, 1.7, z],
        [0.42, 1.7, z],
        [0.42, 1.88, z],
        [-0.42, 1.88, z],
        FINISH.lamp,
        [0.3, 0.3, 0.3],
      );
      return;
    }
    for (const x of [-0.38, 0.38])
      for (const z of [-0.26, 0.26]) m.box(x, 0, z, 0.12, 0.08, 0.1, fixed(DARK));
    const z0 = -d / 2;
    const depth = d - 0.12;
    m.box(0, 0.08, z0 + depth / 2, w, 1.88, depth, { bevel: 0.03, bottom: true });
    // the front stands proud of the body round the recessed window
    const zf = face - 0.06;
    m.box(-0.45, 0.08, zf, 0.06, 1.85, 0.12, {});
    m.box(0.345, 0.08, zf, 0.27, 1.85, 0.12, {});
    m.box(-0.1, 0.08, zf, 0.64, 0.64, 0.12, {});
    m.box(-0.1, 1.64, zf, 0.64, 0.29, 0.12, { bottom: true });
    const glass = z0 + depth + 0.02;
    m.quad(
      [-0.42, 0.72, glass],
      [0.21, 0.72, glass],
      [0.21, 1.64, glass],
      [-0.42, 1.64, glass],
      FINISH.goods,
    );
    // header light, pay pad, retrieval slot, kick plate
    m.box(-0.1, 1.71, face + 0.008, 0.6, 0.14, 0.016, { finish: FINISH.lamp, tint: [0.34, 0.34, 0.34] });
    m.box(0.345, 1.02, face + 0.012, 0.19, 0.42, 0.024, fixed(DARK, { front: FINISH.pad }));
    m.box(0.345, 0.86, face + 0.006, 0.12, 0.05, 0.012, fixed(STEEL));
    m.box(-0.1, 0.3, face + 0.008, 0.52, 0.2, 0.016, fixed([0.006, 0.007, 0.008]));
    m.box(-0.1, 0.5, face + 0.02, 0.56, 0.025, 0.04, fixed(STEEL, { bottom: true }));
    m.box(0, 0.1, face + 0.006, 0.88, 0.1, 0.012, fixed(DARK));
    // louvres low on both sides, a service door at the back
    for (const s of [-1, 1])
      m.box(s * (w / 2 + 0.006), 0.3, -0.08, 0.012, 0.5, 0.42, {
        sides: FINISH.louvre,
        tint: [0.8, 0.8, 0.8],
      });
    m.box(0, 0.2, z0 - 0.008, 0.8, 1.6, 0.016, { tint: [0.75, 0.75, 0.75] });
    m.box(0, 0.35, z0 - 0.018, 0.6, 0.4, 0.012, { back: FINISH.louvre, tint: [0.7, 0.7, 0.7] });
  },

  // a litter bin: a hood over a dark opening, a door with a lock
  bin(m) {
    m.box(0, 0, 0, 0.46, 0.05, 0.4, fixed(DARK));
    m.box(0, 0.05, 0, 0.52, 0.68, 0.46, { bevel: 0.02 });
    m.box(0, 0.73, 0, 0.42, 0.12, 0.36, fixed([0.005, 0.006, 0.007]));
    for (const x of [-0.235, 0.235]) m.box(x, 0.73, 0, 0.05, 0.14, 0.46);
    m.box(0, 0.86, 0, 0.56, 0.1, 0.5, { bevel: 0.05, bottom: true });
    m.box(0, 0.12, 0.236, 0.42, 0.52, 0.012, { tint: [0.72, 0.72, 0.72] });
    m.box(0.16, 0.4, 0.246, 0.04, 0.07, 0.012, fixed(STEEL));
    m.box(0, 0.56, 0.245, 0.42, 0.04, 0.012, { finish: FINISH.band });
  },

  // timber slats on two cast legs
  bench(m) {
    for (const x of [-0.68, 0.68]) {
      m.box(x, 0, 0, 0.2, 0.06, 0.56, fixed(CONCRETE, { bevel: 0.015 }));
      m.box(x, 0.06, 0.02, 0.07, 0.33, 0.42);
      m.box(x, 0.39, 0.02, 0.06, 0.05, 0.5, { bottom: true });
      m.box(x, 0.44, -0.24, 0.06, 0.4, 0.05);
      m.box(x * 1.32, 0.44, 0.02, 0.05, 0.2, 0.05);
      m.box(x * 1.32, 0.62, -0.02, 0.06, 0.035, 0.42, { bottom: true });
    }
    for (let i = 0; i < 4; i++)
      m.box(0, 0.44, -0.16 + i * 0.125, 1.8, 0.04, 0.1, fixed(WOOD, { bottom: true, bevel: 0.01 }));
    for (let i = 0; i < 2; i++)
      m.box(0, 0.58 + i * 0.14, -0.205, 1.8, 0.1, 0.03, fixed(WOOD, { bottom: true }));
  },

  // a power cabinet: two recessed doors on a concrete plinth, conduits beside
  cabinet(m, detail) {
    m.box(-0.06, 0, 0, 1.4, 0.14, 0.58, fixed(CONCRETE, { bevel: detail ? 0.02 : 0 }));
    m.box(-0.06, 0.14, 0, 1.3, 1.42, 0.48, {});
    m.box(-0.06, 1.56, 0, 1.4, 0.08, 0.6, { bevel: detail ? 0.03 : 0, bottom: true });
    const z = 0.245;
    if (!detail) {
      m.quad([-0.68, 0.16, z], [0.56, 0.16, z], [0.56, 0.3, z], [-0.68, 0.3, z], FINISH.stripes);
      m.quad(
        [-0.3, 1.6, 0.31],
        [0.2, 1.6, 0.31],
        [0.2, 1.67, 0.31],
        [-0.3, 1.67, 0.31],
        FINISH.lamp,
        [0.5, 0.5, 0.5],
      );
      return;
    }
    for (const s of [-1, 1]) {
      const x = -0.06 + s * 0.315;
      const tint: V3 = [1.25, 1.25, 1.25];
      // a dark joint, then the door standing proud of it
      m.box(x, 0.34, z, 0.6, 1.16, 0.012, fixed([0.006, 0.007, 0.008]));
      m.box(x, 0.36, z + 0.012, 0.565, 1.12, 0.02, { tint });
      m.box(x, 0.46, z + 0.028, 0.4, 0.36, 0.014, { front: FINISH.louvre, tint });
      m.box(x, 1.02, z + 0.028, 0.4, 0.22, 0.014, { front: FINISH.louvre, tint });
      for (const y of [0.48, 1.3]) m.box(x + s * 0.27, y, z + 0.03, 0.035, 0.1, 0.03, fixed(STEEL));
    }
    m.box(0, 0.86, z + 0.035, 0.035, 0.2, 0.035, fixed(STEEL));
    // a hooded work lamp over the doors
    m.box(-0.06, 1.64, 0.2, 0.5, 0.07, 0.2, { bevel: 0.02, bottom: true });
    m.box(-0.06, 1.615, 0.335, 0.5, 0.06, 0.07, {
      bottom: true,
      under: FINISH.lamp,
      front: FINISH.lamp,
      tint: [0.5, 0.5, 0.5],
    });
    m.box(-0.06, 0.17, z + 0.006, 1.24, 0.13, 0.012, { front: FINISH.stripes });
    m.box(0.4, 1.32, z + 0.034, 0.14, 0.1, 0.012, fixed(DARK));
    m.box(0.4, 1.345, z + 0.042, 0.05, 0.05, 0.012, { finish: FINISH.status });
    m.box(-0.36, 1.3, z + 0.03, 0.2, 0.13, 0.01, { front: FINISH.stripes });
    // conduits up the side, turning in under the cap
    for (const [cz, top] of [
      [-0.12, 1.2],
      [0.06, 0.95],
    ]) {
      m.post(0.7, 0, cz, 0.042, top, fixed(STEEL), 6);
      m.box(0.66, top, cz, 0.17, 0.085, 0.085, fixed(STEEL, { bottom: true, bevel: 0.02 }));
      m.box(0.7, 0.3, cz, 0.1, 0.05, 0.11, fixed(DARK, { bottom: true }));
    }
    for (const s of [-1, 1])
      m.box(-0.06 + s * 0.2, 0.5, -0.246, 0.3, 0.6, 0.012, { back: FINISH.louvre, tint: [0.85, 0.85, 0.85] });
  },

  // a small junction box and a capped vent pipe on one base
  junction(m) {
    m.box(0, 0, 0, 0.84, 0.08, 0.38, fixed(CONCRETE, { bevel: 0.015 }));
    m.box(-0.14, 0.08, 0, 0.5, 0.82, 0.3, { bevel: 0.03 });
    m.box(-0.14, 0.16, 0.156, 0.42, 0.62, 0.014, { tint: [1.25, 1.25, 1.25] });
    m.box(-0.14, 0.22, 0.166, 0.3, 0.2, 0.012, { front: FINISH.louvre });
    m.box(0, 0.5, 0.17, 0.03, 0.12, 0.025, fixed(STEEL));
    m.box(-0.24, 0.66, 0.166, 0.045, 0.045, 0.012, { finish: FINISH.status });
    m.post(0.27, 0.08, 0, 0.1, 0.98, fixed(STEEL), 8);
    m.post(0.27, 0.5, 0, 0.112, 0.05, fixed(DARK), 8);
    m.post(0.27, 1.06, 0, 0.07, 0.07, fixed(DARK), 8);
    m.post(0.27, 1.13, 0, 0.145, 0.13, fixed(STEEL), 8, 0.05);
  },

  bollard(m) {
    m.post(0, 0, 0, 0.13, 0.035, fixed(STEEL), 8);
    m.post(0, 0.035, 0, 0.085, 0.82, { finish: FINISH.paint }, 8);
    m.post(0, 0.7, 0, 0.09, 0.075, { finish: FINISH.band }, 8);
    m.post(0, 0.855, 0, 0.098, 0.05, { finish: FINISH.paint }, 8);
    m.post(0, 0.905, 0, 0.098, 0.05, { finish: FINISH.paint }, 8, 0.05);
  },

  railing(m) {
    for (const x of [-1.02, 0, 1.02]) {
      m.box(x, 0, 0, 0.15, 0.03, 0.15, fixed(STEEL));
      m.box(x, 0.03, 0, 0.055, 0.93, 0.055, {});
    }
    m.box(0, 0.94, 0, 2.2, 0.07, 0.075, { finish: FINISH.rail, bevel: 0.015, bottom: true });
    m.box(0, 0.16, 0, 2.1, 0.045, 0.04, { bottom: true });
    m.box(0, 0.6, 0, 2.1, 0.17, 0.025, { finish: FINISH.rail, bottom: true });
    for (const c of [-0.51, 0.51])
      for (const i of [-1, 0, 1]) m.box(c + i * 0.25, 0.2, 0, 0.022, 0.4, 0.022, {});
  },
};

// Distances from the camera to the block's pavement, times the quality
// preset's detail scale: every prop within NEAR, the major ones' far versions
// within FAR; blocks fall back a level a fifth further out. The shaders have
// faded them out by then (SMALL_BAND and LARGE_BAND in rendering/fade.ts). The
// light they cast reaches past the sign light map's edge, where it fades too.
export const NEAR = 135;
export const FAR = 265;
const LIGHT = 620;
const HYSTERESIS = 1.2;
type Level = 0 | 1 | 2;

export class StreetFurnitureKit {
  detailScale = 1;
  readonly material: FurnitureMaterial;
  readonly contact = contactMaterial();
  readonly patch: BufferGeometry;
  private geometries = new Map<string, BufferGeometry>();

  constructor(
    time: { readonly value: number },
    streetSeed = 0,
    readonly shops?: StorefrontKit,
  ) {
    this.material = furnitureMaterial(time, streetSeed);
    this.patch = new BufferGeometry();
    this.patch.name = 'furniture:contact';
    this.patch.setAttribute(
      'position',
      new Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3),
    );
    this.patch.setIndex([0, 1, 2, 0, 2, 3]);
    this.patch.computeBoundingSphere();
  }

  setDetailScale(scale: number): void {
    this.detailScale = scale;
    this.material.far.value = FAR * scale;
    this.material.detailScale.value = scale;
    this.contact.detailScale.value = scale;
    this.shops?.setDetailScale(scale);
  }

  geometry(key: PropKey, detail: 0 | 1): BufferGeometry {
    const id = `${key}/${detail}`;
    let g = this.geometries.get(id);
    if (!g) {
      const mold = new Mold();
      MOLDS[key](mold, detail);
      this.geometries.set(id, (g = mold.build('furniture:' + id)));
    }
    return g;
  }

  // Build every mesh at launch: they are few and small, and the first block to
  // come into range then costs no more than the others.
  prepare(): void {
    for (const key of PROP_KEYS) {
      this.geometry(key, 1);
      if (MAJOR.includes(key)) this.geometry(key, 0);
    }
  }

  dispose(): void {
    for (const g of this.geometries.values()) g.dispose();
    this.geometries.clear();
    this.patch.dispose();
    this.material.dispose();
    this.contact.dispose();
    this.shops?.dispose();
  }
}

const _matrix = new Matrix4();
const _position = new Vector3();
const _rotation = new Quaternion();
const _scale = new Vector3();
const _up = new Vector3(0, 1, 0);

// One block's furniture. It is generated when the camera comes within reach of
// its light and let go when it leaves, so a block out of range holds nothing.
export class BlockFurniture {
  level: Level = 0;
  private handles: InstanceHandle[] = [];
  private lights: number | null = null;
  private props: StreetProp[] = [];
  private shops: Shop[] = [];
  private building?: PlannedBuildingObject;
  private signs: PlannedBlockObject[];

  constructor(
    readonly x: number,
    readonly z: number,
    readonly context: WorldContext,
    objects: PlannedBlockObject[] = [],
  ) {
    this.building = objects.find((o) => o.kind === 'planned');
    this.signs = objects.filter(
      (o) => o.kind === 'sign' && o.atlas === 'neon' && o.mount === 'wall' && o.y < 7,
    );
    this.update();
  }

  // squared distance from the camera to the block's pavement, in preset units
  private distance(): number {
    const p = this.context.player.camera.position;
    const half = CITY_BLOCK_SIZE / 2;
    const dx = Math.max(0, Math.abs(p.x - this.x - half) - CURB);
    const dz = Math.max(0, Math.abs(p.z - this.z - half) - CURB);
    const scale = this.context.furniture!.detailScale;
    return (dx * dx + p.y * p.y + dz * dz) / (scale * scale);
  }

  update(): void {
    const d = this.distance();
    const near = NEAR * (this.level === 2 ? HYSTERESIS : 1);
    const far = FAR * (this.level > 0 ? HYSTERESIS : 1);
    const want: Level = d < near * near ? 2 : d < far * far ? 1 : 0;
    // the light map's reach doesn't depend on the preset
    const away = d * this.context.furniture!.detailScale ** 2;
    const lit = want > 0 || away < (LIGHT * (this.lights === null ? 1 : HYSTERESIS)) ** 2;
    if (lit) this.furnish();
    if (want !== this.level) this.show(want);
    if (!lit) this.clear();
  }

  // what stands here, and its light
  private furnish(): void {
    if (this.lights !== null) return;
    const { seed, noise, signLights, furniture: kit } = this.context;
    const district = districtKindAt(noise, this.x, this.z);
    this.props = streetFurniture(seed, this.x, this.z, district);
    if (kit!.shops && this.building && this.context.planned)
      this.shops = storefronts(
        seed,
        district,
        this.building,
        this.context.planned.plan(this.building),
        this.signs,
      );
    this.lights = signLights?.add(new Float32Array(this.lamps())) ?? 0;
  }
  private clear(): void {
    if (this.lights) this.context.signLights?.remove(this.lights);
    this.lights = null;
    this.props = [];
    this.shops = [];
  }

  private show(level: Level): void {
    const { instances, furniture: kit } = this.context;
    for (const h of this.handles) instances.remove(h);
    this.handles = [];
    this.level = level;
    if (level === 0) return;
    for (const shop of this.shops) this.handles.push(kit!.shops!.add(instances, shop, level === 2));
    for (const p of this.props) {
      const major = MAJOR.includes(p.key);
      if (level === 1 && !major) continue;
      _position.set(p.x, PAVEMENT_HEIGHT, p.z);
      _rotation.setFromAxisAngle(_up, p.yaw);
      _matrix.compose(_position, _rotation, _scale.set(1, 1, 1));
      // near, the large ones are there in both versions, one fading into the other
      for (const detail of [0, 1] as const) {
        if (detail ? level < 2 : !major) continue;
        const look = [...TONES[p.tone], p.variation, ...GLOWS[p.glow], p.lit ? 1 : 0, 1 - detail];
        this.handles.push(
          instances.add(kit!.geometry(p.key, detail), kit!.material, _matrix, undefined, look),
        );
      }
      if (level === 2) {
        const { width, depth } = PROPS[p.key];
        _position.y += 0.006;
        _scale.set(width * 0.5 + 0.22, 1, depth * 0.5 + 0.22);
        _matrix.compose(_position, _rotation, _scale);
        this.handles.push(instances.add(kit!.patch, kit!.contact, _matrix));
      }
    }
  }

  // The light the lit props spill on the pavement (signLight.ts), kept to the
  // pavement in front of them: never on the road, nor on the buildings.
  private lamps(): number[] {
    const out: number[] = [];
    for (const shop of this.shops) shopLight(out, shop);
    for (const p of this.props) {
      const lamp = SPILL[p.key];
      if (!lamp || !p.lit) continue;
      const { n } = SIDES[p.side];
      const a = pavementPoint(this.x, this.z, p.side, p.s0 - 5, 0.3);
      const b = pavementPoint(this.x, this.z, p.side, p.s1 + 5, DEEP[1] + 0.6);
      const glow = GLOWS[p.glow];
      out.push(
        p.x + n[0] * lamp.out,
        p.z + n[1] * lamp.out,
        lamp.radius,
        lamp.height,
        glow[0] * lamp.gain,
        glow[1] * lamp.gain,
        glow[2] * lamp.gain,
        Math.min(a[0], b[0]),
        Math.min(a[1], b[1]),
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
      );
    }
    return out;
  }

  remove(): void {
    if (this.level > 0) this.show(0);
    this.clear();
  }
}

// how far in front of the prop, how wide, how high and how bright
const SPILL: Partial<Record<PropKey, { out: number; radius: number; height: number; gain: number }>> = {
  shelter: { out: 0.4, radius: 4.8, height: 2.4, gain: 0.21 },
  vending: { out: 1, radius: 3, height: 1.3, gain: 0.075 },
  totem: { out: 0, radius: 2, height: 1.7, gain: 0.05 },
  cabinet: { out: 0.7, radius: 2.8, height: 1.6, gain: 0.085 },
};
