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
  plan.height = plan.bounds.y1;
  furnishRoofs(ctx);
  finishBounds(plan);
  return plan;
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
    case 'hybrid':
      return planCluster(ctx, true);
    case 'walkup':
      return planWalkup(ctx);
    case 'arcade':
      return planArcade(ctx);
  }
}
