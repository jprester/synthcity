// Pixel budgets cap total render work on large or high-DPI displays.
export const profiles = {
  performance: { fps: 30, dpr: 1, pixels: 1280 * 720, bloom: 0.5, detail: 0.55 },
  balanced: { fps: 60, dpr: 1, pixels: 1600 * 900, bloom: 0.75, detail: 0.8 },
  high: { fps: 60, dpr: 1.25, pixels: Infinity, bloom: 1, detail: 1 },
  cinematic: { fps: 60, dpr: 1.5, pixels: Infinity, bloom: 1, detail: 1.4 },
};
type Profile = keyof typeof profiles;
export type Quality = Profile | 'auto';
export const choices: Quality[] = ['auto', 'performance', 'balanced', 'high', 'cinematic'];
const key = 'synthcity.graphics.v1';
export interface Preferences {
  quality: Quality;
  dynamic: boolean;
}

export function preferences(query: URLSearchParams, saved: Partial<Preferences> = {}): Preferences {
  // Captures, benchmarks, lab shots and manually tuned links stay deterministic.
  const fixed =
    query.get('hold') === '1' ||
    query.get('scene') === 'architecture-lab' ||
    ['fps', 'dpr', 'scale'].some((k) => query.has(k));
  const requested = query.get('quality') as Quality;
  const preset = choices.includes(requested);
  return {
    quality: preset
      ? requested
      : fixed
        ? 'high'
        : saved.quality && choices.includes(saved.quality)
          ? saved.quality
          : 'auto',
    dynamic: query.has('dynamic')
      ? query.get('dynamic') === '1'
      : !fixed && !preset && saved.dynamic === true,
  };
}

export function loadGraphics(query: URLSearchParams) {
  try {
    return preferences(query, JSON.parse(localStorage.getItem(key) ?? '{}') ?? {});
  } catch {
    return preferences(query);
  }
}

export function saveGraphics(prefs: Preferences) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* Private browsing can block storage. */
  }
}

export function cappedRatio(profile: Profile, width: number, height: number, ratio: number) {
  return Math.min(ratio, Math.sqrt(profiles[profile].pixels / Math.max(1, width * height)));
}

export class AdaptiveQuality {
  active: Profile;
  scale = 1;
  private measuring: boolean;
  private warmup = 2;
  private elapsed = 0;
  private count = 0;
  private stable = 0;

  constructor(quality: Quality) {
    this.measuring = quality === 'auto';
    this.active = quality === 'auto' ? 'high' : quality;
  }

  // Feed actual rendered intervals before simulation clamping. Never react to
  // a background tab, one slow frame or shader compilation on launch.
  sample(seconds: number, cap: number, dynamic: boolean): boolean {
    if (!this.measuring && !dynamic) return false;
    if (seconds <= 0 || seconds > 0.5) {
      this.count = this.elapsed = this.stable = 0;
      this.warmup = 1;
      return false;
    }
    if (this.warmup > 0) {
      this.warmup -= seconds;
      return false;
    }
    this.count++;
    this.elapsed += seconds;
    if (this.elapsed < (this.measuring ? 3 : 2)) return false;
    const fps = this.count / this.elapsed;
    this.count = this.elapsed = 0;
    const target = Math.min(cap || 60, 60);
    if (this.measuring) {
      this.measuring = false;
      this.active = fps < target * 0.65 ? 'performance' : fps < target * 0.9 ? 'balanced' : 'high';
      this.warmup = 1;
      return this.active !== 'high';
    }
    // Require three healthy windows before increasing, one slow window
    // before decreasing. Limit steps and pause sampling during reallocation.
    this.stable = fps >= target * 0.97 ? this.stable + 1 : 0;
    const step = fps < target * 0.85 ? -1 : this.stable >= 3 ? 1 : 0;
    const next = Math.min(10, Math.max(7, Math.round(this.scale * 10) + step)) / 10;
    if (next === this.scale) return false;
    this.stable = 0;
    this.scale = next;
    this.warmup = 1;
    return true;
  }
}
