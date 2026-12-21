// Dense cluster (docs/concepts/architecture-05): the fine-grained fabric of
// a residential or commercial district, as in an aerial view of central
// Tokyo. The block is cut, again and again at uneven places, into small
// parcels; each holds its own building, two to eight floors with the odd
// slim tower among them, its own facade and its own cluttered roof. Some
// cuts leave a narrow alley, others put the buildings wall to wall, and a few
// inner parcels stay open as yards. Walls have windows on every side that
// shows; one a neighbour covers is blank, as is a low gable over a neighbour's
// roof (it catches signs). Street edges have shops.

import { intRange, lerpRange, weighted, type SurfaceRole, type WindowKind } from '../buildingFamilies.ts';
import {
  faceFrame,
  finishBounds,
  inset,
  round,
  type BuildingPlan,
  type Face,
  type FacadeRun,
  type PlanContext,
  type Rect,
  type Tier,
  TOWER_LIMIT,
} from '../planContext.ts';

type Style = 'apartments' | 'balconies' | 'punched' | 'ribbon' | 'glass' | 'tiled';

interface Parcel {
  rect: Rect;
  floors: number;
  style: Style;
  street: Set<Face>; // faces on the block's edge
  setback: number; // floors in a stepped top (0: none)
  anchor: boolean; // the anchored family's tower
  ground?: Tier;
  body?: Tier;
  top?: Tier;
}

const EPS = 1e-6;

