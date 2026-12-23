// The blocks of the city: the planned streets and low buildings (cityPlan.ts)
// with procedural towers (families/tower.ts) rising out of the middle of many
// blocks, several to a block. The towers are set back behind the planned street
// fronts, so the shops, pavements and furniture stay as they are. Blocks without
// towers keep their planned building, taller in the tall districts. Plain data,
// no three.js. The 'hybrid:' hash purposes keep their old name: changing one
// would move every tower.

import { hashFloat, type Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import type { FamilyName } from './buildingFamilies.ts';
import type { BuildingPlan } from './buildingPlan.ts';
import {
  HEIGHT_CLASSES,
  VARIANTS,
  cachedSignWalls,
  generatePlannedBlock,
  plannedBuildingAt,
  type CatalogueEntry,
  type PlannedBlockObject,
  type PlannedBuildingObject,
  mayHaveMediaWall,
} from './cityPlan.ts';
import { adsOf, type ShownAd } from './adVariety.ts';
import type { DistrictKind } from './districts.ts';
import { TOWER_REACH } from './families/tower.ts';
import {
  SPECTACLE,
  hologramAt,
  searchlightAt,
  type HologramObject,
  type SpectacleObject,
} from './spectacle.ts';
import { dropOverlappingSigns, placeSigns, type FacadeRect, type SignObject } from './signs.ts';
import { skywayBoxesAround, type Box } from './skyways.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, districtAt, pick } from './world.ts';

// Films and floating ads on a tower, however many wall segments its shape has: most have none.
export const TOWER_AD_LIMIT = 2;
const SLOT = 23; // centres of the four tower places on a shared block

export interface TowerObject extends CatalogueEntry {
  kind: 'tower';
  x: number;
  z: number;
  rotation: number; // degrees
  variation: number; // 0..1, as for planned buildings
}
export type CityBlockObject = PlannedBlockObject | TowerObject | SpectacleObject;

export const towerReach = (t: TowerObject) => TOWER_REACH[t.family]!;

// How a district's blocks split: one great tower, a group of towers, or (the
// rest) a planned building alone. tall: 0..1, how high its towers go.
const SHARES: Record<DistrictKind, { one: number; group: number; tall: number }> = {
  downtown: { one: 0.5, group: 0.3, tall: 1 },
  neon: { one: 0.22, group: 0.48, tall: 0.85 },
  mixed: { one: 0.12, group: 0.5, tall: 0.75 },
  residential: { one: 0.02, group: 0.32, tall: 0.5 },
  industrial: { one: 0.02, group: 0.14, tall: 0.4 },
};
// what stands round the towers' feet: low buildings with shops
const PODIUMS: Partial<Record<FamilyName, number>> = {
  cluster: 0.35,
  arcade: 0.25,
  midrise: 0.25,
  galleria: 0.15,
};
const LANDMARKS = new Set<FamilyName>(['megatower', 'monolith', 'machine']);

// The towers on the block at corner (x, z); empty for a planned building alone.
export function towersAt(seed: Seed, noise: Perlin, x: number, z: number): TowerObject[] {
  const { building, district } = plannedBuildingAt(seed, noise, x, z);
  // landmarks stand alone, and the quietest blocks stay low: valleys make the
  // rest look taller
  if (LANDMARKS.has(building.family) || districtAt(noise, x, z) < district.emptyBelow) return [];
  const h = (purpose: string, i = 0) => hashFloat(seed, x, z, 'hybrid:' + purpose, i);
  const share = SHARES[district.kind];
  const roll = h('kind');
  // height: 0..1 of the family's classes
  const tower = (family: FamilyName, i: number, dx: number, dz: number, height: number): TowerObject => {
    const classes = HEIGHT_CLASSES[family].length;
    return {
      kind: 'tower',
      family,
      heightClass: Math.min(classes - 1, Math.floor(height * classes)),
      variant: Math.floor(h('variant', i) * VARIANTS),
      x: building.x + dx,
      z: building.z + dz,
      rotation: pick([0, 90, 180, 270], h('rotation', i)),
      variation: h('variation', i),
    };
  };
  if (roll < share.one) {
    const host = tower('colossus', 0, 0, 0, h('height') * share.tall);
    // Only the two stockiest classes suit these silhouettes. A local
    // minimum keeps even diagonally adjacent blocks from repeating them.
    if (host.heightClass <= 1 && landmarkSite(seed, host.x, host.z)) {
      host.landmark = h('landmark-model') < 0.5 ? 'bastion' : 'exchange';
    }
    return [host];
  }
  if (roll >= share.one + share.group) return [];
  // two to four places taken, one tower clearly the highest
  const count = 2 + Math.floor(h('count') * 3);
  const first = Math.floor(h('first') * 4);
  const out: TowerObject[] = [];
  for (let i = 0; i < count; i++) {
    // opposite corners first
    const place = (first + [0, 3, 1, 2][i]) % 4;
    const [dx, dz] = [place % 2 ? SLOT : -SLOT, place < 2 ? -SLOT : SLOT];
    const height = i === 0 ? 0.55 + 0.45 * h('height', i) : 0.6 * h('height', i);
    out.push(tower('spire', i, dx, dz, height * share.tall));
  }
  return out;
}

function landmarkSite(seed: Seed, x: number, z: number) {
  const rank = (dx: number, dz: number) =>
    hashFloat(seed, x + dx * CELL_SIZE, z + dz * CELL_SIZE, 'landmark-site');
  const here = rank(0, 0);
  if (here >= 0.1) return false;
  for (let dx = -1; dx <= 1; dx++)
    for (let dz = -1; dz <= 1; dz++) if ((dx || dz) && rank(dx, dz) <= here) return false;
  return true;
}

// The planned building of a block: a low base round towers, else its own,
// two height classes up downtown and in the neon districts.
export function cityBuildingAt(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
  towers: readonly TowerObject[],
): ReturnType<typeof plannedBuildingAt> {
  const { building, district } = plannedBuildingAt(seed, noise, x, z);
  const entry: CatalogueEntry = { ...building };
  if (towers.length) {
    let r = hashFloat(seed, x, z, 'hybrid:podium');
    for (const [family, share] of Object.entries(PODIUMS) as [FamilyName, number][]) {
      entry.family = family;
      if (r < share) break;
      r -= share;
    }
    if (building.family === 'emporium') entry.family = 'emporium';
    entry.heightClass = hashFloat(seed, x, z, 'hybrid:podium-height') < 0.5 ? 0 : 1;
    entry.towerBase = true;
  } else if (building.family !== 'emporium' && (district.kind === 'downtown' || district.kind === 'neon')) {
    entry.heightClass = Math.min(HEIGHT_CLASSES[entry.family].length - 1, entry.heightClass + 2);
  }
  return { building: { ...building, ...entry }, district };
}

// is a point inside a tower's footprint, or within margin of it?
export const insideTower = (towers: readonly TowerObject[], x: number, z: number, margin = 0) =>
  towers.some((t) => {
    const reach = towerReach(t) + margin;
    return Math.abs(x - t.x) < reach && Math.abs(z - t.z) < reach;
  });

// So that neighbours don't show the same ads, blocks choose theirs in four
// rounds, by the parity of their cell: no two of a round touch. A block looks
// at what its neighbours of earlier rounds have up, which leads back a few
// blocks at most and comes out the same in whatever order the city is built.
const round = (i: number, j: number) => (i & 1) + 2 * (j & 1);
const BLOCKS_KEPT = 4000; // about three times what is loaded
const adsUp = new WeakMap<Perlin, Map<string, ShownAd[]>>(); // by world, then block

function adsAround(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
  plans: (e: CatalogueEntry) => BuildingPlan,
): ShownAd[] {
  const own = round(Math.round(x / CELL_SIZE), Math.round(z / CELL_SIZE));
  let known = adsUp.get(noise);
  if (!known) adsUp.set(noise, (known = new Map()));
  const out: ShownAd[] = [];
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++) {
      const [nx, nz] = [x + di * CELL_SIZE, z + dj * CELL_SIZE];
      if (round(Math.round(nx / CELL_SIZE), Math.round(nz / CELL_SIZE)) >= own) continue;
      const key = `${seed},${nx},${nz}`;
      let ads = known.get(key);
      if (!ads) {
        ads = adsOf(generateCityBlock(seed, noise, nx, nz, plans));
        if (known.size >= BLOCKS_KEPT) known.delete(known.keys().next().value!); // the oldest
        known.set(key, ads);
      }
      out.push(...ads);
    }
  return out;
}

