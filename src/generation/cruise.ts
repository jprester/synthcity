// The cruise route: an endless, seeded walk along the streets for the camera
// to drift along. Pure maths: a position and heading by distance travelled.
//
// The route is made of legs, each straight along a street for a few blocks,
// joined by rounded corners inside the crossings. Between corners the camera
// may climb or sink to another height.

import { hashFloat, type Seed } from '../hash.ts';
import { isOpenStreet } from './skyways.ts';
import { CELL_SIZE, ROAD_WIDTH } from './world.ts';

const RADIUS = 26; // of a corner; the largest that keeps clear of the blocks
const ARC = (Math.PI / 2) * RADIUS;
const MARGIN = 60; // level flight before and after a corner
// The two storeys it cruises in lie between the lanes of the flying traffic
// (traffic.ts), which keep to the middle of the street: 20-60, 220-260, 420-460,
// and between the bridges over it (skyways.ts). It changes between them only
// over streets without bridges.
export const LOW = [96, 146] as const;
export const HIGH = [300, 385] as const;
// Climbing through the lanes in between, it moves aside by this much.
const ASIDE = 7;

export interface CruisePoint {
  x: number;
  y: number;
  z: number;
  heading: number; // radians; 0 along +z, a quarter turn along +x
  toCorner: number; // distance to the nearest corner
}

interface Leg {
  start: number; // distance along the route where it begins
  x: number; // the crossing it comes from
  z: number;
  dir: number; // quarter turns
  length: number; // of its straight part
  y0: number;
  y1: number;
  turn: 1 | -1; // at its end
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const clampTo = ([a, b]: readonly [number, number], y: number) => Math.min(Math.max(y, a), b);
const FORWARD = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const;
const street = (n: number) => n * CELL_SIZE - ROAD_WIDTH / 2;

export class CruiseRoute {
  private legs: Leg[] = [];
  private count = 0;
  readonly startAt: number; // where along the route the given place is

  // Starts on the street nearest to (x, z) that runs closest to heading.
  constructor(
    readonly seed: Seed,
    x: number,
    y: number,
    z: number,
    heading = 0,
  ) {
    const dir = ((Math.round(heading / (Math.PI / 2)) % 4) + 4) % 4;
    const [fx, fz] = FORWARD[dir];
    const node = (v: number, f: number) => {
      const n = (v + ROAD_WIDTH / 2) / CELL_SIZE;
      return street(f > 0 ? Math.floor(n) : f < 0 ? Math.ceil(n) : Math.round(n));
    };
    const nx = node(x, fx);
    const nz = node(z, fz);
    const height = clampTo(y < 235 ? LOW : HIGH, y);
    this.push(nx, nz, dir, height);
    this.startAt = Math.max(0, (x - nx) * fx + (z - nz) * fz - RADIUS);
  }

  private push(x: number, z: number, dir: number, y0: number): void {
    const n = this.count++;
    const h = (purpose: string) => hashFloat(this.seed, n, 'cruise:' + purpose);
    const last = this.legs[this.legs.length - 1];
    const line = Math.round(((dir % 2 ? z : x) + ROAD_WIDTH / 2) / CELL_SIZE);
    const open = isOpenStreet(this.seed, dir % 2 ? 'x' : 'z', line);
    const storey = (open ? h('storey') < 0.55 : y0 < 235) ? LOW : HIGH;
    const changes = (storey === LOW) !== y0 < 235; // a long climb takes a longer leg
    this.legs.push({
      start: last ? last.start + last.length + ARC : 0,
      x,
      z,
      dir,
      length: Math.max(changes ? 6 : 4, 4 + Math.floor(h('blocks') * 6)) * CELL_SIZE - 2 * RADIUS,
      y0,
      y1: storey[0] + h('height') * (storey[1] - storey[0]),
      turn: h('turn') < 0.5 ? 1 : -1,
    });
  }

  // The place at a distance along the route. Distances may only fall behind
  // by about a leg: passed legs are dropped.
  at(s: number): CruisePoint {
    for (;;) {
      const last = this.legs[this.legs.length - 1];
      if (s < last.start + last.length) break;
      const [fx, fz] = FORWARD[last.dir];
      const reach = last.length + 2 * RADIUS;
      this.push(last.x + fx * reach, last.z + fz * reach, (last.dir + last.turn + 4) % 4, last.y1);
      if (this.legs.length > 4) this.legs.shift();
    }
    const leg = this.legs.findLast((l) => s >= l.start) ?? this.legs[0];
    const [fx, fz] = FORWARD[leg.dir];
    const along = Math.max(0, s - leg.start);
    const heading = (leg.dir * Math.PI) / 2;
    if (along < leg.length) {
      const y = leg.y0 + (leg.y1 - leg.y0) * smooth(MARGIN, leg.length - MARGIN, along);
      const aside = ASIDE * smooth(192, 208, y) * (1 - smooth(272, 286, y));
      return {
        x: leg.x + fx * (along + RADIUS) - fz * aside,
        y,
        z: leg.z + fz * (along + RADIUS) + fx * aside,
        heading,
        toCorner: Math.min(along, leg.length - along),
      };
    }
    const a = (along - leg.length) / RADIUS;
    const [gx, gz] = FORWARD[(leg.dir + leg.turn + 4) % 4];
    const f = leg.length + RADIUS + RADIUS * Math.sin(a);
    const g = RADIUS * (1 - Math.cos(a));
    return {
      x: leg.x + fx * f + gx * g,
      y: leg.y1,
      z: leg.z + fz * f + gz * g,
      heading: heading + leg.turn * a,
      toCorner: 0,
    };
  }
}
