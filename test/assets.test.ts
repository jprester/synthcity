import { existsSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { TEXTURES } from '../src/assets/manifest.ts';

describe('asset manifest', () => {
  it('points at files that exist, with unique keys', () => {
    for (const { file, video } of TEXTURES)
      for (const f of video ? [file, video] : [file]) expect(existsSync('public/assets/' + f), f).toBe(true);
    expect(new Set(TEXTURES.map((t) => t.key)).size).toBe(TEXTURES.length);
  });
});
