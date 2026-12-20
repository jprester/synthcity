import { describe, expect, it } from 'vitest';
import { launchAssets } from '../src/assets/manifest.ts';
import { labSettings, type UserSettings } from '../src/settings.ts';

function keys(overrides: Partial<UserSettings> = {}) {
  const { textures, models } = launchAssets({ worldSeed: 9746, cinematic: true, ...overrides });
  return {
    textures: textures.map((t) => t.key),
    models: models.map((m) => m.key),
  };
}

describe('launch asset selection', () => {
  it('loads the city signs and traffic, and no sky it does not show', () => {
    const { textures, models } = keys();
    expect(models.filter((k) => !k.startsWith('car_'))).toEqual(['spinner', 'spinner_windows']);
    expect(models).toContain('car_08');
    expect(textures.filter((k) => k.startsWith('ads_'))).toEqual([
      'ads_neon',
      'ads_posters',
      'ads_screens',
      'ads_videos',
    ]);
    expect(textures.some((k) => k.startsWith('sky_'))).toBe(false);
    expect(textures).toContain('env_night');
  });

  it('loads shop interiors only for the city', () => {
    expect(keys().textures).toContain('shop_rooms');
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

  it('chooses the right sky for classic and day', () => {
    const skies = (settings: Partial<UserSettings>) =>
      keys(settings).textures.filter((k) => k.startsWith('sky_'));
    expect(skies({ cinematic: false })).toEqual(['sky_night']);
    expect(skies({ environment: 'day' })).toEqual(['sky_day']);
  });

  it('isolates the lab', () => {
    const lab = (params: string) =>
      keys({ scene: 'architecture-lab', mode: 'freeroam', lab: labSettings(new URLSearchParams(params)) });
    expect(lab('traffic=0')).toEqual({ models: [], textures: ['env_night'] });
    expect(lab('').models).toContain('car_01');
  });
});
