import { hashFloat, type Seed } from '../hash.ts';
import { CELL_SIZE, ROAD_WIDTH } from './world.ts';

// The asphalt occupies 20 m of the 24 m right of way. Sidewalks extend
// into the remaining 2 m on either side.
export const ROAD_HALF = 10;
export const STREET_HEIGHT = 0.08;

export interface RoadSegment {
  x: number;
  z: number;
  east: boolean; // local +z points east after rotation
  height: number;
  start: number;
  end: number;
  phase: number;
  tint: number;
}

// One corridor per six streets. Even lines avoid the centre of the original
// tram hubs. Each axis has its own level, clear of the 20-unit flight lane.
export function roadsAt(seed: Seed, x: number, z: number): RoadSegment[] {
  const segments: RoadSegment[] = [];
  for (const east of [false, true]) {
    const axis = east ? 'east' : 'south';
    const line = (east ? z : x) / CELL_SIZE;
    const along = (east ? x : z) / CELL_SIZE;
    const group = Math.floor(line / 6);
    const highway = 6 * group + 2 * Math.floor(3 * hashFloat(seed, group, axis, 'express-line'));
    const base = {
      x: x - ROAD_WIDTH / 2,
      z: z - ROAD_WIDTH / 2,
      east,
      tint: hashFloat(seed, x, z, axis, 'pavement-light'),
    };
    // Ground traffic crosses each intersection in alternating waves. Keep
    // jitter constant along a street so the next tile continues the flow.
    segments.push({
      ...base,
      height: 0,
      start: 0,
      end: 0,
      phase: (east ? CELL_SIZE / 2 : 0) + 6 * (hashFloat(seed, line, axis, 'street-wave') - 0.5),
    });
    if (line === highway) {
      const offset = (i: number) => (hashFloat(seed, line, i, axis, 'express-bend') - 0.5) * 2;
      segments.push({
        ...base,
        height: east ? 26 : 11,
        start: offset(along),
        end: offset(along + 1),
        phase: hashFloat(seed, line, axis, 'express-wave') * CELL_SIZE,
      });
    }
  }
  return segments;
}
