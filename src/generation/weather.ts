// Rain: plain data from the seed and world position. The renderer
// (src/rendering/rain.ts) turns it into streaks.
//
// Drops are a seeded lattice in world space. Each drop repeats every
// `box` units on every axis, and the shader wraps it into the box
// around the camera. A drop therefore has one world position for a given
// time, however the camera got there (streaming, teleports, respawns),
// and no cells need recycling.

import { hashFloat, hashRandom, type Seed } from '../hash.ts';
import { landmarkAt } from './architecture.ts';
import type { DistrictKind } from './districts.ts';
import { NEIGHBOURHOOD_SIZE } from './districts.ts';
import { CELL_SIZE, ROAD_WIDTH } from './world.ts';

export interface RainLayer {
  box: number; // wrap period and box width around the camera
  count: number;
  minDistance: number; // fade in from here (the nearer layer covers the inside)
}

// The near layer carries the long, visible streaks. Wider, sparser layers
// add depth; their drops thin to single pixels against lit facades.
export const RAIN_LAYERS: readonly RainLayer[] = [
  { box: 44, count: 9000, minDistance: 0 },
  { box: 100, count: 14000, minDistance: 17 },
  { box: 220, count: 16000, minDistance: 42 },
];

// Fall speed (units per second, about metres) and per-drop variation.
export const RAIN_FALL_SPEED = 13;

// x, y, z in [0, 1) of the layer box, and w: a per-drop value in [0, 1)
export function rainDrops(seed: Seed, layer: number, count: number): Float32Array {
  const random = hashRandom(seed, layer, 'rain-drops');
  const data = new Float32Array(count * 4);
  for (let i = 0; i < data.length; i++) data[i] = random();
  return data;
}

// Where a drop is at `time`, wrapped into the box around the camera. The
// rain vertex shader computes the same thing per vertex; this is its
// reference for tests. drop: four values from rainDrops.
export function rainDropPosition(
  drop: ArrayLike<number>,
  box: number,
  time: number,
  wind: [number, number],
  camera: { x: number; y: number; z: number },
): [number, number, number] {
  const speed = RAIN_FALL_SPEED * (0.82 + 0.36 * drop[3]);
  const world = [
    drop[0] * box + wind[0] * time,
    drop[1] * box - speed * time,
    drop[2] * box + wind[1] * time,
  ];
  const c = [camera.x, camera.y, camera.z];
  // GLSL mod: x - box * floor(x / box), always in [0, box)
  return world.map((w, i) => {
    const r = w - c[i];
    return c[i] + (r - box * Math.floor(r / box)) - box / 2;
  }) as [number, number, number];
}

// Wind is constant per world, so every drop and every visit agrees.
export function rainWind(seed: Seed): [number, number] {
  const angle = hashFloat(seed, 'rain-wind-angle') * Math.PI * 2;
  const strength = 0.8 + 1.8 * hashFloat(seed, 'rain-wind-strength');
  return [Math.cos(angle) * strength, Math.sin(angle) * strength];
}

// Something rain cannot fall through: drops below `top` inside the
// rectangle are hidden. Rectangles are axis aligned (cx, cz, half widths).
export interface Shelter {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  top: number;
}

const EXPRESS_HALF_WIDTH = 7.8 + 1; // deck half width plus the largest bend

// Expressway decks within `radius` of (x, z), as strips along their axis.
// Mirrors roadsAt: one line per group of six streets and axis.
function expressways(seed: Seed, x: number, z: number, radius: number): Shelter[] {
  const shelters: Shelter[] = [];
  for (const east of [false, true]) {
    const axis = east ? 'east' : 'south';
    const across = east ? z : x;
    const first = Math.floor((across - radius) / CELL_SIZE);
    const last = Math.floor((across + radius) / CELL_SIZE) + 1;
    for (let line = first; line <= last; line++) {
      const group = Math.floor(line / 6);
      const highway = 6 * group + 2 * Math.floor(3 * hashFloat(seed, group, axis, 'express-line'));
      if (line !== highway) continue;
      const centre = line * CELL_SIZE - ROAD_WIDTH / 2;
      if (Math.abs(centre - across) > radius + EXPRESS_HALF_WIDTH) continue;
      const top = east ? 26 : 11;
      shelters.push(
        east
          ? { cx: x, cz: centre, hx: radius * 2, hz: EXPRESS_HALF_WIDTH, top }
          : { cx: centre, cz: z, hx: EXPRESS_HALF_WIDTH, hz: radius * 2, top },
      );
    }
  }
  return shelters;
}

// Skybridges between landmark lots (the 'span' structure: 16 wide and
// 112 long, centred over the street between the two lots).
function skybridges(
  seed: Seed,
  x: number,
  z: number,
  radius: number,
  districtAt: (x: number, z: number) => DistrictKind,
): Shelter[] {
  const shelters: Shelter[] = [];
  const n0x = Math.floor((x - radius) / NEIGHBOURHOOD_SIZE) * NEIGHBOURHOOD_SIZE;
  const n0z = Math.floor((z - radius) / NEIGHBOURHOOD_SIZE) * NEIGHBOURHOOD_SIZE;
  for (let u = n0x; u <= x + radius; u += NEIGHBOURHOOD_SIZE) {
    for (let v = n0z; v <= z + radius; v += NEIGHBOURHOOD_SIZE) {
      // Only the first lot owns spans. Scan the neighbourhood's lots for it.
      const district = districtAt(u, v);
      if (district === 'mixed') continue;
      for (let cx = u; cx < u + NEIGHBOURHOOD_SIZE; cx += CELL_SIZE) {
        for (let cz = v; cz < v + NEIGHBOURHOOD_SIZE; cz += CELL_SIZE) {
          for (const p of landmarkAt(seed, cx, cz, district)) {
            if (p.model !== 'span') continue;
            const sx = Math.sin(p.yaw),
              sz = Math.cos(p.yaw);
            const along = Math.abs(sx) > 0.5;
            shelters.push({
              cx: p.x + sx * (CELL_SIZE / 2),
              cz: p.z + sz * (CELL_SIZE / 2),
              hx: along ? 56 : 8,
              hz: along ? 8 : 56,
              top: p.y + 5,
            });
          }
        }
      }
    }
  }
  return shelters.filter((s) => Math.abs(s.cx - x) < radius + s.hx && Math.abs(s.cz - z) < radius + s.hz);
}

// Everything that shelters the street within `radius` of (x, z). Only
// Cinematic Night has decks and skybridges, so pass districtAt only there.
export function sheltersNear(
  seed: Seed,
  x: number,
  z: number,
  radius: number,
  districtAt?: (x: number, z: number) => DistrictKind,
): Shelter[] {
  const shelters = expressways(seed, x, z, radius);
  if (districtAt) shelters.push(...skybridges(seed, x, z, radius, districtAt));
  return shelters;
}
