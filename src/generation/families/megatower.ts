// Landmark megatower (docs/concepts/architecture-04): a rare giant that
// owns the skyline. Four shafts of different heights rise from a massive
// stepped base; the two tallest flank a narrow, deep slot of warm lit glass
// with a fine line of light up its centre. The tallest carries a screen spine for a
// vertical ad, the second a lit observation deck cantilevered near its top.
// Louvered pods cling to the lower shafts, louver belts tie the shafts
// together at shared levels, and the roofs bristle with antennas.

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

interface Shaft {
  rect: Rect;
  top: number; // floor index the shaft ends at
  tiers: Tier[];
}

export function planMegatower(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, pitch, pier, pierProud, sill, head, structural, finDepth, overrides } = ctx;
  const { width, depth } = ctx;
  const { solid, level, levelY, addTier, zoneFor, addRun, addWall, parapet, band, railing, placePlant } = ctx;

  /*----- massing: four shafts in a row, the slot between the two tallest -----*/

  let aW = 24 + 6 * h('a-w');
  let bW = 20 + 6 * h('b-w');
  let cW = 12 + 4 * h('c-w');
  let dW = 12 + 4 * h('d-w');
  const slotW = 4 + h('slot-w');
  const fit = Math.min(1, (width - 22) / (aW + bW + cW + dW + slotW));
  aW *= fit;
  bW *= fit;
  cW *= fit;
  dW *= fit;
  const total = aW + bW + cW + dW + slotW;
  const flip = h('flip') < 0.5; // which side the tallest shaft stands on
  const cz = -4 - 4 * h('shift-z'); // pushed back, leaving room for the deck
  const aD = 30 + 6 * h('a-d');
  const bD = 26 + 6 * h('b-d');
  const cD = 20 + 6 * h('c-d');
  const dD = 18 + 6 * h('d-d');
  // left to right: C, A, slot, B, D (mirrored when flipped)
  const widths = [cW, aW, slotW, bW, dW];
  const xs: number[] = [-total / 2];
  for (const w of widths) xs.push(xs[xs.length - 1] + w);
  const span = (i: number, d: number, dz = 0): Rect => {
    const x0 = flip ? -xs[i + 1] : xs[i];
    const x1 = flip ? -xs[i] : xs[i + 1];
    return { x0, x1, z0: cz + dz - d / 2, z1: cz + dz + d / 2 };
  };
  const rectC = span(0, cD, -(aD - cD) / 2);
  const rectA = span(1, aD);
  const rectB = span(3, bD, (h('b-z') - 0.5) * 4);
  const rectD = span(4, dD, -(bD - dD) / 2 + 1);
  const shaftsBox: Rect = {
    x0: Math.min(rectC.x0, rectD.x0),
    x1: Math.max(rectC.x1, rectD.x1),
    z0: Math.min(rectA.z0, rectB.z0, rectC.z0, rectD.z0),
    z1: Math.max(rectA.z1, rectB.z1, rectC.z1, rectD.z1),
  };

  /*----- levels -----*/

  const lobbyH = lerpRange(spec.lobbyHeight, h('lobby-h'));
  level(lobbyH, 'lobby');
  const lowFloors = 3 + Math.floor(h('base-low') * 3);
  const highFloors = 4 + Math.floor(h('base-high') * 5);
  for (let i = 0; i < lowFloors + highFloors; i++) level(round(fh * 1.1, 0.05), 'podium');
  const shaftStart = plan.floors.length;
  const F = Math.max(40, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  let untilBelt = 12 + Math.floor(h('belt-first') * 6);
  for (let office = 0, belts = 0; office < F;) {
    if (untilBelt === 0 && F - office > 8) {
      const n = intRange(spec.mechanicalFloors, h('belt-floors', belts));
      for (let i = 0; i < n; i++) level(round(fh * 1.25, 0.05), 'mechanical');
      belts++;
      untilBelt = 14 + Math.floor(h('belt-gap', belts) * 8);
      continue;
    }
    level(fh, 'office');
    office++;
    untilBelt--;
  }
  const levels = plan.floors.length;
  // shaft tops, not on a belt
  const topAt = (share: number) => {
    let t = shaftStart + Math.round((levels - shaftStart) * share);
    while (t < levels - 1 && plan.floors[t - 1].use === 'mechanical') t++;
    return Math.min(t, levels);
  };
  const topB = topAt(0.74 + 0.1 * h('b-top'));
  const topC = topAt(0.5 + 0.12 * h('c-top'));
  const topD = topAt(0.3 + 0.12 * h('d-top'));

  /*----- tiers -----*/

  const lot: Rect = { x0: -width / 2 + 3, x1: width / 2 - 3, z0: -depth / 2 + 3, z1: depth / 2 - 5 };
  const lobby = addTier('lobby', lot, 0, 1, 0);
  const baseLow = addTier('podium', lot, 1, 1 + lowFloors, 0);
  const baseHigh = addTier('podium', inset(shaftsBox, -4 - 3 * h('base-out')), 1 + lowFloors, shaftStart, 0);
  const sections: Tier[] = [];
  const belts: Tier[] = [];
  const shaftTiers = (r: Rect, top: number, stack: number): Tier[] => {
    const out: Tier[] = [];
    for (let i = shaftStart; i < top;) {
      const use = plan.floors[i].use;
      let j = i;
      while (j < top && plan.floors[j].use === use) j++;
      const t =
        use === 'mechanical'
          ? addTier('mechanical', inset(r, 0.6), i, j, stack)
          : addTier('section', r, i, j, stack, FACES, i > shaftStart);
      (use === 'mechanical' ? belts : sections).push(t);
      out.push(t);
      i = j;
    }
    return out;
  };
  const A: Shaft = { rect: rectA, top: levels, tiers: [] };
  const B: Shaft = { rect: rectB, top: topB, tiers: [] };
  const C: Shaft = { rect: rectC, top: topC, tiers: [] };
  const D: Shaft = { rect: rectD, top: topD, tiers: [] };
  [A, B, C, D].forEach((s, k) => (s.tiers = shaftTiers(s.rect, s.top, k + 1)));

  // the slot: warm glass deep between A and B, up to the lower of the two
  const slotRecess = 1.2 + 0.8 * h('slot-recess');
  const slotRect: Rect = {
    x0: Math.min(rectA.x1, rectB.x1) === rectA.x1 ? rectA.x1 : rectB.x1,
    x1: Math.min(rectA.x1, rectB.x1) === rectA.x1 ? rectB.x0 : rectA.x0,
    z0: Math.max(rectA.z0, rectB.z0) + 1.5,
    z1: Math.min(rectA.z1, rectB.z1) - slotRecess,
  };
  const slot = addTier('core', slotRect, shaftStart, topB, 5, [0, 2]);

  // the screen spine down the front of A's upper half
  const spineW = Math.min(14, (rectA.x1 - rectA.x0) * 0.55);
  const spineFirst = shaftStart + Math.round((levels - shaftStart) * (0.5 + 0.12 * h('spine-at')));
  const spineX = (rectA.x0 + rectA.x1) / 2 + (h('spine-x') - 0.5) * (rectA.x1 - rectA.x0 - spineW - 4);
  const spine = addTier(
    'core',
    { x0: spineX - spineW / 2, x1: spineX + spineW / 2, z0: rectA.z1, z1: rectA.z1 + 1.8 },
    spineFirst,
    levels - 2,
    6,
    [0, 1, 3],
  );

  // the observation deck cantilevered from B's front, a few floors under its roof
  const deckFirst = topB - 5 - Math.floor(h('deck-at') * 3);
  const deckReach = Math.min(10 + 4 * h('deck-reach'), lot.z1 + 2 - rectB.z1);
  const deck = addTier(
    'bridge',
    { x0: rectB.x0 + 1.5, x1: rectB.x1 - 1.5, z0: rectB.z1, z1: rectB.z1 + deckReach },
    deckFirst,
    deckFirst + 2,
    7,
    [0, 1, 3],
    true,
  );

  /*----- occupancy: busy, warm offices; the slot and the deck always lit -----*/

  zoneFor(0, 1, 'lobby', 1, 0.7);
  zoneFor(1, shaftStart - 1, 'podium', 0.35 + 0.3 * h('podium-busy'), 0.75);
  for (let f = shaftStart; f < levels;) {
    const use = plan.floors[f].use;
    let end = f;
    while (end < levels && plan.floors[end].use === use) end++;
    if (use === 'mechanical') {
      zoneFor(f, end - f, 'mechanical', 0, 0);
      f = end;
      continue;
    }
    const n = Math.min(end - f, intRange(spec.occupancy.groupFloors, h('group', f)));
    zoneFor(
      f,
      n,
      'office',
      weighted(spec.occupancy.busy, h('busy', f)),
      lerpRange(spec.occupancy.warmth, h('warmth', f)),
    );
    f += n;
  }

  /*----- facades -----*/

  const lobbyPitch = Math.max(5.5, pitch * 2);
  for (const face of FACES)
    if (face === 2 || !addRun(lobby, face, 'lobby', lobbyPitch, 0.02, 1.4, 1.4))
      addWall(lobby, face, 'concrete');
  for (const face of FACES)
    if (face === 2 || !addRun(baseLow, face, 'podium', lobbyPitch / 2, 0.9, 0.9, 2))
      addWall(baseLow, face, 'concrete');
  for (const face of FACES)
    if (face === 2 || face === 1 || !addRun(baseHigh, face, 'office', pitch, sill, head, 2))
      addWall(baseHigh, face, 'concrete');
  for (const tier of sections)
    for (const face of tier.faces)
      if (!addRun(tier, face, 'office', pitch, sill, head)) addWall(tier, face, 'metal');
  for (const tier of belts) for (const face of tier.faces) addWall(tier, face, 'louver');
  for (const face of slot.faces) addWall(slot, face, 'furnace');
  for (const face of spine.faces) addWall(spine, face, 'metal');
  for (const face of deck.faces)
    if (!addRun(deck, face, 'lobby', pitch, 0.15, 0.4, 0.8)) addWall(deck, face, 'metal');
  {
    // the spine's face is kept for a tall screen
    const { length } = faceFrame(spine.rect, 0);
    plan.signs.push({
      face: 0,
      tier: spine.id,
      u0: 0.5,
      u1: length - 0.5,
      y0: spine.y0 + 2,
      y1: spine.y1 - 2,
    });
  }

  /*----- structure -----*/

  for (const tier of sections) {
    const r = tier.rect;
    for (const [x0, x1, z0, z1] of [
      [r.x0 - pierProud, r.x0 + pier, r.z0 - pierProud, r.z0 + pier],
      [r.x1 - pier, r.x1 + pierProud, r.z0 - pierProud, r.z0 + pier],
      [r.x0 - pierProud, r.x0 + pier, r.z1 - pier, r.z1 + pierProud],
      [r.x1 - pier, r.x1 + pierProud, r.z1 - pier, r.z1 + pierProud],
    ] as const)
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
  for (const run of plan.runs) {
    if (plan.tiers[run.tier].kind !== 'section') continue;
    const tier = plan.tiers[run.tier];
    const [ax, az] = run.along;
    const [nx, nz] = run.normal;
    for (let b = 1; b < run.bays; b++) {
      const major = b % structural === 0;
      const u = run.margin + b * run.pitch;
      const fw = major ? 0.5 : 0.14;
      const out = major ? finDepth : 0.35;
      const fx = run.origin[0] + ax * u;
      const fz = run.origin[2] + az * u;
      const p0 = [fx - (ax * fw) / 2 - nx * 0.1, fz - (az * fw) / 2 - nz * 0.1];
      const p1 = [fx + (ax * fw) / 2 + nx * out, fz + (az * fw) / 2 + nz * out];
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
  for (const tier of sections)
    for (let i = 1; i < tier.floors; i++) {
      const yy = tier.y0 + i * tier.floorHeight;
      solid({
        role: 'frame',
        tag: 'slab-edge',
        ...inset(tier.rect, -0.15),
        y0: yy - 0.04,
        y1: yy + 0.18,
        bottom: true,
        detail: 1,
      });
    }
  for (const belt of belts) {
    // no band on a side that meets another shaft: the two would overlap
    const shaft = [A, B, C, D][belt.stack - 1].rect;
    const others = [A, B, C, D].map((o) => o.rect).filter((o) => o !== shaft);
    const meets = (x0: number, x1: number, z0: number, z1: number) =>
      others.some((o) => o.x0 <= x1 + 0.1 && o.x1 >= x0 - 0.1 && o.z0 <= z1 + 0.1 && o.z1 >= z0 - 0.1);
    const sides = [
      !meets(shaft.x0, shaft.x1, shaft.z1, shaft.z1),
      !meets(shaft.x1, shaft.x1, shaft.z0, shaft.z1),
      !meets(shaft.x0, shaft.x1, shaft.z0, shaft.z0),
      !meets(shaft.x0, shaft.x0, shaft.z0, shaft.z1),
    ];
    band(belt.rect, 1, belt.y0 - 0.02, belt.y0 + 0.6, 'belt-band', 'metal', sides);
    band(belt.rect, 1, belt.y1 - 0.6, belt.y1 + 0.02, 'belt-band', 'metal', sides);
  }
  // the spine's frame
  solid({
    role: 'frame',
    tag: 'spine-cap',
    ...inset(spine.rect, -0.4),
    y0: spine.y1,
    y1: spine.y1 + 0.8,
    top: 'roof',
  });
  solid({
    role: 'frame',
    tag: 'spine-cap',
    ...inset(spine.rect, -0.4),
    y0: spine.y0 - 0.8,
    y1: spine.y0,
    bottom: true,
  });
  // the deck: a heavy floor plate and a railed roof
  solid({
    role: 'metal',
    tag: 'deck-plate',
    ...inset(deck.rect, -0.4),
    y0: deck.y0 - 1.2,
    y1: deck.y0,
    top: 'frame',
    bottom: true,
  });
  solid({
    role: 'metal',
    tag: 'deck-roof',
    ...inset(deck.rect, -0.6),
    y0: deck.y1,
    y1: deck.y1 + 0.7,
    top: 'roof',
    bottom: true,
  });
  // louvered pods on the outer faces of C and D
  for (const [k, s] of [C, D].entries()) {
    const r = s.rect;
    const outer: Face = (r.x0 + r.x1) / 2 < 0 ? 3 : 1;
    const shaftTop = levelY(s.top);
    const count = 2 + Math.floor(h('pods', k) * 3);
    for (let i = 0; i < count; i++) {
      const y0 =
        levelY(shaftStart) +
        (shaftTop - levelY(shaftStart) - 14) * ((i + 0.3 + 0.4 * h('pod-y', k, i)) / count);
      const ph = 9 + 5 * h('pod-h', k, i);
      const pd = 6 + 6 * h('pod-d', k, i);
      const zc = r.z0 + 4 + (r.z1 - r.z0 - 8) * h('pod-z', k, i);
      const out = 2.6;
      const x0 = outer === 1 ? r.x1 : r.x0 - out;
      solid({
        role: 'louver',
        tag: 'pod',
        x0,
        x1: x0 + out,
        y0,
        y1: y0 + ph,
        z0: Math.max(r.z0 + 0.5, zc - pd / 2),
        z1: Math.min(r.z1 - 0.5, zc + pd / 2),
        top: 'metal',
        bottom: true,
      });
    }
  }

  /*----- entrance -----*/

  {
    const run = plan.runs.find((r) => r.tier === lobby.id && r.face === 0);
    const { length } = faceFrame(lot, 0);
    let u = (slotRect.x0 + slotRect.x1) / 2 - lot.x0;
    if (run) u = run.margin + (Math.floor((u - run.margin) / run.pitch) + 0.5) * run.pitch;
    u = Math.max(8, Math.min(length - 8, u));
    const ew = run ? run.pitch - 1.2 : 6;
    const ch = Math.min(lobbyH - 2, 5);
    plan.entrance = { face: 0, u, width: ew, height: ch };
    const x = lot.x0 + u;
    solid({
      role: 'metal',
      tag: 'canopy',
      x0: x - ew / 2 - 3,
      x1: x + ew / 2 + 3,
      y0: ch,
      y1: ch + 0.5,
      z0: lot.z1 - 0.3,
      z1: lot.z1 + 4.5,
      top: 'roof',
      bottom: true,
    });
  }

  /*----- roofs -----*/

  plan.decks.push({ tier: baseLow.id, rect: lot, y: baseLow.y1 });
  parapet(lot, baseLow.y1, 1.1, [true, true, true, true], 'parapet', 'concrete');
  plan.decks.push({ tier: baseHigh.id, rect: baseHigh.rect, y: baseHigh.y1 });
  parapet(baseHigh.rect, baseHigh.y1, 1.1, [true, true, true, true], 'parapet', 'concrete');
  plan.decks.push({ tier: slot.id, rect: slot.rect, y: slot.y1 });
  plan.decks.push({ tier: deck.id, rect: deck.rect, y: deck.y1 + 0.7 });
  railing(inset(deck.rect, -0.6), deck.y1 + 0.7);
  [A, B, C, D].forEach((s, k) => {
    const top = s.tiers[s.tiers.length - 1];
    const r = top.rect;
    const y = top.y1;
    plan.decks.push({ tier: top.id, rect: r, y });
    parapet(r, y, 1.4, [true, true, true, true]);
    const keepOut: Rect[] = [];
    // antennas: a cluster on A and B, one on the others
    const masts = k === 0 ? 3 + Math.floor(h('masts', k) * 2) : k === 1 ? 2 : 1;
    for (let m = 0; m < masts; m++) {
      const mx = r.x0 + 2.5 + (r.x1 - r.x0 - 5) * h('mast-x', k, m);
      const mz = r.z0 + 2.5 + (r.z1 - r.z0 - 5) * h('mast-z', k, m);
      if (keepOut.some((o) => mx > o.x0 - 1 && mx < o.x1 + 1 && mz > o.z0 - 1 && mz < o.z1 + 1)) continue;
      const mh = (k === 0 ? 14 : 8) + (k === 0 ? 22 : 10) * h('mast-h', k, m);
      solid({
        role: 'metal',
        tag: 'mast-plinth',
        x0: mx - 0.9,
        x1: mx + 0.9,
        y0: y,
        y1: y + 1.8,
        z0: mz - 0.9,
        z1: mz + 0.9,
      });
      solid({
        role: 'frame',
        tag: 'mast',
        x0: mx - 0.2,
        x1: mx + 0.2,
        y0: y + 1.8,
        y1: y + 1.8 + mh,
        z0: mz - 0.2,
        z1: mz + 0.2,
      });
      solid({
        role: 'frame',
        tag: 'mast-arm',
        x0: mx - 1.4,
        x1: mx + 1.4,
        y0: y + 1.8 + mh * 0.6,
        y1: y + 1.95 + mh * 0.6,
        z0: mz - 0.08,
        z1: mz + 0.08,
        detail: 1,
      });
      plan.beacons.push({ x: mx, y: y + 2.2 + mh, z: mz, phase: h('beacon', k, m) });
      keepOut.push({ x0: mx - 2, x1: mx + 2, z0: mz - 2, z1: mz + 2 });
    }
    placePlant(inset(r, 2), y, 8, k, keepOut);
  });

  finishBounds(plan);
  return plan;
}
