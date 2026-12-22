// Every texture the game loads, keyed by the name code uses with
// AssetManager.getTexture. Files are relative to public/assets/.
//
// To add an asset, add an entry here; materials that use it are created in
// AssetManager.createMaterials. Entries load in list order.

import { hashFloat } from '../hash.ts';
import type { UserSettings } from '../settings.ts';

export interface TextureEntry {
  key: string;
  file: string;
  srgb?: boolean; // colour data in sRGB (other maps are read as linear)
  equirect?: boolean; // equirectangular environment map, sampled with linear magnification
  tiled?: boolean; // repeats across the surface (RepeatWrapping) with anisotropic filtering
  anisotropic?: boolean; // anisotropic filtering without repeating (atlases seen at an angle)
  video?: string; // a looping, muted video instead of an image: file is the preferred source, this the fallback
}

export const TEXTURES: TextureEntry[] = [
  { key: 'env_night', file: 'textures/environment_night.jpg', equirect: true },

  { key: 'shop_rooms', file: 'architecture/shops.webp', srgb: true, anisotropic: true },

  // ad art atlases, built by scripts/assets/build_ad_atlases.py (entries in src/assets/adAtlases.json)
  { key: 'ads_neon', file: 'textures/ads_neon.webp', anisotropic: true, srgb: true },
  { key: 'ads_posters', file: 'textures/ads_posters.webp', anisotropic: true, srgb: true },
  { key: 'ads_screens', file: 'textures/ads_screens.webp', anisotropic: true, srgb: true },
  { key: 'ads_billboards', file: 'textures/ads_billboards.webp', anisotropic: true, srgb: true },
  { key: 'ads_logos', file: 'textures/ads_logos.webp', anisotropic: true, srgb: true },
  { key: 'ads_lightshow', file: 'textures/ads_lightshow.webp', anisotropic: true, srgb: true },
  {
    key: 'ads_videos',
    file: 'textures/ads_videos.webm', // VP9
    video: 'textures/ads_videos.mp4', // H.264, for browsers without VP9
    anisotropic: true,
    srgb: true,
  },
];

// A launch fixes the scene until the next reload.
// Keep manifest order so the materials that survive retain their relative order.
export function launchAssets(settings: UserSettings): {
  textures: TextureEntry[];
  streetSeed: number;
} {
  const lab = settings.scene === 'architecture-lab';
  const streetSeed = 1000 * hashFloat(settings.worldSeed, 'street-lights');
  const textures = TEXTURES.filter(({ key }) => {
    if (key === 'shop_rooms') return !lab;
    if (key === 'env_night') return true;
    return !lab; // the ad atlases
  });
  return { textures, streetSeed };
}
