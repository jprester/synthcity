// Procedural building plans (SynthCity 2.0 architecture system).
//
// generateBuildingPlan turns (seed, lot, family) into plain data: tiers,
// floors, facade runs with whole numbers of bays, opaque walls, structural
// solids, cylinders and prisms, roof decks, rooftop plant, beacons, sign
// areas and collision boxes. BuildingKit builds geometry from it; the facade
// shader draws windows from the same runs, so every window sits where the
// plan says. Each family has its own massing module in ./families/; the data
// types and shared helpers live in ./planContext.ts.

import { planCurved } from './families/curved.ts';
import { planCorporate } from './families/corporate.ts';
import { planEmporium } from './families/emporium.ts';
import { planIndustrial } from './families/industrial.ts';
import { planArcade } from './families/arcade.ts';
import { planMachine } from './families/machine.ts';
import { planMonolith } from './families/monolith.ts';
import { planMegatower } from './families/megatower.ts';
import { planMidrise } from './families/midrise.ts';
import { planCluster } from './families/cluster.ts';
import { planWalkup } from './families/walkup.ts';
import { planOffice } from './families/office.ts';
import { planResidential } from './families/residential.ts';
import { planTower } from './families/tower.ts';
import type { FloorUse } from './buildingFamilies.ts';
import {
  createPlanContext,
  finishBounds,
  type BuildingPlan,
  type PlanContext,
  type PlanInput,
} from './planContext.ts';
import { furnishRoofs } from './roofscape.ts';

export * from './planContext.ts';

export function generateBuildingPlan(input: PlanInput): BuildingPlan {
  const ctx = createPlanContext(input);
  const plan = planFamily(ctx);
  settleLights(ctx);
  plan.height = plan.bounds.y1;
  furnishRoofs(ctx);
  finishBounds(plan);
  return plan;
}

// One building, one character: the families draw occupancy and light colour per
// group of floors, which alone reads as patches of crowded and empty floors in
// clashing colours. Pull the ordinary floors most of the way to the building's
// own level and tone. Lobbies, podiums and lit crowns keep theirs.
const SETTLED = new Set<FloorUse>(['office', 'apartment', 'workshop']);
function settleLights({ plan, h }: PlanContext): void {
  const zones = plan.zones.filter((z) => SETTLED.has(z.use));
  const floors = zones.reduce((n, z) => n + z.floors, 0);
  if (!floors) return;
  const mean = (key: 'busy' | 'warmth') => zones.reduce((s, z) => s + z[key] * z.floors, 0) / floors;
  const busy = mean('busy');
  const own = Math.min(0.75, busy * (0.65 + 0.7 * h('building-busy')));
  const warmth = mean('warmth');
  for (const z of zones) {
    z.busy = Math.max(0.04, own + (z.busy - busy) * 0.22);
    z.warmth = warmth + (z.warmth - warmth) * 0.15;
  }
}

function planFamily(ctx: PlanContext): BuildingPlan {
  switch (ctx.plan.family) {
    case 'drum':
    case 'galleria':
      return planCurved(ctx);
    case 'corporate':
      return planCorporate(ctx);
    case 'industrial':
      return planIndustrial(ctx);
    case 'residential':
      return planResidential(ctx);
    case 'office':
      return planOffice(ctx);
    case 'midrise':
      return planMidrise(ctx);
    case 'megatower':
      return planMegatower(ctx);
    case 'monolith':
      return planMonolith(ctx);
    case 'spire':
    case 'colossus':
      return planTower(ctx);
    case 'machine':
      return planMachine(ctx);
    case 'cluster':
      return planCluster(ctx);
    case 'anchored':
      return planCluster(ctx, true);
    case 'walkup':
      return planWalkup(ctx);
    case 'emporium':
      return planEmporium(ctx);
    case 'arcade':
      return planArcade(ctx);
  }
}
