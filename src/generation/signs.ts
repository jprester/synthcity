// Ads and signs on buildings, where real cities put them:
//   - on commercial buildings built for them, in every frame, sign column and
//     roof board the plan provides (adBays, families/emporium.ts)
//   - posters on blank walls near the street
//   - billboards on steel frames over low roofs
//   - now and then a see-through film of LEDs over the lower floors of a
//     tower: the windows behind it stay visible
//   - and, on some, a floating hologram of an ad: a see-through picture that
//     hangs in the air well clear of the wall
//   - on one tower per few blocks a media wall: a screen of LED rows built into
//     most of one face, a landmark
//   - on some towers a light show: a word in tubes of light down the tower's height
//   - small neon shop signs at street level, on the plan's neon slots; some
//     stick out from the wall (blade signs)
//   - on a tower's crown the logo of the company it belongs to, in light: on
//     the screen round its roof, or standing on the rail where that is slim
// Sizes are metres and each sign keeps its art's aspect, so nothing is cropped
// or stretched. Signs never overlap and keep a margin from the wall's edges.
// Everything is a hash of (seed, building position).

import { hashFloat, hashRandom } from '../hash.ts';
import type { Random, Seed } from '../hash.ts';
import { AdChooser, adId, type ShownAd } from './adVariety.ts';
import type { DistrictKind, DistrictStyle } from './districts.ts';
import type { AdBay } from './planContext.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE } from './world.ts';
import atlasData from '../assets/adAtlases.json';

// neon: shop signs; posters: posters and designs; screens: tall picture ads at
// high resolution; videos: looping video ads
// lightshow: words in tubes of light; billboards: ads of our own make
// logos: the city's companies, in two layouts each
export type SignAtlas = 'neon' | 'posters' | 'screens' | 'videos' | 'lightshow' | 'billboards' | 'logos';

// wall: flat against the wall or in its frame. blade: sticks out perpendicular
// to it over a street. film: light over a tower's glass, see-through.
// roof: on a steel frame over a roof (roofFrame). holo: a see-through picture
// floating in the air in front of a tower. led: a media wall over a tower's face
// logo: a company's sign, glowing letters without a panel
export type SignMount = 'wall' | 'blade' | 'film' | 'roof' | 'holo' | 'led' | 'logo';

// how a sign moves (drawn by the sign shader, src/rendering/adArt.ts)
// video: picture ads slowly zoom and pan, like a looping video ad
// flicker: a failing neon tube that drops out now and then
// show: a light show's words writing themselves; holo: a floating hologram
// led: a media wall's rows, panels and edge lamps
export type SignEffect = 'none' | 'video' | 'flicker' | 'show' | 'holo' | 'led' | 'logo';

export interface SignObject {
  kind: 'sign';
  mount: SignMount;
  atlas: SignAtlas;
  art: number; // index into the atlas entries (src/assets/adAtlases.json)
  x: number; // centre, world units
  y: number;
  z: number;
  width: number;
  height: number;
  yaw: number; // radians about y; the sign faces (sin yaw, 0, cos yaw)
  interval: number; // frames between art switches
  counter: number; // initial frame counter
  switches: boolean; // screens cycle their art; neon signs don't
  effect: SignEffect;
  base?: number; // roof signs: the height of the roof the frame stands on
}

