// Parts shared by the armoured landmarks (monolith, machine): boxes and
// sloped prisms placed on a face, the alternating plate/belt floor schedule,
// and the street base with its shops.

import { lerpRange, type SurfaceRole } from '../buildingFamilies.ts';
import {
  FACES,
  faceFrame,
  inset,
  round,
  type Face,
  type PlanContext,
  type Prism,
  type Rect,
  type Solid,
  type Tier,
} from '../planContext.ts';

// A face's extent along its own axis: x on the front and back, z on the sides.
export const faceSpan = (r: Rect, face: Face): [number, number] =>
  face === 0 || face === 2 ? [r.x0, r.x1] : [r.z0, r.z1];

// The footprint of a box standing on a face, from o0 to o1 metres out.
export function onFace(r: Rect, face: Face, t0: number, t1: number, o0: number, o1: number): Rect {
  switch (face) {
    case 0:
      return { x0: t0, x1: t1, z0: r.z1 + o0, z1: r.z1 + o1 };
    case 1:
      return { x0: r.x1 + o0, x1: r.x1 + o1, z0: t0, z1: t1 };
    case 2:
      return { x0: t0, x1: t1, z0: r.z0 - o1, z1: r.z0 - o0 };
    case 3:
      return { x0: r.x0 - o1, x1: r.x0 - o0, z0: t0, z1: t1 };
  }
}

// A profile of (metres out of the face, height) extruded along the face.
export function facePrism(
  r: Rect,
  face: Face,
  t0: number,
  t1: number,
  profile: [number, number][],
  role: SurfaceRole,
  tag: string,
): Prism {
  const plane = [r.z1, r.x1, r.z0, r.x0][face];
  const sign = face < 2 ? 1 : -1;
  return {
    role,
    tag,
    axis: face === 0 || face === 2 ? 'x' : 'z',
    a0: t0,
    a1: t1,
    profile: profile.map(([o, y]) => [plane + sign * o, y]),
  };
}

export interface FloorBlock {
  first: number;
  end: number;
  belt: boolean; // a short glazed belt between two plated blocks
}

// Lays the shaft's floors: plated blocks with short lit belts between them.
export function plateSchedule(ctx: PlanContext, floors: number, block: [number, number]): FloorBlock[] {
  const { plan, h, fh, level } = ctx;
  const out: FloorBlock[] = [];
  for (let left = floors, i = 0; left > 0; i++) {
    const n = Math.round(lerpRange(block, h('block', i)));
    const plated = left - n < block[0] ? left : n;
    const first = plan.floors.length;
    for (let k = 0; k < plated; k++) level(fh, 'office');
    out.push({ first, end: first + plated, belt: false });
    left -= plated;
    if (left > 0) {
      const belt = Math.min(1 + Math.floor(h('belt', i) * 2), left - 1);
      if (belt > 0) {
        const b = plan.floors.length;
        for (let k = 0; k < belt; k++) level(fh, 'executive');
        out.push({ first: b, end: b + belt, belt: true });
        left -= belt;
      }
    }
  }
  return out;
}

export interface StreetBase {
  lot: Rect;
  lobby: Tier;
  low: Tier;
  high: Tier;
}

