// Wall signs: ads placed on a building's exposed walls at the art's own shape.
//
// The walls come from src/assets/facades.json (scripts/assets/
// extract_facades.mjs): per building model, rectangles on flat walls that are
// really there and not hidden by the building itself. The art comes from the
// ad atlases (src/assets/adAtlases.json).
//
// Placement follows how signage sits on real streets:
//   - tall banners down the walls of skyscrapers
//   - big posters and designs in the middle band, more on tall walls
//   - small neon shop signs low on the building, several per wall; on walls
//     facing a street some stick out from the wall (blade signs)
// Sizes are physical (world units) and each sign keeps its art's aspect, so
// nothing is cropped or stretched. Signs never overlap and keep a margin from
// the wall's edges. Everything is a hash of (seed, building position).

import { hashFloat, hashRandom } from '../hash.ts';
import type { Random, Seed } from '../hash.ts';
import type { DistrictStyle } from './districts.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE } from './world.ts';
import facadeData from '../assets/facades.json';
import atlasData from '../assets/adAtlases.json';

// neon: shop signs; posters: posters and designs; screens: tall picture ads
// for skyscraper screens, at high resolution; videos: looping video ads
export type SignAtlas = 'neon' | 'posters' | 'screens' | 'videos';

// wall: flat against the wall. blade: sticks out perpendicular to it (neon
// shop signs over a street). banner: a tall billboard down a skyscraper.
export type SignMount = 'wall' | 'blade' | 'banner' | 'roof'; // roof: on a steel frame over a roof (roofFrame)

// how a sign moves (drawn by the sign shader, src/rendering/adArt.ts)
// video: picture ads slowly zoom and pan, like a looping video ad
// flicker: a failing neon tube that drops out now and then
export type SignEffect = 'none' | 'video' | 'flicker';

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
const VIEW_CLEAR = { banner: 40, wall: 16 };

export interface FacadeRect {
  n: [number, number]; // outward normal, x and z
  d: number; // plane offset (n . p)
  s0: number; // extent along the tangent [-n.z, n.x]
  s1: number;
  y0: number;
  y1: number;
}

