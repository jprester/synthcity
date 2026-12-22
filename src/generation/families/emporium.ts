// Commercial blocks built to carry advertising, as at a big city's busiest
// crossings: a ring of narrow department stores, game halls and food
// buildings, each with shops at street level. Their street faces are one of
//   showcase: a few glazed showroom floors, blank wall above laid out as framed
//     screens and posters
//   tenants:  glass all the way up, with a column of projecting tenant signs
//   header:   glass, a blank top storey and a billboard over the roof's edge
// The places for ads are part of the plan (adBays), so every frame is real
// structure and no ad ever covers a window. signs.ts chooses what they show.

import { intRange, lerpRange } from '../buildingFamilies.ts';
import {
  FACES,
  TOWER_LIMIT,
  faceAlong,
  faceFrame,
  faceNormal,
  finishBounds,
  inset,
  type AdBay,
  type BuildingPlan,
  type Face,
  type PlanContext,
  type Rect,
  type Tier,
} from '../planContext.ts';

type Front = 'showcase' | 'tenants' | 'header';

interface Store {
  rect: Rect;
  streets: Face[]; // one, or two on a corner
  floors: number;
  front: Front;
}

// the shapes a frame may have (width / height), matching the art's
const SHAPES = [2.35, 1.5, 1.5, 1, 0.67, 0.56, 0.34];
const FRAME = 0.35; // how far a frame stands out of its wall
const GAP = 0.8; // between frames
const LARGEST = 24; // a frame's long side