// The block at corner (x, z): the planned block's objects, and the towers with
// their signs.
export function generateCityBlock(
  seed: Seed,
  noise: Perlin,
  x: number,
  z: number,
  plans: (e: CatalogueEntry) => BuildingPlan,
): CityBlockObject[] {
  const towers = towersAt(seed, noise, x, z);
  const found = cityBuildingAt(seed, noise, x, z, towers);
  const around = adsAround(seed, noise, x, z, plans);
  const skyways = skywayBoxesAround(seed, noise, x, z, plans);
  const objects: CityBlockObject[] = generatePlannedBlock(seed, noise, x, z, plans, found, around).filter(
    (o) => o.kind !== 'sign' || !crossed(o, skyways),
  );
  const { building, district } = found;
  const spectacle = spectacleAt(seed, x, z, district.kind, building, towers, plans, [
    ...around,
    ...adsOf(objects),
  ]).filter((o) => o.kind !== 'hologram' || !holoCrossed(o, skyways));
  if (!towers.length) return [...objects, ...spectacle];

  // signs of the low building that the towers swallow
  const kept = objects.filter((o) => o.kind !== 'sign' || !insideTower(towers, o.x, o.z, 1));
  const roof = Math.max(...plans(building).tiers.map((t) => t.y1));
  const signs: SignObject[] = [];
  // one on the block, the low building's included
  const mediaWall = mayHaveMediaWall(seed, x, z) ? district.mediaWall : 0;
  const hasWall = () => [...kept, ...signs].some((o) => o.kind === 'sign' && o.mount === 'led');
  for (const [i, t] of towers.entries()) {
    // Keep the recessed glazing and exposed braces clear of wall screens.
    if (t.landmark) continue;
    // the tower's walls above the low building
    const walls = cachedSignWalls(plans(t));
    const above = (rects: readonly FacadeRect[]) =>
      rects.flatMap((r) => {
        const y0 = Math.max(r.y0, roof + 3);
        return r.y1 - y0 < 12 ? [] : [{ ...r, y0 }];
      });
    const candidates: SignObject[] = [];
    const quiet = hashFloat(seed, x, z, 'hybrid:ads', i) >= district.bigAdChance;
    // over a great crossing most towers have one
    const film = quiet ? 0 : building.family === 'emporium' ? Math.min(1, district.film * 2) : district.film;
    placeSigns(
      candidates,
      { x: t.x, z: t.z, rotation: t.rotation },
      seed,
      { ...district, film, mediaWall: hasWall() ? 0 : mediaWall },
      {
        height: walls.height,
        rects: [],
        screens: above(walls.screens),
        volumes: walls.volumes,
        crowns: walls.crowns,
        edges: walls.edges,
        neonSlots: [], // the street's signs are the low building's
      },
      [...around, ...adsOf([...kept, ...signs, ...spectacle])],
    );
    // placeSigns checks the host's own volumes. Only other towers can
    // obstruct its screens here, including when a screen is off-centre.
    const facing = new Set<number>();
    let campaigns = 0;
    let logos = 0;
    // A crown carries its company's logo, on each side.
    candidates.sort((a, b) => b.width * b.height - a.width * a.height);
    for (const s of candidates) {
      const logo = s.mount === 'logo';
      if (logo ? logos >= 4 : campaigns >= TOWER_AD_LIMIT || facing.has(s.yaw)) continue;
      if (towers.some((other) => other !== t && blockedByTower(s, other, plans(other).height))) continue;
      if (blockedByStreet(s, building) || crossed(s, skyways)) continue;
      if (spectacle.some((o) => o.kind === 'hologram' && behindHologram(s, o))) continue;
      if (
        !logo &&
        signs.some((o) => o.atlas === s.atlas && o.art === s.art && Math.cos(o.yaw - s.yaw) > 0.999)
      )
        continue;
      if (logo) logos++;
      else {
        campaigns++;
        facing.add(s.yaw);
      }
      signs.push(s);
    }
  }
  return dropOverlappingSigns([...kept, ...towers, ...signs, ...spectacle]);
}

