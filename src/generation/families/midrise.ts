// Mid-rise cluster (docs/concepts/architecture-03, M01 and the city view):
// the dense fabric between towers. The block splits into two to six
// buildings of different heights over one row of lit shops, with service
// alleys between them. Each building has its own facade: a punched concrete
// grid, ribbon windows, apartments with AC units, or curtain-wall glass.
// Every side has windows, alleys included. The tallest may carry a solid sign
// tower that rises over its roof; roofs are crowded with AC units, water tanks
// and access rooms.

import { intRange, lerpRange, weighted, type SurfaceRole, type WindowKind } from '../buildingFamilies.ts';
import {
  FACES,
  faceFrame,
  finishBounds,
  inset,
  round,
  type BuildingPlan,
  type FacadeRun,
  type PlanContext,
  type Rect,
  type Tier,
} from '../planContext.ts';

type Style = 'grid' | 'ribbon' | 'apartments' | 'glass';

interface Parcel {
  rect: Rect;
  floors: number;
  style: Style;
  tier?: Tier;
}

export function planMidrise(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, pitch, overrides, width, depth } = ctx;
  const { solid, level, addTier, zoneFor, addRun, addWall, parapet, placePlant } = ctx;
  const box = (
    role: SurfaceRole,
    tag: string,
    r: Rect,
    y0: number,
    y1: number,
    detail = 0,
    top?: SurfaceRole,
  ) => solid({ role, tag, ...r, y0, y1, detail, top, bottom: y0 > 0.5 });

  /*----- parcels -----*/

  const podium: Rect = { x0: -width / 2 + 4, x1: width / 2 - 4, z0: -depth / 2 + 4, z1: depth / 2 - 5 };
  // under towers: one low building over the whole block, its roof their deck
  const bare = !!overrides.towerBase;
  const nx = bare ? 1 : h('split-x') < 0.55 ? 2 : 3;
  const nz = bare ? 1 : !overrides.denseBlock && h('split-z') < 0.5 ? 1 : 2;
  const alley = 3.5 + 3 * h('alley');
  // cut positions along x and z, jittered
  const cuts = (n: number, a: number, b: number, key: string) => {
    const out = [a];
    for (let i = 1; i < n; i++) out.push(a + ((b - a) * (i + (h(key, i) - 0.5) * 0.5)) / n);
    out.push(b);
    return out;
  };
  const xs = cuts(nx, podium.x0, podium.x1, 'cut-x');
  // a single row keeps its slabs to a daylight depth and leaves a back yard
  const zs =
    nz === 2
      ? cuts(2, podium.z0, podium.z1, 'cut-z')
      : [bare ? podium.z0 : Math.max(podium.z0, podium.z1 - 34 - 8 * h('slab-d')), podium.z1];
  const planned = Math.round(overrides.floors ?? intRange(spec.floors, h('floors')));
  const F = bare ? Math.round(planned * (0.25 + 0.2 * h('base-floors'))) : Math.max(5, planned);
  const tallest = Math.floor(h('tallest') * nx); // in the front row
  const parcels: Parcel[] = [];
  const styles: Style[] = ['grid', 'ribbon', 'apartments', 'glass'];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const rect: Rect = {
        x0: xs[i] + (i > 0 ? alley / 2 : 0),
        x1: xs[i + 1] - (i < nx - 1 ? alley / 2 : 0),
        z0: zs[j] + (j > 0 ? alley / 2 : 0),
        z1: zs[j + 1] - (j < nz - 1 ? alley / 2 : 0),
      };
      const front = j === nz - 1;
      const floors =
        front && i === tallest
          ? F
          : Math.max(4, Math.round(F * (0.5 + 0.45 * h('parcel-floors', k)) - (front ? 0 : 1)));
      parcels.push({ rect, floors, style: styles[Math.floor(h('style', k) * styles.length)] });
    }
  const maxFloors = Math.max(...parcels.map((p) => p.floors));

  /*----- levels -----*/

  const shopH = lerpRange(spec.lobbyHeight, h('shop-h'));
  level(shopH, 'lobby');
  for (let i = 0; i < maxFloors; i++) level(fh, 'apartment');
  // one floor more for the sign tower over the tallest roof
  level(fh, 'mechanical');
  const levels = plan.floors.length;

  /*----- tiers -----*/

  const shops = addTier('lobby', podium, 0, 1, 0);
  parcels.forEach((p, k) => {
    p.tier = addTier('section', p.rect, 1, 1 + p.floors, k + 1, FACES, false);
  });
  // the sign tower: a solid strip standing proud of the tallest front facade
  const hero = parcels[(nz - 1) * nx + tallest];
  let signTower: Tier | null = null;
  if (h('sign-tower') < 0.6) {
    const sw = 6.5 + 2 * h('sign-w');
    const left = h('sign-side') < 0.5;
    const r = hero.rect;
    const x0 = left ? r.x0 + 1.2 : r.x1 - 1.2 - sw;
    signTower = addTier(
      'core',
      { x0, x1: x0 + sw, z0: r.z1, z1: r.z1 + 2.2 },
      1,
      Math.min(levels, 2 + hero.floors),
      nx * nz + 1,
      [0, 1, 3],
    );
  }

  /*----- occupancy -----*/

  zoneFor(0, 1, 'lobby', 1, 0.6);
  {
    const occupancy = spec.occupancy;
    let f = 1;
    while (f < levels - 1) {
      const n = Math.min(levels - 1 - f, intRange(occupancy.groupFloors, h('group', f)));
      zoneFor(
        f,
        n,
        'apartment',
        weighted(occupancy.busy, h('busy', f)),
        lerpRange(occupancy.warmth, h('warmth', f)),
      );
      f += n;
    }
    zoneFor(levels - 1, 1, 'mechanical', 0, 0);
  }

  /*----- facades -----*/

  // shops round the street faces; the back is a service wall
  for (const face of FACES)
    if (
      face === 2 ||
      !addRun(shops, face, 'podium', 4.2 + 1.2 * h('shop-pitch'), 0.15, Math.max(1.1, shopH - 3.7), 0.8)
    )
      addWall(shops, face, 'concrete');
  const look: Record<Style, { kind: WindowKind; pitch: number; sill: number; head: number; pier: number }> = {
    grid: {
      kind: h('grid-kind') < 0.5 ? 'office' : 'apartment',
      pitch: round(pitch, 0.05),
      sill: 0.95,
      head: 0.7,
      pier: 1.3,
    },
    ribbon: { kind: 'office', pitch: 1.9, sill: 1.0, head: 0.55, pier: 1.0 },
    apartments: { kind: 'apartment', pitch: round(pitch * 0.95, 0.05), sill: 0.9, head: 0.5, pier: 1.1 },
    glass: { kind: 'office', pitch: round(pitch * 1.05, 0.05), sill: 0.2, head: 0.4, pier: 0.9 },
  };
  for (const p of parcels) {
    const L = look[p.style];
    for (const face of FACES) {
      if (!addRun(p.tier!, face, L.kind, L.pitch, L.sill, L.head, L.pier))
        addWall(p.tier!, face, p.style === 'glass' ? 'metal' : 'concrete');
    }
  }
  if (signTower) {
    for (const face of signTower.faces) addWall(signTower, face, 'concrete');
    // its face is kept for a vertical sign
    const { length } = faceFrame(signTower.rect, 0);
    plan.signs.push({
      face: 0,
      tier: signTower.id,
      u0: 0.6,
      u1: length - 0.6,
      y0: signTower.y0 + 2,
      y1: signTower.y1 - 1,
    });
  }

  /*----- structure and services -----*/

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
    const t = p.tier!;
    const glass = p.style === 'glass';
    // slab bands: deep on ribbon facades, thin on glass; on the concrete
    // facades the band covers the spandrel, so windows read as punched
    const L = look[p.style];
    for (let j = 1; j < t.floors; j++) {
      const y = t.y0 + j * t.floorHeight;
      const [below, above, out] =
        p.style === 'ribbon' ? [0.22, 0.33, 0.33] : glass ? [0.05, 0.07, 0.12] : [0.12, L.sill - 0.04, 0.1];
      box(
        glass ? 'frame' : 'concrete',
        'slab-edge',
        inset(t.rect, -out),
        y - below,
        y + above,
        glass ? 1 : 0,
      );
    }
    for (const run of plan.runs.filter((r) => r.tier === t.id)) {
      // pilasters on the grid, every second bay
      if (p.style === 'grid')
        for (let b = 0; b <= run.bays; b += 2) {
          const u = run.margin + b * run.pitch;
          box('concrete', 'pilaster', rectOf(run, u - 0.3, u + 0.3, -0.1, 0.45), t.y0, t.y1, 0);
        }
      // mullion fins on glass
      if (glass)
        for (let b = 1; b < run.bays; b++) {
          const u = run.margin + b * run.pitch;
          box('frame', 'mullion-fin', rectOf(run, u - 0.06, u + 0.06, -0.1, 0.35), t.y0, t.y1, 1);
        }
      // AC units and the odd shutter under apartment and grid windows
      if (p.style === 'apartments' || p.style === 'grid')
        for (let b = 0; b < run.bays; b++)
          for (let f = 0; f < t.floors; f++) {
            const floor = t.firstFloor + f;
            const y = t.y0 + f * t.floorHeight;
            if (h('ac', k, run.face, b, floor) < (p.style === 'apartments' ? 0.38 : 0.15)) {
              const u = run.margin + b * run.pitch + 0.3 + (run.pitch - 1.5) * h('ac-u', k, b, floor);
              box('metal', 'ac', rectOf(run, u, u + 0.85, 0.02, 0.4), y + 0.12, y + 0.72, 1);
            }
            if (p.style === 'apartments' && h('shutter', k, run.face, b, floor) < 0.12) {
              const u = run.margin + b * run.pitch + 0.15;
              box(
                'timber',
                'shutter',
                rectOf(run, u, u + run.pitch * 0.42, 0.02, 0.08),
                y + 0.3,
                y + t.floorHeight - 0.35,
                1,
              );
            }
          }
    }
    // drainpipe down a back corner
    {
      const r = t.rect;
      solid({
        role: 'pipe',
        tag: 'drainpipe',
        x0: r.x1 - 0.5,
        x1: r.x1 - 0.25,
        y0: t.y0,
        y1: t.y1,
        z0: r.z0 - 0.3,
        z1: r.z0 - 0.05,
        detail: 1,
      });
    }
  });
  if (signTower) {
    // a lamp at the top of the tower, lighting the sign below
    const r = signTower.rect;
    box('metal', 'sign-cap', inset(r, -0.3), signTower.y1, signTower.y1 + 0.6, 0, 'roof');
    box(
      'lamp',
      'sign-light',
      { x0: r.x0 + 0.4, x1: r.x1 - 0.4, z0: r.z1 + 0.2, z1: r.z1 + 0.45 },
      signTower.y1 - 0.15,
      signTower.y1,
    );
  }

  /*----- shop canopy and entrance -----*/

  {
    const y = Math.min(3.8, shopH - 1);
    box(
      'metal',
      'shop-canopy',
      { x0: podium.x0 + 1.5, x1: podium.x1 - 1.5, z0: podium.z1 - 0.2, z1: podium.z1 + 2.2 },
      y,
      y + 0.3,
      0,
      'roof',
    );
    box(
      'canopy',
      'shop-light',
      { x0: podium.x0 + 1.9, x1: podium.x1 - 1.9, z0: podium.z1 + 1.8, z1: podium.z1 + 2.05 },
      y - 0.06,
      y,
    );
    const run = plan.runs.find((r) => r.tier === shops.id && r.face === 0);
    const { length } = faceFrame(podium, 0);
    let u = length * (0.3 + 0.4 * h('entrance'));
    if (run) u = run.margin + (Math.floor((u - run.margin) / run.pitch) + 0.5) * run.pitch;
    plan.entrance = { face: 0, u, width: run ? run.pitch - 0.8 : 4, height: y };
  }

  /*----- roofs -----*/

  plan.decks.push({ tier: shops.id, rect: podium, y: shops.y1 });
  parapet(podium, shops.y1, 0.9, [true, true, true, true], 'parapet', 'concrete');
  parcels.forEach((p, k) => {
    const t = p.tier!;
    const r = t.rect;
    const y = t.y1;
    plan.decks.push({ tier: t.id, rect: r, y });
    parapet(
      r,
      y,
      0.9 + 0.5 * h('parapet', k),
      [true, true, true, true],
      'parapet',
      p.style === 'glass' ? 'metal' : 'concrete',
    );
    const keepOut: Rect[] = plan.core ? [plan.core] : [];
    // access room
    const ax = r.x0 + 2 + (r.x1 - r.x0 - 8) * h('access-x', k);
    const access: Rect = { x0: ax, x1: ax + 3.8, z0: r.z0 + 1.8, z1: r.z0 + 5 };
    if (access.x1 < r.x1 - 1.5) {
      box('concrete', 'plant-access', access, y, y + 2.9, 0, 'roof');
      keepOut.push(access);
    }
    // water tanks on a stand
    if (h('tanks', k) < 0.55 && r.x1 - r.x0 > 16) {
      const n = 1 + Math.floor(2 * h('tank-n', k));
      const tr = 1.1 + 0.5 * h('tank-r', k);
      const stand: Rect = {
        x0: r.x1 - 2.2 - n * (2 * tr + 0.5),
        x1: r.x1 - 1.8,
        z0: r.z1 - 2.4 - 2 * tr - 0.6,
        z1: r.z1 - 1.8,
      };
      if (!keepOut.some((o) => o.x1 > stand.x0 - 1 && o.z1 > stand.z0 - 1)) {
        box('frame', 'tank-stand', stand, y, y + 1.4, 0, 'metal');
        keepOut.push(stand);
        for (let i = 0; i < n; i++)
          ctx.cylinder({
            role: 'metal',
            tag: 'water-tank',
            axis: 'y',
            x: stand.x0 + 0.25 + tr + i * (2 * tr + 0.5),
            y: y + 1.4,
            z: (stand.z0 + stand.z1) / 2,
            length: 2.2 + 1.2 * h('tank-h', k, i),
            r0: tr,
            r1: tr,
            sides: 12,
          });
      }
    }
    // an antenna on some roofs; a beacon on the tallest
    if (p === hero || h('antenna', k) < 0.3) {
      const mx = r.x0 + 2 + (r.x1 - r.x0 - 4) * h('antenna-x', k);
      const mz = r.z1 - 2.5;
      const mh = 5 + 8 * h('antenna-h', k);
      box('frame', 'mast', { x0: mx - 0.15, x1: mx + 0.15, z0: mz - 0.15, z1: mz + 0.15 }, y, y + mh, 0);
      if (p === hero) plan.beacons.push({ x: mx, y: y + mh + 0.3, z: mz, phase: h('beacon', k) });
      keepOut.push({ x0: mx - 1.2, x1: mx + 1.2, z0: mz - 1.2, z1: mz + 1.2 });
    }
    placePlant(inset(r, 1.6), y, 8 + Math.floor((r.x1 - r.x0) / 6), k, keepOut, [
      ['ac', 2.2, 1.2, 1.4],
      ['ac', 2.2, 1.2, 1.4],
      ['fan', 2.6, 2.6, 2.2],
      ['vent', 1.4, 1.4, 1.3],
      ['duct', 5, 0.9, 0.9],
    ]);
  });

  finishBounds(plan);
  return plan;
}
