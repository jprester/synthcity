import { FACES, finishBounds, inset, type PlanContext, type Rect } from '../planContext.ts';
import { intRange, lerpRange } from '../buildingFamilies.ts';

// A continuous smoked-glass drum and a department store whose cantilevered
// galleries step sideways between levels. Both sit on a sign podium.
export function planCurved(ctx: PlanContext) {
  const { plan, spec, h, width, depth, fh, pitch, level, zoneFor, addTier, addRun, addWall, solid } = ctx;
  const mall = plan.family === 'galleria';
  const count = Math.max(6, Math.round(ctx.overrides.floors ?? intRange(spec.floors, h('floors'))));
  const rect = (a: number, b: number, x = 0): Rect => ({ x0: x - a, x1: x + a, z0: -b, z1: b });
  const base = rect(width * 0.44, depth * 0.42);
  const lobby = lerpRange(spec.lobbyHeight, h('lobby'));
  level(lobby, 'lobby');
  zoneFor(0, 1, 'lobby', 0.92, 0.65);
  const ground = addTier('lobby', base, 0, 1, 1);
  for (const face of FACES) addRun(ground, face, 'lobby', 4, 0.18, 0.65);
  plan.entrance = { face: 0, u: 0, width: 14, height: lobby };
  solid({
    ...rect(11, 2.4),
    z0: base.z1 - 0.2,
    z1: base.z1 + 4,
    y0: lobby - 1.1,
    y1: lobby - 0.55,
    role: 'metal',
    tag: 'canopy',
    bottom: true,
  });
  level(mall ? 12 : 7, 'podium');
  zoneFor(1, 1, 'podium', 0, 0);
  const podium = addTier('podium', base, 1, 2, 1);
  for (const face of FACES) addWall(podium, face, face % 2 ? 'louver' : 'metal');

  const radius = Math.min(width, depth) * (ctx.narrow ? 0.235 : 0.29);
  const a = mall ? width * 0.41 : radius;
  const b = mall ? depth * 0.3 : radius;
  const bare = ctx.overrides.towerBase; // the podium alone
  const groups = bare ? 0 : mall ? Math.min(5, Math.floor(count / 2)) : 3;
  let top = podium;
  for (let i = 0; i < groups; i++) {
    const n = Math.floor((count * (i + 1)) / groups) - Math.floor((count * i) / groups);
    const start = plan.floors.length;
    const dx = mall ? (i % 2 ? 1 : -1) * width * 0.038 : 0;
    const setback = !mall && i === groups - 1 ? radius * 0.09 : 0;
    const r = inset(rect(a, b, dx), setback);
    for (let j = 0; j < n; j++) level(fh, 'office');
    for (let j = 0; j < n; j += 3) {
      const busy = h('suite-group', i, j);
      zoneFor(
        start + j,
        Math.min(3, n - j),
        'office',
        mall ? 0.38 + 0.48 * busy : 0.04 + 0.77 * busy ** 3,
        mall ? 0.68 : 0.14,
      );
    }
    const shaft = addTier('section', r, start, start + n, 1, FACES, mall && i > 0);
    shaft.radius = mall ? b * 0.86 : b - setback;
    for (const face of FACES)
      addRun(shaft, face, mall ? 'podium' : 'office', pitch, ctx.sill, ctx.head, 0.14);
    level(mall ? 2.6 : fh * 0.72, 'mechanical');
    zoneFor(start + n, 1, 'mechanical', 0, 0);
    const lip = mall ? 1.5 : 0.32;
    top = addTier('mechanical', inset(r, -lip), start + n, start + n + 1, 1, FACES, true);
    top.radius = shaft.radius + lip;
    for (const face of FACES) addWall(top, face, i === groups - 1 ? 'louver' : 'metal');
  }
  // A screened penthouse behind the parapet and a pair of roof aerials.
  const deck = inset(top.rect, b * 0.32);
  const house = rect(a * 0.28, b * 0.23);
  if (!bare) solid({ ...house, y0: top.y1, y1: top.y1 + 6, role: 'louver', top: 'roof', tag: 'penthouse' });
  for (const side of [-1, 1]) {
    const x = side * 8;
    solid({
      x0: x - 0.38,
      x1: x + 0.38,
      z0: base.z1,
      z1: base.z1 + 3.4,
      y0: 0,
      y1: lobby - 0.65,
      role: 'frame',
      tag: 'portal',
    });
  }
  solid({
    x0: -10,
    x1: 10,
    z0: base.z1 + 3.8,
    z1: base.z1 + 4.05,
    y0: lobby - 0.97,
    y1: lobby - 0.84,
    role: 'lamp',
    tag: 'marquee',
  });
  if (bare) {
    plan.decks.push({ tier: podium.id, rect: base, y: podium.y1 });
    ctx.parapet(base, podium.y1, 1.2, [true, true, true, true]);
    finishBounds(plan);
    return plan;
  }
  plan.decks.push({ tier: top.id, rect: deck, y: top.y1 });
  ctx.placePlant(inset(deck, 2), top.y1, 38, 0, [house]);
  for (const side of [-1, 1]) {
    const x = side * a * 0.3,
      z = -b * 0.79;
    const length = (mall ? 4 : 8) + h('aerial', side) * 8;
    ctx.cylinder({
      role: 'frame',
      tag: 'mast',
      axis: 'y',
      x,
      z,
      y: top.y1,
      length,
      r0: 0.33,
      r1: 0.12,
      sides: 8,
    });
    plan.beacons.push({ x, z, y: top.y1 + length, phase: h('blink', side) });
  }
  finishBounds(plan);
  return plan;
}
