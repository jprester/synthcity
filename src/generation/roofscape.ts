// Rooftop life for every planned building: lit access huts, lattice masts,
// water tanks, fan units, dishes, pipe runs, stacks and helipads, set on the
// free space of the decks a family module left behind. Runs after the family
// module, so it works for all of them and keeps clear of what they placed.
//
// Lamps also add plan lights: the warm pools they throw on the roof
// (signLight.ts), which make a dark deck readable from the air.

import type { FamilyName, SurfaceRole } from './buildingFamilies.ts';
import {
  inset,
  overlaps,
  type BuildingPlan,
  type Face,
  type PlanContext,
  type Rect,
  type Solid,
} from './planContext.ts';

type Item = 'mast' | 'tank' | 'tower' | 'fans' | 'dish' | 'pipes' | 'vents' | 'stacks' | 'genset';

const HOMES: readonly Item[] = ['tank', 'vents', 'mast', 'tank', 'dish', 'fans', 'pipes', 'vents'];
const OFFICES: readonly Item[] = ['fans', 'tower', 'dish', 'mast', 'pipes', 'genset', 'tower', 'vents'];
const WORKS: readonly Item[] = ['stacks', 'tower', 'pipes', 'tank', 'genset', 'mast', 'pipes', 'fans'];
const ITEMS: Partial<Record<FamilyName, readonly Item[]>> = {
  residential: HOMES,
  walkup: HOMES,
  cluster: HOMES,
  anchored: HOMES,
  midrise: HOMES,
  industrial: WORKS,
  machine: WORKS,
};

const WARM: [number, number, number] = [1, 0.5, 0.17];
const WHITE: [number, number, number] = [0.75, 0.88, 1];
const LIT = 0.6; // share of roof doors with a burning lamp: some roofs stay dark
const HELIPAD_HEIGHT = 110; // roofs above this may carry one

interface Obstacle extends Rect {
  y0: number;
  y1: number;
}

