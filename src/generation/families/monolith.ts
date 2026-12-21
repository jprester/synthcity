// Monolith (docs/concepts/architecture-06): a fortress-like giant. A dark
// glazed core stands between four plated legs that run the full height. The
// legs flare into sloping buttresses at the foot, narrow to a waist and step
// out again above it; a channel of red light climbs the deep slot between the
// front legs. Nearly windowless: light comes from the slot, the thin belts
// between the plated blocks and the glazing of the core.

import { intRange, lerpRange, weighted } from '../buildingFamilies.ts';
import {
  FACES,
  finishBounds,
  inset,
  type BuildingPlan,
  type Face,
  type PlanContext,
  type Rect,
} from '../planContext.ts';
import { basePlant, facePrism, faceSpan, mast, onFace, plateSchedule, streetBase } from './plating.ts';

export function planMonolith(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, pitch, sill, head, overrides } = ctx;
  const { solid, prism, levelY, addTier, addRun, addWall, zoneFor, parapet } = ctx;

  /*----- massing -----*/

  const cz = -3;
  const a = 7.5 + 2.5 * h('core-w'); // half the core's width: the front slot
  const b = 15 + 3 * h('core-d'); // half its depth
  const legW = 16 + 4 * h('leg-w');
  const proud = 3 + 2.5 * h('leg-proud'); // how far the legs stand before the core
  const gap = 6 + 3 * h('side-gap');
  const flare = 11.5 + 3.5 * h('flare');
  const core: Rect = { x0: -a, x1: a, z0: cz - b, z1: cz + b };
  const legs: Rect[] = [
    { x0: a, x1: a + legW, z0: cz + gap / 2, z1: cz + b + proud },
    { x0: -a - legW, x1: -a, z0: cz + gap / 2, z1: cz + b + proud },
    { x0: a, x1: a + legW, z0: cz - b - proud, z1: cz - gap / 2 },
    { x0: -a - legW, x1: -a, z0: cz - b - proud, z1: cz - gap / 2 },
  ];
  const out = flare + 3;
  const plinth: Rect = {
    x0: -a - legW - out,
    x1: a + legW + out,
    z0: cz - b - proud - out,
    z1: cz + b + proud + out,
  };

  const base = streetBase(ctx, plinth);
  const shaftStart = plan.floors.length;
  const F = Math.max(40, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  const blocks = plateSchedule(ctx, F, [9, 17]);
  const levels = plan.floors.length;
  const footY = levelY(shaftStart);
  const topY = levelY(levels);

  /*----- the core -----*/

  const coreTier = addTier('section', core, shaftStart, levels, 1);
  for (const face of FACES)
    if (!addRun(coreTier, face, 'office', pitch, sill, head, 0.6)) addWall(coreTier, face, 'louver');
  for (let f = shaftStart; f < levels;) {
    const n = Math.min(levels - f, intRange(spec.occupancy.groupFloors, h('group', f)));
    zoneFor(
      f,
      n,
      'office',
      weighted(spec.occupancy.busy, h('busy', f)),
      lerpRange(spec.occupancy.warmth, h('warmth', f)),
    );
    f += n;
  }
  // the light channel up the front slot, between two deep fins
  const slotW = 3 + 2 * h('slot-w');
  const slotX = (h('slot-x') - 0.5) * (2 * a - slotW - 4);
  const slotTop = footY + (topY - footY) * (0.55 + 0.35 * h('slot-top'));
  solid({
    role: 'channel',
    tag: 'light-channel',
    ...onFace(core, 0, slotX - slotW / 2, slotX + slotW / 2, 0, 0.5),
    y0: footY,
    y1: slotTop,
  });
  for (const s of [-1, 1]) {
    const t = slotX + s * (slotW / 2 + 0.35);
    solid({
      role: 'metal',
      tag: 'fin',
      ...onFace(core, 0, t - 0.35, t + 0.35, 0, 1.8),
      y0: footY,
      y1: slotTop + 3,
    });
  }
  // a shorter, narrower one up the back
  const backX = (h('back-x') - 0.5) * (2 * a - 6);
  solid({
    role: 'channel',
    tag: 'light-channel',
    ...onFace(core, 2, backX - slotW * 0.3, backX + slotW * 0.3, 0, 0.5),
    y0: footY + (topY - footY) * 0.25,
    y1: footY + (topY - footY) * (0.6 + 0.3 * h('back-top')),
  });
  // a hairline of light deep in one side gap
  const side: Face = h('side-light') < 0.5 ? 1 : 3;
  solid({
    role: 'channel',
    tag: 'light-channel',
    ...onFace(core, side, cz - 0.6, cz + 0.6, 0, 0.4),
    y0: footY + (topY - footY) * 0.2,
    y1: footY + (topY - footY) * (0.6 + 0.3 * h('side-top')),
  });

  /*----- the legs -----*/

  const keepOut: Rect[] = [inset(core, -1)];
  const waist = levelY(shaftStart + Math.round(F * (0.36 + 0.12 * h('waist'))));
  const tallest = Math.floor(h('tallest') * 4);
  legs.forEach((leg, k) => {
    const right = leg.x0 > 0;
    const front = k < 2;
    const outer: Face[] = [front ? 0 : 2, right ? 1 : 3];
    // each leg ends at a block boundary; the tallest reaches the core's top
    const drop = k === tallest ? 0 : 1 + Math.floor(h('leg-top', k) * 2);
    const plated = blocks.filter((q) => !q.belt);
    const end = plated[Math.max(1, plated.length - 1 - drop)].end;
    const stepProud = 3 + 1.4 * h('step-out', 0);
    let steppedOut = false;
    for (const block of blocks) {
      if (block.end > end) break;
      if (block.belt) {
        const belt = addTier('mass', inset(leg, 0.7), block.first, block.end, k + 2);
        for (const face of FACES)
          if (!outer.includes(face) || !addRun(belt, face, 'lobby', pitch, 0.5, 0.7, 0.8))
            addWall(belt, face, 'louver');
        continue;
      }
      const tier = addTier('mass', leg, block.first, block.end, k + 2, FACES, block.first > shaftStart);
      for (const face of FACES) addWall(tier, face, outer.includes(face) ? 'louver' : 'plate');
      // two plates on each outer face, a dark groove between them; above the
      // waist they stand further out, over a sloping underside
      const upper = tier.y0 >= waist;
      const t = upper ? stepProud : 0.8;
      const chamfer = upper && !steppedOut;
      for (const face of outer) {
        const [s0, s1] = faceSpan(leg, face);
        const groove = 1.8 + 1.4 * h('groove', k, face);
        const mid = s0 + (s1 - s0) * (0.38 + 0.24 * h('groove-at', k, face));
        // the side plates also close the corner against the front ones
        const c0 = (face === 1 || face === 3) && !front ? t : 0;
        const c1 = (face === 1 || face === 3) && front ? t : 0;
        const y0 = tier.y0 + (chamfer ? t * 2.6 : 0.25);
        for (const [p0, p1] of [
          [s0 - c0, mid - groove / 2],
          [mid + groove / 2, s1 + c1],
        ]) {
          solid({
            role: 'plate',
            tag: 'armour',
            ...onFace(leg, face, p0, p1, 0, t),
            y0,
            y1: tier.y1 - 0.25,
            bottom: true,
          });
          if (chamfer)
            prism(
              facePrism(
                leg,
                face,
                p0,
                p1,
                [
                  [0, tier.y0],
                  [t, y0],
                  [0, y0],
                ],
                'plate',
                'chamfer',
              ),
            );
        }
        if (h('groove-light', k, face, block.first) < 0.22)
          solid({
            role: 'channel',
            tag: 'light-channel',
            ...onFace(leg, face, mid - 0.45, mid + 0.45, 0, 0.3),
            y0: tier.y0 + 2,
            y1: tier.y0 + (tier.y1 - tier.y0) * (0.4 + 0.5 * h('groove-len', k, face, block.first)),
          });
      }
      if (chamfer) steppedOut = true;
    }
    // sloping buttresses on the outer faces, in line with the plates
    const reach = [flare, flare * 0.85];
    outer.forEach((face, j) => {
      const [s0, s1] = faceSpan(leg, face);
      const groove = 1.8 + 1.4 * h('groove', k, face);
      const mid = s0 + (s1 - s0) * (0.38 + 0.24 * h('groove-at', k, face));
      [
        [s0, mid - groove / 2],
        [mid + groove / 2, s1],
      ].forEach(([p0, p1], i) => {
        const rise = 30 + 46 * h('buttress', k, j, i);
        const low = 4 + 14 * h('buttress-low', k, j, i);
        prism(
          facePrism(
            leg,
            face,
            p0,
            p1,
            [
              [0, footY],
              [reach[j], footY],
              [reach[j], footY + low],
              [0, footY + low + rise],
            ],
            'plate',
            'buttress',
          ),
        );
      });
    });
    keepOut.push(inset(leg, -flare - 0.5));
    // a sloping cap, high toward the core
    const capY = levelY(end);
    const rise = 8 + 10 * h('cap', k);
    plan.wedges.push({
      role: 'plate',
      rect: leg,
      y0: capY,
      yLow: capY + 2,
      yHigh: capY + 2 + rise,
      high: right ? 3 : 1,
    });
    plan.beacons.push({
      x: right ? leg.x0 + 0.6 : leg.x1 - 0.6,
      y: capY + 2.6 + rise,
      z: (leg.z0 + leg.z1) / 2,
      phase: h('beacon', k),
    });
  });

  /*----- roofs -----*/

  plan.decks.push({ tier: coreTier.id, rect: core, y: topY });
  parapet(core, topY, 1.4, [true, true, true, true], 'parapet', 'plate');
  mast(ctx, 0, cz, topY, 22 + 20 * h('mast'), h('beacon', 9));
  ctx.placePlant(inset(core, 2), topY, 8, 0, [{ x0: -2, x1: 2, z0: cz - 2, z1: cz + 2 }]);
  basePlant(ctx, base, keepOut);

  // collision for the buttresses, as boxes to half their reach. Tiers come
  // first in colliders (PlannedKit reads them by tier id).
  for (const leg of legs) plan.colliders.push({ ...inset(leg, -flare / 2), y0: footY, y1: footY + 32 });
  finishBounds(plan);
  return plan;
}
