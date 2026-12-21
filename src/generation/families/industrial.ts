// Industrial megastructure (docs/concepts/architecture-01/industrial.png):
// staggered concrete masses that cantilever further at every level, carried
// by leaning buttresses; a clerestory band at the top of each mass and
// recessed glazed workshop floors between them; a service spine with an
// exterior zig-zag stair and a pipe bank in the slot beside it; a dock hall
// at street level; cooling stacks, fan housings and a lattice mast on top.
//
// Everything is laid out with the spine on +x and mirrored when the lot's
// hash puts it on -x.

import { intRange, lerpRange, weighted, type SurfaceRole } from '../buildingFamilies.ts';
import {
  finishBounds,
  inset,
  type BuildingPlan,
  type Face,
  type PlanContext,
  type Rect,
  type Solid,
  type Tier,
} from '../planContext.ts';

export function planIndustrial(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, pitch, sill, head, overrides, width, depth } = ctx;
  const { level, levelY, addTier, zoneFor, addRun, addWall, parapet, placePlant } = ctx;

  // mirroring: the layout below is written with the spine on +x
  const side = h('spine-side') < 0.5 ? 1 : -1;
  const X = (x: number) => x * side;
  const R = (r: Rect): Rect => (side > 0 ? r : { x0: -r.x1, x1: -r.x0, z0: r.z0, z1: r.z1 });
  const solid = (s: Solid) => ctx.solid({ ...s, ...R(s) });
  const box = (role: SurfaceRole, tag: string, r: Rect, y0: number, y1: number, extra: Partial<Solid> = {}) =>
    solid({ role, tag, ...r, y0, y1, ...extra });

  /*----- massing -----*/

  const lean = 7 + 4 * h('lean');
  const W = width - 2 * (lean + 1);
  const D = Math.min(depth - 2 * (lean + 1), (overrides.denseBlock ? 82 : 60) + 16 * h('depth'));
  const sw = 11 + 4 * h('spine-w');
  const sd = 14 + 6 * h('spine-d');
  const gap = 5 + 2.5 * h('slot-w');
  const spine: Rect = { x0: W / 2 - sw, x1: W / 2, z0: D / 2 - 5 - sd, z1: D / 2 - 5 };
  const regionX0 = -W / 2;
  const regionX1 = spine.x0 - gap;
  const target = Math.round(overrides.floors ?? intRange(spec.floors, h('floors')));
  const masses = Math.max(2, Math.min(5, Math.round(target / 4.5)));
  const stepX = 4.5 + 2 * h('step-x');
  const stepZ = 3.6 + 2.4 * h('step-z');
  const stepBack = 1.5 * h('step-back');
  const reveal = 2.5 + 2 * h('reveal');
  const massRect = (k: number): Rect => {
    const n = masses - 1 - k;
    return { x0: regionX0 + n * stepX, x1: regionX1, z0: -D / 2 + n * stepBack, z1: D / 2 - n * stepZ };
  };

  /*----- levels -----*/

  const hallH = lerpRange(spec.lobbyHeight, h('hall-h'));
  level(hallH, 'lobby');
  type Part = { kind: 'mass' | 'band' | 'neck'; k: number; first: number; end: number };
  const parts: Part[] = [];
  const add = (kind: Part['kind'], k: number, floors: number) => {
    const first = plan.floors.length;
    for (let i = 0; i < floors; i++) level(fh, 'workshop');
    parts.push({ kind, k, first, end: first + floors });
  };
  for (let k = 0; k < masses; k++) {
    const solidFloors = 1 + (h('mass-floors', k) < 0.55 ? 1 : 0);
    add('mass', k, solidFloors);
    add('band', k, 1);
    if (k < masses - 1) add('neck', k, 1 + (h('neck-floors', k) < 0.35 ? 1 : 0));
  }
  const blockTop = plan.floors.length;
  const extra = 2 + (h('spine-extra') < 0.5 ? 1 : 0);
  for (let i = 0; i < extra; i++) level(fh, 'mechanical');
  const spineTop = plan.floors.length;

  /*----- tiers -----*/

  const m0 = massRect(0);
  const hallRect: Rect = { x0: m0.x0 + 3, x1: regionX1, z0: m0.z0 + 2, z1: m0.z1 - 5 };
  const hall = addTier('lobby', R(hallRect), 0, 1, 1);
  const tiers: { part: Part; tier: Tier }[] = [];
  for (const part of parts) {
    const m = massRect(part.k);
    const r =
      part.kind === 'neck' ? { x0: m.x0 + reveal, x1: m.x1, z0: m.z0 + reveal, z1: m.z1 - reveal } : m;
    const soffit = part.kind === 'mass';
    const kind = part.kind === 'mass' ? 'mass' : 'section';
    tiers.push({ part, tier: addTier(kind, R(r), part.first, part.end, 1, undefined, soffit) });
  }
  const spineBase = addTier('core', R(spine), 0, 1, 2);
  const spineShaft = addTier('core', R(spine), 1, spineTop, 2);
  const top = tiers[tiers.length - 1].tier;
  const topRect = massRect(masses - 1);
  const topY = top.y1;
  const spineY = spineShaft.y1;

  /*----- occupancy -----*/

  zoneFor(0, 1, 'lobby', 0.75, 0.95);
  for (const { part } of tiers) {
    const n = part.end - part.first;
    if (part.kind === 'mass') zoneFor(part.first, n, 'service', 0.04, 0.9);
    else {
      const busy = weighted(spec.occupancy.busy, h('busy', part.first));
      const warmth = lerpRange(spec.occupancy.warmth, h('warmth', part.first));
      zoneFor(part.first, n, 'workshop', part.kind === 'neck' ? Math.max(busy, 0.35) : busy, warmth);
    }
  }
  zoneFor(blockTop, spineTop - blockTop, 'mechanical', 0, 0);
  for (const zone of plan.zones)
    for (let i = 0; i < zone.floors; i++) plan.floors[zone.firstFloor + i].use = zone.use;

  /*----- facades -----*/

  // hall: dock bays on the front, a high clerestory on the sides
  const dockPitch = 6.5;
  const dockOpen = 5.6;
  if (!addRun(hall, 0, 'workshop', dockPitch, 0.08, hallH - dockOpen, 2)) addWall(hall, 0, 'concrete');
  for (const face of [1, 3] as Face[]) {
    if (!addRun(hall, face, 'workshop', pitch * 0.8, hallH - 3.4, 0.8)) addWall(hall, face, 'concrete');
  }
  addWall(hall, 2, 'concrete');
  for (const { part, tier } of tiers) {
    for (const face of [0, 1, 2, 3] as Face[]) {
      if (part.kind === 'mass') {
        addWall(tier, face, 'concrete');
        continue;
      }
      const ok =
        part.kind === 'band'
          ? addRun(tier, face, 'workshop', pitch * 0.8, fh - 0.6 - 1.9, 0.6)
          : addRun(tier, face, 'workshop', pitch, sill, head);
      if (!ok) addWall(tier, face, 'concrete');
    }
  }
  for (const face of [0, 1, 2, 3] as Face[]) addWall(spineBase, face, 'concrete');
  for (const face of [0, 1, 2, 3] as Face[]) {
    // two stair windows a floor, but for the front with its outside stair
    const pierS = ((face === 2 ? sw : sd) - 2 * 2.4) / 2;
    if (face === 0 || !addRun(spineShaft, face, 'stair', 2.4, 1.5, 1.6, pierS))
      addWall(spineShaft, face, 'concrete');
  }

  /*----- structure: cornices, legs -----*/

  for (const { part, tier } of tiers) {
    if (part.kind !== 'band') continue;
    const r = massRect(part.k);
    // a heavy cornice over each mass and a sill ledge under its clerestory
    box('concrete', 'cornice', inset(r, -0.45), tier.y1 - 0.8, tier.y1 + 0.15, { top: 'roof', bottom: true });
    box('concrete', 'ledge', inset(r, -0.3), tier.y0 + fh - 0.6 - 1.9 - 0.25, tier.y0 + fh - 0.6 - 1.9, {
      detail: 1,
      bottom: true,
    });
  }
  // leaning buttresses under the top mass: two or three on the far side,
  // and on the front for half the lots
  const legTop = levelY(tiers.find((t) => t.part.k === masses - 1)!.part.first);
  const legs = D > 66 ? 3 : 2;
  for (let i = 0; i < legs; i++) {
    const zc = lerpRange([topRect.z0 + 6, topRect.z1 - 6], i / (legs - 1));
    const x0 = topRect.x0;
    const profile: [number, number][] = [
      [X(x0 - lean), 0],
      [X(x0 - lean + 6.5), 0],
      [X(x0 + 3.2), legTop],
      [X(x0), legTop],
    ];
    ctx.prism({ role: 'concrete', tag: 'buttress', axis: 'z', a0: zc - 1.7, a1: zc + 1.7, profile });
    box(
      'concrete',
      'footing',
      { x0: x0 - lean - 0.6, x1: x0 - lean + 7.1, z0: zc - 2.3, z1: zc + 2.3 },
      0,
      0.9,
    );
  }
  if (h('front-legs') < 0.5) {
    const z1 = topRect.z1;
    for (const f of [0.12, 0.55]) {
      const xc = lerpRange([topRect.x0 + 3, regionX1 - 3], f);
      const [a0, a1] = [X(xc - 1.7), X(xc + 1.7)].sort((a, b) => a - b);
      const profile: [number, number][] = [
        [z1 + lean, 0],
        [z1 + lean - 6.5, 0],
        [z1 - 3.2, legTop],
        [z1, legTop],
      ];
      ctx.prism({ role: 'concrete', tag: 'buttress', axis: 'x', a0, a1, profile });
      box(
        'concrete',
        'footing',
        { x0: xc - 2.3, x1: xc + 2.3, z0: z1 + lean - 7.1, z1: z1 + lean + 0.6 },
        0,
        0.9,
      );
    }
  }
  for (const p of plan.prisms) {
    const us = p.profile.map((q) => q[0]);
    const [u0, u1] = [Math.min(...us), Math.max(...us)];
    plan.colliders.push(
      p.axis === 'z'
        ? { x0: u0, x1: u1, y0: 0, y1: legTop, z0: p.a0, z1: p.a1 }
        : { x0: p.a0, x1: p.a1, y0: 0, y1: legTop, z0: u0, z1: u1 },
    );
  }

  /*----- docks -----*/

  {
    const run = plan.runs.find((r) => r.tier === hall.id && r.face === 0);
    const zf = hallRect.z1;
    if (run) {
      for (let b = 0; b < run.bays; b++) {
        const u = run.margin + (b + 0.5) * run.pitch;
        const x = run.origin[0] + run.along[0] * u; // already mirrored
        const xs = side * x; // back to the canonical frame for solid()
        const closed = h('dock-closed', b) < 0.55;
        const w = run.pitch - 0.6;
        if (closed) {
          const drop = h('dock-drop', b) < 0.3 ? 2.2 + 1.4 * h('dock-h', b) : 0;
          box(
            'shutter',
            'dock-door',
            { x0: xs - w / 2, x1: xs + w / 2, z0: zf, z1: zf + 0.12 },
            drop + 0.08,
            dockOpen + 0.1,
          );
        }
        box(
          'lamp',
          'dock-light',
          { x0: xs - 0.5, x1: xs + 0.5, z0: zf + 0.1, z1: zf + 0.45 },
          dockOpen + 0.5,
          dockOpen + 0.65,
        );
      }
      plan.entrance = {
        face: 0,
        u: run.margin + run.pitch * Math.floor(run.bays / 2),
        width: run.pitch - 0.6,
        height: dockOpen,
      };
    }
    box(
      'metal',
      'dock-canopy',
      { x0: hallRect.x0 + 1, x1: hallRect.x1 - 1, z0: zf - 0.2, z1: zf + 3.6 },
      dockOpen + 0.9,
      dockOpen + 1.35,
      { bottom: true, top: 'roof' },
    );
  }

  /*----- service spine: zig-zag stair, cage, lamps -----*/

  {
    const zS = spine.z1;
    const lw = 2.3; // landing width
    for (let i = 1; i < spineTop; i++) {
      const y = levelY(i);
      const left = i % 2 === 0;
      const lx: Rect = left
        ? { x0: spine.x0, x1: spine.x0 + lw, z0: zS, z1: zS + 3 }
        : { x0: spine.x1 - lw, x1: spine.x1, z0: zS, z1: zS + 3 };
      box('metal', 'landing', lx, y - 0.22, y, { bottom: true });
      box('lamp', 'landing-light', inset(lx, 0.8), y - 0.3, y - 0.22);
      if (i < spineTop - 1) {
        // flight to the next landing, on the other side
        const y1 = levelY(i + 1);
        const [xa, xb] = left ? [spine.x0 + lw, spine.x1 - lw] : [spine.x1 - lw, spine.x0 + lw];
        const profile: [number, number][] = [
          [X(xa), y - 0.32],
          [X(xb), y1 - 0.32],
          [X(xb), y1],
          [X(xa), y],
        ];
        ctx.prism({
          role: 'metal',
          tag: 'flight',
          axis: 'z',
          a0: zS + 1.6,
          a1: zS + 2.9,
          profile,
          detail: 0,
        });
        const rail: [number, number][] = [
          [X(xa), y + 0.92],
          [X(xb), y1 + 0.92],
          [X(xb), y1 + 1.0],
          [X(xa), y + 1.0],
        ];
        ctx.prism({
          role: 'frame',
          tag: 'stair-rail',
          axis: 'z',
          a0: zS + 2.86,
          a1: zS + 2.94,
          profile: rail,
          detail: 1,
        });
      }
      box(
        'frame',
        'cage-tie',
        { x0: spine.x0, x1: spine.x1, z0: zS + 2.95, z1: zS + 3.1 },
        y + 1.0,
        y + 1.1,
        {
          detail: 1,
        },
      );
    }
    for (const x of [spine.x0 + 0.05, spine.x1 - 0.3]) {
      box('frame', 'cage-post', { x0: x, x1: x + 0.25, z0: zS + 2.85, z1: zS + 3.1 }, 0, spineY + 1.1);
    }
  }

  /*----- pipe bank in the slot -----*/

  const pipeTop = topY + 1.6;
  {
    const count = 3 + Math.floor(2 * h('pipes'));
    const cx = (regionX1 + spine.x0) / 2;
    for (let i = 0; i < count; i++) {
      const r = 0.5 + 0.5 * h('pipe-r', i);
      const col = i % 2 === 0 ? -1 : 1;
      const x = cx + col * Math.min(gap / 2 - r - 0.35, 1.3);
      const z = spine.z1 - 1.2 - i * 2.1;
      const role: SurfaceRole = h('pipe-paint', i) < 0.6 ? 'pipe' : 'metal';
      const yTop = pipeTop + i * 0.25;
      ctx.cylinder({
        role,
        tag: 'pipe',
        axis: 'y',
        x: X(x),
        y: 0.3,
        z,
        length: yTop - 0.3,
        r0: r,
        r1: r,
        sides: 12,
      });
      for (let y = 4; y < yTop - 1; y += 6 + h('flange', i) * 2) {
        ctx.cylinder({
          role,
          tag: 'flange',
          axis: 'y',
          x: X(x),
          y,
          z,
          length: 0.28,
          r0: r + 0.12,
          r1: r + 0.12,
          sides: 12,
          detail: 1,
        });
      }
      // elbow over the parapet and a run across the roof toward the stacks
      box(
        role,
        'elbow',
        { x0: x - r * 1.05, x1: x + r * 1.05, z0: z - r * 1.05, z1: z + r * 1.05 },
        yTop,
        yTop + r * 2.1,
      );
      const len = 8 + 8 * h('pipe-run', i);
      const x0 = Math.min(X(x), X(x - len));
      ctx.cylinder({
        role,
        tag: 'pipe-run',
        axis: 'x',
        x: x0,
        y: yTop + r * 1.05,
        z,
        length: len,
        r0: r,
        r1: r,
        sides: 12,
      });
    }
  }

  /*----- roofs -----*/

  plan.decks.push(
    { tier: top.id, rect: top.rect, y: topY },
    { tier: spineShaft.id, rect: spineShaft.rect, y: spineY },
  );
  parapet(top.rect, topY, 1.2, [true, true, true, true], 'parapet', 'concrete');
  parapet(spineShaft.rect, spineY, 1.1, [true, true, true, true], 'parapet', 'concrete');
  const keepOut: Rect[] = [];
  // the pipe runs cross the roof along the slot side
  keepOut.push(R({ x0: regionX1 - 17, x1: regionX1, z0: spine.z1 - 12, z1: spine.z1 }));
  {
    // cooling stacks in a row at the back
    const n = 2 + Math.floor(3 * h('stacks'));
    const rb = 3.4 + 1.4 * h('stack-r');
    const hc = 9 + 6 * h('stack-h');
    const zc = topRect.z0 + rb + 2.5;
    const span = regionX1 - 18 - (topRect.x0 + rb + 2);
    for (let i = 0; i < n; i++) {
      const x = topRect.x0 + rb + 2 + (n === 1 ? 0 : (i / (n - 1)) * Math.max(0, span));
      if (i > 0 && span / (n - 1) < 2 * rb + 1.5) break;
      const plinth = { x0: x - rb - 0.6, x1: x + rb + 0.6, z0: zc - rb - 0.6, z1: zc + rb + 0.6 };
      box('louver', 'plant-plenum', plinth, topY, topY + 3, { top: 'metal' });
      keepOut.push(R(plinth));
      const hs = hc * (0.85 + 0.3 * h('stack-hi', i));
      ctx.cylinder({
        role: 'concrete',
        tag: 'stack',
        axis: 'y',
        x: X(x),
        y: topY + 3,
        z: zc,
        length: hs * 0.68,
        r0: rb,
        r1: rb * 0.76,
        sides: 20,
      });
      ctx.cylinder({
        role: 'concrete',
        tag: 'stack',
        axis: 'y',
        x: X(x),
        y: topY + 3 + hs * 0.68,
        z: zc,
        length: hs * 0.32,
        r0: rb * 0.76,
        r1: rb * 0.84,
        sides: 20,
        open: true,
      });
      if (h('stack-plume', i) < 0.75)
        plan.plumes.push({ x: X(x), y: topY + 2.5 + hs, z: zc, strength: 0.8 + 0.2 * h('stack-steam', i) });
    }
  }
  // lattice mast on the spine
  {
    const mx = (spine.x0 + spine.x1) / 2;
    const mz = (spine.z0 + spine.z1) / 2;
    const mh = 18 + 10 * h('mast-h');
    const s = 1.3;
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const t = 0.18;
      box(
        'frame',
        'mast',
        { x0: mx + dx * s - t, x1: mx + dx * s + t, z0: mz + dz * s - t, z1: mz + dz * s + t },
        spineY,
        spineY + mh,
      );
    }
    for (let y = spineY + 3; y < spineY + mh; y += 3) {
      box(
        'frame',
        'mast-tie',
        { x0: mx - s, x1: mx + s, z0: mz - s - 0.08, z1: mz - s + 0.08 },
        y,
        y + 0.14,
        { detail: 1 },
      );
      box(
        'frame',
        'mast-tie',
        { x0: mx - s, x1: mx + s, z0: mz + s - 0.08, z1: mz + s + 0.08 },
        y,
        y + 0.14,
        { detail: 1 },
      );
    }
    box(
      'frame',
      'mast',
      { x0: mx - 0.12, x1: mx + 0.12, z0: mz - 0.12, z1: mz + 0.12 },
      spineY + mh,
      spineY + mh + 7,
    );
    plan.beacons.push({ x: X(mx), y: spineY + mh + 7.6, z: mz, phase: h('beacon', 0) });
    plan.beacons.push({ x: X(mx + s), y: spineY + mh * 0.6, z: mz + s, phase: h('beacon', 1) });
  }
  // corner beacons on the top mass
  plan.beacons.push(
    { x: X(topRect.x0 + 0.6), y: topY + 1.8, z: topRect.z1 - 0.6, phase: h('beacon', 2) },
    { x: X(topRect.x0 + 0.6), y: topY + 1.8, z: topRect.z0 + 0.6, phase: h('beacon', 3) },
  );
  for (const b of plan.beacons.slice(2)) keepOut.push({ x0: b.x - 2, x1: b.x + 2, z0: b.z - 2, z1: b.z + 2 });
  // fans and chillers on the front of the roof
  const before = plan.solids.length;
  placePlant(inset(top.rect, 2.4), topY, 18, 0, keepOut, [
    ['fan', 6, 6, 2.4],
    ['fan', 6, 6, 2.4],
    ['chiller', 4.6, 2.4, 2.5],
    ['duct', 7.5, 1.2, 1.3],
  ]);
  // fan discs on the fan housings
  for (const s of plan.solids.slice(before)) {
    if (s.tag !== 'plant-fan') continue;
    const x = (s.x0 + s.x1) / 2;
    const z = (s.z0 + s.z1) / 2;
    ctx.cylinder({
      role: 'metal',
      tag: 'fan-ring',
      axis: 'y',
      x,
      y: s.y1,
      z,
      length: 0.5,
      r0: 2.4,
      r1: 2.4,
      sides: 16,
      open: true,
      detail: 1,
    });
  }

  finishBounds(plan);
  return plan;
}
