// Commercial low-rise: the shopping street. Rows of narrow shop buildings,
// one to four floors, line three sides of the block, each with a big lit
// shopfront and an awning; upper floors are karaoke boxes, clinics and
// workshops behind small windows, or blank walls for signs. Behind them,
// across a lit pedestrian lane, stands either a vaulted market hall with
// glazed walls or a parking deck. City blocks use the glazed hall as a
// podium for workshops instead. Billboards stand on some roofs.

import { podiumWings } from './infill.ts';
import { intRange, lerpRange, weighted, type SurfaceRole, type WindowKind } from '../buildingFamilies.ts';
import {
  faceFrame,
  finishBounds,
  inset,
  type BuildingPlan,
  type Face,
  type FacadeRun,
  type PlanContext,
  type Rect,
  type Tier,
  TOWER_LIMIT,
} from '../planContext.ts';

type Upper = 'windows' | 'signwall' | 'glass';

interface Shop {
  rect: Rect;
  floors: number;
  upper: Upper;
  street: Face; // the face on the street
  lane: Face | null; // the face on the inner lane
  ground?: Tier;
  top?: Tier;
}

export function planArcade(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, overrides, width, depth } = ctx;
  const { solid, level, addTier, zoneFor, addRun, addWall, parapet, band, railing, placePlant } = ctx;
  const box = (
    role: SurfaceRole,
    tag: string,
    r: Rect,
    y0: number,
    y1: number,
    detail = 0,
    top?: SurfaceRole,
  ) => solid({ role, tag, ...r, y0, y1, detail, top, bottom: y0 > 0.5 });

  /*----- layout -----*/

  const P: Rect = { x0: -width / 2 + 4, x1: width / 2 - 4, z0: -depth / 2 + 4, z1: depth / 2 - 5 };
  // under towers the shops are shallow, round a market hall whose roof is the deck
  const bare = !!overrides.towerBase;
  const D = bare ? P.z1 - TOWER_LIMIT : 12 + 4 * h('shop-depth'); // shop depth
  const lane = bare ? 0 : 6 + 3 * h('lane');
  const F = Math.max(1, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  const uppers: Upper[] = ['windows', 'signwall', 'glass'];
  const shops: Shop[] = [];
  const split = (a: number, b: number, key: string): number[] => {
    const cuts = [a];
    let x = a;
    for (let i = 0; b - x > 15; i++) {
      const step = 6 + 7 * h(key, i);
      // never leave a sliver: split the rest in two instead
      x += b - x - step < 7 ? (b - x) / 2 : step;
      cuts.push(x);
    }
    cuts.push(b);
    return cuts;
  };
  const add = (rect: Rect, street: Face, lane: Face | null) => {
    const k = shops.length;
    shops.push({
      rect,
      floors: Math.max(1, Math.min(F, Math.round(F * (0.35 + 0.75 * h('shop-floors', k))))),
      upper: uppers[Math.floor(h('upper', k) * uppers.length)],
      street,
      lane,
    });
  };
  // the front row runs the full width; the side rows run back to the street
  const xs = split(P.x0, P.x1, 'cut-front');
  for (let i = 0; i + 1 < xs.length; i++) add({ x0: xs[i], x1: xs[i + 1], z0: P.z1 - D, z1: P.z1 }, 0, 2);
  const zl = split(P.z0, P.z1 - D, 'cut-left');
  for (let i = 0; i + 1 < zl.length; i++) add({ x0: P.x0, x1: P.x0 + D, z0: zl[i], z1: zl[i + 1] }, 3, 1);
  const zr = split(P.z0, P.z1 - D, 'cut-right');
  for (let i = 0; i + 1 < zr.length; i++) add({ x0: P.x1 - D, x1: P.x1, z0: zr[i], z1: zr[i + 1] }, 1, 3);
  // the inner lot, across the lane
  const inner: Rect = { x0: P.x0 + D + lane, x1: P.x1 - D - lane, z0: P.z0, z1: P.z1 - D - lane };
  const hall = overrides.denseBlock || h('back') < 0.6;

  /*----- levels -----*/

  const groundH = lerpRange(spec.lobbyHeight, h('ground-h'));
  level(groundH, 'lobby');
  const maxFloors = Math.max(
    ...shops.map((s) => s.floors),
    bare ? 1 : overrides.denseBlock ? 7 + F : hall ? 2 : 4,
  );
  for (let i = 1; i < maxFloors; i++) level(fh, 'workshop');
  // room for billboards over the roofs
  level(fh, 'mechanical');
  level(fh, 'mechanical');
  const levels = plan.floors.length;

  /*----- tiers -----*/

  shops.forEach((s, k) => {
    s.ground = addTier('lobby', s.rect, 0, 1, k + 1, [0, 1, 2, 3], false);
    if (s.floors > 1) s.top = addTier('section', s.rect, 1, s.floors, k + 1, [0, 1, 2, 3], false);
  });
  const backStack = shops.length + 1;
  const back = addTier('lobby', inner, 0, 1, backStack, [0, 1, 2, 3], false);
  const deck = hall
    ? null
    : addTier('section', inner, 1, Math.min(4, maxFloors), backStack, [0, 1, 2, 3], false);
  // billboards on the street edge of some low roofs, as tiers of their shop
  const boards: Tier[] = [];
  shops.forEach((s, k) => {
    const t = s.top ?? s.ground!;
    const w = s.street === 0 ? s.rect.x1 - s.rect.x0 : s.rect.z1 - s.rect.z0;
    if (s.floors > 2 || w < 9 || h('board', k) > 0.45) return;
    const first = t.firstFloor + t.floors;
    if (first + 2 > levels) return;
    const r = s.rect;
    const bw = Math.min(w - 1.5, 12);
    const c = s.street === 0 ? (r.x0 + r.x1) / 2 : (r.z0 + r.z1) / 2;
    const rect: Rect =
      s.street === 0
        ? { x0: c - bw / 2, x1: c + bw / 2, z0: r.z1 - 2.2, z1: r.z1 - 1.6 }
        : s.street === 1
          ? { x0: r.x1 - 2.2, x1: r.x1 - 1.6, z0: c - bw / 2, z1: c + bw / 2 }
          : { x0: r.x0 + 1.6, x1: r.x0 + 2.2, z0: c - bw / 2, z1: c + bw / 2 };
    boards.push(addTier('core', rect, first, first + 2, k + 1, [0, 1, 2, 3], false));
  });

  /*----- occupancy: shops always lit, uppers busy and mixed -----*/

  zoneFor(0, 1, 'lobby', 1, 0.55);
  for (let f = 1; f < levels - 2;) {
    const n = Math.min(levels - 2 - f, intRange(spec.occupancy.groupFloors, h('group', f)));
    zoneFor(
      f,
      n,
      'workshop',
      weighted(spec.occupancy.busy, h('busy', f)),
      lerpRange(spec.occupancy.warmth, h('warmth', f)),
    );
    f += n;
  }
  zoneFor(levels - 2, 2, 'mechanical', 0, 0);

  /*----- facades -----*/

  const look: Record<Upper, { kind: WindowKind; pitch: number; sill: number; head: number; pier: number }> = {
    windows: { kind: 'workshop', pitch: 2.2, sill: 1, head: 0.7, pier: 0.8 },
    signwall: { kind: 'workshop', pitch: 2.2, sill: 1, head: 0.7, pier: 0.8 },
    glass: { kind: 'podium', pitch: 2.6, sill: 0.3, head: 0.45, pier: 0.6 },
  };
  for (const s of shops) {
    const L = look[s.upper];
    for (const face of [0, 1, 2, 3] as Face[]) {
      const open = face === s.street || face === s.lane;
      const g = s.ground!;
      // the shopfront: wide, tall, always lit; a smaller one on the lane
      const front =
        open &&
        addRun(
          g,
          face,
          face === s.street || h('lane-shop', s.rect.x0, s.rect.z0) < 0.7 ? 'lobby' : 'podium',
          face === s.street ? 3.6 + 2 * h('front-pitch', s.rect.x0, s.rect.z0) : 3.2,
          0.1,
          Math.max(1, groundH - 3.3),
          0.5,
        );
      if (!front) addWall(g, face, 'concrete');
      if (!s.top) continue;
      // a sign wall keeps its street face blank, for neon and posters
      const windows = open && !(s.upper === 'signwall' && face === s.street);
      if (!(windows && addRun(s.top, face, L.kind, L.pitch, L.sill, L.head, L.pier)))
        addWall(s.top, face, s.upper === 'glass' ? 'metal' : 'concrete');
    }
  }
  for (const b of boards) for (const face of b.faces) addWall(b, face, 'metal');
  const street = (b: Tier) => shops[b.stack - 1].street;
  if (hall) {
    for (const face of back.faces)
      if (!addRun(back, face, 'lobby', 2.4 + 0.6 * h('hall-pitch'), 0.25, 0.35, 0.45))
        addWall(back, face, 'metal');
  } else {
    // the parking deck: open floors behind perforated screens, a lit entry
    for (const face of back.faces)
      if (face !== 0 || !addRun(back, face, 'lobby', 4, 0.1, 1.2, 1)) addWall(back, face, 'panel');
    for (const face of deck!.faces) addWall(deck!, face, 'panel');
  }

  /*----- details -----*/

  const point = (run: FacadeRun, u: number, out: number): [number, number] => [
    run.origin[0] + run.along[0] * u + run.normal[0] * out,
    run.origin[2] + run.along[1] * u + run.normal[1] * out,
  ];
  const rectOf = (run: FacadeRun, u0: number, u1: number, o0: number, o1: number): Rect => {
    const [ax, az] = point(run, u0, o0);
    const [bx, bz] = point(run, u1, o1);
    return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
  };
  shops.forEach((s, k) => {
    // a fascia band over the shopfront, and an awning
    const g = s.ground!;
    band(s.rect, 0.15, g.y1 - 0.9, g.y1 + 0.1, 'fascia', 'concrete');
    for (const run of plan.runs.filter((r) => r.tier === g.id && r.face === s.street)) {
      const y = Math.min(3.3, groundH - 1.1);
      const out = 1.8 + 0.8 * h('awning', k);
      const role: SurfaceRole = h('awning-kind', k) < 0.5 ? 'metal' : 'timber';
      box(
        role,
        'awning',
        rectOf(run, run.margin, run.margin + run.bays * run.pitch, 0, out),
        y,
        y + 0.2,
        0,
        'roof',
      );
    }
    const t = s.top;
    if (t)
      for (let j = 1; j < t.floors; j++) {
        const y = t.y0 + j * t.floorHeight;
        box(
          s.upper === 'glass' ? 'frame' : 'concrete',
          'slab-edge',
          inset(t.rect, -0.1),
          y - 0.1,
          y + (s.upper === 'glass' ? 0.12 : 0.95),
          s.upper === 'glass' ? 1 : 0,
        );
      }
  });
  // billboards: legs behind, a catwalk and a frame
  for (const b of boards) {
    const r = b.rect;
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    const legs = alongX ? [r.x0 + 1, r.x1 - 1.3] : [r.z0 + 1, r.z1 - 1.3];
    for (const a of legs) {
      const leg: Rect = alongX
        ? { x0: a, x1: a + 0.3, z0: r.z0 - 1.6, z1: r.z0 }
        : street(b) === 1
          ? { x0: r.x0 - 1.6, x1: r.x0, z0: a, z1: a + 0.3 }
          : { x0: r.x1, x1: r.x1 + 1.6, z0: a, z1: a + 0.3 };
      box('frame', 'board-leg', leg, b.y0, b.y1 - 0.5, 1);
    }
    box('frame', 'board-frame', inset(r, -0.15), b.y1, b.y1 + 0.25, 0, 'metal');
    box('frame', 'board-frame', inset(r, -0.15), b.y0 - 0.25, b.y0, 0, 'metal');
  }
  if (bare) {
    plan.decks.push({ tier: back.id, rect: inner, y: back.y1 });
  } else if (overrides.denseBlock) {
    podiumWings(ctx, inner, 1, maxFloors - 1);
  } else if (hall) {
    // a vaulted roof over the hall, ribbed, with gable ends
    const r = back.rect;
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    const span = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
    const c = alongX ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
    const rise = Math.min(span * 0.3, 9);
    const profile: [number, number][] = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (i / n);
      profile.push([c - Math.cos(a) * (span / 2 + 0.4), back.y1 + Math.sin(a) * rise]);
    }
    const [a0, a1] = alongX ? [r.x0 - 0.4, r.x1 + 0.4] : [r.z0 - 0.4, r.z1 + 0.4];
    ctx.prism({ role: 'metal', tag: 'vault', axis: alongX ? 'x' : 'z', a0, a1, profile });
    const ribs = Math.max(2, Math.round((a1 - a0) / 7));
    for (let i = 0; i <= ribs; i++) {
      const a = a0 + 0.2 + ((a1 - a0 - 0.6) * i) / ribs;
      ctx.prism({
        role: 'frame',
        tag: 'vault-rib',
        axis: alongX ? 'x' : 'z',
        a0: a,
        a1: a + 0.4,
        profile: profile.map(([u, y], j) => [c + (u - c) * 1.03, y + 0.25 * Math.sin((Math.PI * j) / n)]),
        detail: 1,
      });
    }
    box('concrete', 'hall-plinth', inset(r, -0.3), 0, 0.6);
  } else {
    // the deck: slab edges, a parapet and lamp posts on the roof
    const d = deck!;
    for (let j = 0; j < d.floors; j++) {
      const y = d.y0 + j * d.floorHeight;
      box('concrete', 'deck-slab', inset(d.rect, -0.25), y - 0.45, y + 0.05, 0);
    }
    band(d.rect, 0.25, d.y1 - 0.45, d.y1 + 1.1, 'deck-slab', 'concrete');
    const r = d.rect;
    const lampsX = Math.max(2, Math.round((r.x1 - r.x0) / 14));
    const lampsZ = Math.max(2, Math.round((r.z1 - r.z0) / 14));
    for (let i = 0; i < lampsX; i++)
      for (let j = 0; j < lampsZ; j++) {
        const x = r.x0 + ((r.x1 - r.x0) * (i + 0.5)) / lampsX;
        const z = r.z0 + ((r.z1 - r.z0) * (j + 0.5)) / lampsZ;
        box(
          'frame',
          'lamp-post',
          { x0: x - 0.1, x1: x + 0.1, z0: z - 0.1, z1: z + 0.1 },
          d.y1,
          d.y1 + 4.5,
          1,
        );
        box(
          'lamp',
          'deck-lamp',
          { x0: x - 0.4, x1: x + 0.4, z0: z - 0.15, z1: z + 0.15 },
          d.y1 + 4.3,
          d.y1 + 4.5,
          1,
        );
      }
  }

  /*----- the lane: lit, with planters -----*/

  {
    const n = bare ? 0 : 3 + Math.floor(h('planters') * 3);
    for (let i = 0; i < n; i++) {
      const x = inner.x0 + ((inner.x1 - inner.x0) * (i + 0.5)) / n;
      const z = inner.z1 + lane / 2;
      box('concrete', 'planter', { x0: x - 1.1, x1: x + 1.1, z0: z - 1.1, z1: z + 1.1 }, 0, 0.7, 0, 'plant');
    }
    const { length } = faceFrame(P, 0);
    plan.entrance = { face: 0, u: length / 2, width: 4, height: Math.min(3.3, groundH - 1.1) };
  }

  /*----- roofs -----*/

  shops.forEach((s, k) => {
    const t = s.top ?? s.ground!;
    const r = t.rect;
    const y = t.y1;
    plan.decks.push({ tier: t.id, rect: r, y });
    parapet(r, y, 0.7 + 0.6 * h('parapet', k), [true, true, true, true], 'parapet', 'concrete');
    const keepOut: Rect[] = boards.filter((b) => b.stack === k + 1).map((b) => inset(b.rect, -2.2));
    placePlant(inset(r, 1.2), y, 3 + Math.floor(((r.x1 - r.x0) * (r.z1 - r.z0)) / 50), k, keepOut, [
      ['ac', 1.8, 1, 1.2],
      ['ac', 2.2, 1.2, 1.4],
      ['fan', 2.2, 2.2, 1.8],
      ['vent', 1.2, 1.2, 1.1],
      ['duct', 4, 0.8, 0.8],
    ]);
  });
  if (deck) {
    plan.decks.push({ tier: deck.id, rect: deck.rect, y: deck.y1 });
    railing(deck.rect, deck.y1);
  }

  finishBounds(plan);
  return plan;
}