// An axis-aligned box of a building (model or plan space).
export interface Volume {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

// How much open air a sign needs in front of it: no part of its own building
// may stand within this distance of its face (the gap between two blades, a
// setback niche). Big screens need to be seen from further away.
const VIEW_CLEAR = { film: 40, wall: 16 };

export interface FacadeRect {
  n: [number, number]; // outward normal, x and z
  d: number; // plane offset (n . p)
  s0: number; // extent along the tangent [-n.z, n.x]
  s1: number;
  y0: number;
  y1: number;
}

// A building's sign walls (plan space, metres).
export interface SignWalls {
  height: number;
  rects: FacadeRect[]; // blank walls, for posters
  // the building's own volumes: a sign must look out over open air, not into
  // a neighbouring part of the building
  volumes: Volume[];
  screens: FacadeRect[]; // a tower's glazed outer faces, for a film
  // roof edges over the street (the bottom at y0, the rect set back onto the
  // roof), for billboards and neon; placed last
  roofs?: FacadeRect[];
  // a tower's crown: the faces of the screen round its roof, for a company's
  // name in lights
  crowns?: FacadeRect[];
  edges?: FacadeRect[]; // without a crown: its roof's edges, for a standing logo
  bays?: readonly AdBay[]; // places built for ads
  // exactly where neon shop signs may go
  neonSlots: NeonSlot[];
}

// A place for a neon shop sign on a planned building, its rect's plane on
// the surface the sign sits on:
//   band: a horizontal strip (the solid band over the shop glass, fascia, or
//     a spandrel between floors); a wide sign fits inside it
//   blade: a point on a pier (s0 = s1) and the heights it may span; the sign
//     sticks out from there
//   wall: a wall without windows; a flat sign of any shape within it
// Slots on one facade share a surface id, so their signs keep apart.
export interface NeonSlot {
  kind: 'band' | 'blade' | 'wall';
  fascia: boolean;
  surface: number;
  rect: FacadeRect;
}
interface Art {
  id: string;
  aspect: number;
  edge: number;
}
const ART = atlasData as unknown as Record<SignAtlas, { entries: Art[] }>;

// how signs sit on a building (metres)
export const SIGN_LAYOUT = {
  offset: 0.6, // in front of the wall: clear of ledges and frames
  margin: 1.2, // from the wall's edges and between signs
  // on the edge of a low roof
  roof: {
    heights: [9, 55] as [number, number], // of the roof
    lift: [1.4, 2.4] as [number, number], // the board's bottom over the roof
    // a billboard: a chance per edge of the district's roofBoards
    board: { minAspect: 1.3, size: [9, 17] as [number, number], minHeight: 4 },
    // a wide neon sign: a chance per edge, times the district's neonSigns
    neon: { chance: 0.012, minAspect: 1.6, size: [9, 22] as [number, number], minHeight: 2.5 },
  },
  bladeGap: 0.6, // between a wall and a blade sign's inner edge
  poster: {
    zone: [3.5, 34] as [number, number], // heights a passer-by looks at
    height: [6, 15] as [number, number],
    minHeight: 4, // smaller than this after fitting the wall: skip
    spacing: 22, // one chance per this much wall length
  },
  film: {
    minBuilding: 100,
    fill: [0.88, 0.98] as [number, number], // share of the face's width
    height: [50, 150] as [number, number],
    minWidth: 17, // big, or not there at all
    start: [3, 22] as [number, number], // its bottom, over the street front below it
    high: 0.35, // share hung anywhere up the tower instead, for the traffic up there
    perBuilding: 1,
  },
  holo: {
    minBuilding: 90,
    gap: [6, 10] as [number, number], // of air between the wall and the picture
    minWidth: 20,
    height: [24, 130] as [number, number],
    fill: [0.86, 1] as [number, number], // share of the face's width
    maxShare: 0.85, // of the face's height
    perBuilding: 1,
  },
  led: {
    minBuilding: 90,
    fill: 0.94, // share of the face's width
    width: [18, 80] as [number, number],
    height: [38, 150] as [number, number],
    maxShare: 0.85, // of the face's height
    // hung under the tower's top for the skyline, or low over the street
    top: { chance: 0.5, drop: [5, 16] as [number, number] },
    low: [4, 26] as [number, number],
    corner: 0.65, // chance of a second screen round the corner
  },
  show: {
    minBuilding: 150,
    minWall: 60, // the face's height
    margin: [4, 10] as [number, number], // of wall over and under the word
    fill: [0.6, 0.85] as [number, number], // share of the face's width
    maxWidth: 48,
    minWidth: 10,
    cover: 0.72, // share of the face's height a word should run down, if one can
    minHeight: 40,
    both: 0.6, // chance the far side shows it too
  },
  logo: {
    slim: 5, // a crown lower than this carries its sign on the rail instead
    fill: 0.86, // share of the crown's height and width
    standing: [5, 11] as [number, number], // height of one on the rail
    minHeight: 3.5,
    minCrown: 11, // no sign on a face narrower than this
    roofs: 0.5, // share of the towers without a crown that have one on their roof
    home: 0.8, // chance the company is one of the district's own trades
  },
  bayFit: 0.13, // an ad may be this far off its frame's shape
  boardReach: 200, // a board may repeat one at least this far away
  ownArt: 0.6, // chance an ad comes from the billboards atlas, where one fits
  // chance of each effect, by kind of sign
  effects: { posterVideo: 0.3, neonFlicker: 0.07 },
  switchChance: 0.3,
};

// Art for boards: pictures that fill their frame. Left out are pieces that are
// in an atlas twice, and those that are little more than a dark ground.
const DARK_ART = /^(thenightocean_tall_vertical_holo|mori-synth|thenightocean_cyberpunk_advertis)/;
interface Piece {
  atlas: SignAtlas;
  art: number;
  aspect: number;
}
const seen = new Set<string>();
const BOARD_ART: Piece[] = (['billboards', 'posters', 'screens', 'videos'] as const).flatMap((atlas) =>
  ART[atlas].entries.flatMap(({ id, aspect }, art) => {
    if (DARK_ART.test(id) || seen.has(id)) return [];
    seen.add(id);
    return [{ atlas, art, aspect }];
  }),
);
// Art for a film, chosen by eye: one clear shape of light on black ground, which
// stays clear glass. Full pictures turn into pale slabs.
const FILM_CHOICE = new RegExp(
  '^(film-|nova$|product_|koi-ad' +
    '|.*(8f6a0b7d-2fda-4446-b5d5-992a74ace4ec_1' + // red dragon
    '|4ea793ce-de1e-4515-a9ef-f9bd014b8019_3' + // jade dragon
    '|7e9fed19-33ae-449f-9c9e-97afa85a2b4e_3' + // motorcycle
    '|d76cb82f-45a6-440e-9362-142eb7e0ed0b_3|1f8a274e-6d57-4813-a314-e94e218de786_3)$)', // haloed figures
);
const FILM_ART: Piece[] = (['billboards', 'posters', 'screens', 'videos'] as const).flatMap((atlas) =>
  ART[atlas].entries.flatMap(({ id, aspect }, art) => (FILM_CHOICE.test(id) ? [{ atlas, art, aspect }] : [])),
);

// One of the pieces that fill a face's width well.
const WELL = 0.75; // share of the widest one's width; higher repeats a few pieces
function widest(
  pieces: readonly Piece[],
  widthOf: (p: Piece) => number,
  pick: number,
  ads: AdChooser,
): Piece {
  const most = Math.max(...pieces.map(widthOf));
  const best = ads.fresh(
    pieces.filter((p) => widthOf(p) >= most * WELL),
    adId,
  );
  return best[Math.floor(pick * best.length)];
}

// Art for a floating hologram: whole ads, but on a dark ground, which is what
// lets the windows through. Our own, the videos, which move,
// and the darkest of the picture ads.
const HOLO_ART: Piece[] = BOARD_ART.filter(({ atlas, art }) => {
  const { id, edge } = ART[atlas].entries[art];
  const darkest = {
    billboards: 0.3,
    videos: 0.3,
    screens: 0.06,
    posters: 0,
    neon: 0,
    lightshow: 0,
    logos: 0,
  }[atlas];
  return edge < darkest && !id.startsWith('film-');
});

// Art for a media wall: tall pictures that hold up at the size of a tower.
const LED_CHOICE =
  /^(port-(hana|tsuki|atlas|mirage)|product_|.*_video$|.*_artwor_(?!d5248279|50621931.*_2$))/;
const LED_ART: Piece[] = (['billboards', 'screens', 'videos'] as const).flatMap((atlas) =>
  ART[atlas].entries.flatMap(({ id, aspect }, art) =>
    // the ones made for it come up twice as often
    id.startsWith('tower-')
      ? [
          { atlas, art, aspect },
          { atlas, art, aspect },
        ]
      : aspect < 0.6 && LED_CHOICE.test(id)
        ? [{ atlas, art, aspect }]
        : [],
  ),
);

interface Building {
  x: number;
  z: number;
  rotation: number; // degrees
}

type Box = [number, number, number, number]; // s0, s1, y0, y1 on one wall

const overlaps = (a: Box, b: Box, m: number) =>
  a[0] < b[1] + m && b[0] < a[1] + m && a[2] < b[3] + m && b[2] < a[3] + m;

// a point on a wall (s along it, y up, dist in front) in world space
function wallPoint(b: Building, rect: FacadeRect, s: number, dist: number): [number, number] {
  const [nx, nz] = rect.n;
  const d = rect.d + dist;
  const px = nx * d - nz * s;
  const pz = nz * d + nx * s;
  const angle = (b.rotation * Math.PI) / 180;
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  return [b.x + c * px + sn * pz, b.z - sn * px + c * pz];
}

// a model-space direction [x, z] in world space
function worldDir(b: Building, [x, z]: [number, number]): [number, number] {
  const angle = (b.rotation * Math.PI) / 180;
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  return [c * x + sn * z, -sn * x + c * z];
}

// Signs for one building with ads, appended to out. shown: the ads already up
// on its block and the ones around it, which it avoids repeating.
export function placeSigns(
  out: SignObject[],
  building: Building,
  seed: Seed,
  district: DistrictStyle,
  walls: SignWalls,
  shown: readonly ShownAd[] = [],
): void {
  const start = out.length;
  const ads = new AdChooser(shown, building.x, building.z);
  placeOnWalls(out, building, seed, district, walls, ads);
  placeCrown(out, building, seed, district, walls, out.slice(start), ads);
  // effects: hashes of each sign's own position, apart from the placement stream
  for (let i = start; i < out.length; i++) out[i].effect = signEffect(seed, out[i]);
}

// The companies (scripts/assets/company_logos.py) and where they have their
// towers: banks downtown, entertainment in the neon district, works in the
// industrial one.
const TRADES: Record<DistrictKind, readonly string[]> = {
  downtown: ['lumen', 'monolith', 'orbital', 'tsuki', 'nexa', 'astra', 'tokaido'],
  neon: ['vanta', 'ocula', 'pulse', 'synapse', 'kitsu', 'nexa', 'volt', 'hydra'],
  industrial: ['kaze', 'kurogane', 'helix', 'volt', 'tokaido'],
  residential: ['sakura', 'mirai', 'hydra', 'kitsu'],
  mixed: [],
};
const LOGOS = new Map<string, Piece[]>(); // by company: its layouts
for (const [art, { id, aspect }] of ART.logos.entries.entries()) {
  const company = id.slice(0, id.lastIndexOf('-'));
  LOGOS.set(company, [...(LOGOS.get(company) ?? []), { atlas: 'logos', art, aspect }]);
}
export const COMPANIES = [...LOGOS.keys()];

const advertiser = (s: SignObject) =>
  ART[s.atlas].entries[s.art].id
    .toLowerCase()
    .split('-')
    .find((word) => LOGOS.has(word));

// One company's logo on every face of a crown, or on two.
function placeCrown(
  out: SignObject[],
  building: Building,
  seed: Seed,
  district: DistrictStyle,
  walls: SignWalls,
  own: readonly SignObject[], // its ads
  ads: AdChooser,
): void {
  const L = SIGN_LAYOUT.logo;
  let crowns = walls.crowns ?? [];
  if (!crowns.length && hashFloat(seed, building.x, building.z, 'roof-logo') < L.roofs)
    crowns = walls.edges ?? [];
  if (!crowns.length) return;
  const random = hashRandom(seed, building.x, building.z, 'crown-logo');
  const trades = TRADES[district.kind];
  const idOf = (company: string) => 'logo:' + company;
  const from = ads.fresh(trades.length && random() < L.home ? trades : COMPANIES, idOf);
  const picked = from[Math.floor(random() * from.length)];
  // a tower with a company's own ad on it is that company's
  const layouts = LOGOS.get(own.map(advertiser).find((c) => c) ?? picked)!;
  const every = random() < 0.6 ? 1 : 2;
  for (let i = 0; i < crowns.length; i += every) {
    const r = crowns[i];
    const room = (r.s1 - r.s0) * L.fill;
    const slim = r.y1 - r.y0 < L.slim;
    const tall = slim ? Math.min(L.standing[1], Math.max(L.standing[0], room * 0.5)) : (r.y1 - r.y0) * L.fill;
    // the layout that gives the bigger sign here
    const heightOf = (p: Piece) => Math.min(tall, room / p.aspect);
    const piece = layouts.reduce((a, b) =>
      heightOf(b) ** 2 * b.aspect > heightOf(a) ** 2 * a.aspect ? b : a,
    );
    const h = heightOf(piece);
    if (h < L.minHeight || r.s1 - r.s0 < L.minCrown) continue;
    const y = slim ? r.y1 + RAIL + h / 2 : (r.y0 + r.y1) / 2;
    const s = (r.s0 + r.s1) / 2;
    const sign = flat(building, r, 'logo', 'logos', piece.art, h * piece.aspect, h, s, y, random);
    out.push({ ...sign, switches: false });
  }
}
const RAIL = 1.3; // from a crown rect's top to the top of its rail

// Neighbouring buildings on a block can share a wall line, so their signs can
// land on the same plane and fight over the same pixels (placeSigns only keeps
// one building's signs apart). Of two signs that overlap there, this keeps the
// more prominent one (ads before neon; first placed on a tie)
// and drops the other. Everything else keeps its order.
export function dropOverlappingSigns<T extends { kind: string }>(objects: T[]): T[] {
  const signs = objects.filter((o): o is T & SignObject => o.kind == 'sign');
  const rank = (s: SignObject) => (s.atlas == 'neon' ? 1 : 0);
  const kept: SignObject[] = [];
  const dropped = new Set<object>();
  for (const sign of [...signs].sort((a, b) => rank(a) - rank(b))) {
    if (kept.some((k) => signsOverlap(k, sign))) dropped.add(sign);
    else kept.push(sign);
  }
  return dropped.size == 0 ? objects : objects.filter((o) => !dropped.has(o));
}

// Do two signs cover the same area, facing the same way?
export function signsOverlap(a: SignObject, b: SignObject): boolean {
  const n = [Math.sin(a.yaw), Math.cos(a.yaw)];
  if (Math.abs(n[0] * Math.sin(b.yaw) + n[1] * Math.cos(b.yaw)) < 0.999) return false;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (Math.abs(dx * n[0] + dz * n[1]) > 1.5) return false;
  const along = Math.abs(dx * n[1] - dz * n[0]);
  return along < (a.width + b.width) / 2 && Math.abs(b.y - a.y) < (a.height + b.height) / 2;
}

function signEffect(seed: Seed, sign: SignObject): SignEffect {
  const e = SIGN_LAYOUT.effects;
  const roll = hashFloat(seed, sign.x, sign.z, Math.floor(sign.y), 'sign-effect');
  if (sign.atlas == 'lightshow') return 'show';
  if (sign.mount == 'holo' || sign.mount == 'led' || sign.mount == 'logo') return sign.mount;
  if (sign.atlas == 'neon') return roll < e.neonFlicker ? 'flicker' : 'none';
  // a video already moves, and a film's edges are cut to its art
  if (sign.atlas == 'videos' || sign.mount == 'film') return 'none';
  return roll < e.posterVideo ? 'video' : 'none';
}

function placeOnWalls(
  out: SignObject[],
  building: Building,
  seed: Seed,
  district: DistrictStyle,
  facades: SignWalls,
  ads: AdChooser, // told of each ad it puts up
): void {
  const start = out.length;
  const L = SIGN_LAYOUT;
  const { margin, offset } = L;
  const random = hashRandom(seed, building.x, building.z, 'signs');
  // is the view out from a box on a wall blocked by the building's own
  // volumes within reach?
  const hemmedIn = (rect: FacadeRect, box: Box, reach: number) => {
    const [nx, nz] = rect.n;
    const [, , y0, y1] = box;
    return facades.volumes.some((v) => {
      if (v.y1 <= y0 || v.y0 >= y1) return false;
      const xs = [v.x0, v.x1, v.x0, v.x1];
      const zs = [v.z0, v.z0, v.z1, v.z1];
      const out = xs.map((x, i) => nx * x + nz * zs[i]);
      const along = xs.map((x, i) => -nz * x + nx * zs[i]);
      return (
        Math.max(...out) > rect.d + 0.1 &&
        Math.min(...out) < rect.d + reach &&
        Math.max(...along) > box[0] - margin &&
        Math.min(...along) < box[1] + margin
      );
    });
  };
  // each picture once on a building, while there are others that would do
  const choose = (pool: Piece[], reach?: number): Piece | null => {
    let from = ads.fresh(pool, adId, reach);
    if (!from.length) return null;
    // our own ads are the best of them
    const own = from.filter((p) => p.atlas === 'billboards');
    if (own.length && random() < SIGN_LAYOUT.ownArt) from = own;
    const piece = from[Math.floor(random() * from.length)];
    ads.add(adId(piece));
    return piece;
  };

  // the places built for ads
  for (const { kind, rect, base } of facades.bays ?? []) {
    if (random() >= district.adBays) continue; // dark: to let
    const height = rect.y1 - rect.y0;
    const y = (rect.y0 + rect.y1) / 2;
    if (kind === 'blade') {
      const pool = UPRIGHT.filter((i) => ART.neon.entries[i].aspect * height <= 2.1);
      if (!pool.length) continue;
      const art = pool[Math.floor(random() * pool.length)];
      const w = ART.neon.entries[art].aspect * height;
      const at = { ...rect, d: rect.d - L.bladeGap + SHOP_SIGNS.blade.gap };
      out.push(bladeSign(building, at, art, w, height, rect.s0, y, random));
      continue;
    }
    const width = rect.s1 - rect.s0;
    const shape = width / height;
    const piece = choose(
      BOARD_ART.filter((a) => Math.abs(Math.log(a.aspect / shape)) < L.bayFit),
      L.boardReach,
    );
    if (!piece) continue;
    const rim = kind === 'frame' ? 0.12 : 0; // the frame shows round the ad
    const h = Math.min(height - 2 * rim, (width - 2 * rim) / piece.aspect);
    const at = { ...rect, d: rect.d - offset + 0.05 };
    const s = (rect.s0 + rect.s1) / 2;
    const mount = kind === 'roof' ? 'roof' : 'wall';
    const sign = flat(building, at, mount, piece.atlas, piece.art, h * piece.aspect, h, s, y, random);
    out.push(kind === 'roof' ? { ...sign, base } : sign);
  }

  // a light show, or a film of light over a tower's floors
  const show = placeShow(out, building, facades, district, random, ads, hemmedIn);
  const F = L.film;
  let films = 0;
  if (!show && facades.height >= F.minBuilding)
    for (const rect of facades.screens) {
      if (films >= F.perBuilding || random() >= district.film) continue;
      const room = rect.s1 - rect.s0 - 2 * margin;
      const low = rect.y0 + F.start[0] + random() * (F.start[1] - F.start[0]);
      const maxH = Math.min(F.height[1], rect.y1 - margin - low);
      const widthOf = (p: Piece) => Math.min(room, maxH * p.aspect);
      const most = Math.max(...FILM_ART.map(widthOf));
      const piece = choose(FILM_ART.filter((p) => widthOf(p) >= most * WELL));
      if (!piece) break;
      const w = Math.min(room * (F.fill[0] + random() * (F.fill[1] - F.fill[0])), maxH * piece.aspect);
      const h = w / piece.aspect;
      if (h < F.height[0] || w < F.minWidth) continue;
      const s = (rect.s0 + rect.s1) / 2;
      const y0 = random() < F.high ? low + random() * (rect.y1 - margin - h - low) : low;
      const box: Box = [s - w / 2, s + w / 2, y0, y0 + h];
      if (hemmedIn(rect, box, VIEW_CLEAR.film)) continue;
      const sign = flat(building, rect, 'film', piece.atlas, piece.art, w, h, s, y0 + h / 2, random);
      // the next picture would be one with a ground of its own
      out.push({ ...sign, switches: false });
      films++;
    }
  const screens = placeMediaWall(building, seed, facades, district, ads, hemmedIn);
  if (screens.length) {
    // the building's one statement: no other light on its faces
    const others = out.splice(start).filter((s) => s.mount !== 'film');
    out.push(...others, ...screens);
  } else placeHolos(out, building, seed, facades, district, ads, hemmedIn);

  // posters on blank walls, near the street
  const p = L.poster;
  for (const rect of facades.rects) {
    const width = rect.s1 - rect.s0;
    const y0 = Math.max(rect.y0, p.zone[0]);
    const y1 = Math.min(rect.y1, p.zone[1]);
    const taken: Box[] = [];
    for (let i = 0; i < Math.max(1, Math.floor(width / p.spacing)); i++) {
      if (random() >= district.posterChance) continue;
      const tallest = Math.min(p.height[0] + random() * (p.height[1] - p.height[0]), y1 - y0 - 2 * margin);
      if (tallest < p.minHeight) continue;
      const piece = choose(
        BOARD_ART.filter((a) => (width - 2 * margin) / a.aspect >= p.minHeight),
        L.boardReach,
      );
      if (!piece) continue;
      const h = Math.min(tallest, (width - 2 * margin) / piece.aspect);
      const w = h * piece.aspect;
      const s = rect.s0 + margin + w / 2 + random() * (width - 2 * margin - w);
      const y = y0 + margin + h / 2 + random() * (y1 - y0 - 2 * margin - h);
      const box: Box = [s - w / 2, s + w / 2, y - h / 2, y + h / 2];
      if (taken.some((t) => overlaps(t, box, margin)) || hemmedIn(rect, box, VIEW_CLEAR.wall)) continue;
      taken.push(box);
      out.push(flat(building, rect, 'wall', piece.atlas, piece.art, w, h, s, y, random));
    }
  }

  placeShopSigns(out, building, facades.neonSlots, district, random, hemmedIn);

  // over the street on a low roof's edge: a billboard, or a wide neon sign
  const R = L.roof;
  const wide = ART.neon.entries.flatMap((e, i) => (e.aspect >= R.neon.minAspect ? [i] : []));
  const boards = BOARD_ART.filter((a) => a.aspect >= R.board.minAspect);
  for (const rect of facades.roofs ?? []) {
    const roll = random();
    const isBoard = roll < district.roofBoards;
    if (!isBoard && roll >= district.roofBoards + district.neonSigns * R.neon.chance) continue;
    if (rect.y0 < R.heights[0] || rect.y0 > R.heights[1]) continue;
    const kind = isBoard ? R.board : R.neon;
    const piece = isBoard ? choose(boards, L.boardReach) : null;
    const atlas = piece?.atlas ?? 'neon';
    const art = piece?.art ?? wide[Math.floor(random() * wide.length)];
    const { aspect } = ART[atlas].entries[art];
    const room = rect.s1 - rect.s0 - 2 * margin;
    const w = Math.min(kind.size[0] + random() * (kind.size[1] - kind.size[0]), room);
    const h = w / aspect;
    if (h < kind.minHeight) continue;
    const s = (rect.s0 + rect.s1) / 2 + (random() - 0.5) * (room - w);
    const base = rect.y0;
    const y = base + R.lift[0] + random() * (R.lift[1] - R.lift[0]) + h / 2;
    const box: Box = [s - w / 2, s + w / 2, base, y + h / 2];
    if (hemmedIn(rect, box, VIEW_CLEAR.wall)) continue;
    out.push({ ...flat(building, rect, 'roof', atlas, art, w, h, s, y, random), base });
  }
}

// Metres from a wall to the middle of the street it looks towards.
function streetAhead(b: Building, rect: FacadeRect): number {
  const [x, z] = wallPoint(b, rect, (rect.s0 + rect.s1) / 2, 0);
  const [nx, nz] = worldDir(b, rect.n);
  const [at, dir] = Math.abs(nx) > Math.abs(nz) ? [x, nx] : [z, nz];
  // streets run between the blocks, half a road before each cell
  const street = (at + (CELL_SIZE - CITY_BLOCK_SIZE) / 2) / CELL_SIZE;
  return (dir > 0 ? Math.ceil(street) - street : street - Math.floor(street)) * CELL_SIZE;
}

// A media wall over a tower's face, for the traffic: a big face close to a
// street comes first. Often a second screen shows the same round the corner.
function placeMediaWall(
  building: Building,
  seed: Seed,
  facades: SignWalls,
  district: DistrictStyle,
  ads: AdChooser,
  hemmedIn: (rect: FacadeRect, box: Box, reach: number) => boolean,
): SignObject[] {
  const L = SIGN_LAYOUT.led;
  const random = hashRandom(seed, building.x, building.z, 'media-wall');
  if (random() >= district.mediaWall || facades.height < L.minBuilding) return [];
  const high = random() < L.top.chance;
  const corner = random() < L.corner;
  const drop = L.top.drop[0] + random() * (L.top.drop[1] - L.top.drop[0]);
  const lift = L.low[0] + random() * (L.low[1] - L.low[0]);
  const pick = random();
  const widthOn = (r: FacadeRect, aspect: number) => {
    const tall = r.y1 - r.y0;
    const h = Math.min(L.height[1], tall * L.maxShare, tall - (high ? drop : lift) - 3);
    const w = Math.min((r.s1 - r.s0) * L.fill, L.width[1], h * aspect);
    return w < L.width[0] || w / aspect < L.height[0] ? 0 : w;
  };
  const screen = (r: FacadeRect, { atlas, art, aspect }: Piece, w: number): SignObject | null => {
    const h = w / aspect;
    const s = (r.s0 + r.s1) / 2;
    const y0 = high ? r.y1 - drop - h : r.y0 + lift;
    if (!w || hemmedIn(r, [s - w / 2, s + w / 2, y0, y0 + h], VIEW_CLEAR.film)) return null;
    return { ...flat(building, r, 'led', atlas, art, w, h, s, y0 + h / 2, random), switches: false };
  };
  const score = (r: FacadeRect) =>
    ((r.s1 - r.s0) * Math.min(r.y1 - r.y0, 120)) / (20 + streetAhead(building, r));
  const faces = [...facades.screens].sort((a, b) => score(b) - score(a));
  for (const r of faces) {
    const fits = LED_ART.filter((p) => widthOn(r, p.aspect));
    if (!fits.length) continue;
    const piece = widest(fits, (p) => widthOn(r, p.aspect), pick, ads);
    const first = screen(r, piece, widthOn(r, piece.aspect));
    if (!first) continue;
    if (corner)
      for (const q of faces) {
        // the face beside it, at the same height
        if (Math.abs(q.n[0] * r.n[0] + q.n[1] * r.n[1]) > 0.1 || q.y0 !== r.y0 || q.y1 !== r.y1) continue;
        const second = screen(q, piece, widthOn(q, piece.aspect));
        if (second) return [first, second];
      }
    return [first];
  }
  return [];
}

// Ads floating in front of a tower's faces. A stream of their own, so they
// move none of the other signs; a face with a film or light show has none.
function placeHolos(
  out: SignObject[],
  building: Building,
  seed: Seed,
  facades: SignWalls,
  district: DistrictStyle,
  ads: AdChooser,
  hemmedIn: (rect: FacadeRect, box: Box, reach: number) => boolean,
): void {
  const L = SIGN_LAYOUT.holo;
  if (facades.height < L.minBuilding) return;
  const random = hashRandom(seed, building.x, building.z, 'holo-ads');
  const between = ([a, b]: [number, number]) => a + random() * (b - a);
  const taken = new Set(out.filter((s) => s.mount === 'film').map((s) => s.yaw.toFixed(3)));
  let count = 0;
  for (const rect of facades.screens) {
    if (count >= L.perBuilding || random() >= district.holo) continue;
    const pick = random();
    const wide = (rect.s1 - rect.s0) * between(L.fill);
    const tall = rect.y1 - rect.y0 - 2 * SIGN_LAYOUT.margin;
    const widthOf = ({ aspect }: Piece) => Math.min(wide, Math.min(L.height[1], tall * L.maxShare) * aspect);
    const { atlas, art, aspect } = widest(HOLO_ART, widthOf, pick, ads);
    const w = widthOf({ atlas, art, aspect });
    const h = w / aspect;
    const y0 = rect.y0 + SIGN_LAYOUT.margin + (tall - h) * random();
    const gap = between(L.gap);
    if (w < L.minWidth || h < L.height[0]) continue;
    const s = (rect.s0 + rect.s1) / 2;
    if (hemmedIn(rect, [s - w / 2, s + w / 2, y0, y0 + h], VIEW_CLEAR.film)) continue;
    const at = { ...rect, d: rect.d + gap - SIGN_LAYOUT.offset };
    const sign = flat(building, at, 'holo', atlas, art, w, h, s, y0 + h / 2, random);
    if (taken.has(sign.yaw.toFixed(3))) continue;
    taken.add(sign.yaw.toFixed(3));
    out.push({ ...sign, switches: false });
    count++;
  }
}

// A word in tubes of light down the whole height of a tower's widest face, and
// often the face behind it. Returns whether there is one.
const SHOW_ART = ART.lightshow.entries.map(({ aspect }, art) => ({ art, aspect }));
function placeShow(
  out: SignObject[],
  building: Building,
  facades: SignWalls,
  district: DistrictStyle,
  random: Random,
  ads: AdChooser,
  hemmedIn: (rect: FacadeRect, box: Box, reach: number) => boolean,
): boolean {
  const L = SIGN_LAYOUT.show;
  if (random() >= district.lightShow || facades.height < L.minBuilding) return false;
  const pick = random();
  const fill = L.fill[0] + random() * (L.fill[1] - L.fill[0]);
  const margin = L.margin[0] + random() * (L.margin[1] - L.margin[0]);
  const both = random() < L.both;
  const top = Math.max(...facades.screens.map((r) => r.y1));
  const area = (r: FacadeRect) => (r.s1 - r.s0) * (r.y1 - r.y0);

  // a word as large as the face takes it; one that ends well above the
  // face's foot hangs from its top
  const fit = (r: FacadeRect, { art, aspect }: { art: number; aspect: number }) => {
    const room = r.y1 - r.y0 - 2 * margin;
    const width = Math.min(L.maxWidth, (r.s1 - r.s0) * fill, room * aspect);
    const height = width / aspect;
    const cover = height / room;
    const y1 = r.y1 - margin - (cover < L.cover ? 0 : (room - height) / 2);
    const s = (r.s0 + r.s1) / 2;
    const box: Box = [s - width / 2, s + width / 2, y1 - height, y1];
    const fits = height >= L.minHeight && width >= L.minWidth && !hemmedIn(r, box, VIEW_CLEAR.film);
    return { art, width, height, cover, s, y: y1 - height / 2, fits };
  };
  const hang = (r: FacadeRect, w: ReturnType<typeof fit>) => ({
    ...flat(building, r, 'film', 'lightshow', w.art, w.width, w.height, w.s, w.y, random),
    switches: false,
  });

  let first: SignObject | undefined;
  for (const r of [...facades.screens].sort((a, b) => area(b) - area(a))) {
    if (r.y1 < top - 60 || r.y1 - r.y0 < L.minWall) continue;
    if (!first) {
      const words = SHOW_ART.map((w) => fit(r, w)).filter((w) => w.fits);
      if (!words.length) continue;
      const tall = ads.fresh(
        words.filter((w) => w.cover >= L.cover),
        ({ art }) => adId({ atlas: 'lightshow', art }),
      );
      const word = tall.length
        ? tall[Math.floor(pick * tall.length)]
        : words.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
      out.push((first = hang(r, word)));
      if (!both) break;
    } else {
      // the opposite face, in step with the first
      const word = fit(r, SHOW_ART[first.art]);
      const sign = hang(r, word);
      if (!word.fits || Math.cos(first.yaw - sign.yaw) > -0.99) continue;
      out.push({ ...sign, interval: first.interval, counter: first.counter });
      break;
    }
  }
  return first !== undefined;
}

// Neon shop signs on a planned building's slots, at real sizes (metres).
export const SHOP_SIGNS = {
  // a sign in a band: wide art, most of the band's height
  band: {
    minAspect: 2,
    fill: [0.7, 0.9] as [number, number],
    maxHeight: 1.8,
    minHeight: 0.5,
    maxWidth: [4, 9] as [number, number],
  },
  // chance per stretch of fascia (times the district's neonSigns), and per spandrel
  fascia: 0.13,
  spandrel: 0.03,
  blade: { maxAspect: 0.6, height: [2.8, 6] as [number, number], chance: 0.006, gap: 0.12, clear: 1.2 },
  wall: { long: [2.5, 5] as [number, number], chance: 0.025, per: 12, margin: 0.6 },
  margin: 0.5, // between signs
  offset: 0.06, // flat signs in front of their surface
};
const WIDE = ART.neon.entries.flatMap((e, i) => (e.aspect >= SHOP_SIGNS.band.minAspect ? [i] : []));
const UPRIGHT = ART.neon.entries.flatMap((e, i) => (e.aspect <= SHOP_SIGNS.blade.maxAspect ? [i] : []));

function placeShopSigns(
  out: SignObject[],
  building: Building,
  slots: NeonSlot[],
  district: DistrictStyle,
  random: Random,
  hemmedIn: (rect: FacadeRect, box: Box, reach: number) => boolean,
) {
  const S = SHOP_SIGNS;
  const taken = new Map<number, Box[]>();
  const free = (surface: number, box: Box) =>
    !(taken.get(surface) ?? []).some((t) => overlaps(t, box, S.margin));
  const take = (surface: number, box: Box) => taken.set(surface, [...(taken.get(surface) ?? []), box]);
  // flat signs sit just in front of their surface (flat() adds SIGN_LAYOUT.offset)
  const flatRect = (r: FacadeRect): FacadeRect => ({ ...r, d: r.d - SIGN_LAYOUT.offset + S.offset });
  const pickArt = (pool: number[]) => pool[Math.floor(random() * pool.length)];
  const k = district.neonSigns;
  for (const slot of slots) {
    const r = slot.rect;
    const width = r.s1 - r.s0;
    if (slot.kind === 'band') {
      if (random() >= (slot.fascia ? S.fascia : S.spandrel) * k || WIDE.length === 0) continue;
      const art = pickArt(WIDE);
      const aspect = ART.neon.entries[art].aspect;
      const B = S.band;
      const bandH = r.y1 - r.y0;
      const maxW = Math.min(width - 2 * S.margin, B.maxWidth[0] + random() * (B.maxWidth[1] - B.maxWidth[0]));
      const h = Math.min(
        bandH * (B.fill[0] + random() * (B.fill[1] - B.fill[0])),
        B.maxHeight,
        maxW / aspect,
      );
      if (h < B.minHeight) continue;
      const w = h * aspect;
      const s = r.s0 + S.margin + w / 2 + random() * (width - 2 * S.margin - w);
      const y = (r.y0 + r.y1) / 2;
      const box: Box = [s - w / 2, s + w / 2, y - h / 2, y + h / 2];
      if (!free(slot.surface, box) || hemmedIn(r, box, VIEW_CLEAR.wall)) continue;
      take(slot.surface, box);
      out.push(flat(building, flatRect(r), 'wall', 'neon', art, w, h, s, y, random));
    } else if (slot.kind === 'blade') {
      const B = S.blade;
      if (random() >= B.chance * k * district.bladeShare * 4 || UPRIGHT.length === 0) continue;
      const art = pickArt(UPRIGHT);
      const aspect = ART.neon.entries[art].aspect;
      const h = Math.min(B.height[0] + random() * (B.height[1] - B.height[0]), r.y1 - r.y0);
      if (h < B.height[0]) continue;
      const w = h * aspect;
      // hangs from the top of its span down, or sits low on it
      const y = r.y0 + h / 2 + random() * (r.y1 - r.y0 - h);
      const box: Box = [r.s0 - B.clear, r.s0 + B.clear, y - h / 2, y + h / 2];
      if (!free(slot.surface, box)) continue;
      // only out over open air, never into another part of the building
      if (hemmedIn(r, box, VIEW_CLEAR.wall)) continue;
      take(slot.surface, box);
      out.push(
        bladeSign(building, { ...r, d: r.d - SIGN_LAYOUT.bladeGap + B.gap }, art, w, h, r.s0, y, random),
      );
    } else {
      const W = S.wall;
      const chances = Math.max(1, Math.floor(width / W.per));
      for (let i = 0; i < chances; i++) {
        if (random() >= W.chance * k) continue;
        const art = Math.floor(random() * ART.neon.entries.length);
        const aspect = ART.neon.entries[art].aspect;
        const long = W.long[0] + random() * (W.long[1] - W.long[0]);
        let [w, h] = aspect < 1 ? [long * aspect, long] : [long, long / aspect];
        const fit = Math.min(1, (width - 2 * W.margin) / w, (r.y1 - r.y0 - 2 * W.margin) / h);
        [w, h] = [w * fit, h * fit];
        if (Math.max(w, h) < W.long[0] * 0.7) continue;
        const s = r.s0 + W.margin + w / 2 + random() * (width - 2 * W.margin - w);
        const y = r.y0 + W.margin + h / 2 + random() * (r.y1 - r.y0 - 2 * W.margin - h);
        const box: Box = [s - w / 2, s + w / 2, y - h / 2, y + h / 2];
        if (!free(slot.surface, box) || hemmedIn(r, box, VIEW_CLEAR.wall)) continue;
        take(slot.surface, box);
        out.push(flat(building, flatRect(r), 'wall', 'neon', art, w, h, s, y, random));
      }
    }
  }
}

function common(random: Random, atlas: SignAtlas) {
  const interval = 200 + random() * 800;
  return {
    interval,
    counter: random() * interval,
    switches: atlas != 'neon' && random() < SIGN_LAYOUT.switchChance,
    effect: 'none' as SignEffect, // set by placeSigns
  };
}

// a sign flat against the wall, centred at (s, y)
function flat(
  b: Building,
  rect: FacadeRect,
  mount: SignMount,
  atlas: SignAtlas,
  art: number,
  width: number,
  height: number,
  s: number,
  y: number,
  random: Random,
): SignObject {
  const [x, z] = wallPoint(b, rect, s, SIGN_LAYOUT.offset);
  const [wx, wz] = worldDir(b, rect.n);
  return {
    kind: 'sign',
    mount,
    atlas,
    art,
    x,
    y,
    z,
    width,
    height,
    yaw: Math.atan2(wx, wz),
    ...common(random, atlas),
  };
}

// a neon sign sticking out of the wall at (s, y), its art facing along the wall
function bladeSign(
  b: Building,
  rect: FacadeRect,
  art: number,
  width: number,
  height: number,
  s: number,
  y: number,
  random: Random,
): SignObject {
  const [x, z] = wallPoint(b, rect, s, SIGN_LAYOUT.bladeGap + width / 2);
  const [tx, tz] = worldDir(b, [-rect.n[1], rect.n[0]]); // along the wall
  return {
    kind: 'sign',
    mount: 'blade',
    atlas: 'neon',
    art,
    x,
    y,
    z,
    width,
    height,
    yaw: Math.atan2(tx, tz),
    ...common(random, 'neon'),
  };
}

// A member of a roof sign's steel frame: a box, world centre and size along
// the sign's own axes (x along the board, y up, z out of its face), tilted by
// pitch about its x axis and roll about its z axis.
export interface FrameMember {
  x: number;
  y: number;
  z: number;
  size: [number, number, number];
  yaw: number;
  pitch: number;
  roll: number;
}

// The exposed steel a roof sign stands on: a back plate, columns from the
// roof to the board's top, girts along it, X-bracing between the legs,
// raking struts back to the roof and a catwalk under the board's front.
export function roofFrame(sign: SignObject): FrameMember[] {
  if (sign.mount !== 'roof' || sign.base === undefined) return [];
  const { width: w, height: h, yaw } = sign;
  const bottom = sign.y - h / 2;
  const top = sign.y + h / 2;
  const base = sign.base;
  const lift = bottom - base;
  const ux = Math.cos(yaw);
  const uz = -Math.sin(yaw);
  const nx = Math.sin(yaw);
  const nz = Math.cos(yaw);
  const out: FrameMember[] = [];
  // a member centred at (u along the board, y, n out of its face)
  const at = (u: number, y: number, n: number, size: [number, number, number], pitch = 0, roll = 0) =>
    out.push({ x: sign.x + ux * u + nx * n, y, z: sign.z + uz * u + nz * n, size, yaw, pitch, roll });
  const back = -0.45; // the frame's plane behind the board
  at(0, sign.y, -0.12, [w, h, 0.12]); // back plate: the board reads solid from behind
  const bays = Math.max(1, Math.round(w / 4));
  const step = (w - 0.4) / bays;
  for (let i = 0; i <= bays; i++) {
    const u = -w / 2 + 0.2 + i * step;
    at(u, (base + top) / 2, back, [0.2, top - base, 0.2]); // column
    // raking strut from half way up the board back down to the roof
    const rise = (bottom + h / 2 - base) * 0.9;
    const run = Math.min(rise * 0.6, 3);
    const length = Math.hypot(rise, run);
    at(u, base + rise / 2, back - run / 2, [0.14, length, 0.14], Math.atan2(run, rise));
  }
  for (const y of [bottom + 0.1, sign.y, top - 0.1]) at(0, y, back, [w, 0.14, 0.14]); // girts
  // X-bracing in each bay of the legs, under the board
  const bay = step;
  const diagonal = Math.hypot(bay, lift);
  const angle = Math.atan2(lift, bay);
  for (let i = 0; i < bays; i++) {
    const u = -w / 2 + 0.2 + (i + 0.5) * step;
    at(u, base + lift / 2, back, [diagonal, 0.1, 0.1], 0, angle);
    at(u, base + lift / 2, back, [diagonal, 0.1, 0.1], 0, -angle);
  }
  at(0, bottom - 0.08, 0.2, [w, 0.08, 1.3]); // catwalk under the board's front
  return out;
}
