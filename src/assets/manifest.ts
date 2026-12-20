// Every texture and model the game loads, keyed by the name code uses with
// AssetManager.getTexture/getModel. Files are relative to public/assets/.
//
// To add an asset, add an entry here; materials that use it are created in
// AssetManager.createMaterials. Entries load in list order.

import { hashFloat } from '../hash.ts';
import { isModelCity, type UserSettings } from '../settings.ts';

export interface TextureEntry {
  key: string;
  file: string;
  srgb?: boolean; // colour data in sRGB (only the skies; other maps are read as linear, like the original)
  equirect?: boolean; // equirectangular sky or environment map, sampled with linear magnification
  tiled?: boolean; // repeats across the surface (RepeatWrapping) with anisotropic filtering
  repeat?: number; // repeats this many times per UV unit (RepeatWrapping, no anisotropy)
  anisotropic?: boolean; // anisotropic filtering without repeating (atlases seen at an angle)
  video?: string; // a looping, muted video instead of an image: file is the preferred source, this the fallback
}

export interface ModelEntry {
  key: string;
  file: string; // OBJ; the first mesh's geometry is used
  collides?: boolean; // build a BVH for Collider (computeBoundsTree)
  rotateY?: number; // radians, baked into the geometry
}

const pad = (n: number) => String(n).padStart(2, '0');
// ids '01'..'NN'
const ids = (count: number) => Array.from({ length: count }, (_, i) => pad(i + 1));

function facadeTextures(key: string): TextureEntry[] {
  return [
    { key, file: `textures/${key}.jpg`, tiled: true },
    { key: key + '_em', file: `textures/${key}_em.webp`, tiled: true },
    { key: key + '_surface', file: `textures/${key}_surface.webp`, tiled: true },
  ];
}

export const TEXTURES: TextureEntry[] = [
  { key: 'sky_night', file: 'textures/sky_night.jpg', srgb: true, equirect: true },
  { key: 'sky_day', file: 'textures/sky_day.jpg', srgb: true, equirect: true },
  { key: 'env_night', file: 'textures/environment_night.jpg', equirect: true },
  { key: 'env_night_windshield', file: 'textures/environment_night_windshield.jpg', equirect: true },

  { key: 'ground', file: 'textures/ground.jpg' },
  { key: 'ground_em', file: 'textures/ground_em.jpg' },

  // the player's car
  { key: 'spinner_interior', file: 'textures/0QuazDeckardCarLowpoly_interior_BaseColor.webp' },
  { key: 'spinner_interior_norm', file: 'textures/0QuazDeckardCarLowpoly_interior_Normal.webp' },
  { key: 'spinner_interior_em', file: 'textures/0QuazDeckardCarLowpoly_interior_Emissive.webp' },
  { key: 'spinner_interior_ao', file: 'textures/0QuazDeckardCarLowpoly_interior_AmbientOcclusion.webp' },
  { key: 'spinner_exterior', file: 'textures/0QuazDeckardCarLowpoly_car_BaseColor.webp' },
  { key: 'spinner_windows_norm', file: 'textures/rain_normal_1024.jpg', repeat: 2.5 },
  { key: 'spinner_windows_rough', file: 'textures/smudges2_1024.jpg', repeat: 2.5 },
  { key: 'spinner_windows_trans', file: 'textures/smudges_inverted_1024.jpg', repeat: 2.5 },

  // traffic
  { key: 'cars', file: 'textures/cars.jpg' },
  { key: 'cars_em', file: 'textures/cars_em.jpg' },

  { key: 'shop_rooms', file: 'architecture/shops.webp', srgb: true, anisotropic: true },
  { key: 'roof_panels', file: 'textures/roof_panels.jpg', tiled: true },
  { key: 'storefronts', file: 'textures/storefronts_02.jpg', tiled: true },
  { key: 'storefronts_em', file: 'textures/storefronts_02_em.jpg', tiled: true },
  ...facadeTextures('mega_building_01'),
  ...ids(13).flatMap((id) => facadeTextures('building_' + id)),

  // ad art atlases, built by scripts/assets/build_ad_atlases.py (entries in src/assets/adAtlases.json)
  { key: 'ads_neon', file: 'textures/ads_neon.webp', anisotropic: true, srgb: true },
  { key: 'ads_posters', file: 'textures/ads_posters.webp', anisotropic: true, srgb: true },
  { key: 'ads_screens', file: 'textures/ads_screens.webp', anisotropic: true, srgb: true },
  {
    key: 'ads_videos',
    file: 'textures/ads_videos.webm', // VP9
    video: 'textures/ads_videos.mp4', // H.264, for browsers without VP9
    anisotropic: true,
    srgb: true,
  },
  ...ids(5).map((id) => ({ key: `ads_large_${id}`, file: `textures/ads_large_${id}.jpg` })),
  ...ids(3).map((id) => ({ key: `smoke_${id}`, file: `textures/smoke_${id}.jpg` })),
  ...ids(4).map((id) => ({ key: `spotlight_${id}`, file: `textures/spotlight_${id}.jpg` })),
];

