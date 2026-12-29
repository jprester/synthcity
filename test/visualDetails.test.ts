import { describe, it, expect } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { blockGlow, hazeWeather, HAZE_CELL_SIZE } from '../src/generation/atmosphere.ts';
import { createDistrictNoise, CELL_SIZE } from '../src/generation/world.ts';
import { HeightFogPass } from '../src/rendering/HeightFogPass.ts';

describe('procedural visual details', () => {
  it('drifts the haze by district, never over the mixed ones', () => {
    expect(hazeWeather(9746, 0, 0, 'mixed')).toEqual([0, 0]);
    expect(hazeWeather(9746, 608, -608, 'downtown')).toEqual(hazeWeather('9746', 608, -608, 'downtown'));
  });

  it('pools the haze light over some blocks, in the colour of their district', () => {
    const glows = (kind: 'industrial' | 'downtown') =>
      Array.from({ length: 1000 }, (_, i) => blockGlow(9746, i * CELL_SIZE, 0, kind));
    const industrial = glows('industrial');
    const lit = industrial.filter((g) => g[0] > 0);
    expect(lit.length).toBeGreaterThan(330);
    expect(lit.length).toBeLessThan(510);
    for (const [r, g, b] of lit) expect(r > g && g > b && r <= 1).toBe(true);
    for (const [r, , b] of glows('downtown')) expect(b).toBeGreaterThanOrEqual(r);
    expect(blockGlow('9746', 608, -608, 'neon')).toEqual(blockGlow(9746, 608, -608, 'neon'));
  });

  it('keeps both haze targets and the depth filter aligned when quality changes', () => {
    const pass = new HeightFogPass(new PerspectiveCamera(), 9746, createDistrictNoise(9746));
    for (const divisor of [2, 3, 2]) {
      pass.divisor = divisor;
      pass.setSize(1281, 721);
      const size = [Math.ceil(1281 / divisor), Math.ceil(721 / divisor)];
      for (const target of [pass.target, pass.signTarget])
        expect([target.width, target.height]).toEqual(size);
      expect(pass.composite.uniforms.fogSize.value.toArray()).toEqual(size);
    }
    pass.dispose();
  });

  it('anchors weather across crossings and teleports', () => {
    const camera = new PerspectiveCamera(80, 1, 1, 2800);
    const pass = new HeightFogPass(camera, 9746, createDistrictNoise(9746));
    pass.updateWeather();
    const before = pass.data.slice();
    expect(before[2] > 0).toBe(true);
    expect(before[3] < 255).toBe(true);
    camera.position.x = HAZE_CELL_SIZE;
    pass.updateWeather();
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 15; x++) {
        expect(pass.data.slice((z * 16 + x) * 4, (z * 16 + x + 1) * 4)).toEqual(
          before.slice((z * 16 + x + 1) * 4, (z * 16 + x + 2) * 4),
        );
      }
    }
    camera.position.copy(new Vector3(50000, 300, -50000));
    pass.updateWeather();
    camera.position.set(0, 0, 0);
    pass.updateWeather();
    expect(pass.data).toEqual(before);
    pass.dispose();
  });
});
