// Every texture and model the game loads, keyed by the name code uses with
// AssetManager.getTexture/getModel. Files are relative to public/assets/.
//
// To add an asset, add an entry here; materials that use it are created in
// AssetManager.createMaterials. Entries load in list order.

import { hashFloat } from '../hash.ts';
import type { UserSettings } from '../settings.ts';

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
  rotateY?: number; // radians, baked into the geometry
}

const pad = (n: number) => String(n).padStart(2, '0');
// ids '01'..'NN'
const ids = (count: number) => Array.from({ length: count }, (_, i) => pad(i + 1));

export const TEXTURES: TextureEntry[] = [
  { key: 'sky_night', file: 'textures/sky_night.jpg', srgb: true, equirect: true },
  { key: 'sky_day', file: 'textures/sky_day.jpg', srgb: true, equirect: true },
  { key: 'env_night', file: 'textures/environment_night.jpg', equirect: true },
  { key: 'env_night_windshield', file: 'textures/environment_night_windshield.jpg', equirect: true },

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
];

export const MODELS: ModelEntry[] = [
  // the player's car; the OBJs face +x, the game expects -z
  { key: 'spinner', file: 'models/spinner.obj', rotateY: -Math.PI / 2 },
  { key: 'spinner_windows', file: 'models/spinner_windows.obj', rotateY: -Math.PI / 2 },

  // traffic
  ...ids(8).map((id) => ({ key: `car_${id}`, file: `models/car_${id}.obj` })),
];

// A launch fixes the scene, camera and environment until the next reload.
// Keep manifest order so the materials that survive retain their relative order.
export function launchAssets(settings: UserSettings): {
  textures: TextureEntry[];
  models: ModelEntry[];
  streetSeed: number;
  standaloneRoads: boolean;
} {
  const lab = settings.scene === 'architecture-lab';
  const traffic = !lab || settings.lab?.traffic === true;
  const drive = settings.mode !== 'freeroam';
  const advanced = settings.windshieldShader === 'advanced';
  const sky = settings.environment === 'day' ? 'sky_day' : settings.cinematic ? null : 'sky_night';

  const streetSeed = 1000 * hashFloat(settings.worldSeed, 'street-lights');
  const textures = TEXTURES.filter(({ key }) => {
    if (key === 'shop_rooms') return !lab;
    if (key.startsWith('sky_')) return key === sky;
    if (key === 'env_night_windshield') return drive && !advanced;
    if (key === 'spinner_windows_trans' || key === 'spinner_windows_rough') return drive && advanced;
    if (key.startsWith('spinner_')) return drive;
    if (key === 'cars' || key === 'cars_em') return traffic;
    if (key === 'env_night') return true;
    return !lab; // the ad atlases
  });
  const models = MODELS.filter(({ key }) => {
    if (key === 'spinner' || key === 'spinner_windows') return drive;
    return traffic; // the cars
  });
  return { textures, models, streetSeed, standaloneRoads: sky !== null };
}
