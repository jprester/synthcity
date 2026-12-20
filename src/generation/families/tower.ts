// The skyline towers of the tall city (hybridCity.ts): slim spires that stand
// in groups and colossi that have a block to themselves. They rise out of a
// low planned building, so they have a plain lobby and no street front; their
// footprint stays within TOWER_REACH of the origin, not the whole lot.
//
// A shape is a list of shafts sharing one set of floors: stepped, slab and
// core, twins round a glowing slot, cruciform, shifted boxes, pods on a core,
// a cascade of slabs, or a bundle of tubes. The same code then gives every
// shaft its belts, windows, ribs, terraces and crown.

import { lerpRange, weighted, type FamilyName, type SurfaceRole } from '../buildingFamilies.ts';
import {
  FACES,
  finishBounds,
  inset,
  type BuildingPlan,
  type Face,
  type PlanContext,
  type PlantUnit,
  type Rect,
  type Tier,
} from '../planContext.ts';
import { faceSpan, mast, onFace } from './plating.ts';

export const TOWER_REACH: Partial<Record<FamilyName, number>> = { spire: 20, colossus: 44 };
const PROUD = 1.5; // the most that ribs, bands and piers stand out

interface Part {
  rect: Rect;
  from: number; // floors; 0 is the lobby
  to: number;
}
interface Shaft {
  parts: Part[]; // on top of each other
  role?: SurfaceRole; // an opaque shaft (a lift core, a glowing slot)
  radius?: number; // rounded corners; only for a shape of one shaft
  pod?: boolean;
}
type Hash = (purpose: string, ...ids: number[]) => number;

const rect = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0, x1, z0, z1 });

/*----- shapes: u is half the footprint, n the number of floors -----*/

type Shape = (h: Hash, u: number, n: number) => Shaft[];
const at = (n: number, t: number) => Math.max(3, Math.min(n, Math.round(n * t)));

// one shaft, stepping in as it rises, now and then on one side only
const stepped: Shape = (h, u, n) => {
  let r = rect(-u, u, -u * (0.72 + 0.28 * h('d')), u * (0.72 + 0.28 * h('d')));
  const steps = 2 + Math.floor(h('steps') * 3);
  const parts: Part[] = [];
  let from = 0;
  for (let i = 0; i < steps; i++) {
    const to = i === steps - 1 ? n : at(n, 0.28 + (0.64 * (i + 0.6 * h('step-at', i))) / (steps - 1));
    if (to - from < 4) continue;
    parts.push({ rect: r, from, to });
    from = to;
    const s = (side: number) => (h('step-side', i, side) < 0.7 ? u * (0.07 + 0.1 * h('step', i, side)) : 0);
    r = rect(r.x0 + s(0), r.x1 - s(1), r.z0 + s(2), r.z1 - s(3));
  }
  parts[parts.length - 1].to = n;
  return [{ parts }];
};

// the same on every side, with a tall thin top: the old skyscrapers
const deco: Shape = (h, u, n) => {
  const parts: Part[] = [];
  let from = 0;
  let k = 1;
  const steps = 4 + Math.floor(h('steps') * 3);
  for (let i = 0; i < steps; i++) {
    const to = i === steps - 1 ? n : at(n, 0.25 + 0.72 * ((i + 0.5 * h('step-at', i)) / (steps - 1)) ** 0.8);
    if (to - from < 3) continue;
    const w = u * k;
    const d = w * (0.82 + 0.18 * (i / steps));
    parts.push({ rect: rect(-w, w, -d, d), from, to });
    from = to;
    k *= 0.8 + 0.1 * h('step', i);
  }
  parts[parts.length - 1].to = n;
  return [{ parts }];
};

const round: Shape = (h, u, n) => {
  const [shaft] = stepped(h, u, n);
  const full = h('round') < 0.4;
  if (full) {
    let r = u;
    shaft.parts.forEach((p, i) => {
      p.rect = rect(-r, r, -r, r);
      r -= u * (0.06 + 0.08 * h('step', i));
    });
  }
  const last = shaft.parts[shaft.parts.length - 1].rect;
  const least = Math.min(last.x1 - last.x0, last.z1 - last.z0) / 2;
  return [{ ...shaft, radius: full ? least : Math.min(least * 0.8, u * (0.25 + 0.3 * h('radius'))) }];
};

