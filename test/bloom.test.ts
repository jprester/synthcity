import { Vector2 } from 'three';
import { expect, it } from 'vitest';
import { UnrealBloomPass } from '../src/lib/three-r159/UnrealBloomPass.js';

it('keeps the bloom pyramid color-only across resizes', () => {
  const bloom = new UnrealBloomPass(new Vector2(1920, 1080), 1.5, 1, 0);
  try {
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ]) {
      bloom.setSize(width, height);
      const targets = [
        bloom.renderTargetBright,
        ...bloom.renderTargetsHorizontal,
        ...bloom.renderTargetsVertical,
      ];
      expect(targets.length).toBe(11);
      expect(targets.every((t) => !t.depthBuffer && !t.stencilBuffer)).toBe(true);
    }
  } finally {
    bloom.dispose();
  }
});
