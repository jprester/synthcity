// The listener's volumes, kept between visits.

const key = 'synthcity.sound.v1';

export interface SoundPreferences {
  muted: boolean;
  music: number; // 0..1
  city: number;
}

const DEFAULTS: SoundPreferences = { muted: false, music: 0.8, city: 0.85 };

const level = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;

export function soundPreferences(saved: unknown): SoundPreferences {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<SoundPreferences>;
  return {
    muted: s.muted === true,
    music: level(s.music, DEFAULTS.music),
    city: level(s.city, DEFAULTS.city),
  };
}

export function loadSound(): SoundPreferences {
  try {
    return soundPreferences(JSON.parse(localStorage.getItem(key) ?? '{}'));
  } catch {
    return soundPreferences({});
  }
}

export function saveSound(prefs: SoundPreferences): void {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* Private browsing can block storage. */
  }
}
