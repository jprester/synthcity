// Machine tower (docs/concepts/architecture-06): a black slab that looks more
// like equipment than a building. Armour plates of different depths hang on a
// dark frame; vertical channels between them hold red light and pipework,
// pods with sloped undersides cling to the sides, and thin red lines cross
// the front where the plates part.

import { intRange, lerpRange, weighted } from '../buildingFamilies.ts';
import {
  FACES,
  finishBounds,
  inset,
  type BuildingPlan,
  type PlanContext,
  type Rect,
} from '../planContext.ts';
import { basePlant, facePrism, faceSpan, mast, onFace, plateSchedule, streetBase } from './plating.ts';

export function planMachine(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, pitch, overrides } = ctx;
  const { solid, prism, cylinder, levelY, addTier, addRun, addWall, zoneFor, parapet } = ctx;

  const cz = -3;
  const w = 40 + 10 * h('body-w');
  const d = 32 + 10 * h('body-d');
  const body: Rect = { x0: -w / 2, x1: w / 2, z0: cz - d / 2, z1: cz + d / 2 };
  const base = streetBase(ctx, inset(body, -9 - 3 * h('plinth')));
  const shaftStart = plan.floors.length;
  const F = Math.max(30, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  const blocks = plateSchedule(ctx, F, [11, 20]);
  const levels = plan.floors.length;
  const footY = levelY(shaftStart);
  const topY = levelY(levels);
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

  /*----- columns of plates with channels between them, per face -----*/

  const columns = FACES.map((face) => {
    const [lo, hi] = faceSpan(body, face);
    const n = face === 0 || face === 2 ? 3 + Math.floor(h('columns', face) * 2) : 3;
    const channels = Array.from({ length: n - 1 }, (_, i) => 2.4 + 2.4 * h('channel-w', face, i));
    const weights = Array.from({ length: n }, (_, i) => 0.7 + 0.8 * h('plate-w', face, i));
    const free = hi - lo - channels.reduce((s, c) => s + c, 0);
    const sum = weights.reduce((s, c) => s + c, 0);
    const plates: [number, number][] = [];
    const gaps: [number, number][] = [];
    let t = lo;
    weights.forEach((weight, i) => {
      plates.push([t, t + (free * weight) / sum]);
      t += (free * weight) / sum;
      if (i < n - 1) gaps.push([t, (t += channels[i])]);
    });
    return { plates, gaps };
  });

  for (const block of blocks) {
    const first = block.first > shaftStart;
    if (block.belt) {
      const belt = addTier('core', body, block.first, block.end, 1);
      for (const face of FACES)
        if (!addRun(belt, face, 'office', pitch, 0.5, 0.7, 1)) addWall(belt, face, 'louver');
      continue;
    }
    const tier = addTier('core', body, block.first, block.end, 1, FACES, first);
    for (const face of FACES) {
      addWall(tier, face, 'louver');
      columns[face].plates.forEach(([t0, t1], i) => {
        // each column parts at its own heights
        const height = tier.y1 - tier.y0;
        const parts = 1 + Math.floor(h('parts', block.first, face, i) * 3);
        const cuts = [0];
        for (let k = 1; k < parts; k++)
          cuts.push((k + 0.5 * (h('cut', block.first, face, i, k) - 0.5)) / parts);
        cuts.push(1);
        for (let k = 0; k < parts; k++) {
          const y0 = tier.y0 + height * cuts[k] + 0.3;
          const y1 = tier.y0 + height * cuts[k + 1] - (k === parts - 1 ? 0.3 : 1.1);
          solid({
            role: 'plate',
            tag: 'armour',
            ...onFace(body, face, t0, t1, 0, 0.9 + 1.7 * h('proud', block.first, face, i, k)),
            y0,
            y1,
            bottom: true,
          });
          // a red line in some of the partings on the front and back
          if (k < parts - 1 && (face === 0 || face === 2) && h('line', block.first, face, i, k) < 0.45)
            solid({
              role: 'accent',
              tag: 'light-line',
              ...onFace(body, face, t0 + 0.4, t1 - 0.4, 0, 0.7),
              y0: y1 + 0.5,
              y1: y1 + 0.75,
              bottom: true,
            });
        }
      });
      columns[face].gaps.forEach(([t0, t1], i) => {
        const mid = (t0 + t1) / 2;
        if (h('lit', block.first, face, i) < (face === 0 ? 0.75 : 0.5)) {
          const len = (tier.y1 - tier.y0) * (0.45 + 0.5 * h('lit-len', block.first, face, i));
          const y0 = tier.y0 + (tier.y1 - tier.y0 - len) * h('lit-at', block.first, face, i);
          solid({
            role: 'channel',
            tag: 'light-channel',
            ...onFace(body, face, mid - (t1 - t0) * 0.32, mid + (t1 - t0) * 0.32, 0, 0.4),
            y0,
            y1: y0 + len,
          });
        } else {
          // pipework and a machine housing instead of light
          for (const s of [-0.25, 0.25]) {
            const p = onFace(body, face, mid + s * (t1 - t0), mid + s * (t1 - t0), 0.6, 0.6);
            cylinder({
              role: 'metal',
              tag: 'riser',
              axis: 'y',
              x: p.x0,
              y: tier.y0,
              z: p.z0,
              length: tier.y1 - tier.y0,
              r0: 0.32,
              r1: 0.32,
              sides: 6,
              detail: 1,
            });
          }
          const y = tier.y0 + (tier.y1 - tier.y0 - 8) * h('housing', block.first, face, i);
          solid({
            role: 'louver',
            tag: 'housing',
            ...onFace(body, face, t0 + 0.1, t1 - 0.1, 0, 1.9),
            y0: y,
            y1: y + 4 + 4 * h('housing-h', block.first, face, i),
            top: 'metal',
            bottom: true,
          });
        }
      });
    }
  }
  // corner posts tie the plates together
  for (const x of [body.x0, body.x1])
    for (const z of [body.z0, body.z1])
      solid({
        role: 'metal',
        tag: 'pier',
        x0: x - 0.8,
        x1: x + 0.8,
        z0: z - 0.8,
        z1: z + 0.8,
        y0: footY,
        y1: topY + 1.5,
      });

  /*----- pods on the sides and the back -----*/

  const pods: { r: Rect; y0: number; y1: number }[] = [];
  for (const face of [1, 3, 2] as const) {
    const [lo, hi] = faceSpan(body, face);
    const n = face === 2 ? 1 : 1 + Math.floor(h('pods', face) * 2.5);
    for (let i = 0; i < n; i++) {
      const share = (topY - footY - 30) / n;
      const ph = Math.min(share * 0.7, 20 + 24 * h('pod-h', face, i));
      const pw = 13 + 8 * h('pod-w', face, i);
      const po = 8 + 5 * h('pod-out', face, i);
      const y0 = footY + 22 + share * i + (share - ph) * 0.8 * h('pod-y', face, i);
      const t0 = lo + 1 + (hi - lo - 2 - pw) * h('pod-t', face, i);
      const y1 = y0 + ph;
      const r = onFace(body, face, t0, t0 + pw, 0, po);
      solid({ role: 'plate', tag: 'pod', ...r, y0, y1, bottom: true });
      prism(
        facePrism(
          body,
          face,
          t0,
          t0 + pw,
          [
            [0, y0 - po * 1.3],
            [po, y0],
            [0, y0],
          ],
          'plate',
          'pod-foot',
        ),
      );
      prism(
        facePrism(
          body,
          face,
          t0 + 0.8,
          t0 + pw - 0.8,
          [
            [0, y1],
            [po, y1],
            [po * 0.6, y1 + 3],
            [0, y1 + 5],
          ],
          'louver',
          'pod-cap',
        ),
      );
      // its own light strip
      const c = t0 + pw * (0.25 + 0.5 * h('pod-light', face, i));
      solid({
        role: 'channel',
        tag: 'light-channel',
        ...onFace(body, face, c - 0.6, c + 0.6, po, po + 0.25),
        y0: y0 + 2,
        y1: y0 + ph * (0.5 + 0.4 * h('pod-len', face, i)),
      });
      pods.push({ r, y0: y0 - po * 0.6, y1: y1 + 3 });
    }
  }

  /*----- foot and crown -----*/

  for (const face of FACES)
    columns[face].plates.forEach(([t0, t1], i) => {
      if (h('foot', face, i) < 0.3) return;
      const foot = 12 + 16 * h('foot-h', face, i);
      prism(
        facePrism(
          body,
          face,
          t0,
          t1,
          [
            [0, footY],
            [6, footY],
            [6, footY + 3],
            [1, footY + 3 + foot],
            [0, footY + 3 + foot],
          ],
          'plate',
          'buttress',
        ),
      );
    });
  // plates that run on past the roof
  for (const face of FACES)
    columns[face].plates.forEach(([t0, t1], i) => {
      if (h('crest', face, i) < 0.35) return;
      solid({
        role: 'plate',
        tag: 'crest',
        ...onFace(body, face, t0, t1, -0.6, 0.9),
        y0: topY,
        y1: topY + 4 + 11 * h('crest-h', face, i) ** 2,
      });
    });
  const deck: Rect = inset(body, 0.6);
  plan.decks.push({ tier: plan.tiers.length - 1, rect: deck, y: topY });
  parapet(deck, topY, 1.4, [true, true, true, true], 'parapet', 'metal');
  const house: Rect = {
    x0: body.x0 + w * (0.15 + 0.1 * h('house-x')),
    x1: body.x0 + w * (0.55 + 0.1 * h('house-w')),
    z0: cz - d * 0.28,
    z1: cz + d * 0.22,
  };
  const houseY = topY + 9 + 9 * h('house-h');
  solid({ role: 'plate', tag: 'crown', ...house, y0: topY, y1: houseY, top: 'roof' });
  solid({
    role: 'channel',
    tag: 'light-channel',
    ...onFace(house, 0, (house.x0 + house.x1) / 2 - 1, (house.x0 + house.x1) / 2 + 1, 0, 0.3),
    y0: topY + 2,
    y1: houseY - 1,
  });
  const roofKeep: Rect[] = [inset(house, -1)];
  for (let i = 0; i < 3; i++)
    mast(
      ctx,
      house.x0 + 2 + (house.x1 - house.x0 - 4) * ((i + 0.5) / 3),
      cz - d * 0.2 + d * 0.3 * h('mast-z', i),
      houseY,
      (i === 1 ? 24 : 10) + 14 * h('mast-h', i),
      h('beacon', i),
    );
  ctx.placePlant(inset(deck, 2), topY, 14, 0, roofKeep);
  basePlant(ctx, base, [inset(body, -7)]);

  // after the tiers: PlannedKit reads colliders by tier id
  for (const p of pods) plan.colliders.push({ ...p.r, y0: p.y0, y1: p.y1 });
  plan.colliders.push({ ...house, y0: topY, y1: houseY });
  finishBounds(plan);
  return plan;
}