const CORES: readonly SurfaceRole[] = ['concrete', 'metal', 'plate', 'tile'];
const coreRole = (h: Hash) => CORES[Math.floor(h('core-role') * CORES.length)];

// a thin slab against a blind lift core that rises past it and carries signs
const slab: Shape = (h, u, n) => {
  const w = u * (0.5 + 0.16 * h('core-w'));
  const d = u * (0.5 + 0.2 * h('d'));
  const top = at(n, 0.82 + 0.1 * h('slab-top'));
  const core: Shaft = {
    role: coreRole(h),
    parts: [{ rect: rect(u - w, u, -d - 1.2, d + 1.2), from: 0, to: n }],
  };
  const glass: Shaft = { parts: [{ rect: rect(-u, u - w, -d, d), from: 0, to: top }] };
  if (h('slab-step') < 0.6) {
    const cut = at(n, 0.45 + 0.25 * h('slab-cut'));
    glass.parts = [
      { ...glass.parts[0], to: cut },
      { rect: rect(-u * (0.55 + 0.25 * h('slab-in')), u - w, -d, d), from: cut, to: top },
    ];
  }
  // a low wing at the front
  if (h('wing') < 0.6 && d + 4 < u)
    return [
      core,
      glass,
      {
        parts: [
          { rect: rect(-u * 0.8, u * 0.3 - w * 0.5, d, u), from: 0, to: at(n, 0.35 + 0.3 * h('wing-top')) },
        ],
      },
    ];
  return [core, glass];
};

// two shafts of different heights, a deep slot between them
const twins: Shape = (h, u, n) => {
  const g = u * (0.07 + 0.08 * h('slot-w'));
  const off = u * 0.4 * (h('slot-x') - 0.5);
  const dA = u * (0.7 + 0.3 * h('d-a'));
  const dB = u * (0.6 + 0.3 * h('d-b'));
  const low = at(n, 0.68 + 0.22 * h('low'));
  const glow = h('slot-role');
  return [
    { parts: [{ rect: rect(-u, off - g, -dA, dA), from: 0, to: n }] },
    { parts: [{ rect: rect(off + g, u, -dB, dB), from: 0, to: low }] },
    {
      role: glow < 0.35 ? 'furnace' : glow < 0.55 ? 'channel' : 'louver',
      parts: [{ rect: rect(off - g, off + g, -dB * 0.72, dB * 0.72), from: 0, to: low - 1 }],
    },
  ];
};

// a tall centre with a wing on each side, all ending at their own height
const cross: Shape = (h, u, n) => {
  const a = u * (0.5 + 0.14 * h('centre'));
  const wing = (i: number, along: number): Shaft => {
    const w = a * (0.62 + 0.28 * h('wing-w', i));
    const top = at(n, 0.4 + 0.5 * h('wing-top', i));
    const place = (o: number) =>
      [rect(-w, w, a, o), rect(a, o, -w, w), rect(-w, w, -o, -a), rect(-o, -a, -w, w)][i];
    if (h('wing-step', i) < 0.5) return { parts: [{ rect: place(along), from: 0, to: top }] };
    const cut = at(n, 0.2 + 0.15 * h('wing-cut', i));
    return {
      parts: [
        { rect: place(along), from: 0, to: cut },
        { rect: place(a + (along - a) * 0.6), from: cut, to: top },
      ],
    };
  };
  return [
    { parts: [{ rect: rect(-a, a, -a, a), from: 0, to: n }] },
    ...[0, 1, 2, 3].map((i) => wing(i, u * (0.86 + 0.14 * h('wing-l', i)))),
  ];
};

// boxes stacked out of line with each other
const shifted: Shape = (h, u, n) => {
  const count = 3 + Math.floor(h('boxes') * 3);
  const play = u * 0.16;
  const a = u - play;
  const b = a * (0.75 + 0.25 * h('d'));
  const parts: Part[] = [];
  let from = 0;
  for (let i = 0; i < count; i++) {
    const to = i === count - 1 ? n : at(n, (i + 0.75 + 0.5 * h('box', i)) / count);
    if (to - from < 4) continue;
    const dx = play * (i % 2 ? 1 : -1) * (0.4 + 0.6 * h('dx', i));
    const dz = play * (h('dz', i) * 2 - 1);
    const k = i === count - 1 ? 0.82 : 1;
    parts.push({ rect: rect(dx - a * k, dx + a * k, dz - b * k, dz + b * k), from, to });
    from = to;
  }
  parts[parts.length - 1].to = n;
  return [{ parts }];
};