// Street base: a glazed ground floor and a few shop floors over the lot, then
// a plated plinth under the tower. Call before laying the shaft's floors.
export function streetBase(ctx: PlanContext, plinth: Rect): StreetBase {
  const { plan, spec, h, fh, pitch, level, addTier, addRun, addWall, zoneFor, parapet, solid } = ctx;
  const { width, depth } = ctx;
  const lobbyH = lerpRange(spec.lobbyHeight, h('lobby-h'));
  level(lobbyH, 'lobby');
  const lowFloors = 1 + Math.floor(h('base-low') * 2);
  const highFloors = 3 + Math.floor(h('base-high') * 3);
  for (let i = 0; i < lowFloors + highFloors; i++) level(round(fh * 1.1, 0.05), 'podium');
  const lot: Rect = { x0: -width / 2 + 3, x1: width / 2 - 3, z0: -depth / 2 + 3, z1: depth / 2 - 5 };
  const lobby = addTier('lobby', lot, 0, 1, 0);
  const low = addTier('podium', lot, 1, 1 + lowFloors, 0);
  const high = addTier('podium', plinth, 1 + lowFloors, 1 + lowFloors + highFloors, 0);
  zoneFor(0, 1, 'lobby', 1, 0.7);
  zoneFor(1, lowFloors + highFloors, 'podium', 0.3 + 0.3 * h('podium-busy'), 0.75);
  const shopPitch = Math.max(5.5, pitch * 2);
  for (const face of FACES) {
    if (face === 2 || !addRun(lobby, face, 'lobby', shopPitch, 0.02, 1.4, 1.4))
      addWall(lobby, face, 'concrete');
    if (face === 2 || !addRun(low, face, 'podium', shopPitch / 2, 0.9, 0.9, 2))
      addWall(low, face, 'concrete');
    addWall(high, face, 'plate');
  }
  // the entrance, in the bay nearest the middle of the front
  const run = plan.runs.find((r) => r.tier === lobby.id && r.face === 0)!;
  const u = run.margin + (Math.floor(run.bays / 2) + 0.5) * run.pitch;
  const ew = run.pitch - 1.2;
  const ch = Math.min(lobbyH - 2, 5);
  plan.entrance = { face: 0, u, width: ew, height: ch };
  const x = faceFrame(lot, 0).origin[0] + u;
  solid({
    role: 'metal',
    tag: 'canopy',
    x0: x - ew / 2 - 3,
    x1: x + ew / 2 + 3,
    y0: ch,
    y1: ch + 0.5,
    z0: lot.z1 - 0.3,
    z1: lot.z1 + 4.5,
    top: 'roof',
    bottom: true,
  });
  plan.decks.push({ tier: low.id, rect: lot, y: low.y1 });
  parapet(lot, low.y1, 1.1, [true, true, true, true], 'parapet', 'concrete');
  plan.decks.push({ tier: high.id, rect: high.rect, y: high.y1 });
  parapet(high.rect, high.y1, 1.1, [true, true, true, true], 'parapet', 'plate');
  // floodlights along the plinth's foot
  for (const face of [0, 1, 3] as const) {
    const [t0, t1] = faceSpan(plinth, face);
    const n = Math.max(2, Math.round((t1 - t0) / 14));
    for (let i = 0; i < n; i++) {
      const t = t0 + ((i + 0.5) / n) * (t1 - t0);
      solid({
        role: 'lamp',
        tag: 'floodlight',
        ...onFace(plinth, face, t - 0.5, t + 0.5, 0, 0.25),
        y0: low.y1 + 3,
        y1: low.y1 + 3.18,
        bottom: true,
      });
    }
  }
  return { lot, lobby, low, high };
}

// A mast with a beacon on a roof at height y.
export function mast(ctx: PlanContext, x: number, z: number, y: number, height: number, phase: number): void {
  const box = (r: number, y0: number, y1: number, role: SurfaceRole, tag: string): Solid => ({
    role,
    tag,
    x0: x - r,
    x1: x + r,
    z0: z - r,
    z1: z + r,
    y0,
    y1,
  });
  ctx.solid(box(0.9, y, y + 1.8, 'metal', 'mast-plinth'));
  ctx.solid(box(0.35, y + 1.8, y + height * 0.5, 'frame', 'mast'));
  ctx.solid(box(0.18, y + height * 0.5, y + height, 'frame', 'mast'));
  ctx.plan.beacons.push({ x, y: y + height + 0.3, z, phase });
}

// Rooftop plant on the two base decks, clear of everything in keepOut.
export function basePlant(ctx: PlanContext, base: StreetBase, keepOut: Rect[]): void {
  ctx.placePlant(inset(base.high.rect, 2.5), base.high.y1, 14, 1, keepOut);
  ctx.placePlant(inset(base.lot, 2.5), base.low.y1, 22, 2, [...keepOut, base.high.rect]);
}