export function furnishRoofs(ctx: PlanContext): void {
  const { plan } = ctx;
  const items = ITEMS[plan.family] ?? OFFICES;

  // what stands on or over the roofs already
  const blocked: Obstacle[] = [];
  const block = (r: Rect, y0: number, y1: number, margin: number) =>
    blocked.push({ ...inset(r, -margin), y0, y1 });
  // signs and fins need air in front of the walls that rise past a deck
  for (const t of plan.tiers) block(t.rect, t.y0, t.y1, 2.6);
  if (plan.core) block(plan.core, 0, Infinity, 1);
  for (const w of plan.wedges) block(w.rect, w.y0, w.yHigh, 1);
  for (const s of plan.solids) block(s, s.y0, s.y1, 0.7);
  for (const c of plan.cylinders) {
    const r = Math.max(c.r0, c.r1);
    const [lx, ly, lz] = (['x', 'y', 'z'] as const).map((a) => (a === c.axis ? c.length : 0));
    block(
      {
        x0: c.x - (lx ? 0 : r),
        x1: c.x + (lx || r),
        z0: c.z - (lz ? 0 : r),
        z1: c.z + (lz || r),
      },
      c.y - (ly ? 0 : r),
      c.y + (ly || r),
      0.7,
    );
  }
  for (const p of plan.prisms) {
    const u = p.profile.map((q) => q[0]);
    const y = p.profile.map((q) => q[1]);
    const [u0, u1] = [Math.min(...u), Math.max(...u)];
    const r =
      p.axis === 'z' ? { x0: u0, x1: u1, z0: p.a0, z1: p.a1 } : { x0: p.a0, x1: p.a1, z0: u0, z1: u1 };
    block(r, Math.min(...y), Math.max(...y), 0.7);
  }
  for (const b of plan.beacons) block({ x0: b.x, x1: b.x, z0: b.z, z1: b.z }, b.y - 1, b.y + 1, 1.6);

  const given = plan.solids.slice();
  fanGrilles(ctx, given);

  let beacons = 0;
  openDecks(plan).forEach((deck, k) => {
    const area = inset(deck.rect, 2.6);
    const aw = area.x1 - area.x0;
    const ad = area.z1 - area.z0;
    if (aw < 3 || ad < 3) return;
    const y = deck.y;
    const h = (purpose: string, ...ids: number[]) => ctx.h('roof-' + purpose, k, ...ids);
    const put = new Roof(ctx, deck.rect, y, h);
    // only what reaches this deck and the space over it matters here
    const near = blocked.filter((o) => o.y1 > y + 0.1 && o.y0 < y + 24 && overlaps(o, deck.rect));

    const free = (r: Rect, height: number) => !near.some((o) => o.y0 < y + height && overlaps(o, r));
    // a free w by d spot (either way round), or null
    const spot: Spot = (w, d, height, key) => {
      for (let i = 0; i < 12; i++) {
        const turned = h('turn', key, i) < 0.5;
        const [sx, sz] = turned ? [d, w] : [w, d];
        if (sx > aw || sz > ad) continue;
        const x0 = area.x0 + (aw - sx) * h('x', key, i);
        const z0 = area.z0 + (ad - sz) * h('z', key, i);
        const r = { x0, x1: x0 + sx, z0, z1: z0 + sz };
        if (!free(r, height)) continue;
        near.push({ ...inset(r, -1), y0: y, y1: y + height });
        return { ...r, turned };
      }
      return null;
    };

    // a helipad claims its place first
    if (OFFICES === items && y > HELIPAD_HEIGHT && h('helipad') < 0.5) {
      const r = spot(17, 17, 6, 900);
      if (r) put.helipad(r);
    }

    // the way up: light the doors of the family's access rooms, or add a hut
    const rooms = given.filter((s) => s.tag === 'plant-access' && Math.abs(s.y0 - y) < 0.01);
    const onDeck = rooms.filter((s) => overlaps(s, deck.rect));
    onDeck.forEach((room, i) => {
      const lamp = hasLamp(given, room);
      put.door(room, freeSide(room, free), !lamp, lamp || h('lit', i) < LIT);
    });
    if (onDeck.length === 0) {
      const r = spot(5.4, 3.8, 3.4, 901);
      if (r) put.hut(r, freeSide(r, free, 1.1), h('lit') < LIT);
    }

    const size = aw * ad;
    const count = Math.max(1, Math.min(13, Math.round(size / 75)));
    const start = Math.floor(h('first') * items.length);
    let masts = 0;
    for (let i = 0; i < count; i++) {
      let item = items[(start + i) % items.length];
      if (item === 'mast' && masts++ >= 1) item = 'vents';
      // one red light per building: the skyline has plenty
      const beacon = item === 'mast' && beacons === 0 && h('beacon') < 0.6;
      if (put.item(item, i, spot, beacon) && beacon) beacons++;
    }
    // working lights on the big roofs
    const floods = Math.min(3, Math.floor(size / 420));
    for (let i = 0; i < floods; i++) {
      const r = spot(1, 1, 6, 950 + i);
      if (r) put.flood(r, i);
    }
  });
}

// The decks the family modules declared, and the tops of low podiums they left
// out (the round towers stand on one).
function openDecks(plan: BuildingPlan): { rect: Rect; y: number }[] {
  const decks: { rect: Rect; y: number }[] = [...plan.decks];
  for (const t of plan.tiers) {
    const listed = decks.some((d) => Math.abs(d.y - t.y1) < 1 && overlaps(d.rect, t.rect));
    if (!listed && !t.radius && (t.kind === 'lobby' || t.kind === 'podium'))
      decks.push({ rect: t.rect, y: t.y1 });
  }
  return decks;
}

const hasLamp = (solids: readonly Solid[], room: Rect) =>
  solids.some((s) => s.role === 'lamp' && overlaps(inset(s, -0.3), room));

// the side of a hut with room to step out of its door
function freeSide(r: Rect, free: (r: Rect, height: number) => boolean, margin = 0.8): Face {
  const w = 0.9;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const a = margin;
  const b = margin + 1.2;
  const steps: Rect[] = [
    { x0: cx - w, x1: cx + w, z0: r.z1 + a, z1: r.z1 + b },
    { x0: r.x1 + a, x1: r.x1 + b, z0: cz - w, z1: cz + w },
    { x0: cx - w, x1: cx + w, z0: r.z0 - b, z1: r.z0 - a },
    { x0: r.x0 - b, x1: r.x0 - a, z0: cz - w, z1: cz + w },
  ];
  return Math.max(
    0,
    steps.findIndex((s) => free(s, 2.2)),
  ) as Face;
}

