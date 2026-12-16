// Corporate tower (docs/concepts/architecture-01/corporate.png): two unequal
// glazed blades over a stone colonnade lobby, a recessed dark core between
// them carrying the only red line, glazed bridges across the slot, louver
// belts at shared levels. The taller blade ends in one of three crowns: a
// sloping metal wedge, a lit glass lantern set back over a cornice, or
// stepped setbacks.

import { intRange, lerpRange, weighted } from '../buildingFamilies.ts';
import {
  FACES,
  faceFrame,
  finishBounds,
  inset,
  round,
  type BuildingPlan,
  type Face,
  type PlanContext,
  type Rect,
  type Tier,
} from '../planContext.ts';

export function planCorporate(ctx: PlanContext): BuildingPlan {
  const {
    plan,
    spec,
    h,
    fh,
    pitch,
    pier,
    pierProud,
    sill,
    head,
    structural,
    finDepth,
    narrow,
    overrides,
    width,
    depth,
  } = ctx;
  const { solid, level, levelY, addTier, zoneFor, addRun, addWall, parapet, railing, placePlant } = ctx;

  /*----- massing -----*/

  const shaftW = Math.min(lerpRange(narrow ? spec.narrowShaft : spec.broadShaft, h('shaft-w')), width - 14);
  const shaftD = Math.min(shaftW * (0.5 + 0.22 * h('shaft-d')), depth - 26);
  const podW = Math.min(width, Math.max(shaftW + 12, width * (0.84 + 0.14 * h('podium-w'))));
  const podD = Math.min(depth, Math.max(shaftD + 20, depth * (0.7 + 0.2 * h('podium-d'))));
  const podium: Rect = { x0: -podW / 2, x1: podW / 2, z0: -podD / 2, z1: podD / 2 };
  const sx = (h('shaft-x') - 0.5) * (podW - shaftW - 12) * 0.6;
  const sz = -(0.2 + 0.4 * h('shaft-z')) * (podD - shaftD - 12);
  const shaft: Rect = { x0: sx - shaftW / 2, x1: sx + shaftW / 2, z0: sz - shaftD / 2, z1: sz + shaftD / 2 };
  // blades and the slot between them; the taller blade A is left or right
  const slotW = 5 + 3.5 * h('slot-w');
  const aW = (shaftW - slotW) * (0.5 + 0.14 * h('blade-split'));
  const aLeft = h('blade-side') < 0.5;
  const ax0 = aLeft ? shaft.x0 : shaft.x1 - aW;
  const bladeA: Rect = { x0: ax0, x1: ax0 + aW, z0: shaft.z0, z1: shaft.z1 };
  const bladeB: Rect = aLeft
    ? { x0: bladeA.x1 + slotW, x1: shaft.x1, z0: shaft.z0, z1: shaft.z1 }
    : { x0: shaft.x0, x1: bladeA.x0 - slotW, z0: shaft.z0, z1: shaft.z1 };
  const slot: Rect = aLeft
    ? { x0: bladeA.x1, x1: bladeB.x0, z0: shaft.z0, z1: shaft.z1 }
    : { x0: bladeB.x1, x1: bladeA.x0, z0: shaft.z0, z1: shaft.z1 };
  const coreRecess = 4 + 3.5 * h('core-recess');

  /*----- levels: one floor list shared by every stack -----*/

  const lobbyH = lerpRange(spec.lobbyHeight, h('lobby-h'));
  const podiumFloors = intRange(spec.podiumFloors, h('podium-floors'));
  const podiumFh = round(fh * 1.1, 0.05);
  const beltFh = round(fh * 1.2, 0.05);
  const officeLevels = Math.max(12, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  level(lobbyH, 'lobby');
  for (let i = 0; i < podiumFloors; i++) level(podiumFh, 'podium');
  const shaftStart = plan.floors.length;
  // louver belts at shared levels: the first after 10-16 office floors
  let untilBelt = 10 + Math.floor(h('belt-first') * 7);
  for (let office = 0, belts = 0; office < officeLevels;) {
    if (untilBelt === 0 && officeLevels - office > 6) {
      const n = intRange(spec.mechanicalFloors, h('belt-floors', belts));
      for (let i = 0; i < n; i++) level(beltFh, 'mechanical');
      belts++;
      untilBelt = 12 + Math.floor(h('belt-gap', belts) * 9);
      continue;
    }
    level(fh, 'office');
    office++;
    untilBelt--;
  }
  // the crown on blade A: extra floors over its last office floor
  const crownRoll = h('crown-kind');
  const crownKind = crownRoll < 0.34 ? 'wedge' : crownRoll < 0.68 ? 'lantern' : 'stepped';
  const crownStart = plan.floors.length;
  // crown steps, each set back from the one below, while they keep a usable floor
  const crownSteps: { rect: Rect; floors: number }[] = [];
  if (crownKind === 'lantern') {
    crownSteps.push({
      rect: inset(bladeA, 2.2 + 1.2 * h('lantern-back')),
      floors: 2 + Math.floor(h('lantern-floors') * 2),
    });
  } else if (crownKind === 'stepped') {
    const steps = h('steps') < 0.5 ? 2 : 3;
    const back = 2.6 + 1.4 * h('step-back');
    for (let k = 0; k < steps; k++) {
      const rect = inset(bladeA, (k + 1) * back);
      if (rect.x1 - rect.x0 < 12 || rect.z1 - rect.z0 < 10) break;
      crownSteps.push({ rect, floors: 2 + Math.floor(h('step-floors', k) * 3) });
    }
  }
  for (const step of crownSteps)
    for (let i = 0; i < step.floors; i++) level(round(fh * 1.08, 0.05), 'executive');
  const topA = crownStart;
  let topB = shaftStart + Math.round((topA - shaftStart) * (0.6 + 0.22 * h('blade-b-height')));
  while (topB < topA - 2 && plan.floors[topB - 1].use === 'mechanical') topB++;
  const topCore = Math.min(topA - 3, topB + 2);

  const lobby = addTier('lobby', podium, 0, 1, 0);
  const podiumTier = podiumFloors > 0 ? addTier('podium', podium, 1, shaftStart, 0) : null;
  const podiumTop = levelY(shaftStart);

  // blades: office sections between belts; belts are recessed louver bands
  const sections: Tier[] = [];
  const belts: Tier[] = [];
  const bladeTiers = (r: Rect, top: number, stack: number, inner: Face) => {
    const out: Tier[] = [];
    let i = shaftStart;
    while (i < top) {
      const use = plan.floors[i].use;
      let j = i;
      while (j < top && plan.floors[j].use === use) j++;
      if (use === 'mechanical') {
        const t = addTier('mechanical', inset(r, 0.6), i, j, stack);
        belts.push(t);
        out.push(t);
      } else {
        const t = addTier('section', r, i, j, stack, FACES, i > shaftStart);
        sections.push(t);
        out.push(t);
      }
      i = j;
    }
    return { tiers: out, inner };
  };
  const innerA: Face = aLeft ? 1 : 3;
  const innerB: Face = aLeft ? 3 : 1;
  const stackA = bladeTiers(bladeA, topA, 1, innerA);
  const crownTiers: Tier[] = [];
  for (let k = 0, first = crownStart; k < crownSteps.length; first += crownSteps[k].floors, k++)
    crownTiers.push(addTier('terrace', crownSteps[k].rect, first, first + crownSteps[k].floors, 1));
  const stackB = bladeTiers(bladeB, topB, 2, innerB);
  const core = addTier(
    'core',
    { x0: slot.x0, x1: slot.x1, z0: shaft.z0 + 0.5, z1: shaft.z1 - coreRecess },
    shaftStart,
    topCore,
    3,
    [0, 2],
  );
  // glazed bridges across the slot, flush with the blade fronts
  const bridges: Tier[] = [];
  const bridgeCount = 1 + Math.floor(h('bridges') * 2.5);
  for (let k = 0; k < bridgeCount; k++) {
    const span = topB - shaftStart - 8;
    if (span < 4) break;
    const first = shaftStart + 4 + Math.floor(((k + 0.25 + 0.5 * h('bridge-at', k)) / bridgeCount) * span);
    const floors = h('bridge-floors', k) < 0.6 ? 1 : 2;
    let ok = true;
    for (let i = first; i < first + floors; i++) if (plan.floors[i]?.use !== 'office') ok = false;
    if (
      !ok ||
      bridges.some((b) => b.firstFloor <= first + floors + 1 && first <= b.firstFloor + b.floors + 1)
    )
      continue;
    bridges.push(
      addTier(
        'bridge',
        { x0: slot.x0, x1: slot.x1, z0: core.rect.z1, z1: shaft.z1 - 0.6 },
        first,
        first + floors,
        4 + k,
        [0],
        true,
      ),
    );
  }

  /*----- occupancy zones (by level) -----*/

  const occupancy = spec.occupancy;
  zoneFor(0, 1, 'lobby', 1, 0.62);
  if (podiumFloors > 0) zoneFor(1, podiumFloors, 'podium', 0.3 + 0.3 * h('podium-busy'), 0.55);
  {
    const executive = 3 + Math.floor(h('exec') * 3);
    let f = shaftStart;
    while (f < crownStart) {
      const use = plan.floors[f].use;
      if (use === 'mechanical') {
        let j = f;
        while (j < crownStart && plan.floors[j].use === 'mechanical') j++;
        zoneFor(f, j - f, 'mechanical', 0, 0);
        f = j;
        continue;
      }
      let end = f;
      while (end < crownStart && plan.floors[end].use !== 'mechanical') end++;
      const execStart = Math.max(f, crownStart - executive);
      const n = Math.min(Math.min(end, execStart) - f, intRange(occupancy.groupFloors, h('group', f)));
      if (n <= 0) {
        // the crown stays mostly dark
        zoneFor(f, end - f, 'executive', 0.06 + 0.14 * h('exec-busy'), 0.85);
        f = end;
        continue;
      }
      zoneFor(
        f,
        n,
        'office',
        weighted(occupancy.busy, h('busy', f)),
        lerpRange(occupancy.warmth, h('warmth', f)),
      );
      f += n;
    }
  }
  // a lantern burns bright and warm; stepped crowns are busy executive floors
  for (const t of crownTiers)
    zoneFor(
      t.firstFloor,
      t.floors,
      'executive',
      crownKind === 'lantern' ? 0.92 : 0.45 + 0.3 * h('step-busy'),
      crownKind === 'lantern' ? 0.62 + 0.2 * h('lantern-warmth') : 0.55,
    );
  for (const zone of plan.zones) {
    for (let i = 0; i < zone.floors; i++) plan.floors[zone.firstFloor + i].use = zone.use;
  }

  /*----- facades -----*/

  // lobby: tall glazing behind a stone colonnade, a service wall at the back
  const lobbyPitch = Math.max(5.5, pitch * 2);
  for (const face of FACES) {
    if (face === 2 || !addRun(lobby, face, 'lobby', lobbyPitch, 0.02, 1.4, 1.2))
      addWall(lobby, face, 'concrete');
  }
  if (podiumTier) {
    const signSide: Face = h('sign-side') < 0.5 ? 1 : 3;
    for (const face of FACES) {
      if (
        face === 2 ||
        face === signSide ||
        !addRun(podiumTier, face, 'podium', lobbyPitch / 2, 0.9, 0.9, 1.2)
      ) {
        addWall(podiumTier, face, 'concrete');
        if (face !== 2) {
          const { length } = faceFrame(podium, face);
          plan.signs.push({
            face,
            tier: podiumTier.id,
            u0: length * 0.2,
            u1: length * 0.8,
            y0: podiumTier.y0 + 0.8,
            y1: podiumTier.y1 - 0.8,
          });
        }
      }
    }
  }
  for (const tier of sections)
    for (const face of FACES)
      if (!addRun(tier, face, 'office', pitch, sill, head)) addWall(tier, face, 'metal');
  for (const tier of belts) for (const face of FACES) addWall(tier, face, 'louver');
  for (const tier of crownTiers)
    for (const face of FACES)
      if (
        !addRun(
          tier,
          face,
          crownKind === 'lantern' ? 'lobby' : 'office', // a lantern is one open, always lit hall
          pitch,
          crownKind === 'lantern' ? 0.15 : sill,
          crownKind === 'lantern' ? 0.35 : head,
          1,
        )
      )
        addWall(tier, face, 'metal');
  for (const face of core.faces) addWall(core, face, 'metal');
  for (const bridge of bridges) {
    if (!addRun(bridge, 0, 'office', pitch * 0.75, 0.15, head, 0.5)) addWall(bridge, 0, 'metal');
  }

  /*----- structure: colonnade, piers, fins, slab edges -----*/

  // stone columns in front of the lobby glass, on the lobby grid
  for (const run of plan.runs.filter((r) => r.tier === lobby.id)) {
    for (let b = 0; b <= run.bays; b++) {
      const u = run.margin + b * run.pitch;
      const [ax, az] = run.along;
      const [nx, nz] = run.normal;
      const cx = run.origin[0] + ax * u + nx * 0.5;
      const cz = run.origin[2] + az * u + nz * 0.5;
      const w = 1.15;
      const d = 1.6;
      solid({
        role: 'concrete',
        tag: 'column',
        x0: cx - (Math.abs(ax) * w + Math.abs(nx) * d) / 2,
        x1: cx + (Math.abs(ax) * w + Math.abs(nx) * d) / 2,
        y0: 0,
        y1: lobby.y1,
        z0: cz - (Math.abs(az) * w + Math.abs(nz) * d) / 2,
        z1: cz + (Math.abs(az) * w + Math.abs(nz) * d) / 2,
      });
    }
  }
  // stone entablature over the colonnade
  solid({
    role: 'concrete',
    tag: 'entablature',
    x0: podium.x0 - 1.4,
    x1: podium.x1 + 1.4,
    y0: lobby.y1 - 0.1,
    y1: lobby.y1 + 1.5,
    z0: podium.z0 - 0.3,
    z1: podium.z1 + 1.4,
    top: 'roof',
    bottom: true,
  });
  // corner piers, every-bay fins and slab edges on the blades
  for (const tier of sections) {
    const r = tier.rect;
    for (const [x0, x1, z0, z1] of [
      [r.x0 - pierProud, r.x0 + pier, r.z0 - pierProud, r.z0 + pier],
      [r.x1 - pier, r.x1 + pierProud, r.z0 - pierProud, r.z0 + pier],
      [r.x0 - pierProud, r.x0 + pier, r.z1 - pier, r.z1 + pierProud],
      [r.x1 - pier, r.x1 + pierProud, r.z1 - pier, r.z1 + pierProud],
    ] as const) {
      solid({
        role: 'metal',
        tag: 'pier',
        x0,
        x1,
        y0: tier.y0,
        y1: tier.y1 + 0.03,
        z0,
        z1,
        bottom: tier.soffit,
      });
    }
  }
  for (const run of plan.runs) {
    const tier = plan.tiers[run.tier];
    if (tier.kind !== 'section') continue;
    const [ax, az] = run.along;
    const [nx, nz] = run.normal;
    for (let b = 1; b < run.bays; b++) {
      const major = b % structural === 0;
      const u = run.margin + b * run.pitch;
      const w = major ? 0.45 : 0.16;
      const out = major ? finDepth : 0.38;
      const cx = run.origin[0] + ax * u;
      const cz = run.origin[2] + az * u;
      const p0 = [cx - (ax * w) / 2 - nx * 0.1, cz - (az * w) / 2 - nz * 0.1];
      const p1 = [cx + (ax * w) / 2 + nx * out, cz + (az * w) / 2 + nz * out];
      solid({
        role: 'frame',
        tag: major ? 'fin' : 'mullion-fin',
        x0: Math.min(p0[0], p1[0]),
        x1: Math.max(p0[0], p1[0]),
        y0: tier.y0,
        y1: tier.y1 + 0.03,
        z0: Math.min(p0[1], p1[1]),
        z1: Math.max(p0[1], p1[1]),
        bottom: tier.soffit,
        detail: major ? 0 : 1,
      });
    }
  }
  for (const tier of sections) {
    for (let i = 1; i < tier.floors; i++) {
      const yy = tier.y0 + i * tier.floorHeight;
      const r = inset(tier.rect, -0.16);
      solid({ role: 'frame', tag: 'slab-edge', ...r, y0: yy - 0.04, y1: yy + 0.2, bottom: true, detail: 1 });
    }
  }
  // belts: a heavy slab band under and over each louver belt
  for (const belt of belts) {
    const r = inset(belt.rect, -0.85);
    solid({
      role: 'metal',
      tag: 'belt-band',
      ...r,
      y0: belt.y0 - 0.02,
      y1: belt.y0 + 0.55,
      top: 'frame',
      bottom: true,
    });
    solid({
      role: 'metal',
      tag: 'belt-band',
      ...r,
      y0: belt.y1 - 0.5,
      y1: belt.y1 + 0.02,
      top: 'frame',
      bottom: true,
    });
  }
  // bridges: frame bands at the floor and roof of each
  for (const bridge of bridges) {
    const r = { ...bridge.rect, z1: bridge.rect.z1 + 0.25 };
    solid({
      role: 'frame',
      tag: 'bridge-band',
      ...r,
      y0: bridge.y0 - 0.45,
      y1: bridge.y0 + 0.08,
      bottom: true,
    });
    solid({ role: 'frame', tag: 'bridge-band', ...r, y0: bridge.y1 - 0.08, y1: bridge.y1 + 0.45 });
  }
  // the red line, confined to the core's face
  {
    const cx = (slot.x0 + slot.x1) / 2;
    const z = core.rect.z1;
    solid({
      role: 'frame',
      tag: 'core-rib',
      x0: cx - 0.45,
      x1: cx + 0.45,
      y0: core.y0,
      y1: core.y1 + 0.5,
      z0: z - 0.1,
      z1: z + 0.35,
    });
    solid({
      role: 'accent',
      tag: 'red-line',
      x0: cx - 0.12,
      x1: cx + 0.12,
      y0: core.y0 + 2,
      y1: core.y1 - 1,
      z0: z,
      z1: z + 0.42,
    });
  }

  /*----- entrance -----*/

  {
    const { length } = faceFrame(podium, 0);
    const run = plan.runs.find((r) => r.tier === lobby.id && r.face === 0);
    let u = (slot.x0 + slot.x1) / 2 - podium.x0;
    if (run) u = run.margin + (Math.floor((u - run.margin) / run.pitch) + 0.5) * run.pitch;
    u = Math.max(8, Math.min(length - 8, u));
    const w = run ? run.pitch - 1.3 : 6;
    const ch = Math.min(lobbyH - 2, 4.6);
    plan.entrance = { face: 0, u, width: w, height: ch };
    const x = podium.x0 + u;
    const z = podium.z1 + 1.2;
    const canopyDepth = 4 + 2 * h('canopy');
    solid({
      role: 'metal',
      tag: 'canopy',
      x0: x - w / 2 - 2,
      x1: x + w / 2 + 2,
      y0: ch,
      y1: ch + 0.45,
      z0: z - 0.3,
      z1: z + canopyDepth,
      top: 'roof',
      bottom: true,
    });
    solid({
      role: 'lamp',
      tag: 'canopy-light',
      x0: x - w / 2 - 1.7,
      x1: x + w / 2 + 1.7,
      y0: ch - 0.06,
      y1: ch,
      z0: z + canopyDepth - 0.7,
      z1: z + canopyDepth - 0.35,
    });
  }
  {
    // service doors at the back of the lobby
    const { length } = faceFrame(podium, 2);
    for (let i = 0; i < 2; i++) {
      const u = length * (0.25 + 0.4 * i + 0.1 * h('dock', i));
      const x = podium.x1 - u;
      solid({
        role: 'shutter',
        tag: 'dock-door',
        x0: x - 2.1,
        x1: x + 2.1,
        y0: 0,
        y1: 4.4,
        z0: podium.z0 - 0.12,
        z1: podium.z0 + 0.05,
      });
      solid({
        role: 'lamp',
        tag: 'dock-light',
        x0: x - 0.5,
        x1: x + 0.5,
        y0: 4.9,
        y1: 5.05,
        z0: podium.z0 - 0.5,
        z1: podium.z0,
      });
    }
  }

  /*----- roofs -----*/

  // podium roof
  plan.decks.push({ tier: (podiumTier ?? lobby).id, rect: podium, y: podiumTop });
  if (podiumTier) parapet(podium, podiumTop, 1.1, [true, true, true, true], 'parapet', 'concrete');
  // belt tops are covered by the next section; decks at the blade, core and bridge tops
  const topTierA = stackA.tiers[stackA.tiers.length - 1];
  const topTierB = stackB.tiers[stackB.tiers.length - 1];
  const roofA = topTierA.y1;
  const roofB = topTierB.y1;
  plan.decks.push(
    { tier: topTierB.id, rect: bladeB, y: roofB },
    { tier: core.id, rect: core.rect, y: core.y1 },
  );
  parapet(bladeB, roofB, 0.45, [true, true, true, true]);
  railing(bladeB, roofB);
  parapet(core.rect, core.y1, 1.0, [true, false, true, false]);

  if (crownTiers.length === 0) {
    // the sloping crown on blade A: rises toward the front or the outer side
    const crownH = lerpRange(spec.crown, h('crown-h')) * (narrow ? 1.2 : 1);
    const crownHigh: Face = h('crown-side') < 0.6 ? 0 : aLeft ? 3 : 1;
    plan.wedges.push({
      role: 'frame',
      rect: inset(bladeA, -0.2),
      y0: roofA,
      yLow: roofA + 2.5,
      yHigh: roofA + crownH,
      high: crownHigh,
    });
    plan.colliders.push({ ...bladeA, y0: roofA, y1: roofA + crownH });
    {
      // beacon at the crown's tip
      const r = bladeA;
      const tip: [number, number] =
        crownHigh === 0 ? [aLeft ? r.x0 : r.x1, r.z1] : [crownHigh === 1 ? r.x1 : r.x0, r.z1];
      plan.beacons.push({ x: tip[0], y: roofA + crownH + 0.6, z: tip[1], phase: h('beacon', 0) });
    }
  } else {
    // a slim mast on a plinth with a beacon on top
    const mast = (x: number, z: number, y: number, height: number, key: number) => {
      solid({
        role: 'metal',
        tag: 'mast-plinth',
        x0: x - 0.9,
        x1: x + 0.9,
        y0: y,
        y1: y + 1.6,
        z0: z - 0.9,
        z1: z + 0.9,
      });
      solid({
        role: 'frame',
        tag: 'mast',
        x0: x - 0.22,
        x1: x + 0.22,
        y0: y + 1.6,
        y1: y + height,
        z0: z - 0.22,
        z1: z + 0.22,
      });
      plan.beacons.push({ x, y: y + height + 0.4, z, phase: h('beacon', key) });
    };
    let below: Rect = bladeA;
    let y = roofA;
    for (const [k, t] of crownTiers.entries()) {
      // the terrace a step leaves on the one below
      plan.decks.push({ tier: k === 0 ? topTierA.id : crownTiers[k - 1].id, rect: below, y });
      if (crownKind === 'lantern') {
        // a heavy cornice the lantern sits on
        solid({
          role: 'metal',
          tag: 'cornice',
          ...inset(below, -0.7),
          y0: y - 0.8,
          y1: y + 0.9,
          top: 'roof',
          bottom: true,
        });
      } else {
        parapet(below, y, 1.1, [true, true, true, true]);
        railing(below, y);
      }
      below = t.rect;
      y = t.y1;
    }
    const top = below;
    plan.decks.push({ tier: crownTiers[crownTiers.length - 1].id, rect: top, y });
    const cx = (top.x0 + top.x1) / 2;
    const cz = (top.z0 + top.z1) / 2;
    if (crownKind === 'lantern') {
      // an overhanging lid and two masts
      solid({
        role: 'frame',
        tag: 'crown-lid',
        ...inset(top, -1.6),
        y0: y - 0.1,
        y1: y + 1.4,
        top: 'roof',
        bottom: true,
      });
      const dx = (top.x1 - top.x0) * 0.28;
      mast(cx - dx, cz, y + 1.4, 10 + 8 * h('mast-a'), 10);
      mast(cx + dx, cz + 1.5, y + 1.4, 6 + 6 * h('mast-b'), 11);
    } else {
      parapet(top, y, 1.1, [true, true, true, true]);
      mast(cx, cz, y, 14 + 14 * h('mast-a'), 10);
      placePlant(inset(top, 1.8), y, 6, 2, [{ x0: cx - 2, x1: cx + 2, z0: cz - 2, z1: cz + 2 }]);
    }
  }

  // plant, access room and mast on blade B; corner beacons
  const keepOut: Rect[] = [];
  const access: Rect = (() => {
    const w = 4.2,
      d = 3.4;
    const x = aLeft ? bladeB.x1 - 2.4 - w / 2 : bladeB.x0 + 2.4 + w / 2;
    const z = bladeB.z0 + 2.4 + d / 2;
    return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  })();
  solid({
    role: 'concrete',
    tag: 'plant-access',
    ...access,
    y0: roofB,
    y1: roofB + 3.2,
    top: 'roof',
    detail: 0,
  });
  solid({
    role: 'lamp',
    tag: 'access-light',
    x0: (access.x0 + access.x1) / 2 - 0.3,
    x1: (access.x0 + access.x1) / 2 + 0.3,
    y0: roofB + 2.5,
    y1: roofB + 2.65,
    z0: access.z1,
    z1: access.z1 + 0.25,
  });
  keepOut.push(access);
  // mast: a plinth, a shaft and two arms
  const mx = (bladeB.x0 + bladeB.x1) / 2 + (aLeft ? 3 : -3);
  const mz = (bladeB.z0 + bladeB.z1) / 2 + 2;
  const mastH = 16 + 20 * h('mast-h');
  const plinth: Rect = { x0: mx - 1.4, x1: mx + 1.4, z0: mz - 1.4, z1: mz + 1.4 };
  solid({ role: 'metal', tag: 'mast-plinth', ...plinth, y0: roofB, y1: roofB + 3 });
  solid({
    role: 'frame',
    tag: 'mast',
    x0: mx - 0.45,
    x1: mx + 0.45,
    y0: roofB + 3,
    y1: roofB + 3 + mastH * 0.55,
    z0: mz - 0.45,
    z1: mz + 0.45,
  });
  solid({
    role: 'frame',
    tag: 'mast',
    x0: mx - 0.2,
    x1: mx + 0.2,
    y0: roofB + 3 + mastH * 0.55,
    y1: roofB + 3 + mastH,
    z0: mz - 0.2,
    z1: mz + 0.2,
  });
  for (const f of [0.4, 0.7]) {
    solid({
      role: 'frame',
      tag: 'mast-arm',
      x0: mx - 2,
      x1: mx + 2,
      y0: roofB + 3 + mastH * f,
      y1: roofB + 3.18 + mastH * f,
      z0: mz - 0.1,
      z1: mz + 0.1,
      detail: 1,
    });
  }
  plan.beacons.push({ x: mx, y: roofB + 3.6 + mastH, z: mz, phase: h('beacon', 1) });
  keepOut.push(inset(plinth, -0.5));
  for (const [i, [bx, bz]] of [
    [bladeB.x0 + 0.6, bladeB.z1 - 0.6],
    [bladeB.x1 - 0.6, bladeB.z1 - 0.6],
  ].entries()) {
    plan.beacons.push({ x: bx, y: roofB + 1.2, z: bz, phase: h('beacon', 2 + i) });
    keepOut.push({ x0: bx - 2, x1: bx + 2, z0: bz - 2, z1: bz + 2 });
  }
  placePlant(inset(bladeB, 2.2), roofB, 16, 0, keepOut);
  placePlant(inset(core.rect, 1.2), core.y1, 4, 1, keepOut);

  finishBounds(plan);
  return plan;
}
