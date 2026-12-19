import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, cappedRatio, preferences } from '../src/graphics.ts';

describe('graphics preferences', () => {
  const saved = { quality: 'cinematic', dynamic: true } as const;
  const read = (query: string) => preferences(new URLSearchParams(query), saved);
  it('respects explicit choices and keeps captures independent of local settings', () => {
    expect(read('')).toEqual(saved);
    expect(read('quality=balanced')).toEqual({ quality: 'balanced', dynamic: false });
    expect(read('quality=performance&dynamic=1&hold=1')).toEqual({ quality: 'performance', dynamic: true });
    for (const q of ['hold=1', 'fps=0', 'dpr=1', 'scale=0.8', 'scene=architecture-lab'])
      expect(read(q)).toEqual({ quality: 'high', dynamic: false });
  });
  it('caps rendered pixels without upscaling small windows', () => {
    expect(cappedRatio('performance', 3840, 2160, 1)).toBeCloseTo(1 / 3);
    expect(cappedRatio('balanced', 1920, 1080, 1)).toBeCloseTo(5 / 6);
    expect(cappedRatio('performance', 960, 540, 1)).toBe(1);
    expect(cappedRatio('high', 2560, 1440, 1.25)).toBe(1.25);
  });
});

describe('adaptive graphics', () => {
  function run(quality: AdaptiveQuality, fps: number, seconds: number, dynamic = false, cap = 60) {
    for (let i = 0; i < fps * seconds; i++) quality.sample(1 / fps, cap, dynamic);
  }
  it.each([
    [30, 'performance'],
    [48, 'balanced'],
    [60, 'high'],
  ] as const)('measures %i fps once', (fps, profile) => {
    const quality = new AdaptiveQuality('auto');
    run(quality, 15, 1);
    quality.sample(5, 60, false);
    run(quality, fps, 6);
    expect(quality.active).toBe(profile);
    run(quality, 15, 10);
    expect(quality.active).toBe(profile);
    expect(quality.scale).toBe(1);
  });
  it('ignores a single stall and requires sustained headroom for recovery', () => {
    const quality = new AdaptiveQuality('high');
    run(quality, 60, 3, true);
    quality.sample(0.09, 60, true);
    run(quality, 60, 2, true);
    expect(quality.scale).toBe(1);
    run(quality, 25, 18, true);
    expect(quality.scale).toBe(0.7);
    run(quality, 60, 3, true);
    expect(quality.scale).toBe(0.7);
    run(quality, 60, 26, true);
    expect(quality.scale).toBe(1);
    expect(quality.active).toBe('high');
  });
  it('targets the configured cap on low power devices', () => {
    const quality = new AdaptiveQuality('performance');
    run(quality, 30, 10, true, 30);
    expect(quality.scale).toBe(1);
  });
});