// Round fan cowls on the plain plant boxes the family modules place.
function fanGrilles(ctx: PlanContext, solids: readonly Solid[]): void {
  const fans: Record<string, number> = {
    'plant-fan': 1,
    'plant-ac': 1,
    'plant-chiller': 2,
    'plant-cooler': 2,
  };
  for (const s of solids) {
    const n = fans[s.tag];
    if (!n) continue;
    const w = s.x1 - s.x0;
    const d = s.z1 - s.z0;
    const r = Math.min(Math.min(w, d) / 2, Math.max(w, d) / (2 * n)) * 0.8;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = w >= d ? s.x0 + w * t : (s.x0 + s.x1) / 2;
      const z = w >= d ? (s.z0 + s.z1) / 2 : s.z0 + d * t;
      ctx.cylinder({ ...cowl(x, s.y1, z, r, 0.3), detail: 1 });
    }
  }
}

const cowl = (x: number, y: number, z: number, r: number, length: number) => ({
  role: 'metal' as const,
  tag: 'roof-cowl',
  axis: 'y' as const,
  x,
  y,
  z,
  length,
  r0: r,
  r1: r,
  sides: 10,
  open: true,
});

type Turned = Rect & { turned: boolean };
type Spot = (w: number, d: number, height: number, key: number) => Turned | null;

// Builds the items of one deck at height y.
class Roof {
  constructor(
    readonly ctx: PlanContext,
    readonly deck: Rect,
    readonly y: number,
    readonly h: (purpose: string, ...ids: number[]) => number,
  ) {}

  // a box from its centre, base height over the deck and size
  box(
    role: SurfaceRole,
    tag: string,
    x: number,
    y: number,
    z: number,
    w: number,
    height: number,
    d: number,
    detail = 0,
    extra: Partial<Solid> = {},
  ): void {
    const y0 = this.y + y;
    this.ctx.solid({
      role,
      tag: 'roof-' + tag,
      x0: x - w / 2,
      x1: x + w / 2,
      y0,
      y1: y0 + height,
      z0: z - d / 2,
      z1: z + d / 2,
      detail,
      ...extra,
    });
  }

  post(
    role: SurfaceRole,
    tag: string,
    x: number,
    y: number,
    z: number,
    length: number,
    r: number,
    detail = 0,
  ) {
    const at = { x, y: this.y + y, z };
    this.ctx.cylinder({
      role,
      tag: 'roof-' + tag,
      axis: 'y',
      ...at,
      length,
      r0: r,
      r1: r,
      sides: 12,
      detail,
    });
  }

  light(x: number, y: number, z: number, radius: number, color: readonly number[], strength: number): void {
    const [r, g, b] = color;
    const at = { x, y: this.y + y, z };
    this.ctx.plan.lights.push({
      ...at,
      radius,
      color: [r * strength, g * strength, b * strength],
      deck: this.deck,
    });
  }

  // steam or smoke from some of the plant
  plume(x: number, y: number, z: number, strength: number, chance: number, id: number): void {
    if (this.h('plume', id) >= chance) return;
    const k = strength * (0.8 + 0.4 * this.h('plume-size', id));
    this.ctx.plan.plumes.push({ x, y: this.y + y, z, strength: Math.min(1, k) });
  }

  // a painted door in a hut's wall, its bulkhead lamp and the pool below it
  door(r: Rect, side: Face, build: boolean, lit: boolean): void {
    const nx = side === 1 ? 1 : side === 3 ? -1 : 0;
    const nz = side === 0 ? 1 : side === 2 ? -1 : 0;
    const x = nx ? (nx > 0 ? r.x1 : r.x0) : (r.x0 + r.x1) / 2;
    const z = nz ? (nz > 0 ? r.z1 : r.z0) : (r.z0 + r.z1) / 2;
    const size = (along: number, out: number): [number, number] => (nx ? [out, along] : [along, out]);
    if (build) {
      const [dw, dd] = size(1.15, 0.12);
      this.box('pipe', 'door', x, 0.05, z, dw, 2.05, dd, 1);
      const [lw, ld] = size(0.42, 0.26);
      this.box(lit ? 'lamp' : 'metal', 'door-lamp', x + nx * 0.12, 2.28, z + nz * 0.12, lw, 0.12, ld, 0, {
        bottom: true,
      });
    }
    if (lit) this.light(x + nx * 2, 1.2, z + nz * 2, 8.5, WARM, 0.8);
  }

