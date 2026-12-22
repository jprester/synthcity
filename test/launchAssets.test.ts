import { describe, expect, it } from 'vitest';
import { launchAssets } from '../src/assets/manifest.ts';
import { labSettings, type UserSettings } from '../src/settings.ts';

function keys(overrides: Partial<UserSettings> = {}) {
  const { textures } = launchAssets({ worldSeed: 9746, ...overrides });
  return textures.map((t) => t.key);
}

describe('launch asset selection', () => {
  it('loads the city signs', () => {
    const textures = keys();
    expect(textures.filter((k) => k.startsWith('ads_'))).toEqual([
      'ads_neon',
      'ads_posters',
      'ads_screens',
      'ads_billboards',
      'ads_logos',
      'ads_lightshow',
      'ads_videos',
    ]);
    expect(textures).toContain('env_night');
  });

  it('loads shop interiors only for the city', () => {
    expect(keys()).toContain('shop_rooms');
    expect(keys({ scene: 'architecture-lab' })).not.toContain('shop_rooms');
  });

  it('isolates the lab', () => {
    const lab = (params: string) =>
      keys({ scene: 'architecture-lab', mode: 'freeroam', lab: labSettings(new URLSearchParams(params)) });
    expect(lab('traffic=0')).toEqual(['env_night']);
  });
});