// anchored (the anchored family): one larger parcel holds a tower, its floors
// the plan's floor count, with the small buildings round it.
export function planCluster(ctx: PlanContext, anchored = false): BuildingPlan {
  const { plan, spec, h, fh, pitch, overrides, width, depth } = ctx;
  const { solid, level, addTier, zoneFor, addRun, addWall, parapet, band, placePlant } = ctx;
  const box = (
    role: SurfaceRole,
    tag: string,
    r: Rect,
    y0: number,
    y1: number,
    detail = 0,
    top?: SurfaceRole,
  ) => solid({ role, tag, ...r, y0, y1, detail, top, bottom: y0 > 0.5 });

  /*----- parcels: cut the block at uneven places -----*/

  const P: Rect = { x0: -width / 2 + 4, x1: width / 2 - 4, z0: -depth / 2 + 4, z1: depth / 2 - 5 };
  const maxSide = 15 + 8 * h('grain');
  const alleyShare = 0.45 + 0.25 * h('alleys');
  const leaves: Rect[] = [];
  // the anchor tower's parcel: the first piece round this point that is
  // tower-sized stops being cut
  const ax = P.x0 + 16 + (P.x1 - P.x0 - 32) * h('anchor-x');
  const az = P.z0 + 16 + (P.z1 - P.z0 - 32) * h('anchor-z');
  let anchor: Rect | null = null;
  const cut = (r: Rect, depthLeft: number, key: number) => {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (
      anchored &&
      !anchor &&
      ax > r.x0 &&
      ax < r.x1 &&
      az > r.z0 &&
      az < r.z1 &&
      w <= 34 &&
      d <= 34 &&
      w >= 18 &&
      d >= 18
    ) {
      anchor = r;
      leaves.push(r);
      return;
    }
    if ((w <= maxSide && d <= maxSide) || depthLeft === 0) {
      leaves.push(r);
      return;
    }
    const alongX = w >= d;
    const span = alongX ? w : d;
    const at = 0.3 + 0.4 * h('cut', key);
    const gap = h('alley', key) < alleyShare ? round(2.2 + 2.4 * h('alley-w', key), 0.1) : 0;
    const c = (alongX ? r.x0 : r.z0) + round(span * at, 0.1);
    const [a, b]: [Rect, Rect] = alongX
      ? [
          { ...r, x1: c - gap / 2 },
          { ...r, x0: c + gap / 2 },
        ]
      : [
          { ...r, z1: c - gap / 2 },
          { ...r, z0: c + gap / 2 },
        ];
    cut(a, depthLeft - 1, key * 2 + 1);
    cut(b, depthLeft - 1, key * 2 + 2);
  };
  if (overrides.towerBase) {
    // under towers: a row of houses along each street, round a low deck
    const L = TOWER_LIMIT;
    const row = (a: number, b: number, key: number, at: (a: number, b: number) => Rect) => {
      for (let x = a, i = 0; x < b - EPS; i++) {
        let end = x + round(7 + (maxSide - 9) * h('row-cut', key, i), 0.1);
        if (b - end < 7) end = b;
        const gap = end < b && h('row-alley', key, i) < alleyShare / 2 ? 1.6 : 0;
        leaves.push(at(x, end - gap));
        x = end;
      }
    };
    row(P.x0, P.x1, 0, (x0, x1) => ({ x0, x1, z0: L, z1: P.z1 }));
    row(P.x0, P.x1, 1, (x0, x1) => ({ x0, x1, z0: P.z0, z1: -L }));
    row(-L, L, 2, (z0, z1) => ({ x0: P.x0, x1: -L, z0, z1 }));
    row(-L, L, 3, (z0, z1) => ({ x0: L, x1: P.x1, z0, z1 }));
    leaves.push(plan.core!);
  } else cut(P, 8, 0);

  const plannedFloors = Math.max(4, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  // with an anchor the plan's floors are the tower's; the fabric round it stays low
  const F = anchored ? 6 + Math.round(5 * h('fabric')) : plannedFloors;
  if (anchored && !anchor) {
    // no piece fitted: the biggest parcel takes the tower
    anchor = leaves.reduce((a, b) => ((b.x1 - b.x0) * (b.z1 - b.z0) > (a.x1 - a.x0) * (a.z1 - a.z0) ? b : a));
  }
  const towerStyles: Style[] = ['glass', 'ribbon', 'balconies', 'apartments'];
  const styles: Style[] = ['apartments', 'balconies', 'punched', 'ribbon', 'glass', 'tiled'];
  const parcels: Parcel[] = [];
  const onEdge = (r: Rect) =>
    r.x0 <= P.x0 + EPS || r.x1 >= P.x1 - EPS || r.z0 <= P.z0 + EPS || r.z1 >= P.z1 - EPS;
  leaves.forEach((r, k) => {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const isAnchor = r === anchor;
    if (w < 6 || d < 6) return; // too small to build on: a yard
    const isDeck = r === plan.core;
    if (!isAnchor && !isDeck && !onEdge(r) && h('yard', k) < 0.12) return;
    const street = new Set<Face>();
    if (r.z1 >= P.z1 - EPS) street.add(0);
    if (r.x1 >= P.x1 - EPS) street.add(1);
    if (r.z0 <= P.z0 + EPS) street.add(2);
    if (r.x0 <= P.x0 + EPS) street.add(3);
    // mostly low, skewed; slim towers on a few small parcels
    const u = h('height', k);
    const slim = Math.min(w, d) < 16 && h('tower', k) < 0.12;
    const floors = isDeck
      ? 1
      : isAnchor
        ? Math.max(plannedFloors, F + 6)
        : slim
          ? Math.round(F * (1 + 0.6 * h('tower-h', k)))
          : Math.max(2, Math.round(2 + (F - 2) * u ** 1.8 * (street.size > 0 ? 1 : 0.85)));
    parcels.push({
      rect: r,
      floors,
      style: isAnchor
        ? towerStyles[Math.floor(h('anchor-style') * towerStyles.length)]
        : styles[Math.floor(h('style', k) * styles.length)],
      street,
      setback: isAnchor
        ? 2 + Math.floor(h('anchor-setback') * 3)
        : floors >= 8 && h('setback', k) < 0.35
          ? 1 + Math.floor(h('setback-n', k) * 3)
          : 0,
      anchor: isAnchor,
    });
  });
  // how much of a's face b stands against, in metres
  const contact = (a: Rect, b: Rect, face: Face) => {
    const gap = [a.z1 - b.z0, a.x1 - b.x0, a.z0 - b.z1, a.x0 - b.x1][face];
    if (Math.abs(gap) > EPS) return 0;
    return face % 2 === 0
      ? Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
      : Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));
  };
  // Whether neighbours hide p's face up to a floor (but for a low gable over
  // their roofs), nearly from corner to corner: only then is it blank.
  const GABLE = 2; // floors
  const hidden = (p: Parcel, face: Face, top: number) => {
    const length = face % 2 === 0 ? p.rect.x1 - p.rect.x0 : p.rect.z1 - p.rect.z0;
    let covered = 0;
    for (const q of parcels)
      if (q !== p && q.floors - q.setback >= top - GABLE) covered += contact(p.rect, q.rect, face);
    return covered > 0.8 * length;
  };
  const maxFloors = Math.max(...parcels.map((p) => p.floors));

  /*----- levels and tiers -----*/

  const groundH = lerpRange(spec.lobbyHeight, h('ground-h'));
  level(groundH, 'lobby');
  for (let i = 1; i < maxFloors; i++) level(fh, 'apartment');
  parcels.forEach((p, k) => {
    const stack = k + 1;
    p.ground = addTier('podium', p.rect, 0, 1, stack, [0, 1, 2, 3], false);
    // a stepped top pulls back from the street faces, where it fits
    const s = 1.5 + 1.5 * h('setback-d', k);
    // (the anchor tower's crown steps back all round)
    const r = p.anchor ? inset(p.rect, s) : { ...p.rect };
    if (!p.anchor) {
      if (p.street.has(0) || p.street.size === 0) r.z1 -= s;
      if (p.street.has(2)) r.z0 += s;
      if (p.street.has(1)) r.x1 -= s;
      if (p.street.has(3)) r.x0 += s;
    }
    if (r.x1 - r.x0 <= 6 || r.z1 - r.z0 <= 6) p.setback = 0;
    const bodyEnd = p.floors - p.setback;
    if (bodyEnd > 1) p.body = addTier('section', p.rect, 1, bodyEnd, stack, [0, 1, 2, 3], false);
    if (p.setback > 0) p.top = addTier('section', r, bodyEnd, p.floors, stack, [0, 1, 2, 3], false);
  });

  /*----- occupancy -----*/

  zoneFor(0, 1, 'lobby', 0.85, 0.7);
  for (let f = 1; f < maxFloors;) {
    const n = Math.min(maxFloors - f, intRange(spec.occupancy.groupFloors, h('group', f)));
    zoneFor(
      f,
      n,
      'apartment',
      weighted(spec.occupancy.busy, h('busy', f)),
      lerpRange(spec.occupancy.warmth, h('warmth', f)),
    );
    f += n;
  }

  /*----- facades -----*/

  const look: Record<
    Style,
    { kind: WindowKind; pitch: number; sill: number; head: number; pier: number; wall: SurfaceRole }
  > = {
    apartments: {
      kind: 'apartment',
      pitch: round(pitch, 0.05),
      sill: 0.9,
      head: 0.5,
      pier: 1,
      wall: 'concrete',
    },
    balconies: {
      kind: 'apartment',
      pitch: round(pitch * 1.05, 0.05),
      sill: 0.25,
      head: 0.45,
      pier: 0.9,
      wall: 'concrete',
    },
    punched: {
      kind: 'apartment',
      pitch: round(pitch * 0.9, 0.05),
      sill: 1,
      head: 0.6,
      pier: 1.3,
      wall: 'concrete',
    },
    ribbon: { kind: 'office', pitch: 1.8, sill: 0.95, head: 0.45, pier: 0.7, wall: 'concrete' },
    glass: {
      kind: 'office',
      pitch: round(pitch * 1.1, 0.05),
      sill: 0.2,
      head: 0.4,
      pier: 0.8,
      wall: 'metal',
    },
    tiled: {
      kind: 'apartment',
      pitch: round(pitch * 0.95, 0.05),
      sill: 0.9,
      head: 0.55,
      pier: 1,
      wall: 'tile',
    },
  };
  // a face too slim for two bays of the usual width gets two narrow ones
  const windows = (t: Tier, face: Face, L: (typeof look)[Style]) => {
    const { length } = faceFrame(t.rect, face);
    return (
      addRun(t, face, L.kind, L.pitch, L.sill, L.head, L.pier) ||
      addRun(t, face, L.kind, (length - 1.4) / 2, L.sill, L.head, 0.7)
    );
  };
  parcels.forEach((p, k) => {
    const L = look[p.style];
    const shop = p.street.size > 0 && h('shop', k) < 0.8;
    for (const face of [0, 1, 2, 3] as Face[]) {
      const g = p.ground!;
      const ok =
        !hidden(p, face, 1) &&
        (shop && p.street.has(face)
          ? addRun(g, face, 'podium', 3.2 + 1.6 * h('shop-pitch', k), 0.15, Math.max(1, groundH - 3.3), 0.6)
          : addRun(g, face, L.kind, L.pitch, 1.1, Math.max(0.8, groundH - 2.6), L.pier));
      if (!ok) addWall(g, face, L.wall);
      for (const t of [p.body, p.top])
        if (t && (hidden(p, face, t.firstFloor + t.floors) || !windows(t, face, L))) addWall(t, face, L.wall);
    }
  });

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
  parcels.forEach((p, k) => {
    const L = look[p.style];
    const g = p.ground!;
    band(p.rect, 0.15, g.y1 - 0.1, g.y1 + 0.3, 'string-course', p.style === 'glass' ? 'metal' : 'concrete');
    for (const t of [p.body, p.top]) {
      if (!t) continue;
      // floor bands: walls with windows on the punched and tiled houses
      if (p.style !== 'balconies')
        for (let j = 1; j < t.floors; j++) {
          const y = t.y0 + j * t.floorHeight;
          const [below, above, out, role]: [number, number, number, SurfaceRole] =
            p.style === 'glass'
              ? [0.05, 0.08, 0.1, 'frame']
              : p.style === 'ribbon'
                ? [0.2, 0.3, 0.22, 'concrete']
                : [0.1, L.sill - 0.04, 0.08, p.style === 'tiled' ? 'tile' : 'concrete'];
          box(role, 'slab-edge', inset(t.rect, -out), y - below, y + above, p.style === 'glass' ? 1 : 0);
        }
      for (const run of plan.runs.filter((r) => r.tier === t.id)) {
        if (plan.core && !p.street.has(run.face)) continue; // towers may stand right behind
        for (let f = 0; f < t.floors; f++) {
          const floor = t.firstFloor + f;
          const y = t.y0 + f * t.floorHeight;
          for (let b = 0; b < run.bays; b++) {
            if (p.style === 'balconies' && h('balcony', k, run.face, b) > 0.3) {
              const u0 = run.margin + b * run.pitch + 0.1;
              const u1 = u0 + run.pitch - 0.2;
              box('concrete', 'balcony', rectOf(run, u0, u1, 0, 1.2), y - 0.05, y + 0.16, 1);
              box('panel', 'balcony-rail', rectOf(run, u0, u1, 1.14, 1.2), y + 0.16, y + 1.05, 1);
            } else if (
              (p.style === 'apartments' || p.style === 'punched') &&
              h('ac', k, run.face, b, floor) < 0.3
            ) {
              const u = run.margin + b * run.pitch + 0.25 + (run.pitch - 1.3) * h('ac-u', k, b, floor);
              box('metal', 'ac', rectOf(run, u, u + 0.8, 0.02, 0.38), y + 0.1, y + 0.66, 1);
            }
          }
        }
      }
    }
    // shop awnings on the street
    for (const run of plan.runs.filter((r) => r.tier === g.id && r.kind === 'podium')) {
      const y = Math.min(3.2, groundH - 0.9);
      const r = rectOf(
        run,
        run.margin + 0.2,
        run.margin + run.bays * run.pitch - 0.2,
        0,
        1.4 + 0.6 * h('awning', k),
      );
      box(h('awning-kind', k) < 0.5 ? 'metal' : 'timber', 'awning', r, y, y + 0.2, 0, 'roof');
    }
  });
  {
    const front = parcels.find((p) => p.street.has(0)) ?? parcels[0];
    plan.entrance = {
      face: 0,
      u: (front.rect.x0 + front.rect.x1) / 2 - P.x0,
      width: 3,
      height: Math.min(3.2, groundH - 0.9),
    };
  }

  /*----- roofs -----*/

  parcels.forEach((p, k) => {
    // the body's roof shows round a stepped top
    if (p.top && p.body) {
      const y = p.body.y1;
      parapet(p.body.rect, y, 1, [true, true, true, true], 'parapet', 'concrete');
      plan.decks.push({ tier: p.body.id, rect: p.body.rect, y });
    }
    const t = p.top ?? p.body ?? p.ground!;
    const r = t.rect;
    const y = t.y1;
    plan.decks.push({ tier: t.id, rect: r, y });
    parapet(
      r,
      y,
      0.7 + 0.5 * h('parapet', k),
      [true, true, true, true],
      'parapet',
      p.style === 'tiled' ? 'tile' : p.style === 'glass' ? 'metal' : 'concrete',
    );
    if (p.rect === plan.core) return;
    const keepOut: Rect[] = [];
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (h('stair-head', k) < 0.65 && w > 8 && d > 8) {
      const sx = r.x0 + 1.2 + (w - 5.4) * h('stair-x', k);
      const sz = r.z0 + 1.2 + (d - 5.6) * h('stair-z', k);
      const head: Rect = { x0: sx, x1: sx + 3, z0: sz, z1: sz + 3.2 };
      box('concrete', 'plant-access', head, y, y + 2.6, 0, 'roof');
      // the lamp over its door: a warm dot on the dark roofs
      box(
        'lamp',
        'door-lamp',
        { x0: sx + 1.15, x1: sx + 1.85, z0: sz + 3.2, z1: sz + 3.38 },
        y + 2.12,
        y + 2.32,
      );
      keepOut.push(head);
    }
    if (h('tank', k) < 0.45 && w > 7 && d > 7) {
      const tr = 0.8 + 0.4 * h('tank-r', k);
      const cx = r.x1 - 1.3 - tr;
      const cz = r.z1 - 1.3 - tr;
      const stand: Rect = { x0: cx - tr - 0.2, x1: cx + tr + 0.2, z0: cz - tr - 0.2, z1: cz + tr + 0.2 };
      if (
        !keepOut.some(
          (o) =>
            o.x1 > stand.x0 - 0.5 && o.x0 < stand.x1 + 0.5 && o.z1 > stand.z0 - 0.5 && o.z0 < stand.z1 + 0.5,
        )
      ) {
        box('frame', 'tank-stand', stand, y, y + 1.4, 0, 'metal');
        ctx.cylinder({
          role: 'metal',
          tag: 'water-tank',
          axis: 'y',
          x: cx,
          y: y + 1.4,
          z: cz,
          length: 1.6 + h('tank-h', k),
          r0: tr,
          r1: tr,
          sides: 10,
        });
        keepOut.push(stand);
      }
    }
    if (h('antenna', k) < 0.3 || p.floors >= F) {
      const mx = r.x0 + 1.5 + (w - 3) * h('antenna-x', k);
      const mz = r.z0 + 1.5 + (d - 3) * h('antenna-z', k);
      if (!keepOut.some((o) => mx > o.x0 - 1 && mx < o.x1 + 1 && mz > o.z0 - 1 && mz < o.z1 + 1)) {
        const mh = 3 + 6 * h('antenna-h', k);
        box('frame', 'mast', { x0: mx - 0.1, x1: mx + 0.1, z0: mz - 0.1, z1: mz + 0.1 }, y, y + mh, 1);
        box(
          'frame',
          'mast-arm',
          { x0: mx - 0.8, x1: mx + 0.8, z0: mz - 0.05, z1: mz + 0.05 },
          y + mh * 0.8,
          y + mh * 0.8 + 0.1,
          1,
        );
        if (p.floors >= F) plan.beacons.push({ x: mx, y: y + mh + 0.3, z: mz, phase: h('beacon', k) });
        keepOut.push({ x0: mx - 1, x1: mx + 1, z0: mz - 1, z1: mz + 1 });
      }
    }
    placePlant(inset(r, 1.2), y, 2 + Math.floor((w * d) / 45), k, keepOut, [
      ['ac', 1.8, 1, 1.2],
      ['ac', 1.8, 1, 1.2],
      ['ac', 2.2, 1.2, 1.4],
      ['vent', 1.2, 1.2, 1.1],
      ['duct', 3.5, 0.7, 0.7],
    ]);
  });

  finishBounds(plan);
  return plan;
}