  hut(r: Rect, side: Face, lit: boolean): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    this.box('concrete', 'hut', x, 0, z, w, 2.9, d, 0, { top: 'roof' });
    this.box('metal', 'hut-eave', x, 2.9, z, w + 0.5, 0.16, d + 0.5, 0, { bottom: true, top: 'roof' });
    this.post('metal', 'hut-vent', r.x0 + 0.9, 3.06, r.z0 + 0.9, 0.9, 0.28, 1);
    this.door(r, side, true, lit);
  }

  flood(r: Rect, i: number): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const cool = this.h('flood', i) < 0.35;
    this.box('frame', 'flood-post', x, 0, z, 0.14, 4.6, 0.14);
    this.box('lamp', 'flood', x, 4.5, z, 0.9, 0.16, 0.4, 0, { bottom: true });
    this.light(x, 1.5, z, 14, cool ? WHITE : WARM, 0.45);
  }

  helipad(r: Rect): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const R = 7.6;
    const at = { x, y: this.y, z };
    this.ctx.cylinder({
      role: 'concrete',
      tag: 'roof-helipad',
      axis: 'y',
      ...at,
      length: 0.9,
      r0: R,
      r1: R,
      sides: 20,
    });
    // the H, and a ring of edge lights
    for (const s of [-1, 1]) this.box('frame', 'helipad-mark', x + s * 1.6, 0.9, z, 0.6, 0.04, 5, 1);
    this.box('frame', 'helipad-mark', x, 0.9, z, 2.6, 0.04, 0.6, 1);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.box(
        'lamp',
        'helipad-lamp',
        x + Math.cos(a) * R * 0.94,
        0.9,
        z + Math.sin(a) * R * 0.94,
        0.3,
        0.16,
        0.3,
      );
    }
    this.light(x, 1, z, 12, WHITE, 0.4);
  }

  // returns false when the deck has no room left for it
  item(item: Item, i: number, spot: Spot, beacon: boolean): boolean {
    const v = this.h('size', i);
    const [w, d, height] = {
      mast: [2.2, 2.2, 22],
      tank: [5, 5, 9],
      tower: [5.2, 5.2, 6],
      fans: [v < 0.5 ? 6.6 : 9.6, 3.2, 4],
      dish: [4.8, 4.8, 6],
      pipes: [8 + 5 * v, 2, 2],
      vents: [4, 1.6, 2],
      stacks: [5.4, 2, 9],
      genset: [5.6, 2.6, 5],
    }[item];
    const r = spot(w, d, height, i);
    if (!r) return false;
    if (item === 'mast') this.mast(r, i, 9 + 10 * v, beacon);
    else if (item === 'tank') this.tank(r, 1.5 + 0.8 * v);
    else if (item === 'tower') this.tower(r, i);
    else if (item === 'fans') this.fans(r);
    else if (item === 'dish') this.dish(r, i, 1.3 + 0.9 * v);
    else if (item === 'pipes') this.pipes(r);
    else if (item === 'vents') this.vents(r, i);
    else if (item === 'stacks') this.stacks(r, i, 4.5 + 3 * v);
    else this.genset(r, i);
    return true;
  }

  // a lattice mast: four legs, rings and braces, panel antennas, red lights
  mast(r: Rect, i: number, height: number, beacon: boolean): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const s = 0.6;
    this.box('concrete', 'mast-base', x, 0, z, 2, 0.4, 2);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) this.box('frame', 'mast', x + sx * s, 0.4, z + sz * s, 0.13, height, 0.13);
    const bays = Math.round(height / 1.9);
    const step = height / bays;
    for (let b = 0; b < bays; b++) {
      const y0 = this.y + 0.4 + b * step;
      const y1 = y0 + step;
      const up = b % 2 === 0;
      for (const side of [-1, 1]) {
        const brace = (axis: 'x' | 'z', c: number, at: number) => {
          const [a, e] = up === side > 0 ? [c - s, c + s] : [c + s, c - s];
          this.ctx.prism({
            role: 'frame',
            tag: 'roof-mast-brace',
            axis,
            a0: at - 0.03,
            a1: at + 0.03,
            profile: [
              [a, y0],
              [a, y0 + 0.1],
              [e, y1],
              [e, y1 - 0.1],
            ],
            detail: 1,
          });
        };
        brace('z', x, z + side * s);
        brace('x', z, x + side * s);
      }
    }
    for (const t of [0.72, 0.9]) {
      const y = 0.4 + height * t;
      this.box('frame', 'mast-arm', x, y, z, 2.6, 0.09, 0.09, 1);
      this.box('frame', 'mast-arm', x, y, z, 0.09, 0.09, 2.6, 1);
      for (const a of [-1, 1]) {
        this.box('metal', 'antenna', x + a * 1.3, y - 0.8, z, 0.14, 1.7, 0.34, 1);
        this.box('metal', 'antenna', x, y - 0.8, z + a * 1.3, 0.34, 1.7, 0.14, 1);
      }
    }
    this.box('frame', 'mast-tip', x, 0.4 + height, z, 0.1, 2.4, 0.1);
    const phase = this.h('phase', i);
    if (beacon) this.ctx.plan.beacons.push({ x, y: this.y + height + 3, z, phase });
  }

  // a water tank on braced legs, hooped, under a conical lid
  tank(r: Rect, radius: number): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const leg = radius * 0.72;
    const up = 2.4;
    const length = radius * 1.7;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) this.box('frame', 'tank-leg', x + sx * leg, 0, z + sz * leg, 0.2, up, 0.2);
    for (const s of [-1, 1]) {
      this.box('frame', 'tank-brace', x, up * 0.5, z + s * leg, leg * 2, 0.12, 0.12, 1);
      this.box('frame', 'tank-brace', x + s * leg, up * 0.5, z, 0.12, 0.12, leg * 2, 1);
    }
    this.box('frame', 'tank-deck', x, up, z, radius * 2.1, 0.18, radius * 2.1, 0, { bottom: true });
    this.post('metal', 'tank', x, up + 0.18, z, length, radius);
    for (const t of [0.15, 0.5, 0.85])
      this.post('frame', 'tank-hoop', x, up + 0.18 + length * t, z, 0.1, radius + 0.05, 1);
    this.ctx.cylinder({
      role: 'metal',
      tag: 'roof-tank-lid',
      axis: 'y',
      x,
      y: this.y + up + 0.18 + length,
      z,
      length: radius * 0.5,
      r0: radius + 0.18,
      r1: 0.15,
      sides: 12,
    });
    this.post('pipe', 'tank-drain', x, 0, z, up, 0.14, 1);
  }

  // a cooling tower: louvred box, one big cowled fan
  tower(r: Rect, i: number): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    this.box('frame', 'tower-skid', x, 0, z, 4.6, 0.35, 4.6);
    this.box('louver', 'tower', x, 0.35, z, 4.4, 2.9, 4.4, 0, { top: 'metal' });
    this.box('metal', 'tower-rim', x, 3.05, z, 4.7, 0.3, 4.7, 1, { bottom: true });
    this.ctx.cylinder({ ...cowl(x, this.y + 3.35, z, 1.75, 1), sides: 14 });
    this.box('frame', 'tower-hub', x, 4.12, z, 3.4, 0.08, 0.3, 1);
    this.box('frame', 'tower-hub', x, 4.12, z, 0.3, 0.08, 3.4, 1);
    this.plume(x, 4.3, z, 0.55, 0.6, i);
  }

  // a raised bank of condenser fans
  fans(r: Turned): void {
    const w = r.x1 - r.x0 - 0.4;
    const d = r.z1 - r.z0 - 0.4;
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        this.box('frame', 'fans-leg', x + sx * (w / 2 - 0.2), 0, z + sz * (d / 2 - 0.2), 0.18, 0.7, 0.18, 1);
    this.box('louver', 'fans', x, 0.7, z, w, 1.6, d, 0, { top: 'metal', bottom: true });
    const long = Math.max(w, d);
    const n = Math.round(long / 2.9);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n - 0.5) * long;
      const at: [number, number] = r.turned ? [x, z + t] : [x + t, z];
      this.ctx.cylinder({ ...cowl(at[0], this.y + 2.3, at[1], 1.12, 0.45), sides: 12, detail: 1 });
    }
  }

  // a satellite dish on a pedestal, looking out along an axis
  dish(r: Rect, i: number, radius: number): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const axis: 'x' | 'z' = this.h('dish', i) < 0.5 ? 'x' : 'z';
    const y = radius + 1.1;
    this.box('concrete', 'dish-base', x, 0, z, 1.6, 0.35, 1.6);
    this.post('frame', 'dish-post', x, 0.35, z, y - 0.35, 0.18);
    const at = { x, y: this.y + y, z };
    const depth = radius * 0.42;
    this.ctx.cylinder({
      role: 'metal',
      tag: 'roof-dish',
      axis,
      ...at,
      length: depth,
      r0: radius * 0.22,
      r1: radius,
      sides: 16,
      dish: true,
    });
    const feed = { role: 'frame' as const, tag: 'roof-dish-feed', axis, sides: 6, detail: 1 };
    this.ctx.cylinder({ ...feed, ...at, length: radius * 0.95, r0: 0.05, r1: 0.12 });
  }

  // pipes side by side on saddles, turning down into the roof at both ends
  pipes(r: Turned): void {
    const along = r.turned ? 'z' : 'x';
    const length = (r.turned ? r.z1 - r.z0 : r.x1 - r.x0) - 0.6;
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const radii = [0.3, 0.22, 0.16];
    let off = -0.7;
    radii.forEach((pr, i) => {
      off += pr;
      const px = r.turned ? x + off : r.x0 + 0.3;
      const pz = r.turned ? r.z0 + 0.3 : z + off;
      const role = i === 1 ? 'pipe' : 'metal';
      const at = { x: px, y: this.y + 0.75, z: pz };
      this.ctx.cylinder({
        role,
        tag: 'roof-pipe',
        axis: along,
        ...at,
        length,
        r0: pr,
        r1: pr,
        sides: 8,
        detail: i === 0 ? 0 : 1,
      });
      for (const t of [0, length])
        this.post(
          role,
          'pipe-drop',
          r.turned ? px : px + t,
          0,
          r.turned ? pz + t : pz,
          0.75 + pr,
          pr * 1.1,
          1,
        );
      off += pr + 0.16;
    });
    const n = Math.max(2, Math.round(length / 3.2));
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n - 0.5) * length;
      const [w, d] = r.turned ? [1.7, 0.16] : [0.16, 1.7];
      this.box('frame', 'pipe-saddle', r.turned ? x : x + t, 0, r.turned ? z + t : z, w, 0.46, d, 1);
    }
  }

  vents(r: Turned, i: number): void {
    for (let j = 0; j < 3; j++) {
      const t = 0.7 + j * 1.3;
      const x = r.turned ? (r.x0 + r.x1) / 2 : r.x0 + t;
      const z = r.turned ? r.z0 + t : (r.z0 + r.z1) / 2;
      const up = 0.7 + 0.6 * this.h('vent', i, j);
      this.post('metal', 'vent', x, 0, z, up, 0.26, 1);
      this.ctx.cylinder({
        role: 'metal',
        tag: 'roof-vent-cap',
        axis: 'y',
        x,
        y: this.y + up,
        z,
        length: 0.3,
        r0: 0.5,
        r1: 0.2,
        sides: 10,
        detail: 1,
      });
      if (j === 1) this.plume(x, up + 0.3, z, 0.28, 0.3, i);
    }
  }

  stacks(r: Turned, i: number, height: number): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    this.box('concrete', 'stack-base', x, 0, z, r.x1 - r.x0, 0.6, r.z1 - r.z0);
    for (const [j, t] of [-1.7, 0, 1.7].entries()) {
      const sx = r.turned ? x : x + t;
      const sz = r.turned ? z + t : z;
      const length = height * (1 - 0.14 * j);
      if (j === 0) this.plume(sx, 0.6 + length, sz, 0.5, 0.75, i);
      this.ctx.cylinder({ ...cowl(sx, this.y + 0.6, sz, 0.62, length), tag: 'roof-stack' });
      this.post('frame', 'stack-band', sx, 0.6 + length * 0.7, sz, 0.16, 0.68, 1);
    }
  }

  // a generator in its housing: louvred ends, an exhaust, a work lamp
  genset(r: Turned, i: number): void {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    this.box('concrete', 'genset-base', x, 0, z, w, 0.3, d);
    this.box('metal', 'genset', x, 0.3, z, w - 0.5, 2.2, d - 0.5);
    const [ex, ez] = r.turned ? [x, r.z0 + 1] : [r.x0 + 1, z];
    this.post('pipe', 'genset-exhaust', ex, 2.5, ez, 1.7, 0.2);
    this.plume(ex, 4.2, ez, 0.25, 0.6, i);
    const [lw, ld] = r.turned ? [0.24, 1] : [1, 0.24];
    const [lx, lz] = r.turned ? [r.x1 - 0.15, z] : [x, r.z1 - 0.15];
    this.box('lamp', 'genset-lamp', lx, 2, lz, lw, 0.14, ld, 0, { bottom: true });
    this.light(lx + (r.turned ? 1.2 : 0), 1, lz + (r.turned ? 0 : 1.2), 7, WARM, 0.6);
  }
}