// capsule blocks hung round a lift core, with gaps that show it
const pods: Shape = (h, u, n) => {
  const c = u * (0.27 + 0.06 * h('core-w'));
  const out: Shaft[] = [{ role: coreRole(h), parts: [{ rect: rect(-c, c, -c, c), from: 0, to: n }] }];
  for (const side of FACES) {
    let from = side < 2 ? 0 : 1 + Math.floor(h('pod-first', side) * 3);
    for (let i = 0; from < n - 4; i++) {
      const to = Math.min(n - 2, from + 4 + Math.floor(h('pod', side, i) * 7));
      if (to - from < 3) break;
      const o = c + (u - c) * (0.6 + 0.4 * h('pod-out', side, i));
      const wide = side % 2 === 0;
      const l = wide ? u * (0.55 + 0.45 * h('pod-l', side, i)) : c;
      const r = wide ? u * (0.55 + 0.45 * h('pod-r', side, i)) : c;
      const place = [rect(-l, r, c, o), rect(c, o, -l, r), rect(-l, r, -o, -c), rect(-o, -c, -l, r)][side];
      out.push({ pod: true, parts: [{ rect: place, from, to }] });
      from = to + 1 + Math.floor(h('pod-gap', side, i) * 2);
    }
  }
  return out;
};

// slabs side by side, each lower than the last
const cascade: Shape = (h, u, n) => {
  const count = u > 30 ? 4 + Math.floor(h('slabs') * 2) : 3;
  const flip = h('flip') < 0.5 ? -1 : 1;
  const w = (2 * u) / count;
  return Array.from({ length: count }, (_, i) => {
    const d = u * (0.95 - 0.1 * i) * (0.88 + 0.12 * h('slab-d', i));
    const x = -u + i * w;
    const [x0, x1] = flip > 0 ? [x, x + w] : [-x - w, -x];
    const top = i === 0 ? n : at(n, 1 - (i * (0.62 + 0.2 * h('fall'))) / count - 0.06 * h('slab-t', i));
    return { parts: [{ rect: rect(x0, x1, -d, d), from: 0, to: top }] };
  });
};

// nine tubes tied together, dropping out one after another
const bundle: Shape = (h, u, n) => {
  const t = u * (0.3 + 0.07 * h('tube'));
  const tops = [0.9, 0.75, 0.6, 0.5, 0.42, 0.82, 0.66, 0.36];
  const turn = Math.floor(h('turn') * 8);
  const out: Shaft[] = [{ parts: [{ rect: rect(-t, t, -t, t), from: 0, to: n }] }];
  const cells = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]; // prettier-ignore
  cells.forEach(([i, j], k) => {
    const o = u - (i && j ? u * (0.03 + 0.05 * h('tube-in', k)) : 0);
    const span = (c: number): [number, number] => (c < 0 ? [-o, -t] : c > 0 ? [t, o] : [-t, t]);
    const to = at(n, tops[(k + turn) % 8] - 0.06 * h('tube-top', k));
    out.push({ parts: [{ rect: rect(...span(i), ...span(j)), from: 0, to }] });
  });
  return out;
};

const SHAPES: Partial<Record<FamilyName, readonly (readonly [Shape, number])[]>> = {
  spire: [[stepped, 2], [round, 1.4], [slab, 2.4], [twins, 1.6], [cross, 1.4], [shifted, 1.4], [pods, 1.6], [cascade, 1.2]], // prettier-ignore
  colossus: [[stepped, 1], [deco, 2], [round, 0.8], [slab, 1], [twins, 1.8], [cross, 1.6], [shifted, 1.2], [cascade, 1.5], [bundle, 2]], // prettier-ignore
};

/*----- the building -----*/

// what still fits beside a crown
const SMALL_PLANT: readonly PlantUnit[] = [['vent', 1.2, 1.2, 1.5]];

