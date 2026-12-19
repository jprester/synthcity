import { describe, expect, it } from 'vitest';
import { launchAssets, MODELS } from '../src/assets/manifest.ts';
import { labSettings, type UserSettings } from '../src/settings.ts';

function keys(overrides: Partial<UserSettings> = {}) {
  const { textures, models } = launchAssets({ worldSeed: 9746, cinematic: true, ...overrides });
  return {
    textures: textures.map((t) => t.key),
    models: models.map((m) => m.key),
  };
}

describe('launch asset selection', () => {
  it('keeps city signs and traffic without the legacy catalogue or unused skies', () => {
    const { textures, models } = keys();
    expect(models.filter((k) => !k.startsWith('car_'))).toEqual(['spinner', 'spinner_windows']);
    expect(models).toContain('car_08');
    expect(textures.filter((k) => k.startsWith('ads_'))).toEqual([
      'ads_neon',
      'ads_posters',
      'ads_screens',
      'ads_videos',
    ]);
    expect(textures.some((k) => /building|storefront|sky_|smoke|spotlight|roof_panels/.test(k))).toBe(false);
    expect(textures).toContain('env_night');
  });

  it('loads shop interiors only for planned city streets', () => {
    expect(keys().textures).toContain('shop_rooms');
    expect(keys({ architecture: 'legacy' }).textures).not.toContain('shop_rooms');
    expect(keys({ scene: 'architecture-lab' }).textures).not.toContain('shop_rooms');
  });

  it('loads the selected glass only and no cockpit in freeroam', () => {
    const simple = keys().textures;
    expect(simple).toContain('env_night_windshield');
    expect(simple).not.toContain('spinner_windows_rough');
    const advanced = keys({ windshieldShader: 'advanced' }).textures;
    expect(advanced).toEqual(
      expect.arrayContaining(['spinner_windows_norm', 'spinner_windows_rough', 'spinner_windows_trans']),
    );
    expect(advanced).not.toContain('env_night_windshield');
    const free = keys({ mode: 'freeroam' });
    expect([...free.models, ...free.textures].some((k) => /spinner|windshield/.test(k))).toBe(false);
  });

  it('preserves the original catalogue and chooses the right sky for classic and day', () => {
    const legacy = keys({ architecture: 'legacy', cinematic: false });
    expect(legacy.models).toEqual(MODELS.map((m) => m.key));
    expect(legacy.textures).toEqual(
      expect.arrayContaining([
        'sky_night',
        'building_13_surface',
        'mega_building_01_em',
        'roof_panels',
        'ads_large_05',
      ]),
    );
    expect(legacy.textures).toEqual(expect.arrayContaining(['ground', 'ground_em']));
    for (const settings of [{}, { cinematic: false }, { environment: 'day' }] as const) {
      expect(keys(settings).textures.filter((k) => k.startsWith('ground'))).toEqual([]);
    }
    expect(legacy.textures).not.toContain('sky_day');
    const day = keys({ environment: 'day' }).textures;
    expect(day).toContain('sky_day');
    expect(day).not.toContain('sky_night');
  });

  it('isolates the lab and loads only the requested comparison building', () => {
    const lab = (params: string) =>
      keys({ scene: 'architecture-lab', mode: 'freeroam', lab: labSettings(new URLSearchParams(params)) });
    expect(lab('traffic=0')).toEqual({ models: [], textures: ['env_night'] });
    const reference = lab('traffic=0&reference=legacy');
    expect(reference.models).toEqual(['skyscraper_01']);
    expect(reference.textures.filter((k) => k.startsWith('building'))).toEqual([
      'building_01',
      'building_01_em',
      'building_01_surface',
    ]);
    expect(reference.textures).toContain('roof_panels');
    expect(lab('').models).toContain('car_01');
  });
});
