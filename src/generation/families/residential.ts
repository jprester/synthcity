// Dense residential superblock (docs/concepts/architecture-01/residential.png):
// two apartment slabs of different heights around a darker tiled stair core,
// over a row of shops. Stacked, asymmetric balcony columns with perforated or
// railed fronts, curtains, plants and ochre shutters; slab edges, AC units
// and drainpipes; an occasional planted sky terrace; water tanks, an access
// room and a small garden on the roofs, a mast on the core. In the city,
// lower apartment buildings occupy the rear half of the podium.

import { podiumWings } from './infill.ts';
import { intRange, lerpRange, weighted, type SurfaceRole } from '../buildingFamilies.ts';
import {
  FACES,
  faceFrame,
  finishBounds,
  inset,
  type BuildingPlan,
  type Face,
  type FacadeRun,
  type PlanContext,
  type Rect,
  type Tier,
} from '../planContext.ts';

export function planResidential(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, pitch, sill, head, overrides, width, depth } = ctx;
  const { solid, level, levelY, addTier, zoneFor, addRun, addWall, parapet, railing, placePlant } = ctx;
  const box = (
    role: SurfaceRole,
    tag: string,
    r: Rect,
    y0: number,
    y1: number,
    detail = 0,
    top?: SurfaceRole,
  ) => solid({ role, tag, ...r, y0, y1, detail, top, bottom: y0 > 0.5 });

  /*----- massing -----*/

  const podium: Rect = { x0: -width / 2 + 4, x1: width / 2 - 4, z0: -depth / 2 + 4, z1: depth / 2 - 6 };
  const T = 17 + 6 * h('slab-depth');
  const cw = 7 + 2 * h('core-w');
  const wa = 20 + 8 * h('slab-a');
  const wb = 16 + 8 * h('slab-b');
  const total = wa + cw + wb;
  const spare = podium.x1 - podium.x0 - total - 10;
  const c0 = podium.x0 + 5 + wa + spare * (0.2 + 0.6 * h('towers-x'));
  const zf = podium.z1 - 5 - 6 * h('towers-z');
  const dzB = (h('slab-b-z') - 0.5) * 5;
  const slabA: Rect = { x0: c0 - wa, x1: c0, z0: zf - T, z1: zf };
  const slabB: Rect = { x0: c0 + cw, x1: c0 + cw + wb, z0: zf - T + dzB, z1: zf + dzB };
  const coreRect: Rect = {
    x0: c0,
    x1: c0 + cw,
    z0: Math.max(slabA.z0, slabB.z0) + 1,
    z1: Math.min(slabA.z1, slabB.z1) - 2.5,
  };

  /*----- levels -----*/

  const shopH = lerpRange(spec.lobbyHeight, h('shop-h'));
  const podiumFloors = intRange(spec.podiumFloors, h('podium-floors'));
  level(shopH, 'lobby');
  for (let i = 0; i < podiumFloors; i++) level(fh * 1.1, 'podium');
  const shaftStart = plan.floors.length;
  const F = Math.max(10, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  for (let i = 0; i < F; i++) level(fh, 'apartment');
  const tallA = h('tall-side') < 0.5;
  const tallTop = plan.floors.length;
  const shortTop = shaftStart + Math.round(F * (0.62 + 0.22 * h('short-height')));
  const extra = 2;
  for (let i = 0; i < extra; i++) level(fh, 'mechanical');
  const coreTop = plan.floors.length;

  /*----- tiers -----*/

  const shops = addTier('lobby', podium, 0, 1, 0);
  const podiumTier = podiumFloors > 0 ? addTier('podium', podium, 1, shaftStart, 0) : null;
  const podiumTop = levelY(shaftStart);
  // terrace: one open floor cut into the front of the tall slab
  const tallRect = tallA ? slabA : slabB;
  const terraceAt = h('terrace') < 0.7 ? shaftStart + Math.round(F * (0.35 + 0.25 * h('terrace-at'))) : -1;
  const terraceDepth = 7 + 3 * h('terrace-depth');
  const sections: { tier: Tier; stack: number; inner: Face }[] = [];
  const slabStack = (r: Rect, top: number, stack: number, inner: Face, tall: boolean) => {
    const cuts = tall && terraceAt > 0 ? [shaftStart, terraceAt, terraceAt + 1, top] : [shaftStart, top];
    for (let i = 0; i < cuts.length - 1; i++) {
      const terrace = cuts.length === 4 && i === 1;
      const rect = terrace ? { ...r, z1: r.z1 - terraceDepth } : r;
      const tier = addTier(
        terrace ? 'terrace' : 'section',
        rect,
        cuts[i],
        cuts[i + 1],
        stack,
        FACES,
        i === 2,
      );
      sections.push({ tier, stack, inner });
    }
  };
  slabStack(slabA, tallA ? tallTop : shortTop, 1, 1, tallA);
  slabStack(slabB, tallA ? shortTop : tallTop, 2, 3, !tallA);
  // the core: hidden sides against both slabs, then open on the short side, then free
  const shortSide: Face = tallA ? 1 : 3;
  const coreLow = addTier('core', coreRect, shaftStart, shortTop, 3, [0, 2]);
  const coreMid = addTier('core', coreRect, shortTop, tallTop, 3, [0, 2, shortSide]);
  const coreHigh = addTier('core', coreRect, tallTop, coreTop, 3);

  /*----- occupancy -----*/

  zoneFor(0, 1, 'lobby', 0.95, 0.7);
  if (podiumFloors > 0) zoneFor(1, podiumFloors, 'podium', 0.45 + 0.3 * h('podium-busy'), 0.6);
  for (let f = shaftStart; f < tallTop;) {
    const n = Math.min(tallTop - f, intRange(spec.occupancy.groupFloors, h('group', f)));
    zoneFor(
      f,
      n,
      'apartment',
      weighted(spec.occupancy.busy, h('busy', f)),
      lerpRange(spec.occupancy.warmth, h('warmth', f)),
    );
    f += n;
  }
  zoneFor(tallTop, coreTop - tallTop, 'mechanical', 0, 0);
  for (const zone of plan.zones)
    for (let i = 0; i < zone.floors; i++) plan.floors[zone.firstFloor + i].use = zone.use;

  /*----- facades -----*/

  // shops: deep shopfronts under a fascia; the back is a service wall
  for (const face of FACES) {
    if (face === 2 || !addRun(shops, face, 'podium', 4.6, 0.15, Math.max(1.2, shopH - 3.6), 0.8))
      addWall(shops, face, 'concrete');
  }
  if (podiumTier) {
    for (const face of FACES) {
      addWall(podiumTier, face, 'concrete');
      if (face === 2) continue;
      const { length } = faceFrame(podium, face);
      plan.signs.push({
        face,
        tier: podiumTier.id,
        u0: length * 0.15,
        u1: length * 0.85,
        y0: podiumTier.y0 + 0.6,
        y1: podiumTier.y1 - 0.6,
      });
    }
  }
  for (const { tier, inner } of sections) {
    for (const face of FACES) {
      // the wall towards the core and the other slab: blank only where they
      // hide it, not on the tall slab's floors above its twin
      if (face === inner && tier.firstFloor + tier.floors <= shortTop + 1) {
        addWall(tier, face, 'concrete');
        continue;
      }
      const kind = tier.kind === 'terrace' ? 'podium' : 'apartment';
      if (!addRun(tier, face, kind, pitch, sill, head)) addWall(tier, face, 'concrete');
    }
  }
  const stairPier = (cw - 3) / 2;
  for (const tier of [coreLow, coreMid, coreHigh]) {
    for (const face of tier.faces) {
      const glazed = (face === 0 || face === 2) && tier !== coreHigh;
      if (!glazed || !addRun(tier, face, 'stair', 1.5, 1.0, 0.75, stairPier)) addWall(tier, face, 'tile');
    }
  }

  /*----- shops: canopy, entrance -----*/

  {
    const y = Math.min(3.9, shopH - 1);
    box(
      'metal',
      'shop-canopy',
      { x0: podium.x0 + 2, x1: podium.x1 - 2, z0: podium.z1 - 0.2, z1: podium.z1 + 2.4 },
      y,
      y + 0.3,
      0,
      'roof',
    );
    box(
      'canopy',
      'shop-light',
      { x0: podium.x0 + 2.4, x1: podium.x1 - 2.4, z0: podium.z1 + 2, z1: podium.z1 + 2.25 },
      y - 0.06,
      y,
    );
    const run = plan.runs.find((r) => r.tier === shops.id && r.face === 0);
    let u = (coreRect.x0 + coreRect.x1) / 2 - podium.x0;
    if (run) u = run.margin + (Math.floor((u - run.margin) / run.pitch) + 0.5) * run.pitch;
    plan.entrance = { face: 0, u, width: run ? run.pitch - 0.8 : 4, height: y };
  }

  /*----- slab edges, balconies, services -----*/

  const point = (run: FacadeRun, u: number, out: number): [number, number] => [
    run.origin[0] + run.along[0] * u + run.normal[0] * out,
    run.origin[2] + run.along[1] * u + run.normal[1] * out,
  ];
  const rectOf = (run: FacadeRun, u0: number, u1: number, o0: number, o1: number): Rect => {
    const [ax, az] = point(run, u0, o0);
    const [bx, bz] = point(run, u1, o1);
    return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
  };

  for (const { tier, stack } of sections) {
    if (tier.kind === 'terrace') continue;
    for (let j = 1; j <= tier.floors; j++) {
      const y = tier.y0 + j * tier.floorHeight;
      box('concrete', 'slab-edge', inset(tier.rect, -0.14), y - 0.06, y + 0.16, 1);
    }
    for (const run of plan.runs.filter((r) => r.tier === tier.id)) {
      if (run.face === 0 || run.face === 2) {
        // balcony columns: one apartment (two or three bays) wide
        let b = 0;
        for (let c = 0; b < run.bays; c++) {
          const size = Math.min(run.bays - b, 2 + Math.floor(h('col-size', stack, run.face, c) * 2));
          const t = h('col-type', stack, run.face, c);
          const type = t < 0.42 ? 'panel' : t < 0.68 ? 'rail' : 'none';
          const dep = 1.1 + 0.5 * h('col-depth', stack, run.face, c);
          const u0 = run.margin + b * run.pitch + 0.12;
          const u1 = run.margin + (b + size) * run.pitch - 0.12;
          for (let j = 0; j < tier.floors; j++) {
            const floor = tier.firstFloor + j;
            const y = tier.y0 + j * tier.floorHeight;
            if (type === 'none') {
              // services: an AC unit under one window, the odd shutter
              if (h('ac', stack, run.face, c, floor) < 0.45) {
                const u = u0 + 0.3 + (u1 - u0 - 1.2) * h('ac-u', stack, c, floor);
                box('metal', 'ac', rectOf(run, u, u + 0.85, 0.02, 0.38), y + 0.12, y + 0.72, 1);
              }
              if (h('shutter', stack, run.face, c, floor) < 0.22) {
                box(
                  'timber',
                  'shutter',
                  rectOf(run, u0, u0 + run.pitch * 0.45, 0.02, 0.08),
                  y + 0.3,
                  y + tier.floorHeight - 0.35,
                  1,
                );
              }
              continue;
            }
            if (h('balcony-skip', stack, run.face, c, floor) < 0.08) continue;
            box('concrete', 'balcony', rectOf(run, u0, u1, 0, dep), y - 0.06, y + 0.14, 1);
            if (type === 'panel') {
              box('panel', 'balcony-panel', rectOf(run, u0, u1, dep - 0.06, dep), y + 0.14, y + 1.12, 1);
              box(
                'panel',
                'balcony-return',
                rectOf(run, u0, u0 + 0.06, 0.1, dep - 0.06),
                y + 0.14,
                y + 1.12,
                1,
              );
              box(
                'panel',
                'balcony-return',
                rectOf(run, u1 - 0.06, u1, 0.1, dep - 0.06),
                y + 0.14,
                y + 1.12,
                1,
              );
            } else {
              box('frame', 'balcony-rail', rectOf(run, u0, u1, dep - 0.07, dep - 0.01), y + 1.0, y + 1.07, 1);
              box('frame', 'balcony-rail', rectOf(run, u0, u1, dep - 0.06, dep - 0.02), y + 0.3, y + 0.34, 1);
              for (let u = u0 + 0.05; u < u1; u += 0.9) {
                box(
                  'frame',
                  'rail-post',
                  rectOf(run, u, u + 0.05, dep - 0.07, dep - 0.02),
                  y + 0.14,
                  y + 1.0,
                  1,
                );
              }
            }
            // props: potted plants, laundry-free
            if (h('pots', stack, run.face, c, floor) < 0.4) {
              const n = 1 + Math.floor(3 * h('pot-n', stack, c, floor));
              for (let k = 0; k < n; k++) {
                const u = u0 + 0.4 + (u1 - u0 - 0.8) * h('pot-u', stack, c, floor, k);
                const [px, pz] = point(run, u, dep * 0.55);
                const r = 0.22 + 0.22 * h('pot-r', stack, c, floor, k);
                ctx.cylinder({
                  role: 'plant',
                  tag: 'pot-plant',
                  axis: 'y',
                  x: px,
                  y: y + 0.14,
                  z: pz,
                  length: 0.5 + 1.0 * h('pot-h', stack, c, floor, k),
                  r0: r * 0.7,
                  r1: r,
                  sides: 6,
                  detail: 1,
                });
              }
            }
            if (h('shutter', stack, run.face, c, floor) < 0.18) {
              box(
                'timber',
                'shutter',
                rectOf(run, u1 - run.pitch * 0.5, u1, 0.02, 0.08),
                y + 0.2,
                y + tier.floorHeight - 0.4,
                1,
              );
            }
          }
          // a drainpipe on every other column line
          if (c > 0 && h('drain', stack, run.face, c) < 0.5) {
            const [px, pz] = point(run, u0 - 0.12, 0.2);
            ctx.cylinder({
              role: 'metal',
              tag: 'drainpipe',
              axis: 'y',
              x: px,
              y: tier.y0,
              z: pz,
              length: tier.y1 - tier.y0,
              r0: 0.075,
              r1: 0.075,
              sides: 6,
              detail: 1,
            });
          }
          b += size;
        }
      } else {
        // side walls: AC compressors under the windows
        for (let j = 0; j < tier.floors; j++) {
          const floor = tier.firstFloor + j;
          const y = tier.y0 + j * tier.floorHeight;
          for (let bay = 0; bay < run.bays; bay++) {
            if (h('side-ac', stack, run.face, floor, bay) > 0.22) continue;
            const u = run.margin + (bay + 0.2) * run.pitch;
            box('metal', 'ac', rectOf(run, u, u + 0.85, 0.02, 0.4), y + 0.1, y + 0.7, 1);
          }
        }
      }
    }
  }

  // The main pair stands along the shop frontage. Build the rear terrace
  // as a lower group, leaving daylight between it and the main slabs.
  if (overrides.denseBlock)
    podiumWings(
      ctx,
      { ...podium, z1: Math.min(slabA.z0, slabB.z0) - 7 },
      shaftStart,
      Math.min(14, Math.round(F * 0.57)),
    );
  /*----- roofs -----*/

  plan.decks.push({ tier: (podiumTier ?? shops).id, rect: podium, y: podiumTop });
  parapet(podium, podiumTop, 1.0, [true, true, true, true], 'parapet', 'concrete');
  const tops = sections.filter(
    (s) => s.tier.y1 === Math.max(...sections.filter((t) => t.stack === s.stack).map((t) => t.tier.y1)),
  );
  const tall = tops.reduce((a, b) => (b.tier.y1 > a.tier.y1 ? b : a));
  const short = tops.find((s) => s !== tall)!;
  for (const { tier } of tops) {
    plan.decks.push({ tier: tier.id, rect: tier.rect, y: tier.y1 });
    parapet(tier.rect, tier.y1, 1.1, [true, true, true, true], 'parapet', 'concrete');
  }
  plan.decks.push({ tier: coreHigh.id, rect: coreRect, y: coreHigh.y1 });
  parapet(coreRect, coreHigh.y1, 1.0, [true, true, true, true], 'parapet', 'tile');

  // tall roof: access room, water tanks on a stand, vents
  {
    const r = tall.tier.rect;
    const y = tall.tier.y1;
    const keepOut: Rect[] = [];
    const ax = r.x0 + 2.5 + 3 * h('access-x');
    const access: Rect = { x0: ax, x1: ax + 4, z0: r.z0 + 2, z1: r.z0 + 5.2 };
    box('concrete', 'plant-access', access, y, y + 3, 0, 'roof');
    box(
      'lamp',
      'access-light',
      { x0: ax + 1.7, x1: ax + 2.3, z0: access.z1, z1: access.z1 + 0.2 },
      y + 2.4,
      y + 2.55,
    );
    keepOut.push(access);
    const tanks = 2 + Math.floor(2 * h('tanks'));
    const tr = 1.4 + 0.5 * h('tank-r');
    const stand: Rect = {
      x0: r.x1 - 3 - tanks * (2 * tr + 0.6),
      x1: r.x1 - 2.4,
      z0: r.z1 - 3 - 2 * tr - 1,
      z1: r.z1 - 2.4,
    };
    if (stand.x0 > access.x1 + 2) {
      box('frame', 'tank-stand', stand, y, y + 1.6, 0, 'metal');
      keepOut.push(stand);
      for (let i = 0; i < tanks; i++) {
        ctx.cylinder({
          role: 'metal',
          tag: 'water-tank',
          axis: 'y',
          x: stand.x0 + 0.3 + tr + i * (2 * tr + 0.6),
          y: y + 1.6,
          z: (stand.z0 + stand.z1) / 2,
          length: 2.6 + 1.2 * h('tank-h', i),
          r0: tr,
          r1: tr,
          sides: 14,
        });
      }
    }
    const bx = tall === tops[0] ? r.x0 + 0.6 : r.x1 - 0.6;
    plan.beacons.push({ x: bx, y: y + 1.6, z: r.z1 - 0.6, phase: h('beacon', 0) });
    keepOut.push({ x0: bx - 2, x1: bx + 2, z0: r.z1 - 2.6, z1: r.z1 + 1.4 });
    placePlant(inset(r, 1.8), y, 10, 0, keepOut, [
      ['vent', 1.4, 1.4, 1.3],
      ['ac', 2.2, 1.2, 1.4],
      ['duct', 5, 0.9, 0.9],
    ]);
  }
  // short roof: a shared garden with planters, a pergola and string lights
  {
    const r = short.tier.rect;
    const y = short.tier.y1;
    railing(r, y);
    const g = inset(r, 2.2);
    const gw = g.x1 - g.x0;
    for (let i = 0; i < 4; i++) {
      // planters along the front and back edges
      const x0 = g.x0 + (i % 2) * gw * 0.55;
      const pr: Rect =
        i < 2
          ? { x0, x1: x0 + gw * 0.4, z0: g.z1 - 1.2, z1: g.z1 }
          : { x0, x1: x0 + gw * 0.4, z0: g.z0, z1: g.z0 + 1.2 };
      box('concrete', 'garden-planter', pr, y, y + 0.6, 0, 'plant');
      for (let k = 0; k < 3; k++) {
        if (h('shrub', i, k) < 0.3) continue;
        const sx = pr.x0 + (pr.x1 - pr.x0) * (0.2 + 0.3 * k);
        const sr = 0.4 + 0.4 * h('shrub-r', i, k);
        ctx.cylinder({
          role: 'plant',
          tag: 'shrub',
          axis: 'y',
          x: sx,
          y: y + 0.6,
          z: (pr.z0 + pr.z1) / 2,
          length: 0.6 + 1.4 * h('shrub-h', i, k),
          r0: sr * 0.8,
          r1: sr,
          sides: 7,
          detail: 1,
        });
      }
    }
    // pergola over a table area in the middle
    const pc = (g.x0 + g.x1) / 2 + (h('pergola-x') - 0.5) * gw * 0.3;
    const pz = (g.z0 + g.z1) / 2;
    const p: Rect = { x0: pc - 3, x1: pc + 3, z0: pz - 2.2, z1: pz + 2.2 };
    for (const [px, pzz] of [
      [p.x0, p.z0],
      [p.x1 - 0.15, p.z0],
      [p.x0, p.z1 - 0.15],
      [p.x1 - 0.15, p.z1 - 0.15],
    ]) {
      box('timber', 'garden-post', { x0: px, x1: px + 0.15, z0: pzz, z1: pzz + 0.15 }, y, y + 2.6, 0);
    }
    for (let s = 0; s < 9; s++) {
      const sx = p.x0 + (s / 8) * (p.x1 - p.x0 - 0.08);
      box(
        'timber',
        'garden-slat',
        { x0: sx, x1: sx + 0.08, z0: p.z0 - 0.2, z1: p.z1 + 0.2 },
        y + 2.6,
        y + 2.75,
        1,
      );
    }
    for (let s = 0; s < 7; s++) {
      const sx = p.x0 + (s / 6) * (p.x1 - p.x0);
      box(
        'lamp',
        'string-light',
        { x0: sx - 0.05, x1: sx + 0.05, z0: pz - 0.05, z1: pz + 0.05 },
        y + 2.45,
        y + 2.55,
        1,
      );
    }
    const keepOut: Rect[] = [
      inset(p, -0.5),
      { x0: g.x0, x1: g.x1, z0: g.z1 - 1.6, z1: g.z1 },
      { x0: g.x0, x1: g.x1, z0: g.z0, z1: g.z0 + 1.6 },
    ];
    placePlant(g, y, 6, 1, keepOut, [
      ['vent', 1.4, 1.4, 1.3],
      ['ac', 2.2, 1.2, 1.4],
    ]);
  }
  // terrace: planters and a perforated front on the open floor
  {
    const t = sections.find((s) => s.tier.kind === 'terrace');
    if (t) {
      const r = { ...tallRect, z0: t.tier.rect.z1 };
      const y = t.tier.y0;
      box('panel', 'terrace-front', { x0: r.x0, x1: r.x1, z0: r.z1 - 0.08, z1: r.z1 }, y, y + 1.1, 0);
      for (let i = 0; i < 3; i++) {
        const x0 = r.x0 + 1 + i * ((r.x1 - r.x0 - 2) / 3);
        const pr: Rect = { x0, x1: x0 + (r.x1 - r.x0 - 2) / 3 - 1, z0: r.z1 - 1.5, z1: r.z1 - 0.3 };
        box('concrete', 'terrace-planter', pr, y, y + 0.7, 0, 'plant');
        for (let k = 0; k < 2; k++) {
          ctx.cylinder({
            role: 'plant',
            tag: 'terrace-tree',
            axis: 'y',
            x: pr.x0 + (pr.x1 - pr.x0) * (0.3 + 0.4 * k),
            y: y + 0.7,
            z: (pr.z0 + pr.z1) / 2,
            length: 1.2 + 1.4 * h('tree-h', i, k),
            r0: 0.5,
            r1: 0.9 + 0.4 * h('tree-r', i, k),
            sides: 7,
          });
        }
      }
      box(
        'lamp',
        'terrace-light',
        { x0: r.x0 + 1, x1: r.x1 - 1, z0: r.z0 + 1, z1: r.z0 + 1.2 },
        t.tier.y1 - 0.1,
        t.tier.y1 - 0.04,
      );
    }
  }
  // core: a lattice mast with antennas and a beacon
  {
    const y = coreHigh.y1;
    const mx = (coreRect.x0 + coreRect.x1) / 2;
    const mz = (coreRect.z0 + coreRect.z1) / 2;
    const mh = 10 + 8 * h('mast-h');
    const s = 0.9;
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      box(
        'frame',
        'mast',
        { x0: mx + dx * s - 0.12, x1: mx + dx * s + 0.12, z0: mz + dz * s - 0.12, z1: mz + dz * s + 0.12 },
        y,
        y + mh,
      );
    }
    for (let yy = y + 2.5; yy < y + mh; yy += 2.5) {
      box(
        'frame',
        'mast-tie',
        { x0: mx - s, x1: mx + s, z0: mz - s - 0.06, z1: mz - s + 0.06 },
        yy,
        yy + 0.1,
        1,
      );
    }
    for (let k = 0; k < 3; k++) {
      const ax = mx - 1.6 + 1.6 * k;
      box(
        'frame',
        'antenna',
        { x0: ax - 0.08, x1: ax + 0.08, z0: mz + s + 0.4, z1: mz + s + 0.56 },
        y,
        y + 3 + 3 * h('antenna', k),
        1,
      );
    }
    plan.beacons.push({ x: mx, y: y + mh + 0.6, z: mz, phase: h('beacon', 1) });
  }

  finishBounds(plan);
  return plan;
}
