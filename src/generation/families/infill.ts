import { FACES, inset, type PlanContext, type Rect } from '../planContext.ts';

// Secondary buildings share the host's floor levels and occupancy zones.
// Use real tiers so collisions, signs, roofs and distant geometry agree.
export function wing(ctx: PlanContext, r: Rect, first: number, floors: number) {
  const { plan, h, addTier, addRun, addWall, parapet, band } = ctx;
  const stack = plan.tiers.length + 1;
  const glass = h('wing-glass', stack) < 0.4;
  const pitch = glass ? 2.45 : 3.3;
  const end = first + floors;
  const step = floors >= 6 ? end - 2 : end;
  const cuts = [first, ...(first === 0 ? [1] : []), step, ...(step < end ? [end] : [])];
  for (let i = 1; i < cuts.length; i++) {
    const start = cuts[i - 1];
    const rect = start === step ? inset(r, 1.8) : r;
    const tier = addTier(start === 0 ? 'lobby' : 'section', rect, start, cuts[i], stack);
    for (const face of FACES) {
      const ok =
        start === 0
          ? addRun(tier, face, 'lobby', 4.2, 0.25, 1.2, 0.85)
          : addRun(
              tier,
              face,
              glass ? 'office' : 'apartment',
              pitch,
              glass ? 0.35 : 0.85,
              0.55,
              glass ? 0.6 : 1,
            );
      if (!ok) addWall(tier, face, 'concrete');
    }
    band(rect, 0.25, tier.y1 - 0.35, tier.y1, 'wing-cornice', 'frame');
    if (cuts[i] === end || cuts[i] === step) {
      plan.decks.push({ tier: tier.id, rect, y: tier.y1 });
      parapet(rect, tier.y1, 0.82, [true, true, true, true]);
    }
  }
}

// Four unequal buildings around crossing service lanes on a shared podium.
export function podiumWings(ctx: PlanContext, rect: Rect, first: number, max: number) {
  const r = inset(rect, 3);
  const x = r.x0 + (r.x1 - r.x0) * (0.4 + 0.2 * ctx.h('wing-x'));
  const z = r.z0 + (r.z1 - r.z0) * (0.43 + 0.14 * ctx.h('wing-z'));
  const high = Math.floor(ctx.h('wing-high') * 4);
  for (let i = 0; i < 4; i++) {
    const lot = {
      x0: i % 2 ? x + 4 : r.x0,
      x1: i % 2 ? r.x1 : x - 4,
      z0: i < 2 ? r.z0 : z + 4,
      z1: i < 2 ? z - 4 : r.z1,
    };
    const floors = i === high ? max : Math.max(3, Math.floor(max * (0.38 + 0.48 * ctx.h('wing-height', i))));
    wing(ctx, inset(lot, ctx.h('wing-setback', i) * 1.5), first, floors);
  }
}