// rects: flat walls for posters and neon; banners: tall walls, ribbed facades
// measured at their front; screens: a tower's outer faces, where big screens
// hang on frames (all from scripts/assets/extract_facades.mjs)
// A building's sign walls: from the model scans, or from a building plan
// (src/generation/cityPlan.ts).
export interface SignWalls {
  height: number;
  rects: FacadeRect[];
  // the building's own volumes (same space as the rects), when known: a sign
  // must look out over open air, not into a neighbouring part of the building
  volumes?: Volume[];
  banners: FacadeRect[];
  screens: FacadeRect[];
  // walls for neon and blade signs only, never posters (the windowed upper
  // floors of small street buildings); placed after the others
  neon?: FacadeRect[];
  // roof edges for a neon sign standing on the roof, facing out (its bottom
  // at y0, the rect set back onto the roof); placed last
  roofs?: FacadeRect[];
  // building plans: exactly where neon shop signs may go (cityPlan.ts);
  // when given, they replace the neon on rects and neon
  neonSlots?: NeonSlot[];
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
export const FACADES = facadeData as unknown as Record<string, SignWalls>;
// normals are stored rounded; make them unit length again
for (const { rects, banners, screens } of Object.values(FACADES)) {
  for (const r of [...rects, ...banners, ...screens]) {
    const len = Math.hypot(r.n[0], r.n[1]);
    r.n = [r.n[0] / len, r.n[1] / len];
  }
}
const ART = atlasData as unknown as Record<SignAtlas, { entries: { aspect: number }[] }>;

// how signs sit on a building (world units, fractions of the building's height)
export const SIGN_LAYOUT = {
  offset: 0.6, // in front of the wall: clear of ledges and frames (the facade scan casts from 0.5)
  margin: 2, // from the wall's edges and between signs
  neon: {
    size: [14, 28] as [number, number], // long side
    zone: [0.02, 0.5] as [number, number], // band of the building's height
    zoneCap: 200, // top of the band, at most
    skyscraper: { density: 0.3, zoneCap: 120 }, // on 250+ unit buildings: fewer, lower
    perWallMax: 14,
    attempts: 4,
    squarish: [0.6, 1.6] as [number, number], // aspects drawn smaller
    squarishScale: 0.65,
  },
  // a sign standing on a small building's roof edge: wide art only
  roof: {
    chance: 0.012, // per edge, times the district's neonSigns
    minAspect: 1.6,
    size: [9, 22] as [number, number], // width
    minHeight: 2.5,
    lift: [1.2, 2.4] as [number, number], // the board's bottom over the roof
  },
  blade: {
    maxAspect: 0.6, // only upright art sticks out
    gap: 0.6, // between the wall and the sign's inner edge
    footprint: 3, // width it takes on the wall, for spacing
    street: 6, // a point this far in front of the wall must be outside the block
  },
  poster: {
    height: [35, 80] as [number, number],
    skyscraperHeight: [60, 130] as [number, number], // bigger on 250+ unit buildings
    minHeight: 24, // smaller than this after fitting the wall: skip
    spacing: 110, // one poster chance per this much band height
    zone: [0.45, 0.85] as [number, number],
    switchChance: 0.35,
  },
  // big screens on skyscraper faces, filling most of a wall's width
  banner: {
    minBuilding: 250, // only on buildings at least this tall
    minWall: 120, // and walls at least this tall
    maxAspect: 1, // upright to square art
    fill: [0.72, 0.95] as [number, number], // share of the wall's width a screen spans
    minFill: 0.55, // narrower than this share after fitting: not a screen, skip
    maxHeight: 420,
    minHeight: 70,
    zone: [0.2, 0.98] as [number, number], // band of the building's height
    perWall: 3, // screens stacked on one wall at most; each further one is less likely
    stackFalloff: 0.55,
    screenShare: 0.65, // chance a screen shows one of the picture ads made for screens
  },
  // share of skyscraper screens showing a video ad instead of a picture (the
  // videos are few, so they stay a highlight)
  videoShare: 0.12,
  videoCrop: 0.6, // a screen may show down to this share of a video's width
  // chance of each effect, by kind of sign
  effects: {
    bannerVideo: 0.6,
    posterVideo: 0.35,
    neonFlicker: 0.07,
  },
};

// The layout with every length multiplied by k (fractions, chances and
// counts stay).
function scaledLayout(k: number): typeof SIGN_LAYOUT {
  const L = SIGN_LAYOUT;
  const r = (v: [number, number]): [number, number] => [v[0] * k, v[1] * k];
  return {
    ...L,
    margin: L.margin * k,
    neon: {
      ...L.neon,
      size: r(L.neon.size),
      zoneCap: L.neon.zoneCap * k,
      skyscraper: { ...L.neon.skyscraper, zoneCap: L.neon.skyscraper.zoneCap * k },
    },
    blade: { ...L.blade, footprint: L.blade.footprint * k, street: L.blade.street * k },
    roof: { ...L.roof, size: r(L.roof.size), minHeight: L.roof.minHeight * k },
    poster: {
      ...L.poster,
      height: r(L.poster.height),
      skyscraperHeight: r(L.poster.skyscraperHeight),
      minHeight: L.poster.minHeight * k,
      spacing: L.poster.spacing * k,
    },
    banner: {
      ...L.banner,
      minBuilding: L.banner.minBuilding * k,
      minWall: L.banner.minWall * k,
      maxHeight: L.banner.maxHeight * k,
      minHeight: L.banner.minHeight * k,
    },
  };
}

// a framed screen may stand this far in front of the building (see the extractor)
const SCREEN_DEPTH = 12;

// tall art from both atlases, for banners
// banners are picture ads (posters atlas), never neon text signs
const TALL = (['screens', 'posters'] as SignAtlas[]).flatMap((atlas) =>
  ART[atlas].entries.flatMap((e, art) =>
    e.aspect <= SIGN_LAYOUT.banner.maxAspect ? [{ atlas, art, aspect: e.aspect }] : [],
  ),
);

interface Building {
  model: string;
  x: number;
  z: number;
  rotation: number; // degrees
  scaleY: number;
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

// Signs for one building with ads, appended to out.
// bannersOnly: a skyscraper without the district's ads roll still gets banners
export function placeSigns(
  out: SignObject[],
  building: Building,
  seed: Seed,
  district: DistrictStyle,
  bannersOnly = false,
  keepClear: [number, number] | null = null, // world normal of a face to leave free (light bars)
  walls: SignWalls | null = null, // instead of the model's scanned walls
  scale = 1, // sign sizes and spacing (planned buildings are drawn at human scale)
): void {
  const start = out.length;
  placeOnWalls(out, building, seed, district, bannersOnly, keepClear, walls, scale);
  // videos and effects: hashes of each sign's own position, apart from the placement stream
  for (let i = start; i < out.length; i++) {
    useVideo(seed, out[i]);
    out[i].effect = signEffect(seed, out[i]);
  }
}

const VIDEOS = ART.videos?.entries ?? [];

// A skyscraper screen may show a video instead. It keeps its height and
// centre. A narrower screen shows the middle of the video (the sides cropped,
// down to VIDEO_CROP of its width; see artRect); a slightly wider one narrows
// to the video's shape, so it still fits its wall.
function useVideo(seed: Seed, sign: SignObject): void {
  if (sign.mount != 'banner' || VIDEOS.length == 0) return;
  const aspect = sign.width / sign.height;
  const { videoCrop, videoShare } = SIGN_LAYOUT;
  const fits = VIDEOS.flatMap((v, i) =>
    aspect >= v.aspect * videoCrop && aspect <= v.aspect / 0.85 ? [i] : [],
  );
  if (fits.length == 0) return;
  const random = hashRandom(seed, sign.x, sign.z, Math.floor(sign.y), 'sign-video');
  if (random() >= videoShare) return;
  sign.atlas = 'videos';
  sign.art = fits[Math.floor(random() * fits.length)];
  sign.width = sign.height * Math.min(aspect, VIDEOS[sign.art].aspect);
}

// Neighbouring buildings on a block can share a wall line, so their signs can
// land on the same plane and fight over the same pixels (placeSigns only keeps
// one building's signs apart). Of two signs that overlap there, this keeps the
// more prominent one (banners, then posters, then neon; first placed on a tie)
// and drops the other. Everything else keeps its order.
export function dropOverlappingSigns<T extends { kind: string }>(objects: T[]): T[] {
  const signs = objects.filter((o): o is T & SignObject => o.kind == 'sign');
  const rank = (s: SignObject) => (s.mount == 'banner' ? 0 : s.atlas == 'neon' ? 2 : 1);
  const kept: SignObject[] = [];
  const dropped = new Set<object>();
  for (const sign of [...signs].sort((a, b) => rank(a) - rank(b))) {
    if (kept.some((k) => signsOverlap(k, sign))) dropped.add(sign);
    else kept.push(sign);
  }
  return dropped.size == 0 ? objects : objects.filter((o) => !dropped.has(o));
}

// Do two signs cover the same area, facing the same way? Banners stand up to a
// screen's frame depth in front of a wall, so they count from further away.
export function signsOverlap(a: SignObject, b: SignObject): boolean {
  const n = [Math.sin(a.yaw), Math.cos(a.yaw)];
  if (Math.abs(n[0] * Math.sin(b.yaw) + n[1] * Math.cos(b.yaw)) < 0.999) return false;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const depth = a.mount == 'banner' || b.mount == 'banner' ? SCREEN_DEPTH + 2 : 1.5;
  if (Math.abs(dx * n[0] + dz * n[1]) > depth) return false;
  const along = Math.abs(dx * n[1] - dz * n[0]);
  return along < (a.width + b.width) / 2 && Math.abs(b.y - a.y) < (a.height + b.height) / 2;
}

function signEffect(seed: Seed, sign: SignObject): SignEffect {
  const e = SIGN_LAYOUT.effects;
  const roll = hashFloat(seed, sign.x, sign.z, Math.floor(sign.y), 'sign-effect');
  if (sign.atlas == 'neon') return roll < e.neonFlicker ? 'flicker' : 'none';
  if (sign.atlas == 'videos') return 'none'; // already moving
  return roll < (sign.mount == 'banner' ? e.bannerVideo : e.posterVideo) ? 'video' : 'none';
}

function placeOnWalls(
  out: SignObject[],
  building: Building,
  seed: Seed,
  district: DistrictStyle,
  bannersOnly: boolean,
  keepClear: [number, number] | null,
  walls: SignWalls | null,
  scale: number,
): void {
  const facades = walls ?? FACADES[building.model];
  if (!facades) return;
  const L = scale === 1 ? SIGN_LAYOUT : scaledLayout(scale);
  const random = hashRandom(seed, building.x, building.z, 'signs');
  const height = facades.height * building.scaleY;
  // skyscrapers lead with big picture ads; neon stays small and low
  const tall = height >= L.banner.minBuilding;
  // skip walls facing the same way as a face that must stay clear
  const facesAway = (rect: FacadeRect) => {
    if (!keepClear) return false;
    const [wx, wz] = worldDir(building, rect.n);
    return wx * keepClear[0] + wz * keepClear[1] > 0.95;
  };
  const { margin } = L;
  // the building's block, to tell walls facing a street from walls facing a neighbour
  const bx = Math.floor(building.x / CELL_SIZE) * CELL_SIZE;
  const bz = Math.floor(building.z / CELL_SIZE) * CELL_SIZE;
  const outsideBlock = ([x, z]: [number, number]) =>
    x < bx || x > bx + CITY_BLOCK_SIZE || z < bz || z > bz + CITY_BLOCK_SIZE;

  // tall banners down skyscrapers, on their own (coarser) walls; the areas
  // they take are blocked for the posters and neon signs placed after them
  const blocked: { rect: FacadeRect; box: Box }[] = [];
  // is the view out from a box on a wall blocked by the building's own
  // volumes within reach? (plan walls only; scanned walls are already exposed)
  const hemmedIn = (rect: FacadeRect, box: Box, reach: number) => {
    if (!facades.volumes) return false;
    const [nx, nz] = rect.n;
    const y0 = box[2] / building.scaleY;
    const y1 = box[3] / building.scaleY;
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
  // does a box on a wall overlap a banner already on that wall, or on a
  // parallel wall a screen's frame depth away?
  const underBanner = (rect: FacadeRect, box: Box) =>
    blocked.some(
      (b) =>
        Math.abs(b.rect.n[0] - rect.n[0]) < 1e-3 &&
        Math.abs(b.rect.n[1] - rect.n[1]) < 1e-3 &&
        Math.abs(b.rect.d - rect.d) < SCREEN_DEPTH + 2 &&
        overlaps(b.box, box, margin),
    );

  // A blade sign sticks out of its wall, so near a corner it can reach into the
  // space of a banner on the next face: in front of it, or behind a framed
  // screen, which stands up to SCREEN_DEPTH in front of the wall. Its
  // footprint, from the wall out to reach, in each banner's frame.
  const bladeHitsBanner = (rect: FacadeRect, s: number, y0: number, y1: number, reach: number) => {
    const [nx, nz] = rect.n;
    const half = L.blade.footprint / 2;
    // corners of the footprint (model space): along the wall +-half, out 0..reach
    const corners = [-half, half].flatMap((ds) =>
      [0, reach].map((out) => [nx * (rect.d + out) - nz * (s + ds), nz * (rect.d + out) + nx * (s + ds)]),
    );
    return blocked.some(({ rect: b, box }) => {
      const along = corners.map(([x, z]) => -b.n[1] * x + b.n[0] * z);
      const out = corners.map(([x, z]) => b.n[0] * x + b.n[1] * z);
      return (
        Math.max(...along) > box[0] - margin &&
        Math.min(...along) < box[1] + margin &&
        Math.max(...out) > b.d - SCREEN_DEPTH - margin &&
        Math.min(...out) < b.d + SCREEN_DEPTH + margin &&
        y1 > box[2] - margin &&
        y0 < box[3] + margin
      );
    });
  };

  const bn = L.banner;
  if (height >= bn.minBuilding) {
    // framed screens on the tower's outer faces first, then the ribbed walls
    for (const rect of [...facades.screens, ...facades.banners]) {
      if (facesAway(rect)) continue;
      const wall: Box = [rect.s0, rect.s1, rect.y0 * building.scaleY, rect.y1 * building.scaleY];
      const wallWidth = wall[1] - wall[0];
      if (wall[3] - wall[2] < bn.minWall) continue;
      const y0 = Math.max(wall[2], height * bn.zone[0]);
      const y1 = Math.min(wall[3], height * bn.zone[1]);
      const usable = wallWidth - 2 * margin;
      const maxH = Math.min(bn.maxHeight, y1 - y0 - 2 * margin);
      let chance = district.bannerChance;
      for (let k = 0; k < bn.perWall && random() < chance; k++, chance *= bn.stackFalloff) {
        const targetW = usable * (bn.fill[0] + random() * (bn.fill[1] - bn.fill[0]));
        // art that, at the target width, fits the band; else as tall as the band allows
        const fits = TALL.map((t) => {
          const h = Math.min(targetW / t.aspect, maxH);
          return { ...t, h, w: h * t.aspect };
        }).filter((t) => t.h >= bn.minHeight && t.w >= usable * bn.minFill);
        if (fits.length == 0) break;
        // prefer the high-resolution picture ads made for screens
        const screens = fits.filter((t) => t.atlas == 'screens');
        const pool = screens.length > 0 && random() < bn.screenShare ? screens : fits;
        const pick = pool[Math.floor(random() * pool.length)];
        const { w, h } = pick;
        // centred on the face, with a little play
        const s = wall[0] + margin + w / 2 + (0.5 + (random() - 0.5) * 0.4) * (usable - w);
        let placed = false;
        for (let attempt = 0; attempt < 4 && !placed; attempt++) {
          const y = y0 + margin + h / 2 + random() * (y1 - y0 - 2 * margin - h);
          const box: Box = [s - w / 2, s + w / 2, y - h / 2, y + h / 2];
          if (underBanner(rect, box) || hemmedIn(rect, box, VIEW_CLEAR.banner)) continue;
          blocked.push({ rect, box });
          out.push(flat(building, rect, 'banner', pick.atlas, pick.art, w, h, s, y, random));
          placed = true;
        }
      }
    }
  }
  if (bannersOnly) return;

  const targets = [
    ...facades.rects.map((rect) => ({ rect, posters: true })),
    ...(facades.neon ?? []).map((rect) => ({ rect, posters: false })),
  ];
  const planned = facades.neonSlots !== undefined;
  for (const { rect, posters } of targets) {
    if (planned && !posters) continue;
    if (facesAway(rect)) continue;
    const wall: Box = [rect.s0, rect.s1, rect.y0 * building.scaleY, rect.y1 * building.scaleY];
    const wallWidth = wall[1] - wall[0];
    const taken: Box[] = [];
    const free = (box: Box) =>
      !taken.some((t) => overlaps(t, box, margin)) &&
      !underBanner(rect, box) &&
      !hemmedIn(rect, box, VIEW_CLEAR.wall);
    // centre of a w-wide, h-tall sign placed at random within [s0, s1] x [y0, y1]
    const spot = (w: number, h: number, y0: number, y1: number): [number, number] => [
      wall[0] + margin + w / 2 + random() * (wallWidth - 2 * margin - w),
      y0 + margin + h / 2 + random() * (y1 - y0 - 2 * margin - h),
    ];

    // big posters in the middle band: a chance per ~spacing units of it
    const p = L.poster;
    const py0 = Math.max(wall[2], height * p.zone[0]);
    const py1 = Math.min(wall[3], height * p.zone[1]);
    const chances = posters ? Math.max(1, Math.floor((py1 - py0) / p.spacing)) : 0;
    for (let i = 0; i < chances; i++) {
      if (random() >= district.posterChance) continue;
      const art = Math.floor(random() * ART.posters.entries.length);
      const aspect = ART.posters.entries[art].aspect;
      const range = tall ? p.skyscraperHeight : p.height;
      let h = range[0] + random() * (range[1] - range[0]);
      h = Math.min(h, py1 - py0 - 2 * margin, (wallWidth - 2 * margin) / aspect);
      if (h < p.minHeight) continue;
      const w = h * aspect;
      const [s, y] = spot(w, h, py0, py1);
      const box: Box = [s - w / 2, s + w / 2, y - h / 2, y + h / 2];
      if (!free(box)) continue;
      taken.push(box);
      out.push(flat(building, rect, 'wall', 'posters', art, w, h, s, y, random));
    }

    if (planned) continue;
    // small neon shop signs low on the building; on street walls some stick out
    const n = L.neon;
    const bl = L.blade;
    const top = Math.min(wall[3], height * n.zone[1], tall ? n.skyscraper.zoneCap : n.zoneCap);
    const bottom = Math.max(wall[2], height * n.zone[0]);
    const expected = ((tall ? n.skyscraper.density : 1) * district.neonSigns * wallWidth) / 100;
    const count = Math.min(n.perWallMax, Math.floor(expected + random()));
    for (let i = 0; i < count; i++) {
      const art = Math.floor(random() * ART.neon.entries.length);
      const aspect = ART.neon.entries[art].aspect;
      // squarish art would hang as a huge board at full size
      const squarish = aspect > n.squarish[0] && aspect < n.squarish[1] ? n.squarishScale : 1;
      const long = (n.size[0] + random() * (n.size[1] - n.size[0])) * squarish;
      const [w, h] = aspect < 1 ? [long * aspect, long] : [long, long / aspect];
      const blade = aspect <= bl.maxAspect && random() < district.bladeShare;
      const onWall = blade ? bl.footprint : w; // width taken on the wall
      if (onWall > wallWidth - 2 * margin || h > top - bottom - 2 * margin) continue;
      for (let attempt = 0; attempt < n.attempts; attempt++) {
        const [s, y] = spot(onWall, h, bottom, top);
        const box: Box = [s - onWall / 2, s + onWall / 2, y - h / 2, y + h / 2];
        if (!free(box)) continue;
        if (blade && bladeHitsBanner(rect, s, y - h / 2, y + h / 2, bl.gap + w)) continue;
        // blade signs only over a street, never towards a neighbour on the
        // block (a plan's own parts are its volumes, checked by free())
        if (blade && !facades.volumes && !outsideBlock(wallPoint(building, rect, s, bl.street))) continue;
        taken.push(box);
        out.push(
          blade
            ? bladeSign(building, rect, art, w, h, s, y, random)
            : flat(building, rect, 'wall', 'neon', art, w, h, s, y, random),
        );
        break;
      }
    }
  }

  if (facades.neonSlots) placeShopSigns(out, building, facades.neonSlots, district, random, hemmedIn);

  // now and then a wide neon sign on a roof edge, over the street
  const ro = L.roof;
  const wide = ART.neon.entries.flatMap((e, i) => (e.aspect >= ro.minAspect ? [i] : []));
  for (const rect of facades.roofs ?? []) {
    if (facesAway(rect) || wide.length === 0 || random() >= district.neonSigns * ro.chance) continue;
    const art = wide[Math.floor(random() * wide.length)];
    const aspect = ART.neon.entries[art].aspect;
    const room = rect.s1 - rect.s0 - 2 * margin;
    const w = Math.min(ro.size[0] + random() * (ro.size[1] - ro.size[0]), room);
    const h = w / aspect;
    if (h < ro.minHeight) continue;
    const s = (rect.s0 + rect.s1) / 2 + (random() - 0.5) * (room - w);
    const base = rect.y0 * building.scaleY;
    const y = base + ro.lift[0] + random() * (ro.lift[1] - ro.lift[0]) + h / 2;
    const box: Box = [s - w / 2, s + w / 2, base, y + h / 2];
    if (hemmedIn(rect, box, VIEW_CLEAR.wall)) continue;
    out.push({ ...flat(building, rect, 'roof', 'neon', art, w, h, s, y, random), base });
  }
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
        bladeSign(building, { ...r, d: r.d - SIGN_LAYOUT.blade.gap + B.gap }, art, w, h, r.s0, y, random),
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
    switches: atlas != 'neon' && random() < SIGN_LAYOUT.poster.switchChance,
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
  const [x, z] = wallPoint(b, rect, s, SIGN_LAYOUT.blade.gap + width / 2);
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