// A sign spans a segment perpendicular to its normal. Check the full
// segment, including the corners, not just the centre of the sign.
function signExtent(s: SignObject) {
  return { x: (Math.abs(Math.cos(s.yaw)) * s.width) / 2, z: (Math.abs(Math.sin(s.yaw)) * s.width) / 2 };
}
function blockedByStreet(s: SignObject, b: PlannedBuildingObject) {
  const e = signExtent(s);
  return Math.max(Math.abs(s.x - b.x) + e.x, Math.abs(s.z - b.z) + e.z) >= CITY_BLOCK_SIZE / 2;
}
// is a road in a sign's place, or right in front of it?
function crossed(s: SignObject, roads: readonly Box[]) {
  const e = signExtent(s);
  return roads.some(
    (r) =>
      s.x + e.x + 1.5 > r.x0 &&
      s.x - e.x - 1.5 < r.x1 &&
      s.z + e.z + 1.5 > r.z0 &&
      s.z - e.z - 1.5 < r.z1 &&
      s.y + s.height / 2 > r.y0 &&
      s.y - s.height / 2 < r.y1,
  );
}
const holoCrossed = (o: HologramObject, roads: readonly Box[]) =>
  roads.some(
    (r) =>
      o.x + o.width / 2 > r.x0 &&
      o.x - o.width / 2 < r.x1 &&
      o.z + o.width / 2 > r.z0 &&
      o.z - o.width / 2 < r.z1 &&
      o.y + o.lift + o.height > r.y0 &&
      o.y < r.y1,
  );