export function planEmporium(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, overrides, width, depth } = ctx;
  const { solid, level, addTier, addRun, addWall, zoneFor, band, parapet, placePlant } = ctx;

  /*----- layout: a ring of stores round a low hall -----*/

  const P: Rect = { x0: -width / 2 + 4, x1: width / 2 - 4, z0: -depth / 2 + 4, z1: depth / 2 - 5 };
  // under towers the ring is shallow and the hall's roof is their deck
  const D = Math.min(lerpRange([19, 25], h('depth')), 0.27 * Math.min(width, depth));
  const hall: Rect = overrides.towerBase
    ? { x0: -TOWER_LIMIT, x1: TOWER_LIMIT, z0: -TOWER_LIMIT, z1: TOWER_LIMIT }
    : inset(P, D);
  const F = Math.max(3, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  const cuts = (a: number, b: number, key: number): number[] => {
    const n = Math.max(1, Math.round((b - a) / lerpRange([17, 27], h('stores', key))));
    const weights = Array.from({ length: n }, (_, i) => 0.75 + 0.5 * h('store-width', key, i));
    const total = weights.reduce((s, w) => s + w, 0);
    const out = [a];
    for (const w of weights) out.push(out[out.length - 1] + ((b - a) * w) / total);
    out[n] = b;
    return out;
  };
  const stores: Store[] = [];
  const add = (rect: Rect, streets: Face[]) => {
    const k = stores.length;
    const roll = h('front', k);
    stores.push({
      rect,
      streets,
      floors: Math.max(3, Math.min(F, Math.round(F * (0.55 + 0.55 * h('store-floors', k))))),
      // corners are the best sites: always screens
      front: streets.length > 1 || roll < 0.42 ? 'showcase' : roll < 0.72 ? 'tenants' : 'header',
    });
  };
  for (const [face, z0, z1] of [
    [0, hall.z1, P.z1],
    [2, P.z0, hall.z0],
  ] as const) {
    const xs = cuts(P.x0, P.x1, face);
    for (let i = 0; i + 1 < xs.length; i++) {
      const streets: Face[] = [face];
      if (i === 0) streets.push(3);
      if (i + 2 === xs.length) streets.push(1);
      add({ x0: xs[i], x1: xs[i + 1], z0, z1 }, streets);
    }
  }
  for (const [face, x0, x1] of [
    [1, hall.x1, P.x1],
    [3, P.x0, hall.x0],
  ] as const) {
    const zs = cuts(hall.z0, hall.z1, face);
    for (let i = 0; i + 1 < zs.length; i++) add({ x0, x1, z0: zs[i], z1: zs[i + 1] }, [face]);
  }

  /*----- levels, always busy -----*/

  const groundH = lerpRange(spec.lobbyHeight, h('ground-h'));
  level(groundH, 'lobby');
  const top = Math.max(...stores.map((s) => s.floors));
  for (let i = 1; i < top; i++) level(fh, 'podium');
  zoneFor(0, 1, 'lobby', 1, 0.5);
  zoneFor(1, top - 1, 'podium', 0.8, lerpRange(spec.occupancy.warmth, h('warmth')));

  /*----- stores -----*/

  const bays: AdBay[] = (plan.adBays = []);
  // a box on a face: u0..u1 along it, o0..o1 out of it
  const onFace = (t: Tier, face: Face, u0: number, u1: number, o0: number, o1: number): Rect => {
    const { origin } = faceFrame(t.rect, face);
    const [ax, az] = faceAlong(face);
    const [nx, nz] = faceNormal(face);
    const xs = [origin[0] + ax * u0 + nx * o0, origin[0] + ax * u1 + nx * o1];
    const zs = [origin[1] + az * u0 + nz * o0, origin[1] + az * u1 + nz * o1];
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  const bay = (
    kind: AdBay['kind'],
    t: Tier,
    face: Face,
    u0: number,
    u1: number,
    o: number,
    y0: number,
    y1: number,
    base?: number,
  ) => {
    const { origin } = faceFrame(t.rect, face);
    const [ax, az] = faceAlong(face);
    const [nx, nz] = faceNormal(face);
    // signs.ts measures along the tangent [-n.z, n.x], against `along`
    const s = -nz * origin[0] + nx * origin[1];
    const d = nx * origin[0] + nz * origin[1] + o;
    const dir = -nz * ax + nx * az;
    const [s0, s1] = [s + dir * u0, s + dir * u1];
    bays.push({ kind, rect: { n: [nx, nz], d, s0: Math.min(s0, s1), s1: Math.max(s0, s1), y0, y1 }, base });
  };

  // Lays frames out over a blank wall: the best-fitting shape goes in one end,
  // the rest of the wall is split off and filled the same way.
  const frames = (
    t: Tier,
    face: Face,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    key: number,
    nth = 1,
  ) => {
    const [w, hh] = [u1 - u0, y1 - y0];
    if (w < 3 || hh < 3.2 || nth > 24) return;
    const fits = SHAPES.map((shape) => {
      const fw = Math.min(w, hh * shape, LARGEST, LARGEST * shape);
      return { fw, fh: fw / shape };
    }).filter((f) => f.fh >= 3 && f.fw >= 2.4);
    if (!fits.length) return;
    fits.sort((a, b) => b.fw * b.fh - a.fw * a.fh);
    const f = fits[Math.floor(h('frame', key, nth) ** 1.6 * Math.min(4, fits.length))];
    const across = w - f.fw >= hh - f.fh; // which way the wall is left over
    const rest = across ? w - f.fw - GAP : hh - f.fh - GAP;
    const filled = rest >= 3.2;
    const flip = h('frame-end', key, nth) < 0.5;
    let a = u0 + (w - f.fw) / 2;
    let b = y0 + (hh - f.fh) / 2;
    if (filled && across) a = flip ? u1 - f.fw : u0;
    if (filled && !across) b = flip ? y0 : y1 - f.fh;
    solid({
      role: 'frame',
      tag: 'ad-frame',
      ...onFace(t, face, a, a + f.fw, 0, FRAME),
      y0: b,
      y1: b + f.fh,
      bottom: true,
    });
    bay('frame', t, face, a, a + f.fw, FRAME, b, b + f.fh);
    if (!filled) return;
    if (across)
      frames(t, face, flip ? u0 : u0 + f.fw + GAP, flip ? u1 - f.fw - GAP : u1, y0, y1, key, nth * 2);
    else frames(t, face, u0, u1, flip ? y0 + f.fh + GAP : y0, flip ? y1 : y1 - f.fh - GAP, key, nth * 2);
  };

  stores.forEach((s, k) => {
    const street = (f: Face) => s.streets.includes(f);
    const ground = addTier('lobby', s.rect, 0, 1, k + 1);
    const pitch = 3.6 + 1.2 * h('shop-pitch', k);
    for (const face of FACES)
      if (!(street(face) && addRun(ground, face, 'podium', pitch, 0.1, Math.max(1, groundH - 4), 0.6)))
        addWall(ground, face, 'concrete');
    band(s.rect, 0.2, ground.y1 - 0.8, ground.y1 + 0.15, 'fascia', 'metal');

    // glazed floors, then blank ones
    const upper = s.floors - 1;
    const blank =
      s.front === 'tenants' ? 0 : s.front === 'header' ? 1 : Math.max(1, upper - (upper > 5 ? 2 : 1));
    const glazed = upper - blank;
    let roof = ground;
    if (glazed) {
      roof = addTier('section', s.rect, 1, 1 + glazed, k + 1);
      for (const face of FACES)
        if (!(
          street(face) &&
          addRun(
            roof,
            face,
            'podium',
            2.6 + 0.6 * h('pitch', k),
            0.35,
            0.5,
            s.front === 'tenants' ? 1.6 : 0.8,
          )
        ))
          addWall(roof, face, 'concrete');
      const { y0, y1, rect: r } = roof;
      if (s.front === 'tenants')
        for (const face of s.streets) {
          // the tenants' signs, one over another on the pier at one end
          const { length } = faceFrame(r, face);
          const u = h('tenants-end', k, face) < 0.5 ? 0.8 : length - 0.8;
          const n = Math.max(1, Math.round((y1 - y0 - 1) / 5.4));
          const step = (y1 - y0 - 1) / n;
          for (let i = 0; i < n; i++) {
            const [a, b] = [y0 + 0.7 + i * step, y0 + 0.7 + (i + 1) * step - 0.5];
            for (const y of [a - 0.12, b])
              solid({
                role: 'frame',
                tag: 'ad-arm',
                ...onFace(roof, face, u - 0.12, u + 0.12, 0, 1.9),
                y0: y,
                y1: y + 0.12,
                bottom: true,
                detail: 1,
              });
            bay('blade', roof, face, u, u, 0, a, b);
          }
        }
    }
    if (blank) {
      roof = addTier('section', s.rect, 1 + glazed, s.floors, k + 1);
      for (const face of FACES) addWall(roof, face, street(face) ? 'metal' : 'concrete');
      band(s.rect, 0.12, roof.y0 - 0.15, roof.y0 + 0.2, 'ad-sill', 'frame');
      for (const face of s.streets) {
        const { length } = faceFrame(s.rect, face);
        frames(roof, face, 1, length - 1, roof.y0 + 0.5, roof.y1 - 0.5, k * 4 + face);
      }
    }

    /*----- roof -----*/

    const y = roof.y1;
    plan.decks.push({ tier: roof.id, rect: s.rect, y });
    parapet(s.rect, y, 0.9, [true, true, true, true], 'parapet', 'concrete');
    const keepOut: Rect[] = [];
    // a billboard over the street, set back behind the parapet
    const face = s.streets[Math.floor(h('board-face', k) * s.streets.length)];
    const { length } = faceFrame(s.rect, face);
    if (length > 11 && (s.front === 'header' || h('board', k) < 0.4)) {
      const w = Math.min(length - 3, 20);
      const tall = Math.min(w / (h('board-shape', k) < 0.6 ? 2.35 : 1.5), 10);
      const u = length / 2;
      bay('roof', roof, face, u - w / 2, u + w / 2, -1.6, y + 1.8, y + 1.8 + tall, y);
      keepOut.push(onFace(roof, face, u - w / 2, u + w / 2, -5.5, 0));
    }
    placePlant(inset(s.rect, 1.2), y, 5, k, keepOut);
  });

  /*----- the hall behind them -----*/

  const deck = addTier('lobby', hall, 0, Math.min(2, top), stores.length + 1);
  for (const face of FACES) addWall(deck, face, 'concrete');
  plan.decks.push({ tier: deck.id, rect: hall, y: deck.y1 });
  if (!overrides.towerBase) placePlant(inset(hall, 2), deck.y1, 10, 99, []);
  plan.entrance = { face: 0, u: (P.x1 - P.x0) / 2, width: 4, height: 3.3 };

  finishBounds(plan);
  return plan;
}
