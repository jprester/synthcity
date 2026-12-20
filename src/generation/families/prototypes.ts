// Rare colossi shared by the city catalogue and the architecture lab.
import {
  createPlanContext,
  FACES,
  finishBounds,
  inset,
  type PlanInput,
  type Rect,
  type TierKind,
} from '../planContext.ts';
import { mast, onFace } from './plating.ts';

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0, x1, z0, z1 });
const square = (u: number) => rect(-u, u, -u, u);
const all = [true, true, true, true];

export type LandmarkModel = 'bastion' | 'exchange';
export function planPrototype(input: PlanInput, model: LandmarkModel) {
  const ctx = createPlanContext({ ...input, family: 'colossus' });
  const {
    plan,
    level,
    levelY: y,
    zoneFor,
    addTier,
    addRun,
    addWall,
    solid,
    band,
    prism,
    parapet,
    h,
    pitch,
    fh,
  } = ctx;
  const fortress = model === 'bastion';
  const n = Math.max(32, Math.round(ctx.overrides.floors ?? (fortress ? 78 : 66)));
  const u = ctx.narrow ? 35 : 42;
  const floor = (t: number) => Math.round(n * t);
  for (let i = 0; i < n; i++) {
    const use = i === 0 ? 'lobby' : i < 4 ? 'podium' : 'office';
    level(i === 0 ? 6 : fh, use);
    if (i >= 4 && i % 4 !== 0) continue;
    const busy = h('study-suite', Math.floor(i / 4));
    zoneFor(
      i,
      i < 4 ? 1 : Math.min(4, n - i),
      use,
      i < 4 ? 0.68 : 0.13 + busy * (fortress ? 0.65 : 0.4),
      fortress ? 0.89 : 0.21,
    );
  }
  function glass(r: Rect, from: number, to: number, stack: number, kind: TierKind = 'section') {
    const t = addTier(kind, r, from, to, stack, FACES, from > 0);
    for (const face of FACES) {
      if (!addRun(t, face, kind === 'lobby' ? 'lobby' : 'office', pitch, 0.42, 0.46, 0.8))
        addWall(t, face, 'metal');
    }
    for (const x of [r.x0, r.x1])
      for (const z of [r.z0, r.z1])
        solid({
          ...rect(x - 0.52, x + 0.52, z - 0.52, z + 0.52),
          y0: t.y0,
          y1: t.y1,
          role: 'metal',
          tag: 'pier',
          bottom: true,
        });
    band(r, 0.65, t.y1 - 0.42, t.y1 + 0.25, 'cap', 'metal');
    return t;
  }
  function roof(t: ReturnType<typeof glass>, keepOut: Rect[] = []) {
    plan.decks.push({ tier: t.id, rect: t.rect, y: t.y1 });
    parapet(t.rect, t.y1, 1.3, all);
    ctx.placePlant(inset(t.rect, 2), t.y1, 14, 310 + t.id, keepOut);
    for (const [x, z] of [
      [t.rect.x0, t.rect.z1],
      [t.rect.x1, t.rect.z0],
    ])
      plan.beacons.push({ x, y: t.y1 + 1.6, z, phase: h('study-beacon', t.id, x) });
  }
  glass(square(u - 1), 0, 1, 0, 'lobby');
  glass(square(u), 1, 4, 0, 'podium');
  band(square(u), 1.2, y(4) - 1, y(4), 'podium-lip');
  band(square(u), 1.1, y(4) - 1.22, y(4) - 1, 'podium-light', 'lamp');
  if (fortress) {
    const core = u * 0.61;
    const gap = u * (0.14 + 0.04 * h('bastion-reveal'));
    const main = glass(square(core), 4, n, 1);
    const shoulder = y(floor(0.43)),
      notch = y(floor(0.78)),
      top = y(n);
    // Pairs of cast concrete shells flank a glazed slot on each face.
    // Their outer edges pull back at the service floor and flare at the foot.
    for (const face of FACES) {
      const axis = face % 2 ? 'z' : 'x';
      const sign = face < 2 ? 1 : -1;
      for (const side of [-1, 1]) {
        const a0 = side < 0 ? -core : gap;
        const a1 = side < 0 ? -gap : core;
        const block = (lo: number, hi: number, start: number, end: number, tag: string) => {
          solid({
            ...onFace(square(core), face, a0, a1, lo, hi),
            y0: start,
            y1: end,
            role: 'concrete',
            tag,
            top: 'roof',
            bottom: true,
          });
        };
        const slope = (start: number, end: number, r0: number, r1: number) => {
          prism({
            axis,
            a0,
            a1,
            role: 'concrete',
            tag: 'haunch',
            profile: [
              [sign * core, start],
              [sign * (core + r0), start],
              [sign * (core + r1), end],
              [sign * core, end],
            ],
          });
        };
        slope(y(4), y(4) + 17, u - core, 6);
        block(0, 6, y(4) + 17, shoulder, 'shell');
        slope(shoulder, shoulder + 5, 6, 4);
        block(0, 4, shoulder + 5, notch - 5, 'shell');
        slope(notch - 5, notch, 4, 1.2);
        block(0, 1.2, notch, notch + 4, 'neck');
        slope(notch + 4, notch + 8, 1.2, 4);
        block(0, 4, notch + 8, top, 'shell');
        const cap = onFace(square(core), face, a0, a1, 0, 5);
        plan.wedges.push({
          rect: cap,
          role: 'concrete',
          high: face % 2 ? (side < 0 ? 0 : 2) : side < 0 ? 1 : 3,
          y0: top,
          yLow: top + 3,
          yHigh: top + 12,
        });
        // Deep jambs with inset maintenance lights and narrow steel splines.
        const edge = side * (gap + 1.1);
        for (const [offset, width, depth, role] of [
          [0, 1.2, 7, 'metal'],

          [2, 0.65, 7.5, 'concrete'],
        ] as const) {
          const c = edge + side * offset;
          solid({
            ...onFace(square(core), face, c - width / 2, c + width / 2, 0, depth),
            y0: y(4) + 1,
            y1: top - 4,
            role,
            tag: 'jamb',
            bottom: true,
          });
        }
        for (let i = 5; i < n - 1; i += 2) {
          solid({
            ...onFace(square(core), face, edge - 0.47, edge + 0.47, 7, 7.22),
            y0: y(i),
            y1: y(Math.min(i + 2, n - 1)) - 0.8,
            role: 'canopy',
            tag: 'service-light',
            bottom: true,
          });
        }
      }
      for (let i = 9; i < n - 2; i += 9) {
        solid({
          ...onFace(square(core), face, -gap, gap, 0, 1.5),
          role: 'louver',
          tag: 'transfer',
          y0: y(i) - 0.6,
          y1: y(i) + 0.5,
          bottom: true,
        });
      }
    }
    roof(main, [rect(-1, 1, -1, 1), rect(5, 7, -4, -2)]);
    mast(ctx, 0, 0, top, 29, h('bastion-mast'));
    mast(ctx, 6, -3, top, 23, h('bastion-radio'));
  } else {
    const split = -u * 0.12;
    const ledge = floor(0.36),
      mid = floor(0.56),
      upper = floor(0.78),
      pod = floor(0.84);
    const a = rect(-u * 0.64, split, -u * 0.8, u * 0.47);
    const b = rect(split + 2, u * 0.85, -u * 0.48, u * 0.94);
    const back = rect(split, u * 0.63, -u * 0.82, -u * 0.51);
    const spine = addTier('core', back, 4, n, 3);
    for (const face of FACES) addWall(spine, face, 'louver');
    roof(glass(a, 4, n, 1));
    const east = glass(b, 4, upper, 2);
    // Offset volumes are supported by diagonal box girders. The upper
    // office suite is suspended in the open frame above the east wing.
    const wing = rect(-u, -u * 0.64, -u * 0.6, u * 0.68);
    glass(wing, 4, ledge, 4);
    const raised = { ...wing, z1: u * 0.42 };
    roof(glass(raised, ledge + 3, mid, 5));
    const suite = rect(split, u * 0.72, -u * 0.51, u * 0.36);
    roof(east, [suite]);
    roof(glass(suite, pod, n - 4, 6));
    for (const [r, f] of [
      [raised, ledge + 3],
      [suite, pod],
    ] as const) {
      band(r, 0.65, y(f) - 1.2, y(f) + 0.2, 'transfer-beam', 'metal');
      band(r, 0.7, y(f) - 1.5, y(f) - 1.2, 'work-light', 'canopy');
    }
    // A diagonal pair of steel stringers ties the projecting wing to
    // the corner of the main shaft above its roof.
    for (const z of [raised.z0 + 2, raised.z1 - 2]) brace(raised.x0 + 1, raised.x1, z, y(mid), y(mid + 4));
    function brace(x0: number, x1: number, z: number, y0: number, y1: number) {
      prism({
        role: 'metal',
        tag: 'girder',
        axis: 'z',
        a0: z - 0.9,
        a1: z + 0.9,
        profile: [
          [x0 - 1.45, y0],
          [x0 + 1.45, y0],
          [x1 + 1.45, y1],
          [x1 - 1.45, y1],
        ],
      });
    }
    for (const z of [raised.z0 + 3, raised.z1 - 3]) brace(wing.x1, wing.x0 + 1, z, y(ledge), y(ledge + 3));
    for (const z of [suite.z0 + 2, suite.z1 - 2]) {
      brace(b.x0 + 2, suite.x1 - 2, z, y(upper), y(pod));
      brace(suite.x1 - 2, suite.x0 + 2, z + 0.15, y(upper), y(pod));
    }
    for (const x of [split + 1, u * 0.63 - 1]) {
      solid({
        ...rect(x - 1, x + 1, back.z1, back.z1 + 1.5),
        role: 'metal',
        tag: 'frame',
        y0: y(n - 4),
        y1: y(n) + 1,
      });
    }
    solid({
      ...rect(split, u * 0.63, back.z0, back.z1 + 2),
      role: 'metal',
      tag: 'lintel',
      y0: y(n) + 0.1,
      y1: y(n) + 2,
      bottom: true,
    });
    for (let i = 8; i < upper - 2; i += 8) {
      band(b, 0.4, y(i) - 0.25, y(i) + 0.25, 'mullion', 'frame');
    }
  }
  plan.entrance = { face: 0, u: 0, width: 5, height: 5 };
  finishBounds(plan);
  plan.height = plan.bounds.y1;
  return plan;
}
