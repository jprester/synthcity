// Pure generation of one city block: returns plain data describing every
// object, with no three.js objects. GeneratorItem_CityBlock turns it into
// meshes.
//
// Perlin noise only decides the district (low frequency). Every per-lot choice
// (variant, rotation, height, material, extras) is an independent hash of
// (seed, lot position, purpose).
//
// Objects are listed in the order the builder must create them, because mesh
// creation order breaks ties in three.js render sorting.

import { landmarkAt, serviceShaft, type StructurePlacement } from './architecture.ts';
import { hashFloat, hashRandom } from '../hash.ts';
import type { Random, Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';
import { CITY_BLOCK_SIZE, ROAD_WIDTH, CELL_SIZE, districtAt, pick } from './world.ts';
import { districtStyleAt } from './districts.ts';
import { FACADES, dropOverlappingSigns, placeSigns } from './signs.ts';
import { hologramAt } from './holograms.ts';
import type { HologramObject } from './holograms.ts';
import type { SignObject } from './signs.ts';
import type { DistrictStyle } from './districts.ts';

// Model and material names are asset keys (AssetManager).
interface Placed {
  model: string;
  material: string;
  x: number;
  z: number;
}

// a building; collides
export interface BuildingObject extends Placed {
  kind: 'building';
  rotation: number; // degrees about y
  scaleY: number;
  parts?: BuildingPart[]; // extra meshes in other materials (beacons), with the building's transform; no collision
}

export interface BuildingPart {
  model: string;
  material: string;
}

// storefronts and tramway at a road crossing; collides
export interface StorefrontObject extends Placed {
  kind: 'storefront';
}

export interface GroundObject extends Placed {
  kind: 'ground';
}

// Thin vertical light bars up one face of an s_05 tower (the beams of the
// original tower ad model, ads_s_05_01), in a hologram material. Placed like the
// original ad: the building's position and height scale, rotation negated.
export interface LightBarsObject extends Placed {
  kind: 'lightbars';
  rotation: number; // degrees about y (applied negated, like the original)
  scaleY: number;
}

// a spinning rooftop sign
export interface TopperObject extends Placed {
  kind: 'topper';
  y: number;
  scale: number;
  spin: number; // radians per 60 Hz frame
}

export interface SmokeObject extends Placed {
  kind: 'smoke';
  y: number;
  scale: number;
  scaleY: number;
  phase: number;
}

export interface SpotlightObject extends Placed {
  kind: 'spotlight';
  y: number;
  scale: number;
  phase: number;
}

export type BlockObject =
  | StructurePlacement
  | BuildingObject
  | StorefrontObject
  | GroundObject
  | SignObject
  | LightBarsObject
  | TopperObject
  | HologramObject
  | SmokeObject
  | SpotlightObject;

export interface BlockOptions {
  seed: Seed;
  noise: Perlin; // district noise for the seed (createDistrictNoise)
  x: number; // block corner, a multiple of CELL_SIZE
  z: number;
  architecture?: boolean;
  spotLights?: boolean; // whether the environment has rooftop spotlights
  style?: DistrictStyle; // override the district kind (tests)
}

const BUILDING_MATERIALS = [
  'building_01',
  'building_02',
  'building_03',
  'building_04',
  'building_05',
  'building_07',
];
const BIG_BUILDING_MATERIALS = ['building_01', 'building_02', 'building_03', 'building_04', 'building_05'];
const RARE_BUILDING_MATERIALS = ['building_06', 'building_08', 'building_09', 'building_10'];
// Commercial towers (scripts/assets/generate_towers.mjs, after the user's
// earlier Blender buildings): tall lot buildings for s_03 lots in some
// districts, with their beacons. They take building_05 and its lit-panel
// variants.
const COMMERCIAL_MODELS: Record<string, BuildingPart[]> = {
  commercial_06: [],
  commercial_07: [{ model: 'commercial_07_lights', material: 'beacon_red' }],
  commercial_08: [{ model: 'commercial_08_lights', material: 'beacon_red' }],
  commercial_09: [{ model: 'commercial_09_lights', material: 'beacon_red' }],
};
// sign chances on the generated highrises and skyscrapers, relative to the
// district's (so a big lot carries about as many signs as with s_04/s_05)
const GENERATED_SIGNS = { banner: 0.45, poster: 0.66, neon: 0.5 };
const COMMERCIAL_MATERIALS = ['building_05', 'building_11', 'building_12', 'building_13'];
const STOREFRONT_MATERIALS = ['storefronts', 'building_02', 'building_03', 'building_07'];
const ROTATIONS = [0, 90, 180, 270];
const MEGA_MODELS = ['mega_01', 'mega_02', 'mega_03', 'mega_04', 'mega_05', 'mega_06'];

export const ADVERT_MATERIALS_LARGE = [
  'ads_large_01',
  'ads_large_02',
  'ads_large_03',
  'ads_large_04',
  'ads_large_05',
];
const TOPPER_MODELS = [
  'topper_01',
  'topper_02',
  'topper_03',
  'topper_04',
  'topper_05',
  'topper_06',
  'topper_07',
  'topper_08',
  'topper_09',
];
const SMOKE_MATERIALS = ['smoke_01', 'smoke_02', 'smoke_03'];
const SPOTLIGHT_MATERIALS = ['spotlight_01', 'spotlight_02', 'spotlight_03', 'spotlight_04'];

export function generateBlock({
  seed,
  noise,
  x,
  z,
  spotLights = true,
  style,
  architecture = false,
}: BlockOptions): BlockObject[] {
  const objects: BlockObject[] = [];
  const h = (lx: number, lz: number, purpose: string) => hashFloat(seed, lx, lz, purpose);

  const typeNoise = districtAt(noise, x, z);
  const district = style ?? districtStyleAt(noise, x, z);

  const campus = architecture ? landmarkAt(seed, x, z, district.kind) : [];
  // rare mega building
  if (
    !campus.length &&
    typeNoise < district.megaBelow &&
    x % (CELL_SIZE * 6) == 0 &&
    z % (CELL_SIZE * 6) == 0
  ) {
    const lotX = x + CITY_BLOCK_SIZE / 2;
    const lotZ = z + CITY_BLOCK_SIZE / 2;
    // don't place too close to path of player car
    if (!(lotX < 128 && lotX > -128)) {
      objects.push({
        kind: 'building',
        model: pick(MEGA_MODELS, h(lotX, lotZ, 'mega-variant')),
        material: 'mega_building_01',
        x: lotX,
        z: lotZ,
        rotation: pick(ROTATIONS, h(lotX, lotZ, 'mega-rotation')),
        scaleY: 0.75 + h(lotX, lotZ, 'mega-height') * 0.25,
      });
    }
  }

  if (campus.length) {
    objects.push(...campus);
    const anchor = campus[0];
    if (anchor.model === 'refinery') {
      for (const side of [-1, 1]) {
        const px = anchor.x + side * 42 * Math.cos(anchor.yaw) - 32 * Math.sin(anchor.yaw);
        const pz = anchor.z - side * 42 * Math.sin(anchor.yaw) - 32 * Math.cos(anchor.yaw);
        objects.push(smoke(px, 347 * anchor.scaleY, pz, hashRandom(seed, x, z, side, 'refinery-vapour')));
      }
    }
  } else if (typeNoise < district.emptyBelow) {
    // nothing
  } else if (typeNoise < district.smallBelow) {
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const lotX = x + i * (CITY_BLOCK_SIZE / 2) + CITY_BLOCK_SIZE / 4;
        const lotZ = z + j * (CITY_BLOCK_SIZE / 2) + CITY_BLOCK_SIZE / 4;
        smallLot(objects, seed, noise, lotX, lotZ, spotLights, district);
      }
    }
  } else {
    bigLot(
      objects,
      seed,
      x + CITY_BLOCK_SIZE / 2,
      z + CITY_BLOCK_SIZE / 2,
      typeNoise > district.towerAbove,
      district,
    );
  }

  objects.push({
    kind: 'ground',
    model: 'ground',
    material: 'ground',
    x: x + CITY_BLOCK_SIZE / 2,
    z: z + CITY_BLOCK_SIZE / 2,
  });

  // storefronts and tramways
  if (x % (CELL_SIZE * 2) == 0 && z % (CELL_SIZE * 2) == 0) {
    objects.push({
      kind: 'storefront',
      model: 'storefronts',
      material: pick(STOREFRONT_MATERIALS, h(x, z, 'storefront')),
      x: x + CITY_BLOCK_SIZE + ROAD_WIDTH / 2,
      z: z + CITY_BLOCK_SIZE + ROAD_WIDTH / 2,
    });
  }

  if (architecture && !campus.length && district.kind !== 'mixed') {
    const signs = objects.filter((o) => o.kind === 'sign');
    for (const b of objects.filter((o) => o.kind === 'building')) {
      const shaft = serviceShaft(seed, b, signs);
      if (shaft) objects.push(shaft);
    }
  }
  return dropOverlappingSigns(objects);
}

