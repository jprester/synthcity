// Hologram projections: picture art on a dark background, floating over a roof.
import { describe, it, expect } from 'vitest';
import { HOLOGRAM_ART, HOLOGRAM_LAYOUT, hologramAt } from '../src/generation/holograms.ts';
import { AD_ATLASES } from '../src/rendering/adArt.ts';

const seed = 9746;
describe('holograms', () => {
  it('only projects art on a dark background', () => {
    expect(HOLOGRAM_ART.length).toBeGreaterThan(10);
    for (const { atlas, art } of HOLOGRAM_ART) {
      expect(AD_ATLASES[atlas].entries[art].edge).toBeLessThanOrEqual(HOLOGRAM_LAYOUT.maxEdge);
    }
  });

  it('keeps the art aspect and size limits', () => {
    for (let i = 0; i < 200; i++) {
      const h = hologramAt(seed, i * 64, 150, -i * 64);
      const art = AD_ATLASES[h.atlas].entries[h.art];
      expect(h.width / h.height).toBeCloseTo(art.aspect, 6);
      expect(art.edge).toBeLessThanOrEqual(HOLOGRAM_LAYOUT.maxEdge);
      expect(h.height).toBeLessThanOrEqual(HOLOGRAM_LAYOUT.height[1] + 1e-9);
      expect(h.width).toBeLessThanOrEqual(HOLOGRAM_LAYOUT.maxWidth + 1e-9);
      expect(h.lift).toBeGreaterThanOrEqual(HOLOGRAM_LAYOUT.lift[0]);
    }
  });

  it('is deterministic per seed and position', () => {
    expect(hologramAt(seed, 304, 160, 608)).toEqual(hologramAt(seed, 304, 160, 608));
    expect(hologramAt(seed, 304, 160, 608)).not.toEqual(hologramAt(6362, 304, 160, 608));
  });
});
