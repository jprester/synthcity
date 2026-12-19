// Office tower (docs/concepts/architecture-03, O01): one clean glass prism
// on a wider stone base. Fine vertical fins every bay and heavier ones on the
// structural grid, an occasional louver belt, and a top that is either a
// bright executive band or a dark plant screen. Some towers notch their
// corners. City lots have a tree-lined approach framed by smaller offices.

import { wing } from './infill.ts';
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

export function planOffice(ctx: PlanContext): BuildingPlan {
  const { plan, spec, h, fh, pitch, pier, pierProud, sill, head, structural, finDepth, narrow, overrides } =
    ctx;
  const { width, depth } = ctx;
  const { solid, level, levelY, addTier, zoneFor, addRun, addWall, parapet, band, placePlant } = ctx;

  /*----- massing -----*/

  const w = Math.min(lerpRange(narrow ? spec.narrowShaft : spec.broadShaft, h('shaft-w')), width - 30);
  const d = Math.min(w * (0.72 + 0.3 * h('shaft-d')), depth - 34);
  // pushed back on the lot, leaving a plaza at the front
  const cx = overrides.denseBlock ? 0 : (h('shaft-x') - 0.5) * (width - w - 30) * 0.5;
  const cz = overrides.denseBlock
    ? -depth / 2 + 12 + d / 2
    : -(0.15 + 0.35 * h('shaft-z')) * ((depth - d - 30) / 2);
  const shaft: Rect = { x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 };
  const baseOut = 3 + 4 * h('base-out');
  const base: Rect = inset(shaft, -baseOut);
  // notched corners: a full-depth centre and two shallower wings
  const notch = h('notch') < 0.4 ? round(Math.min(w, d) * (0.1 + 0.06 * h('notch-size')), 0.1) : 0;
  const wingW = notch > 0 ? round(w * (0.22 + 0.08 * h('wing-w')), 0.1) : 0;
  const centre: Rect = notch > 0 ? { ...shaft, x0: shaft.x0 + wingW, x1: shaft.x1 - wingW } : shaft;
  const wings: { rect: Rect; faces: Face[] }[] =
    notch > 0
      ? [
          {
            rect: { x0: shaft.x0, x1: centre.x0, z0: shaft.z0 + notch, z1: shaft.z1 - notch },
            faces: [0, 2, 3],
          },
          {
            rect: { x0: centre.x1, x1: shaft.x1, z0: shaft.z0 + notch, z1: shaft.z1 - notch },
            faces: [0, 1, 2],
          },
        ]
      : [];

  /*----- levels -----*/

  const lobbyH = lerpRange(spec.lobbyHeight, h('lobby-h'));
  const podiumFloors = intRange(spec.podiumFloors, h('podium-floors'));
  level(lobbyH, 'lobby');
  for (let i = 0; i < podiumFloors; i++) level(round(fh * 1.05, 0.05), 'podium');
  const shaftStart = plan.floors.length;
  const F = Math.max(10, Math.round(overrides.floors ?? intRange(spec.floors, h('floors'))));
  // one louver belt about halfway up the taller towers
  const beltAt = F > 24 ? Math.round(F * (0.42 + 0.16 * h('belt-at'))) : -1;
  const beltFloors = intRange(spec.mechanicalFloors, h('belt-floors'));
  for (let i = 0; i < F; i++) {
    if (i === beltAt) for (let k = 0; k < beltFloors; k++) level(round(fh * 1.15, 0.05), 'mechanical');
    level(fh, 'office');
  }
  // the top: a bright executive band or a dark plant screen
  const litTop = h('top-kind') < 0.55;
  const topFloors = litTop ? 2 + Math.floor(h('top-floors') * 2) : 1 + Math.floor(h('top-floors') * 2);
  for (let i = 0; i < topFloors; i++)
    level(round(fh * (litTop ? 1.1 : 1.2), 0.05), litTop ? 'executive' : 'mechanical');
  const levels = plan.floors.length;

  /*----- tiers -----*/

  const lobby = addTier('lobby', base, 0, 1, 0);
  const podiumTier = podiumFloors > 0 ? addTier('podium', base, 1, shaftStart, 0) : null;
  const baseTop = levelY(shaftStart);
  const sections: Tier[] = [];
  const belts: Tier[] = [];
  const shaftTiers = (first: number, end: number, kind: 'section' | 'mechanical', soffit: boolean) => {
    const out: Tier[] = [];
    const louvered = kind === 'mechanical';
    out.push(addTier(kind, louvered ? inset(centre, 0.5) : centre, first, end, 1, FACES, soffit));
    wings.forEach((wing, k) =>
      out.push(
        addTier(kind, louvered ? inset(wing.rect, 0.5) : wing.rect, first, end, 2 + k, wing.faces, soffit),
      ),
    );
    return out;
  };
  for (let i = shaftStart; i < levels;) {
    const use = plan.floors[i].use;
    let j = i;
    while (j < levels && plan.floors[j].use === use) j++;
    const tiers = shaftTiers(i, j, use === 'mechanical' ? 'mechanical' : 'section', i > shaftStart);
    (use === 'mechanical' ? belts : sections).push(...tiers);
    i = j;
  }

  /*----- occupancy -----*/

  const occupancy = spec.occupancy;
  zoneFor(0, 1, 'lobby', 1, 0.58);
  if (podiumFloors > 0) zoneFor(1, podiumFloors, 'podium', 0.35 + 0.35 * h('podium-busy'), 0.5);
  for (let f = shaftStart; f < levels;) {
    const use = plan.floors[f].use;
    let end = f;
    while (end < levels && plan.floors[end].use === use) end++;
    if (use === 'mechanical') {
      zoneFor(f, end - f, 'mechanical', 0, 0);
      f = end;
    } else if (use === 'executive') {
      zoneFor(f, end - f, 'executive', 0.85 + 0.1 * h('top-busy'), 0.45 + 0.3 * h('top-warmth'));
      f = end;
    } else {
      const n = Math.min(end - f, intRange(occupancy.groupFloors, h('group', f)));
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

  /*----- facades -----*/

  const lobbyPitch = Math.max(5, pitch * 2);
  for (const face of FACES)
    if (face === 2 || !addRun(lobby, face, 'lobby', lobbyPitch, 0.02, 1.2, 1.4))
      addWall(lobby, face, 'concrete');
  if (podiumTier)
    for (const face of FACES)
      if (face === 2 || !addRun(podiumTier, face, 'podium', lobbyPitch / 2, 0.7, 0.8, 1.4))
        addWall(podiumTier, face, 'concrete');
  for (const tier of sections) {
    const top = plan.floors[tier.firstFloor].use === 'executive';
    for (const face of tier.faces)
      if (!addRun(tier, face, 'office', pitch, top ? 0.2 : sill, top ? 0.4 : head, Math.min(pier, 1.2)))
        addWall(tier, face, 'metal');
  }
  for (const tier of belts) for (const face of tier.faces) addWall(tier, face, 'louver');

  /*----- structure -----*/

  // stone piers on the lobby grid, flush with the glass
  for (const run of plan.runs.filter((r) => r.tier === lobby.id)) {
    const [ax, az] = run.along;
    const [nx, nz] = run.normal;
    for (let b = 0; b <= run.bays; b++) {
      const u = run.margin + b * run.pitch;
      const px = run.origin[0] + ax * u + nx * 0.35;
      const pz = run.origin[2] + az * u + nz * 0.35;
      const pw = 0.9;
      const pd = 0.9;
      solid({
        role: 'concrete',
        tag: 'column',
        x0: px - (Math.abs(ax) * pw + Math.abs(nx) * pd) / 2,
        x1: px + (Math.abs(ax) * pw + Math.abs(nx) * pd) / 2,
        y0: 0,
        y1: lobby.y1,
        z0: pz - (Math.abs(az) * pw + Math.abs(nz) * pd) / 2,
        z1: pz + (Math.abs(az) * pw + Math.abs(nz) * pd) / 2,
      });
    }
  }
  // the base: a stone band at its top and a parapet round its roof
  solid({
    role: 'concrete',
    tag: 'base-cornice',
    ...inset(base, -0.5),
    y0: lobby.y1 - 0.1,
    y1: lobby.y1 + 0.9,
    top: 'roof',
    bottom: true,
  });
  parapet(base, baseTop, 1.1, [true, true, true, true], 'parapet', 'concrete');
  plan.decks.push({ tier: (podiumTier ?? lobby).id, rect: base, y: baseTop });

  // corner piers, fins and slab edges on the shaft
  for (const tier of sections) {
    const r = tier.rect;
    const p = Math.min(pier, 1.2);
    for (const [x0, x1, z0, z1] of [
      [r.x0 - pierProud, r.x0 + p, r.z0 - pierProud, r.z0 + p],
      [r.x1 - p, r.x1 + pierProud, r.z0 - pierProud, r.z0 + p],
      [r.x0 - pierProud, r.x0 + p, r.z1 - p, r.z1 + pierProud],
      [r.x1 - p, r.x1 + pierProud, r.z1 - p, r.z1 + pierProud],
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
    const tier = plan.tiers[run.tier];
    if (tier.kind !== 'section') continue;
    const [ax, az] = run.along;
    const [nx, nz] = run.normal;
    for (let b = 1; b < run.bays; b++) {
      const major = b % structural === 0;
      const u = run.margin + b * run.pitch;
      const fw = major ? 0.35 : 0.12;
      const out = major ? finDepth * 0.8 : 0.45;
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
        ...inset(tier.rect, -0.12),
        y0: yy - 0.03,
        y1: yy + 0.14,
        bottom: true,
        detail: 1,
      });
    }
  for (const belt of belts) {
    band(belt.rect, 0.7, belt.y0 - 0.02, belt.y0 + 0.45, 'belt-band');
    band(belt.rect, 0.7, belt.y1 - 0.45, belt.y1 + 0.02, 'belt-band');
  }

  /*----- entrance and plaza -----*/

  {
    const run = plan.runs.find((r) => r.tier === lobby.id && r.face === 0);
    const { length } = faceFrame(base, 0);
    let u = length / 2;
    if (run) u = run.margin + (Math.floor((u - run.margin) / run.pitch) + 0.5) * run.pitch;
    const ew = run ? run.pitch - 1 : 6;
    const ch = Math.min(lobbyH - 1.5, 4.8);
    plan.entrance = { face: 0, u, width: ew, height: ch };
    const x = base.x0 + u;
    const z = base.z1 + 0.6;
    const canopyDepth = 3.5 + 2.5 * h('canopy');
    solid({
      role: 'metal',
      tag: 'canopy',
      x0: x - ew / 2 - 2.5,
      x1: x + ew / 2 + 2.5,
      y0: ch,
      y1: ch + 0.4,
      z0: z - 0.3,
      z1: z + canopyDepth,
      top: 'roof',
      bottom: true,
    });
    solid({
      role: 'lamp',
      tag: 'canopy-light',
      x0: x - ew / 2 - 2.2,
      x1: x + ew / 2 + 2.2,
      y0: ch - 0.06,
      y1: ch,
      z0: z + canopyDepth - 0.6,
      z1: z + canopyDepth - 0.3,
    });
  }
  // trees in planters along the plaza in front of the base
  {
    const z = Math.min(base.z1 + 7 + 3 * h('tree-row'), depth / 2 - 3);
    const span = Math.min(width - 10, base.x1 - base.x0 + 10);
    const n = Math.max(3, Math.round(span / (9 + 3 * h('tree-gap'))));
    for (let i = 0; i < n; i++) {
      const x = cx - span / 2 + (span * (i + 0.5)) / n;
      if (Math.abs(x - (base.x0 + plan.entrance.u)) < plan.entrance.width / 2 + 4) continue;
      const s = 1.6 + 0.8 * h('tree-size', i);
      solid({
        role: 'concrete',
        tag: 'tree-planter',
        x0: x - 1.4,
        x1: x + 1.4,
        y0: 0,
        y1: 0.6,
        z0: z - 1.4,
        z1: z + 1.4,
        top: 'plant',
      });
      // a round trunk and a crown of two octagonal frustums
      const tree = (
        y: number,
        length: number,
        r0: number,
        r1: number,
        role: 'frame' | 'plant',
        tag: string,
      ) => ctx.cylinder({ role, tag, axis: 'y', x, y, z, length, r0, r1, sides: 8, detail: 1 });
      tree(0.6, 2, 0.16, 0.12, 'frame', 'tree-trunk');
      tree(2.2, s * 0.9, s * 0.55, s, 'plant', 'tree-crown');
      tree(2.2 + s * 0.9, s * 1.3, s, s * 0.25, 'plant', 'tree-crown');
    }
  }

  if (overrides.denseBlock) {
    const edge = width / 2 - 3,
      front = depth / 2 - 4;
    // Keep an approach through the street frontage to the tower's doors.
    const door = base.x0 + plan.entrance.u;
    const split = base.z1 + 13;
    for (const side of [0, 1]) {
      const x0 = side ? base.x1 + 5 : -edge,
        x1 = side ? edge : base.x0 - 5;
      if (x1 - x0 >= 10) {
        const cut = base.z0 + (split - base.z0 - 5) * (0.4 + 0.2 * h('annex-cut', side));
        wing(ctx, { x0, x1, z0: -depth / 2 + 4, z1: cut - 3 }, 0, 4 + Math.floor(h('rear-height', side) * 6));
        wing(ctx, { x0, x1, z0: cut + 3, z1: split - 5 }, 0, 3 + Math.floor(h('side-height', side) * 5));
      }
      if (front - split >= 10)
        wing(
          ctx,
          { x0: side ? door + 8 : -edge, x1: side ? edge : door - 8, z0: split, z1: front },
          0,
          3 + Math.floor(h('front-height', side) * 4),
        );
    }
  }
  /*----- roof -----*/

  const roof = plan.tiers.filter((t) => t.y1 === levelY(levels));
  const roofY = levelY(levels);
  for (const t of roof) {
    plan.decks.push({ tier: t.id, rect: t.rect, y: roofY });
    parapet(
      t.rect,
      roofY,
      1.2,
      FACES.map((f) => t.faces.includes(f)),
      'parapet',
      'metal',
    );
  }
  const top = roof[0].rect;
  const keepOut: Rect[] = [];
  // access room and one or two masts
  {
    const aw = 4.4;
    const ad = 3.6;
    const ax = top.x0 + 3 + aw / 2 + (top.x1 - top.x0 - 6 - aw) * h('access-x');
    const access: Rect = { x0: ax - aw / 2, x1: ax + aw / 2, z0: top.z0 + 2.4, z1: top.z0 + 2.4 + ad };
    solid({ role: 'concrete', tag: 'plant-access', ...access, y0: roofY, y1: roofY + 3.2, top: 'roof' });
    keepOut.push(access);
  }
  const masts = h('masts') < 0.5 ? 1 : 2;
  for (let k = 0; k < masts; k++) {
    const mx = top.x0 + (top.x1 - top.x0) * (masts === 1 ? 0.5 : 0.3 + 0.4 * k);
    const mz = (top.z0 + top.z1) / 2 + 2;
    const mh = 9 + 14 * h('mast-h', k);
    solid({
      role: 'metal',
      tag: 'mast-plinth',
      x0: mx - 1,
      x1: mx + 1,
      y0: roofY,
      y1: roofY + 2,
      z0: mz - 1,
      z1: mz + 1,
    });
    solid({
      role: 'frame',
      tag: 'mast',
      x0: mx - 0.22,
      x1: mx + 0.22,
      y0: roofY + 2,
      y1: roofY + 2 + mh,
      z0: mz - 0.22,
      z1: mz + 0.22,
    });
    plan.beacons.push({ x: mx, y: roofY + 2.4 + mh, z: mz, phase: h('beacon', k) });
    keepOut.push({ x0: mx - 2, x1: mx + 2, z0: mz - 2, z1: mz + 2 });
  }
  for (const [i, [bx, bz]] of [
    [top.x0 + 0.6, top.z1 - 0.6],
    [top.x1 - 0.6, top.z1 - 0.6],
  ].entries())
    plan.beacons.push({ x: bx, y: roofY + 1.6, z: bz, phase: h('beacon', 4 + i) });
  placePlant(inset(top, 2.4), roofY, 12, 0, keepOut);

  finishBounds(plan);
  return plan;
}
