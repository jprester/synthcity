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
import { roadsAt } from './roads.ts';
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

// Rain fronts: a low-frequency field drifting with the wind, from light
// rain (0.5) to downpour (1). The same place at the same world time always has
// the same rain.
export const RAIN_FRONT_SIZE = 1500; // lattice spacing (units)
const FRONT_DRIFT = 4; // wind multiple: fronts move faster than the drops drift

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(seed: Seed, x: number, z: number, salt: string): number {
  const ix = Math.floor(x),
    iz = Math.floor(z);
  const fx = smooth(x - ix),
    fz = smooth(z - iz);
  const v = (i: number, j: number) => hashFloat(seed, ix + i, iz + j, salt);
  const a = v(0, 0) + (v(1, 0) - v(0, 0)) * fx;
  const b = v(0, 1) + (v(1, 1) - v(0, 1)) * fx;
  return a + (b - a) * fz;
}

export function rainFront(seed: Seed, x: number, z: number, time: number): number {
  const [wx, wz] = rainWind(seed);
  const px = (x - wx * FRONT_DRIFT * time) / RAIN_FRONT_SIZE;
  const pz = (z - wz * FRONT_DRIFT * time) / RAIN_FRONT_SIZE;
  const n =
    0.7 * valueNoise(seed, px, pz, 'rain-front') + 0.3 * valueNoise(seed, px * 2.7, pz * 2.7, 'rain-squall');
  return 0.5 + 0.5 * smooth(Math.min(1, Math.max(0, (n - 0.25) / 0.5)));
}

// A tileable value-noise texture (R and G at two scales) for drifting mist.
export function mistNoise(seed: Seed, size = 64): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (const [channel, cells, salt] of [
    [0, 8, 'mist-coarse'],
    [1, 21, 'mist-fine'],
  ] as const) {
    const lattice = (i: number, j: number) => hashFloat(seed, i % cells, j % cells, salt);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells,
          v = (y / size) * cells;
        const i = Math.floor(u),
          j = Math.floor(v);
        const fx = smooth(u - i),
          fz = smooth(v - j);
        const a = lattice(i, j) + (lattice(i + 1, j) - lattice(i, j)) * fx;
        const b = lattice(i, j + 1) + (lattice(i + 1, j + 1) - lattice(i, j + 1)) * fx;
        data[(y * size + x) * 4 + channel] = Math.round((a + (b - a) * fz) * 255);
      }
    }
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return data;
}

// Steam from manholes and street grates. Per city cell, each of its two
// streets may get one vent, away from the intersection. Industrial
// districts vent most and hardest.
export interface SteamVent {
  x: number;
  z: number;
  strength: number; // 0..1: plume size and opacity
  phase: number; // 0..1: animation offset
}

const STEAM_CHANCE: Record<DistrictKind, number> = {
  industrial: 0.75,
  neon: 0.35,
  downtown: 0.3,
  mixed: 0.22,
  residential: 0.15,
};

// (x, z): the cell corner. Its streets meet at (x - 12, z - 12).
export function steamVents(seed: Seed, x: number, z: number, district: DistrictKind): SteamVent[] {
  const vents: SteamVent[] = [];
  const decks = roadsAt(seed, x, z).filter((r) => r.height);
  for (const east of [false, true]) {
    // A plume would rise into an expressway deck.
    if (decks.some((r) => r.east === east)) continue;
    const axis = east ? 'east' : 'south';
    const h = (salt: string) => hashFloat(seed, x, z, axis, salt);
    if (h('steam-vent') >= STEAM_CHANCE[district]) continue;
    // Either side of the crossing, clear of the junction and its crosswalks.
    const along = (h('steam-side') < 0.5 ? -1 : 1) * (24 + 36 * h('steam-along'));
    // a manhole in one of the four lanes, or a grate at the kerb
    const lanes = [-8.4, -5.4, -1.9, 1.9, 5.4, 8.4];
    const across = lanes[Math.floor(h('steam-lane') * lanes.length)];
    const road = (east ? z : x) - ROAD_WIDTH / 2;
    const crossing = (east ? x : z) - ROAD_WIDTH / 2;
    const strength = (district === 'industrial' ? 0.65 : 0.35) + 0.35 * h('steam-strength');
    vents.push({
      x: east ? crossing + along : road + across,
      z: east ? road + across : crossing + along,
      strength,
      phase: h('steam-phase'),
    });
  }
  return vents;
}
