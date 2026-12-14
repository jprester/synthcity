import type { Structure } from './architecture.ts';
import { CELL_SIZE } from './world.ts';

// Local metres. Parts use a bottom elevation, so mechanical floors, stacks
// and bridge sockets meet at the same levels on every generated variant.
export type Finish = 'steel' | 'glass' | 'louver' | 'accent' | 'red' | 'lamp' | 'amber' | 'passage';
export interface Part {
  shape: 'box' | 'chamfer' | 'round';
  finish: Finish;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  taper: number;
  lean: number;
  pitch: number;
}

export function structureParts(model: Structure): Part[] {
  const parts: Part[] = [];
  function add(
    finish: Finish,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    shape: Part['shape'] = 'box',
    taper = 1,
    lean = 0,
    pitch = 0,
  ) {
    parts.push({ shape, finish, x, y, z, w, h, d, taper, lean, pitch });
  }
  function tower(x: number, y: number, z: number, w: number, h: number, d: number, taper = 1, lean = 0) {
    add('glass', x, y, z, w, h, d, 'chamfer', taper, lean);
    const top = x + lean;
    add('louver', top, y + h - 5, z, w * taper + 1, 7, d * taper + 1, 'chamfer');
    add('accent', top, y + h + 2, z, w * taper, 1, d * taper, 'chamfer');
  }
  function mast(x: number, y: number, z: number, h: number) {
    add('steel', x, y, z, 3, h, 3, 'round', 0.32);
    add('red', x, y + h, z, 1.8, 2, 1.8);
    add('red', x, y + h * 0.63, z, 2, 1, 2);
  }
  function bank(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const u = x + i * 6;
      add('steel', u, y, z, 5, 5, 10);
      add('louver', u, y + 5, z, 4, 1, 9);
      add('lamp', u, y + 3, z + 5.1, 2, 0.4, 0.3);
    }
  }
  const both = [-1, 1];
  if (model === 'span') {
    // Trussed, glazed passage from one tower core into the next.
    const center = CELL_SIZE / 2;
    add('passage', 0, -4, center, 12, 8, 112);
    for (const side of both) {
      add('steel', 0, side * 5 - 1, center, 16, 2, 112);
      // Recess the strip between projecting steel lips with mounting clips.
      add('accent', side * 8, -5.7, center, 0.32, 0.6, 110);
      for (const y of [-5.81, -5.1]) add('steel', side * 8.05, y, center, 0.42, 0.11, 110);
      for (let i = -5; i <= 5; i++) add('steel', side * 8.15, -5.83, center + 10.8 * i, 0.32, 0.88, 0.18);
      for (let i = 0; i < 10; i++) {
        add(
          'steel',
          side * 6.6,
          -7.5,
          center + (i - 4.5) * 11,
          1,
          15,
          1,
          'box',
          1,
          0,
          (i % 2 ? 1 : -1) * 0.83,
        );
      }
      add('red', side * 8, 4, center, 1, 1, 2);
    }
    for (let i = -4; i <= 4; i++) add('lamp', 0, -6.2, center + i * 11, 8, 0.35, 0.8);
    return parts;
  }
  if (model === 'service') {
    add('louver', 0, 0, 0.4, 8, 100, 1);
    for (const side of both) {
      add('steel', side * 3.8, 0, 1.1, 0.8, 100, 1.6);
      add('steel', side * 1.6, 0, 1.6, 1.5, 100, 1.5, 'round');
    }
    for (let y = 2; y < 100; y += 16) {
      add('steel', 0, y, 1, 9, 1, 3.8);
      add('amber', 0, y + 0.2, 3, 3, 0.45, 0.25);
    }
    return parts;
  }
  // Common transfer podium and reinforced entrance.
  tower(0, 0, 0, 116, 72, 112);
  for (const side of both) {
    add('steel', side * 49, 0, 0, 9, 81, 90);
    add('louver', side * 54, 25, 0, 3, 36, 68);
    add('lamp', side * 54, 63, 0, 2, 0.7, 64);
    add('steel', 0, 6, side * 56, 90, 9, 3);
    add('accent', 0, 15, side * 56, 78, 1, 2);
  }
  if (model === 'needle') {
    // A broad buttressed shoulder, then a leaning, faceted blade.
    tower(0, 75, 0, 94, 283, 88);
    tower(0, 361, 0, 88, 254, 80, 0.79, -5);
    tower(-5, 618, 0, 69, 316, 62, 0.32, -18);
    tower(-23, 937, 0, 21, 89, 19, 0.14, -6);
    mast(-29, 1029, 0, 46);
    for (const s of both) {
      add('steel', s * 44, 75, 0, 13, 390, 49, 'chamfer', 0.65, -4);
      add('accent', s * 47, 90, 0, 8, 362, 2, 'box', 0.67, -4);
      add('steel', -10, 359, s * 33, 13, 312, 17, 'box', 0.56, -10);
      add('accent', -10, 363, s * 41, 1.6, 254, 2, 'box', 0.55, -8);
      for (let i = 0; i < 5; i++) add('lamp', s * 48, 300 + i * 4, 0, 6, 1, 30);
      add('red', -20, 671, s * 33, 2.4, 2, 3);
    }
    bank(20, 361, 30, 3);
  } else if (model === 'gateway') {
    tower(0, 75, 0, 101, 277, 88);
    for (const side of both) {
      const h = side < 0 ? 474 : 368;
      tower(side * 31, 355, 0, 39, h, 71);
      tower(side * 31, 358 + h, -5, 30, 26, 47);
      mast(side * 31, h + 387, 0, side < 0 ? 88 : 52);
      for (const z of both) {
        add('steel', side * 43, 90, z * 33, 6, h + 260, 9);
        add('red', side * 43, h + 333, z * 38, 4, 14, 1);
        for (let i = 0; i < 3; i++) add('accent', side * (27 + i * 4), 375, z * 36, 1, h - 46, 1);
      }
      add('louver', side * 31, 536, 0, 42, 18, 73, 'chamfer');
    }
    for (const y of [451, 650]) {
      add('glass', 0, y, 0, 33, 19, 32);
      add('lamp', 0, y - 1, 0, 27, 1, 33);
    }
  } else if (model === 'terraces') {
    for (let i = 0; i < 5; i++) {
      const y = 75 + i * 69,
        w = 98 - i * 9;
      tower(i % 2 ? -6 : 3, y, 0, w, 66, w);
      for (const s of both) add('steel', s * 17, y, (s * w) / 2, 4, 67, 4);
    }
    tower(-9, 420, -5, 32, 34, 32);
    mast(-11, 457, -5, 55);
    bank(-11, 420, 19, 5);
  } else {
    const refinery = model === 'refinery';
    tower(0, 75, 9, 58, 102, 61);
    add('louver', 0, 121, 9, 60, 15, 63, 'chamfer');
    bank(-12, 180, 25, 5);
    for (const s of both) {
      const x = s * 42;
      for (let i = 0; i < 3; i++) {
        const z = 34 - i * 33;
        const h = refinery ? 126 + i * 45 : 54 + i * 18;
        add('steel', x, 75, z, 22, h, 22, 'round', 0.8);
        for (let j = 0; j < 4; j++)
          add('louver', x, 85 + (j * (h - 15)) / 4, z, 23 - j, h * 0.052, 23 - j, 'round');
        add('amber', x, 75 + h, z, 19, 1.5, 19, 'round');
        add('steel', x, 76.5 + h, z, 17, 4, 17, 'round', 0.5);
        if (refinery) {
          add('louver', x, 80 + h, z, 8, 51, 8, 'round', 0.74);
          add('red', x, 128 + h, z, 7, 2, 7, 'round');
          add('steel', x, 92 + h, z, 11, 2, 11, 'round');
          add('lamp', x, 94 + h, z, 10, 0.5, 10, 'round');
        }
        add('steel', s * 27, 104, z, 29, 4, 4);
        add('amber', s * 27, 108, z, 26, 0.5, 1.5);
      }
      // A maintenance gallery connects the three vessels on each side.
      for (const y of refinery ? [116, 188] : [112]) {
        add('steel', s * 52, y, 1, 6, 1.4, 78);
        add('steel', s * 55, y + 3, 1, 0.35, 0.4, 78);
        for (let i = -4; i <= 4; i++) {
          add('steel', s * 55, y + 1, 1 + i * 9, 0.4, 2, 0.4);
          add('lamp', s * 55, y + 0.3, 1 + i * 9, 0.5, 0.5, 1.5);
        }
      }
      for (let j = 0; j < 4; j++) {
        add('steel', s * (12 + j * 4), 75, 41, 3, 93, 3, 'round');
        add('amber', s * (12 + j * 4), 145, 41, 3.4, 1, 3.4);
      }
    }
    mast(0, 180, -6, 57);
  }
  return parts;
}