function blockedByTower(s: SignObject, t: TowerObject, height: number) {
  if (s.y - s.height / 2 >= height) return false;
  const e = signExtent(s),
    reach = towerReach(t);
  return Math.abs(s.x - t.x) < reach + e.x && Math.abs(s.z - t.z) < reach + e.z;
}

// does a sign look straight at a hologram on its block? The two would clash.
const behindHologram = (s: SignObject, o: HologramObject) => {
  const dx = o.x - s.x;
  const dz = o.z - s.z;
  const [nx, nz] = [Math.sin(s.yaw), Math.cos(s.yaw)];
  return (
    dx * nx + dz * nz > 0 &&
    Math.abs(dx * nz - dz * nx) < (o.width + s.width) / 2 &&
    s.y + s.height / 2 > o.y &&
    s.y - s.height / 2 < o.y + o.lift + o.height
  );
};

// a catalogue plan's point in the world
function worldPoint(o: { x: number; z: number; rotation: number }, x: number, z: number) {
  const a = (o.rotation * Math.PI) / 180;
  return {
    x: o.x + x * Math.cos(a) + z * Math.sin(a),
    z: o.z - x * Math.sin(a) + z * Math.cos(a),
  };
}
// height of the roof at a point in the world
const roofAt = (plan: BuildingPlan, o: PlannedBuildingObject, x: number, z: number) =>
  plan.tiers.reduce((top, { rect, y1 }) => {
    const a = worldPoint(o, rect.x0, rect.z0);
    const b = worldPoint(o, rect.x1, rect.z1);
    const inside = (x - a.x) * (x - b.x) <= 0 && (z - a.z) * (z - b.z) <= 0;
    return inside ? Math.max(top, y1) : top;
  }, 0);
const highestTier = (plan: BuildingPlan) => plan.tiers.reduce((a, b) => (b.y1 > a.y1 ? b : a));

// The block's hologram and searchlights. A hologram stands in a tower place
// left free, among the towers, or over the roof of a building without any.
function spectacleAt(
  seed: Seed,
  x: number,
  z: number,
  district: DistrictKind,
  building: PlannedBuildingObject,
  towers: readonly TowerObject[],
  plans: (e: CatalogueEntry) => BuildingPlan,
  shown: readonly ShownAd[],
): SpectacleObject[] {
  const out: SpectacleObject[] = [];
  if (LANDMARKS.has(building.family)) return out;
  const h = (purpose: string, i = 0) => hashFloat(seed, x, z, 'spectacle:' + purpose, i);
  const chance = SPECTACLE[district];
  const low = plans(building);
  if (h('hologram') < chance.hologram) {
    let hologram = null;
    if (!towers.length) {
      const tier = highestTier(low);
      const { rect } = tier;
      const p = worldPoint(building, (rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2);
      // it turns to the viewer, so it needs its width on every side
      const room = CITY_BLOCK_SIZE / 2 - Math.max(Math.abs(p.x - building.x), Math.abs(p.z - building.z));
      hologram = hologramAt(seed, p.x, tier.y1, p.z, 2 * room - 8, shown);
    } else if (towers[0].family === 'spire') {
      const free = [0, 1, 2, 3]
        .map((i) => ({ x: building.x + (i % 2 ? SLOT : -SLOT), z: building.z + (i < 2 ? -SLOT : SLOT) }))
        .filter((p) => !insideTower(towers, p.x, p.z));
      const p = free[Math.floor(h('place') * free.length)];
      if (p) hologram = hologramAt(seed, p.x, roofAt(low, building, p.x, p.z), p.z, 2 * SLOT, shown);
    }
    if (hologram) out.push(hologram);
  }
  if (h('searchlights') < chance.searchlights) {
    const host = towers.length
      ? towers.reduce((a, b) => (plans(b).height > plans(a).height ? b : a))
      : building;
    const { rect, y1 } = highestTier(plans(host));
    const corners = [
      [rect.x0 + 2, rect.z0 + 2],
      [rect.x1 - 2, rect.z1 - 2],
    ];
    corners.forEach(([px, pz], i) =>
      out.push(searchlightAt(seed, host.x, host.z, i, { ...worldPoint(host, px, pz), y: y1 + 1 })),
    );
  }
  return out;
}