function smallLot(
  objects: BlockObject[],
  seed: Seed,
  noise: Perlin,
  lotX: number,
  lotZ: number,
  spotLights: boolean,
  district: DistrictStyle,
): void {
  const h = (purpose: string) => hashFloat(seed, lotX, lotZ, purpose);

  const rotation = pick(ROTATIONS, h('rotation'));
  const scale = (0.75 + h('height') * 0.45) * district.heightScale;
  const variant = Math.floor(h('variant') * 3) + 1; // 1..3

  const typeNoise = districtAt(noise, lotX, lotZ);
  let group;
  if (typeNoise < district.groupBounds[0]) group = 1;
  else if (typeNoise < district.groupBounds[1]) group = 2;
  else group = 3;

  // some districts put a commercial building on s_03 lots
  const commercial = group == 3 && h('commercial') < district.commercialChance;
  const model = commercial
    ? pick(Object.keys(COMMERCIAL_MODELS), h('commercial-variant'))
    : 's_0' + group + '_0' + variant;
  // height of toppers and smoke: above the s_03 roofs, or the commercial building's top
  const roof = commercial ? FACADES[model].height + 10 : 190;

  let topper = false;
  if (group == 3) {
    // topper (the old noise threshold hit about 6% of these lots)
    topper = h('topper') < district.topperChance;
    // spotlight: sized for the s_03_03 roof
    if (spotLights && model == 's_03_03' && h('spotlight') < district.spotlightChance && !topper) {
      objects.push(spotlight(lotX, 160 * scale, lotZ, hashRandom(seed, lotX, lotZ, 'spotlight-look')));
    }
  }

  // no ads in the district's quiet band
  const band = district.noAdsBand;
  const inQuietBand = band !== null && typeNoise > band[0] && typeNoise < band[1];
  const hasAds = !inQuietBand && h('ad-chance') < district.smallAdChance;

  // a hologram projection takes the roof instead of a topper
  const hologram = group == 3 && hasAds && h('hologram') < district.hologramChance;
  if (hologram) {
    objects.push(hologramAt(seed, lotX, FACADES[model].height * scale, lotZ));
  } else if (topper && hasAds) {
    objects.push(topperAt(lotX, roof * scale, lotZ, hashRandom(seed, lotX, lotZ, 'topper-look')));
  }

  if (h('smoke') < district.smokeChance) {
    objects.push(smoke(lotX, roof * scale, lotZ, hashRandom(seed, lotX, lotZ, 'smoke-look')));
  }

  const building: BuildingObject = {
    kind: 'building',
    model,
    material: pick(commercial ? COMMERCIAL_MATERIALS : BUILDING_MATERIALS, h('material')),
    x: lotX,
    z: lotZ,
    rotation,
    scaleY: scale,
  };
  if (commercial && COMMERCIAL_MODELS[model].length) building.parts = COMMERCIAL_MODELS[model];
  objects.push(building);

  if (hasAds) placeSigns(objects as SignObject[], building, seed, district);
}

