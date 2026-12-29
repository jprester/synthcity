import { boxOf, type SkywayPiece } from './skyways.ts';
import { CELL_SIZE } from './world.ts';

// One metre per texel, snapped to world coordinates. A half-width of 152
// covers the largest rain layer (110) plus a 38 m shelter update step.
export const COVER_SIZE = 2 * CELL_SIZE;
export const SHELTER_STEP = CELL_SIZE / 4;
export type SkywaysAt = (x: number, z: number) => readonly SkywayPiece[];

export function skyCover(heights: Float32Array, originX: number, originZ: number, piecesAt: SkywaysAt): void {
  heights.fill(0);
  // Bridges belong to an adjacent block and viaduct sections to the
  // block containing their midpoint. Include the border on both sides.
  const west = Math.floor(originX / CELL_SIZE) * CELL_SIZE;
  const north = Math.floor(originZ / CELL_SIZE) * CELL_SIZE;
  for (let x = west - CELL_SIZE; x < originX + COVER_SIZE + CELL_SIZE; x += CELL_SIZE)
    for (let z = north - CELL_SIZE; z < originZ + COVER_SIZE + CELL_SIZE; z += CELL_SIZE)
      for (const p of piecesAt(x, z)) rasterize(heights, originX, originZ, p);
}

function rasterize(heights: Float32Array, ox: number, oz: number, p: SkywayPiece): void {
  const b = boxOf(p);
  const cos = Math.cos(p.heading),
    sin = Math.sin(p.heading);
  const k = p.curve;
  // Match buildTube and buildTruss in SkywayKit. An open deck still
  // shelters everything below its walking surface.
  const half = p.half + (p.style === 'tube' ? 0.25 : 0);
  const ceiling = p.style === 'tube' ? 4 : p.style === 'truss' ? 4.24 : 0;
  const roofHalf = p.style === 'truss' ? p.half * 0.72 : half;
  for (let j = Math.max(0, Math.floor(b.z0 - oz)); j < Math.min(COVER_SIZE, b.z1 - oz); j++) {
    for (let i = Math.max(0, Math.floor(b.x0 - ox)); i < Math.min(COVER_SIZE, b.x1 - ox); i++) {
      // Inverse of pointOn. Test the arc itself so the inside of a bend stays wet.
      const dx = ox + i + 0.5 - p.x,
        dz = oz + j + 0.5 - p.z;
      const x = dx * cos - dz * sin,
        z = dx * sin + dz * cos;
      const along = k ? Math.atan2(k * z, 1 - k * x) / k : z;
      if (along < -1e-6 || along > p.length + 1e-6) continue;
      const aside = Math.abs(k ? (1 - Math.hypot(1 - k * x, k * z)) / k : x);
      if (aside > half) continue;
      // The truss roof has an open slot along either edge.
      const roof = aside <= roofHalf ? ceiling : 0;
      const index = j * COVER_SIZE + i;
      heights[index] = Math.max(heights[index], p.y + roof);
    }
  }
}
