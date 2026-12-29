// Where the monorail's trains are, for their sound. The same clock and maths
// as the shader that draws them (PLACE in src/rendering/monorail.ts).

import { pointOn, type SkywayPiece } from '../generation/skyways.ts';
import { MONORAIL, MONORAIL_FLOOR } from '../rendering/monorail.ts';

export interface TrainPosition {
  id: string; // of its track and place in the timetable, the same on every piece
  x: number;
  y: number;
  z: number;
}

const TRACK = 2.2; // the beams, off the viaduct's middle (SkywayKit.ts)

// the trains whose middle is on this piece
export function trainsOn(p: SkywayPiece, time: number): TrainPosition[] {
  if (p.style !== 'viaduct') return [];
  const trains: TrainPosition[] = [];
  const { headway, speed, cars, car } = MONORAIL;
  const behind = ((cars - 1) / 2) * car; // the train's middle, behind its first car
  for (const dir of [1, -1]) {
    const from = dir > 0 ? p.s : -(p.s + p.length);
    const gone = time * speed + (p.tint * 7 + dir * 0.27) * headway;
    for (let n = Math.ceil((from + behind - gone) / headway); ; n++) {
      const at = n * headway + gone - behind;
      if (at >= from + p.length) break;
      const { x, z } = pointOn(p, dir * at - p.s, dir * TRACK);
      trains.push({ id: `${p.tint}:${dir}:${n}`, x, y: p.y + MONORAIL_FLOOR + MONORAIL.height / 2, z });
    }
  }
  return trains;
}