function bigLot(
  objects: BlockObject[],
  seed: Seed,
  lotX: number,
  lotZ: number,
  isTower: boolean,
  district: DistrictStyle,
): void {
  const h = (purpose: string) => hashFloat(seed, lotX, lotZ, purpose);

  const variant = Math.floor(h('variant') * 3) + 1; // 1..3
  const rare = h('rare-material') < 0.1;
  const material = pick(rare ? RARE_BUILDING_MATERIALS : BIG_BUILDING_MATERIALS, h('material'));
  const rotation = pick(ROTATIONS, h('rotation'));
  const scale = (1 + h('height') * 0.5) * district.heightScale;

  // the generated highrises and skyscrapers (scripts/assets/generate_towers.mjs),
  // or the original s_04 big blocks and s_05 towers
  const generated = district.generatedBigLots;
  const model = generated
    ? (isTower ? 'skyscraper_0' : 'highrise_0') + variant
    : (isTower ? 's_05_0' : 's_04_0') + variant;
  const building: BuildingObject = {
    kind: 'building',
    model,
    material,
    x: lotX,
    z: lotZ,
    rotation,
    scaleY: scale,
  };
  if (generated) building.parts = [{ model: model + '_lights', material: 'beacon_red' }];
  objects.push(building);

  // the light bars sit on the s_05 model's +x face, turned by the negated rotation
  let barsFace: [number, number] | null = null;
  if (isTower && !generated && h('light-bars') < district.lightBarChance) {
    const a = (-rotation * Math.PI) / 180;
    barsFace = [Math.cos(a), -Math.sin(a)];
    objects.push({
      kind: 'lightbars',
      model: 'light_bars',
      material: pick(ADVERT_MATERIALS_LARGE, h('light-bars-material')),
      x: lotX,
      z: lotZ,
      rotation,
      scaleY: scale,
    });
  }

  // maybe have ads (the old parity test came out true for about 55%)
  // skyscrapers without the ads roll still get banners. The generated
  // buildings' clean walls take more signs than s_04/s_05 did; scale their
  // chances back to the same number per lot.
  const signStyle = generated
    ? {
        ...district,
        bannerChance: district.bannerChance * GENERATED_SIGNS.banner,
        posterChance: district.posterChance * GENERATED_SIGNS.poster,
        neonSigns: district.neonSigns * GENERATED_SIGNS.neon,
      }
    : district;
  placeSigns(objects as SignObject[], building, seed, signStyle, h('ads') >= district.bigAdChance, barsFace);
}

function topperAt(x: number, y: number, z: number, random: Random): TopperObject {
  const material = pick(ADVERT_MATERIALS_LARGE, random());
  const model = pick(TOPPER_MODELS, random());
  const scale = 0.8 + random();
  const spin = random() <= 0.5 ? random() * 0.01 : -random() * 0.01;
  return { kind: 'topper', model, material, x, y, z, scale, spin };
}

function smoke(x: number, y: number, z: number, random: Random): SmokeObject {
  const material = pick(SMOKE_MATERIALS, random());
  const scale = 1 + random() * 8;
  const scaleY = scale * (1 + random() * 0.5);
  const phase = random() * 7;
  return { kind: 'smoke', model: 'smoke', material, x, y, z, scale, scaleY, phase };
}

function spotlight(x: number, y: number, z: number, random: Random): SpotlightObject {
  const material = pick(SPOTLIGHT_MATERIALS, random());
  const scale = 10 + random() * 10;
  const phase = random() * 7;
  return { kind: 'spotlight', model: 'spotlight', material, x, y, z, scale, phase };
}