// small building variants s_01..s_03 (lots), s_04 (big blocks), s_05 (towers)
const BUILDINGS = ['01', '02', '03', '04', '05'].flatMap((group) =>
  ids(3).map((variant) => `s_${group}_${variant}`),
);

const COMMERCIAL_MODELS = ['06', '07', '08', '09'].map((id) => `commercial_${id}`);
const GENERATED_BIG = ['highrise', 'skyscraper'].flatMap((name) => ids(3).map((id) => `${name}_${id}`));

export const MODELS: ModelEntry[] = [
  // the player's car; the OBJs face +x, the game expects -z
  { key: 'spinner', file: 'models/spinner.obj', rotateY: -Math.PI / 2 },
  { key: 'spinner_windows', file: 'models/spinner_windows.obj', rotateY: -Math.PI / 2 },

  { key: 'storefronts', file: 'models/storefronts.obj', collides: true },
  ...BUILDINGS.map((key) => ({ key, file: `models/${key}.obj`, collides: true })),
  ...ids(6).map((id) => ({ key: `mega_${id}`, file: `models/mega_${id}.obj`, collides: true })),

  // rooftop holograms (the original's flat ad-panel toppers 10-12 are gone)
  ...ids(9).map((id) => ({ key: `topper_${id}`, file: `models/topper_${id}.obj` })),
  ...ids(8).map((id) => ({ key: `car_${id}`, file: `models/car_${id}.obj` })),
  { key: 'spotlight', file: 'models/spotlight.obj' },
  // vertical light bars up s_05 towers (the original tower ad model's beams)
  { key: 'light_bars', file: 'models/light_bars.obj' },

  // commercial towers and their beacons, generated by scripts/assets/generate_towers.mjs
  ...COMMERCIAL_MODELS.map((key) => ({ key, file: `models/${key}.obj`, collides: true })),
  ...['07', '08', '09'].map((id) => ({
    key: `commercial_${id}_lights`,
    file: `models/commercial_${id}_lights.obj`,
  })),
  // highrises and skyscrapers for big lots outside 'mixed', generated the same way
  ...GENERATED_BIG.map((key) => ({ key, file: `models/${key}.obj`, collides: true })),
  ...GENERATED_BIG.map((key) => ({ key: `${key}_lights`, file: `models/${key}_lights.obj` })),
];

// the tower models of src/generation/hybridCity.ts, and their beacons
const HYBRID_TOWERS = /^(s_0[345]|commercial|highrise|skyscraper)_/;

// A launch fixes the scene, camera and environment until the next reload.
// Keep manifest order so the materials that survive retain their relative order.
export function launchAssets(settings: UserSettings): {
  textures: TextureEntry[];
  models: ModelEntry[];
  streetSeed?: number;
  standaloneRoads: boolean;
} {
  const lab = settings.scene === 'architecture-lab';
  const legacy = !lab && isModelCity(settings.architecture);
  const hybrid = !lab && settings.architecture === 'hybrid';
  const reference = lab && settings.lab?.reference === 'legacy';
  const traffic = !lab || settings.lab?.traffic === true;
  const drive = settings.mode !== 'freeroam';
  const advanced = settings.windshieldShader === 'advanced';
  const sky = settings.environment === 'day' ? 'sky_day' : settings.cinematic ? null : 'sky_night';

  const streetSeed = !isModelCity(settings.architecture)
    ? 1000 * hashFloat(settings.worldSeed, 'street-lights')
    : undefined;
  const textures = TEXTURES.filter(({ key }) => {
    if (key === 'shop_rooms') return !lab && !legacy;
    if (key.startsWith('sky_')) return key === sky;
    if (key === 'env_night_windshield') return drive && !advanced;
    if (key === 'spinner_windows_trans' || key === 'spinner_windows_rough') return drive && advanced;
    if (key.startsWith('spinner_')) return drive;
    if (key === 'cars' || key === 'cars_em') return traffic;
    if (key === 'ground' || key === 'ground_em') return streetSeed === undefined;
    if (key === 'env_night') return true;
    if (reference && (key === 'roof_panels' || key.startsWith('building_01'))) return true;
    if (legacy || (hybrid && key.startsWith('building_'))) return true;
    return !lab && ['ads_neon', 'ads_posters', 'ads_screens', 'ads_videos'].includes(key);
  });
  const models = MODELS.filter(({ key }) => {
    if (key === 'spinner' || key === 'spinner_windows') return drive;
    if (key.startsWith('car_')) return traffic;
    if (hybrid && HYBRID_TOWERS.test(key)) return true;
    return legacy || (reference && key === 'skyscraper_01');
  });
  return { textures, models, streetSeed, standaloneRoads: sky !== null };
}
