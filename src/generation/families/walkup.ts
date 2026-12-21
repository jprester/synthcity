// Walk-up perimeter block: the low residential fabric. A ring of narrow
// apartment houses, three to seven floors, each with its own height and
// facade, built wall to wall round the block's edge with a planted
// courtyard inside. Corner houses stand a little taller. Ground floors hold
// small shops on the street and entrances on the courtyard; above them
// balconies, AC units and shutters. Party walls show where a neighbour is
// lower. Roofs carry water tanks, stair heads, plant and antennas.

import { intRange, lerpRange, weighted, type SurfaceRole, type WindowKind } from '../buildingFamilies.ts';
import {
  finishBounds,
  inset,
  round,
  type BuildingPlan,
  type Face,
  type FacadeRun,
  type PlanContext,
  type Rect,
  type Tier,
} from '../planContext.ts';

type Style = 'balconies' | 'punched' | 'ribbon' | 'tiled';

interface House {
  rect: Rect;
  floors: number;
  style: Style;
  street: Face[]; // faces on the street
  court: Face[]; // faces on the courtyard
  shop: boolean; // a shop on the ground floor's street side
  ground?: Tier;
  upper?: Tier;
}

export function planWalkup(ctx: PlanContext): BuildingPlan {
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

  /*----- the ring of houses -----*/

  const P: Rect = { x0: -width / 2 + 4, x1: width / 2 - 4, z0: -depth / 2 + 4, z1: depth / 2 - 5 };
  const D = round(11 + 3 * h('house-depth'), 0.1);
  const F = Math.max(3, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  const styles: Style[] = ['balconies', 'punched', 'ribbon', 'tiled'];
  const houses: House[] = [];
  const floorsFor = (k: number, corner: boolean) =>
    corner ? F : Math.max(2, Math.min(F, Math.round(F * (0.5 + 0.5 * h('house-floors', k)))));
  // split [a, b] into frontages 7-13 m wide
  const split = (a: number, b: number, key: string): number[] => {
    const cuts = [a];
    let x = a;
    for (let i = 0; b - x > 16; i++) {
      const step = 7 + 6 * h(key, i);
      // never leave a sliver: split the rest in two instead
      x += b - x - step < 7 ? (b - x) / 2 : step;
      cuts.push(x);
    }
    cuts.push(b);
    return cuts;
  };
  const add = (rect: Rect, street: Face[], court: Face[], corner: boolean) => {
    const k = houses.length;
    houses.push({
      rect,
      floors: floorsFor(k, corner),
      style: styles[Math.floor(h('style', k) * styles.length)],
      street,
      court,
      shop: corner || h('shop', k) < (street.includes(0) ? 0.75 : 0.35),
    });
  };
  // corners
  add({ x0: P.x0, x1: P.x0 + D, z0: P.z1 - D, z1: P.z1 }, [0, 3], [], true);
  add({ x0: P.x1 - D, x1: P.x1, z0: P.z1 - D, z1: P.z1 }, [0, 1], [], true);
  add({ x0: P.x0, x1: P.x0 + D, z0: P.z0, z1: P.z0 + D }, [2, 3], [], true);
  add({ x0: P.x1 - D, x1: P.x1, z0: P.z0, z1: P.z0 + D }, [2, 1], [], true);
  // the rows between; one gap in the back row is the courtyard's gate
  const xs = split(P.x0 + D, P.x1 - D, 'cut-front');
  for (let i = 0; i + 1 < xs.length; i++)
    add({ x0: xs[i], x1: xs[i + 1], z0: P.z1 - D, z1: P.z1 }, [0], [2], false);
  const xb = split(P.x0 + D, P.x1 - D, 'cut-back');
  const gate = h('gate') < 0.6 ? Math.floor(h('gate-at') * (xb.length - 1)) : -1;
  for (let i = 0; i + 1 < xb.length; i++)
    if (i !== gate) add({ x0: xb[i], x1: xb[i + 1], z0: P.z0, z1: P.z0 + D }, [2], [0], false);
  const zl = split(P.z0 + D, P.z1 - D, 'cut-left');
  for (let i = 0; i + 1 < zl.length; i++)
    add({ x0: P.x0, x1: P.x0 + D, z0: zl[i], z1: zl[i + 1] }, [3], [1], false);
  const zr = split(P.z0 + D, P.z1 - D, 'cut-right');
  for (let i = 0; i + 1 < zr.length; i++)
    add({ x0: P.x1 - D, x1: P.x1, z0: zr[i], z1: zr[i + 1] }, [1], [3], false);
  const court: Rect = inset(P, D);
  if (overrides.denseBlock) {
    // Leave access around each courtyard house and a central garden.
    const inner = inset(court, 8);
    for (const x of [inner.x0, 5])
      for (const z of [inner.z0, 6]) {
        add({ x0: x, x1: x < 0 ? -5 : inner.x1, z0: z, z1: z < 0 ? -6 : inner.z1 }, [], [0, 1, 2, 3], false);
      }
  }
  const maxFloors = Math.max(...houses.map((p) => p.floors));

  /*----- levels and tiers -----*/

  const groundH = lerpRange(spec.lobbyHeight, h('ground-h'));
  level(groundH, 'lobby');
  for (let i = 1; i < maxFloors; i++) level(fh, 'apartment');
  houses.forEach((p, k) => {
    p.ground = addTier('podium', p.rect, 0, 1, k + 1, [0, 1, 2, 3], false);
    if (p.floors > 1) p.upper = addTier('section', p.rect, 1, p.floors, k + 1, [0, 1, 2, 3], false);
  });

  /*----- occupancy: lived-in, warm, with dark gaps -----*/

  zoneFor(0, 1, 'lobby', 0.85, 0.75);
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
    balconies: {
      kind: 'apartment',
      pitch: round(pitch, 0.05),
      sill: 0.25,
      head: 0.45,
      pier: 0.9,
      wall: 'concrete',
    },
    punched: {
      kind: 'apartment',
      pitch: round(pitch * 0.9, 0.05),
      sill: 0.95,
      head: 0.6,
      pier: 1.2,
      wall: 'concrete',
    },
    ribbon: { kind: 'apartment', pitch: 1.8, sill: 0.9, head: 0.45, pier: 0.7, wall: 'concrete' },
    tiled: {
      kind: 'apartment',
      pitch: round(pitch * 0.95, 0.05),
      sill: 0.9,
      head: 0.55,
      pier: 1,
      wall: 'tile',
    },
  };
  for (const p of houses) {
    const L = look[p.style];
    const open = new Set<Face>([...p.street, ...p.court]);
    for (const face of [0, 1, 2, 3] as Face[]) {
      // ground floor: a shopfront on the street, small windows elsewhere
      const g = p.ground!;
      const shopFront = p.shop && p.street.includes(face);
      const ok =
        open.has(face) &&
        (shopFront
          ? addRun(
              g,
              face,
              'podium',
              3.2 + 1.4 * h('shop-pitch', p.rect.x0, p.rect.z0),
              0.15,
              Math.max(1, groundH - 3.4),
              0.6,
            )
          : addRun(g, face, 'apartment', L.pitch, 1.1, Math.max(0.8, groundH - 2.6), L.pier));
      if (!ok) addWall(g, face, L.wall);
      if (p.upper && !(open.has(face) && addRun(p.upper, face, L.kind, L.pitch, L.sill, L.head, L.pier)))
        addWall(p.upper, face, L.wall);
    }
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
  houses.forEach((p, k) => {
    const t = p.upper;
    const L = look[p.style];
    // a string course over the ground floor, and a cornice
    const g = p.ground!;
    band(p.rect, 0.2, g.y1 - 0.1, g.y1 + 0.35, 'string-course', 'concrete');
    if (!t) return;
    // floor bands: punched and tiled houses read as walls with windows
    if (p.style !== 'balconies')
      for (let j = 1; j < t.floors; j++) {
        const y = t.y0 + j * t.floorHeight;
        const [below, above, out] = p.style === 'ribbon' ? [0.2, 0.3, 0.25] : [0.1, L.sill - 0.04, 0.08];
        box(
          p.style === 'tiled' ? 'tile' : 'concrete',
          'slab-edge',
          inset(t.rect, -out),
          y - below,
          y + above,
          0,
        );
      }
    for (const run of plan.runs.filter((r) => r.tier === t.id)) {
      const street = p.street.includes(run.face);
      for (let f = 0; f < t.floors; f++) {
        const floor = t.firstFloor + f;
        const y = t.y0 + f * t.floorHeight;
        // balconies: a slab and a perforated rail, most bays, every floor
        if (p.style === 'balconies') {
          const deep = street ? 1.3 : 1.6;
          for (let b = 0; b < run.bays; b++) {
            if (h('balcony', k, run.face, b) < 0.25) continue;
            const u0 = run.margin + b * run.pitch + 0.1;
            const u1 = u0 + run.pitch - 0.2;
            box('concrete', 'balcony', rectOf(run, u0, u1, 0, deep), y - 0.05, y + 0.18, 0);
            box('panel', 'balcony-rail', rectOf(run, u0, u1, deep - 0.06, deep), y + 0.18, y + 1.1, 1);
            if (h('balcony-stuff', k, b, floor) < 0.15)
              box(
                'timber',
                'balcony-screen',
                rectOf(run, u0, u0 + 0.9, 0.1, deep - 0.1),
                y + 0.18,
                y + 1.9,
                1,
              );
          }
        }
        // AC units and shutters
        for (let b = 0; b < run.bays; b++) {
          if (p.style !== 'balconies' && h('ac', k, run.face, b, floor) < 0.3) {
            const u = run.margin + b * run.pitch + 0.25 + (run.pitch - 1.3) * h('ac-u', k, b, floor);
            box('metal', 'ac', rectOf(run, u, u + 0.8, 0.02, 0.38), y + 0.1, y + 0.66, 1);
          }
          if (p.style === 'punched' && h('shutter', k, run.face, b, floor) < 0.15) {
            const u = run.margin + b * run.pitch + 0.15;
            box(
              'timber',
              'shutter',
              rectOf(run, u, u + run.pitch * 0.4, 0.02, 0.08),
              y + 0.3,
              y + t.floorHeight - 0.35,
              1,
            );
          }
        }
      }
    }
    // a drainpipe down one street corner
    {
      const r = p.rect;
      const right = p.street.includes(1) || h('pipe', k) < 0.5;
      const x0 = right ? r.x1 - 0.45 : r.x0 + 0.2;
      solid({
        role: 'pipe',
        tag: 'drainpipe',
        x0,
        x1: x0 + 0.25,
        y0: 0,
        y1: t.y1,
        z0: r.z1 + 0.05,
        z1: r.z1 + 0.3,
        detail: 1,
      });
    }
  });
  // shop awnings on the street
  houses.forEach((p, k) => {
    if (!p.shop) return;
    for (const run of plan.runs.filter((r) => r.tier === p.ground!.id && p.street.includes(r.face))) {
      const y = Math.min(3.2, groundH - 0.9);
      const r = rectOf(
        run,
        run.margin + 0.3,
        run.margin + run.bays * run.pitch - 0.3,
        0,
        1.6 + 0.6 * h('awning', k),
      );
      box(h('awning-kind', k) < 0.5 ? 'metal' : 'timber', 'awning', r, y, y + 0.22, 0, 'roof');
    }
  });

  /*----- courtyard: trees and a gate -----*/

  {
    const n = 2 + Math.floor(h('trees') * 4);
    for (let i = 0; i < n; i++) {
      const x = overrides.denseBlock ? 0 : court.x0 + 4 + (court.x1 - court.x0 - 8) * h('tree-x', i);
      const z = court.z0 + 4 + (court.z1 - court.z0 - 8) * h('tree-z', i);
      const s = 1.8 + 1.2 * h('tree-size', i);
      const tree = (
        y: number,
        length: number,
        r0: number,
        r1: number,
        role: 'frame' | 'plant',
        tag: string,
      ) => ctx.cylinder({ role, tag, axis: 'y', x, y, z, length, r0, r1, sides: 8, detail: 1 });
      tree(0, 2.6, 0.2, 0.15, 'frame', 'tree-trunk');
      tree(2.6, s * 0.9, s * 0.55, s, 'plant', 'tree-crown');
      tree(2.6 + s * 0.9, s * 1.3, s, s * 0.25, 'plant', 'tree-crown');
    }
  }
  plan.entrance = { face: 0, u: D / 2, width: 2, height: Math.min(3.2, groundH - 0.9) };

  /*----- roofs -----*/

  houses.forEach((p, k) => {
    const t = p.upper ?? p.ground!;
    const r = t.rect;
    const y = t.y1;
    plan.decks.push({ tier: t.id, rect: r, y });
    parapet(
      r,
      y,
      0.8 + 0.4 * h('parapet', k),
      [true, true, true, true],
      'parapet',
      p.style === 'tiled' ? 'tile' : 'concrete',
    );
    const keepOut: Rect[] = [];
    // a stair head on most roofs
    if (h('stair-head', k) < 0.7 && r.x1 - r.x0 > 8 && r.z1 - r.z0 > 8) {
      const sx = r.x0 + 1.2 + (r.x1 - r.x0 - 6.2) * h('stair-x', k);
      const head: Rect = { x0: sx, x1: sx + 3.6, z0: r.z0 + 1.2, z1: r.z0 + 4.4 };
      box('concrete', 'plant-access', head, y, y + 2.6, 0, 'roof');
      // the lamp over its door: a warm dot on the dark roofs
      box(
        'lamp',
        'door-lamp',
        { x0: sx + 1.45, x1: sx + 2.15, z0: r.z0 + 4.4, z1: r.z0 + 4.58 },
        y + 2.12,
        y + 2.32,
      );
      keepOut.push(head);
    }
    // a water tank on legs
    if (h('tank', k) < 0.5) {
      const tr = 0.9 + 0.4 * h('tank-r', k);
      const cx = r.x1 - 1.4 - tr;
      const cz = r.z1 - 1.4 - tr;
      const stand: Rect = { x0: cx - tr - 0.2, x1: cx + tr + 0.2, z0: cz - tr - 0.2, z1: cz + tr + 0.2 };
      if (
        !keepOut.some(
          (o) =>
            o.x1 > stand.x0 - 0.5 && o.x0 < stand.x1 + 0.5 && o.z1 > stand.z0 - 0.5 && o.z0 < stand.z1 + 0.5,
        )
      ) {
        box('frame', 'tank-stand', stand, y, y + 1.6, 0, 'metal');
        ctx.cylinder({
          role: 'metal',
          tag: 'water-tank',
          axis: 'y',
          x: cx,
          y: y + 1.6,
          z: cz,
          length: 1.8 + h('tank-h', k),
          r0: tr,
          r1: tr,
          sides: 10,
        });
        keepOut.push(stand);
      }
    }
    // an antenna on some
    if (h('antenna', k) < 0.35) {
      const mx = r.x0 + 1.5 + (r.x1 - r.x0 - 3) * h('antenna-x', k);
      const mz = (r.z0 + r.z1) / 2;
      if (!keepOut.some((o) => mx > o.x0 - 1 && mx < o.x1 + 1 && mz > o.z0 - 1 && mz < o.z1 + 1)) {
        const mh = 3 + 5 * h('antenna-h', k);
        box('frame', 'mast', { x0: mx - 0.1, x1: mx + 0.1, z0: mz - 0.1, z1: mz + 0.1 }, y, y + mh, 1);
        box(
          'frame',
          'mast-arm',
          { x0: mx - 0.9, x1: mx + 0.9, z0: mz - 0.05, z1: mz + 0.05 },
          y + mh * 0.8,
          y + mh * 0.8 + 0.1,
          1,
        );
        keepOut.push({ x0: mx - 1, x1: mx + 1, z0: mz - 1, z1: mz + 1 });
      }
    }
    placePlant(inset(r, 1.2), y, 3 + Math.floor(((r.x1 - r.x0) * (r.z1 - r.z0)) / 60), k, keepOut, [
      ['ac', 1.8, 1, 1.2],
      ['ac', 1.8, 1, 1.2],
      ['vent', 1.2, 1.2, 1.1],
      ['duct', 3.5, 0.7, 0.7],
    ]);
  });

  finishBounds(plan);
  return plan;
}