type Style = 'ribs' | 'fins' | 'bands' | 'grid' | 'plain';
const STYLES: readonly (readonly [number, number])[] = [[0, 2], [1, 2], [2, 1.6], [3, 1.6], [4, 1]]; // prettier-ignore
const STYLE_NAMES: readonly Style[] = ['ribs', 'fins', 'bands', 'grid', 'plain'];

export function planTower(ctx: PlanContext): BuildingPlan {
  const { plan, spec, fh, pitch, pier, pierProud, sill, head, structural, overrides } = ctx;
  const { solid, level, levelY, addTier, addRun, addWall, zoneFor, parapet, band } = ctx;
  const h: Hash = (purpose, ...ids) => ctx.h('tower-' + purpose, ...ids);

  const great = plan.family === 'colossus';
  const shapes = SHAPES[plan.family]!;
  // each variant its own shape, so a small catalogue shows them all
  const shape =
    shapes[
      weighted(
        shapes.map(([, w], i) => [i, w] as const),
        h('shape'),
      )
    ][0];
  const homes = shape === pods || h('use') < (great ? 0.15 : 0.35);
  const kind = homes ? 'apartment' : 'office';
  const style: Style =
    shape === deco ? 'ribs' : shape === pods ? 'plain' : STYLE_NAMES[weighted(STYLES, h('style'))];
  const F = Math.max(16, Math.round(overrides.floors ?? lerpRange(spec.floors, h('floors'))));
  const n = F + 1;
  const reach = (TOWER_REACH[plan.family]! - PROUD) * (great ? 0.78 + 0.22 * h('size') : 1);
  const shafts = shape(h, reach, n);

  /*----- floors: a lobby, then all alike; plant belts every thirty or so -----*/

  level(lerpRange(spec.lobbyHeight, h('lobby-h')), 'lobby');
  const ends = [...new Set(shafts.flatMap((s) => s.parts.flatMap((p) => [p.from, p.to])))];
  const belts: [number, number][] = [];
  if (shape !== pods)
    for (let f = 14 + Math.floor(h('belt-first') * 12), i = 0; f < n - 8; i++) {
      const e = f + 1 + Math.floor(h('belt-floors', i) * 2);
      if (!ends.some((x) => x > f - 3 && x < e + 3)) belts.push([f, e]);
      f = e + 22 + Math.floor(h('belt-gap', i) * 18);
    }
  const beltAt = (f: number) => belts.some(([a, b]) => f >= a && f < b);
  const lantern = h('crown') < 0.45 ? 2 + Math.floor(h('crown-floors') * 3) : 0;
  for (let f = 1; f < n; f++) level(fh, beltAt(f) ? 'mechanical' : f >= n - lantern ? 'executive' : kind);
  zoneFor(0, 1, 'lobby', 1, 0.6);
  for (let f = 1; f < n;) {
    const use = plan.floors[f].use;
    let end = f;
    while (end < n && plan.floors[end].use === use) end++;
    if (use === 'mechanical') zoneFor(f, end - f, use, 0, 0);
    else if (use === 'executive') zoneFor(f, end - f, use, 0.95, 0.3 + 0.6 * h('crown-warmth'));
    else {
      const { groupFloors, busy, warmth } = spec.occupancy;
      end = Math.min(end, f + Math.round(lerpRange(groupFloors, h('group', f))));
      zoneFor(f, end - f, use, weighted(busy, h('busy', f)), lerpRange(warmth, h('warmth', f)));
    }
    f = end;
  }

  /*----- tiers -----*/

  const touch = (a: Rect, b: Rect) =>
    a.x0 <= b.x1 + 0.01 && b.x0 <= a.x1 + 0.01 && a.z0 <= b.z1 + 0.01 && b.z0 <= a.z1 + 0.01;
  interface Planned {
    shaft: number;
    part: Part;
    from: number;
    to: number;
    belt: boolean;
  }
  const pieces: Planned[] = [];
  shafts.forEach((s, k) => {
    for (const part of s.parts) {
      // cut at the belts and where a neighbour ends, so faces are whole
      const cuts = new Set([part.from, part.to]);
      if (part.from === 0) cuts.add(1);
      if (!s.role) {
        for (const [a, b] of belts) if (a > part.from && b < part.to) cuts.add(a).add(b);
        shafts.forEach((o, j) => {
          const top = o.parts[o.parts.length - 1];
          if (j !== k && !o.pod && !s.pod && top.to > part.from + 2 && top.to < part.to - 2)
            if (touch(top.rect, part.rect) && !beltAt(top.to) && !beltAt(top.to - 1)) cuts.add(top.to);
        });
      }
      const list = [...cuts].sort((a, b) => a - b);
      for (let i = 1; i < list.length; i++)
        pieces.push({ shaft: k, part, from: list[i - 1], to: list[i], belt: !s.role && beltAt(list[i - 1]) });
    }
  });
  // a face wholly against a neighbour is not drawn
  const covers = (o: Rect, r: Rect, face: Face) => {
    const e = 0.01;
    const [s0, s1] = faceSpan(r, face);
    const [o0, o1] = faceSpan(o, face);
    if (o0 > s0 + e || o1 < s1 - e) return false;
    if (face === 0) return o.z0 <= r.z1 + e && o.z1 > r.z1 + e;
    if (face === 1) return o.x0 <= r.x1 + e && o.x1 > r.x1 + e;
    if (face === 2) return o.z1 >= r.z0 - e && o.z0 < r.z0 - e;
    return o.x1 >= r.x0 - e && o.x0 < r.x0 - e;
  };
  const sections: { tier: Tier; pod: boolean }[] = [];
  for (const p of pieces) {
    const s = shafts[p.shaft];
    const r = p.belt ? inset(p.part.rect, s.radius ? -0.35 : 0.6) : p.part.rect;
    const faces = FACES.filter(
      (face) =>
        !!s.radius ||
        !pieces.some(
          (o) =>
            o.shaft !== p.shaft &&
            !o.belt &&
            o.from <= p.from &&
            o.to >= p.to &&
            covers(o.part.rect, p.part.rect, face),
        ),
    );
    const lobby = p.from === 0 && p.to === 1;
    const tierKind = lobby ? 'lobby' : s.role ? 'core' : p.belt ? 'mechanical' : 'section';
    const tier = addTier(tierKind, r, p.from, p.to, p.shaft + 1, faces, p.from > 1);
    if (s.radius) tier.radius = s.radius + (p.belt ? 0.35 : 0);
    for (const face of faces) {
      if (s.role) addWall(tier, face, s.role);
      else if (lobby) addWall(tier, face, 'concrete');
      else if (p.belt) addWall(tier, face, 'louver');
      else {
        const crown = plan.floors[p.from].use === 'executive';
        const edge = s.radius ? 0.2 : Math.min(pier, 1.2);
        const [lo, hi] = homes ? [sill + 0.5, head] : [sill, head];
        if (!addRun(tier, face, kind, pitch, crown ? 0.2 : lo, crown ? 0.4 : hi, edge))
          addWall(tier, face, 'metal');
      }
    }
    if (!lobby && !p.belt && !s.role) sections.push({ tier, pod: !!s.pod });
  }

  /*----- structure on the glass -----*/

  for (const { tier } of sections) {
    if (tier.radius) {
      continue;
    }
    const r = tier.rect;
    const e = Math.min(pier, 1.2);
    for (const [x0, x1, z0, z1] of [
      [r.x0 - pierProud, r.x0 + e, r.z0 - pierProud, r.z0 + e],
      [r.x1 - e, r.x1 + pierProud, r.z0 - pierProud, r.z0 + e],
      [r.x0 - pierProud, r.x0 + e, r.z1 - e, r.z1 + pierProud],
      [r.x1 - e, r.x1 + pierProud, r.z1 - e, r.z1 + pierProud],
    ])
      solid({ role: 'metal', tag: 'pier', x0, x1, z0, z1, y0: tier.y0, y1: tier.y1 + 0.03, bottom: true });
  }
  const every = great ? 6 + Math.floor(h('band-every') * 6) : 4 + Math.floor(h('band-every') * 5);
  for (const { tier, pod } of sections) {
    const open = FACES.map((f) => tier.faces.includes(f));
    const sides = [open[0], open[1], open[2], open[3]];
    if (tier.radius) continue;
    if (pod) {
      // each block of capsules in its own frame
      band(tier.rect, 0.35, tier.y0 - 0.25, tier.y0 + 0.3, 'pod-edge', 'metal', sides);
      band(tier.rect, 0.35, tier.y1 - 0.3, tier.y1 + 0.25, 'pod-edge', 'metal', sides);
      continue;
    }
    if (style === 'bands' || style === 'grid') {
      const out = style === 'grid' ? 0.85 : 0.6;
      for (let f = every; f < tier.floors - 1; f += every) {
        const y = tier.y0 + f * tier.floorHeight;
        band(tier.rect, out, y - 0.4, y + 0.45, 'band', 'metal', sides);
      }
    }
    if (style !== 'bands')
      for (let f = 1; f < tier.floors; f += style === 'plain' ? 1 : 2) {
        const y = tier.y0 + f * tier.floorHeight;
        solid({ role: 'frame', tag: 'slab-edge', ...inset(tier.rect, -0.12), y0: y - 0.03, y1: y + 0.14, bottom: true, detail: 1 }); // prettier-ignore
      }
  }
  const topOf = (t: Tier) => !plan.tiers.some((o) => o.stack === t.stack && o.y0 >= t.y1 - 0.01);
  const bay = great ? structural + 1 : structural;
  if (style === 'ribs' || style === 'fins' || style === 'grid')
    for (const run of plan.runs) {
      const tier = plan.tiers[run.tier];
      if (tier.kind !== 'section' || tier.radius) continue;
      const centre = Math.floor(run.bays / 2) % bay;
      for (let b = 0; b <= run.bays; b++) {
        const major = b % bay === centre;
        if (!major && (style !== 'fins' || great)) continue;
        const along = run.face === 0 || run.face === 3 ? 1 : -1;
        const [s0, s1] = faceSpan(tier.rect, run.face);
        const t = (along > 0 ? s0 : s1) + along * (run.margin + b * run.pitch);
        if (t < s0 + 0.8 || t > s1 - 0.8) continue;
        const half = !major ? 0.07 : style === 'ribs' ? 0.5 : style === 'grid' ? 0.4 : 0.2;
        const out = !major ? 0.4 : style === 'ribs' ? 1.1 : 0.95;
        // ribs end in a row of teeth over the roof
        const past = style === 'ribs' && topOf(tier) ? 2.2 : 0.03;
        solid({
          role: major && style !== 'fins' ? 'metal' : 'frame',
          tag: 'rib',
          ...onFace(tier.rect, run.face, t - half, t + half, -0.1, out),
          y0: tier.y0,
          y1: tier.y1 + past,
          bottom: true,
          detail: major ? 0 : 1,
        });
      }
    }

  // a line of light up a blind core
  shafts.forEach((s, k) => {
    if (!s.role || s.role === 'furnace' || s.role === 'channel' || s.role === 'louver' || s.parts[0].from)
      return;
    if (shape === pods || h('core-light') > 0.6) return;
    const core = plan.tiers.find((t) => t.stack === k + 1 && t.kind === 'core')!;
    const face = core.faces.find((f) => f === 0) ?? core.faces[0];
    const [s0] = faceSpan(core.rect, face);
    solid({
      role: 'channel',
      tag: 'light-channel',
      ...onFace(core.rect, face, s0 + 1, s0 + 2.1, 0, 0.35),
      y0: levelY(Math.round(n * 0.25)),
      y1: core.y1 - 4,
      bottom: true,
    });
  });

  /*----- terraces and roofs -----*/

  const summit = Math.max(...plan.tiers.map((t) => t.y1));
  const crown = h('crown-kind');
  for (const tier of plan.tiers) {
    const above = plan.tiers.filter(
      (o) => o !== tier && Math.abs(o.y0 - tier.y1) < 0.01 && o.stack === tier.stack,
    );
    const pod = shafts[tier.stack - 1].pod;
    if (tier.kind === 'lobby' || tier.kind === 'mechanical' || pod) continue;
    const r = tier.rect;
    const over = above[0]?.rect;
    // the next tier covers it, but for a belt's shallow ledge
    if (over && over.x0 - r.x0 < 1 && r.x1 - over.x1 < 1 && over.z0 - r.z0 < 1 && r.z1 - over.z1 < 1)
      continue;
    const deck = tier.radius ? inset(r, tier.radius * 0.3) : r;
    const keepOut: Rect[] = over ? [inset(over, -1)] : [];
    plan.decks.push({ tier: tier.id, rect: deck, y: tier.y1 });
    const isTop = !over && tier.y1 > summit - 0.01;
    const w = deck.x1 - deck.x0;
    const d = deck.z1 - deck.z0;
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    if (isTop) {
      const size = great ? 1 : 0.6;
      const least = Math.min(w, d);
      if (crown < 0.3 && !tier.radius) {
        // a tall screen round the plant, lit along its foot
        const height = (9 + 9 * h('screen')) * size;
        parapet(r, tier.y1, height, [true, true, true, true], 'screen', 'louver');
        band(r, 0.25, tier.y1 + 0.5, tier.y1 + 0.75, 'crown-light', 'lamp');
        band(r, 0.3, tier.y1 + height - 0.8, tier.y1 + height, 'crown-rail');
      } else if (crown < 0.55 && !tier.radius) {
        // half the roof under a slope
        const high: Face = h('slope') < 0.5 ? 1 : 3;
        const half = high === 1 ? { ...r, x0: x } : { ...r, x1: x };
        const rise = least * (0.5 + 0.6 * h('slope-h'));
        plan.wedges.push({ role: 'metal', rect: half, y0: tier.y1, yLow: tier.y1 + 1, yHigh: tier.y1 + rise, high }); // prettier-ignore
        keepOut.push(half);
        plan.beacons.push({ x: high === 1 ? r.x1 - 0.5 : r.x0 + 0.5, y: tier.y1 + rise + 0.4, z, phase: h('blink', 1) }); // prettier-ignore
      } else if (least > 12) {
        // stepped boxes, the last one lit
        let y = tier.y1;
        for (let i = 0; i < 3; i++) {
          const s = 0.3 - 0.08 * i;
          const box = rect(x - w * s, x + w * s, z - d * s, z + d * s);
          const height = (4 + 3 * h('cap', i)) * size;
          solid({
            role: i === 1 ? 'louver' : 'metal',
            tag: 'cap',
            ...box,
            y0: y,
            y1: y + height,
            top: 'roof',
          });
          // one slim line: a lamp is as bright as a thin strip needs to be,
          // and a thick or repeated one burns out up close
          if (i === 2) band(box, 0.12, y + height * 0.5, y + height * 0.5 + 0.16, 'crown-light', 'lamp');
          if (i === 0) keepOut.push(box);
          y += height;
        }
        if (h('mast') < 0.75) mast(ctx, x, z, y, (great ? 32 : 18) * (0.7 + 0.8 * h('mast-h')), h('blink'));
      }
      if (!(crown < 0.3 && !tier.radius)) parapet(deck, tier.y1, 1.3, [true, true, true, true]);
      // corner lights on the highest roof
      for (const [i, [cx, cz]] of [
        [deck.x0 + 0.5, deck.z0 + 0.5],
        [deck.x1 - 0.5, deck.z1 - 0.5],
      ].entries())
        if (!keepOut.some((k) => cx > k.x0 && cx < k.x1 && cz > k.z0 && cz < k.z1 && crown < 0.55)) {
          plan.beacons.push({ x: cx, z: cz, y: tier.y1 + (crown < 0.3 ? 18 : 2), phase: h('blink', 5 + i) });
          keepOut.push(rect(cx, cx, cz, cz));
        }
    } else {
      parapet(deck, tier.y1, 1.2, [true, true, true, true]);
      if (!over && Math.min(w, d) > 9 && h('low-mast', tier.id) < 0.35) {
        mast(ctx, x, z, tier.y1, 9 + 8 * h('low-mast-h', tier.id), h('blink', tier.id));
        keepOut.push(rect(x - 1, x + 1, z - 1, z + 1));
      }
    }
    // neighbours that rise past this roof
    for (const o of plan.tiers) if (o.y0 < tier.y1 + 4 && o.y1 > tier.y1 + 1) keepOut.push(o.rect);
    const area = inset(deck, Math.max(1.1, Math.min(2.2, Math.min(w, d) * 0.2)));
    ctx.placePlant(area, tier.y1, great ? 24 : 12, 100 + tier.id, keepOut);
    if (isTop) ctx.placePlant(inset(deck, 1.1), tier.y1, 12, 1000, keepOut, SMALL_PLANT);
  }

  plan.entrance = { face: 0, u: 0, width: 4, height: 4 };
  finishBounds(plan);
  return plan;
}
