// The coloured light of the city blocks in the low haze (blockGlow in
// src/generation/atmosphere.ts), one texel per block round the camera. The
// texture wraps: a block always lands on the same texel, so moving on refills
// only the blocks that came into range.

import { DataTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import type { Vector3 } from 'three';
import { blockGlow } from '../generation/atmosphere.ts';
import { districtKindAt } from '../generation/districts.ts';
import { CELL_SIZE } from '../generation/world.ts';
import type { Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';

const SIZE = 32; // blocks per side: 4864 units

export const DISTRICT_GLOW_GLSL = /* glsl */ `
  uniform sampler2D uGlow;
  vec3 districtGlow(vec2 p) { return texture2D(uGlow, (p / ${CELL_SIZE.toFixed(1)} + .5) / ${SIZE}.).rgb; }
`;

export class DistrictGlow {
  readonly data = new Uint8Array(SIZE * SIZE * 4);
  readonly texture = new DataTexture(this.data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  enabled = true; // off in the architecture lab, which has no districts
  private x = NaN; // the camera's block at the last update
  private z = NaN;

  constructor(
    readonly seed: Seed,
    readonly noise: Perlin,
  ) {
    this.texture.wrapS = this.texture.wrapT = RepeatWrapping;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  update(camera: Vector3): void {
    if (!this.enabled) return;
    const cx = Math.round(camera.x / CELL_SIZE);
    const cz = Math.round(camera.z / CELL_SIZE);
    if (cx === this.x && cz === this.z) return;
    const half = SIZE / 2;
    // inside the range at the last update (never, the first time)
    const known = (i: number, j: number) =>
      i >= this.x - half && i < this.x + half && j >= this.z - half && j < this.z + half;
    for (let j = cz - half; j < cz + half; j++) {
      for (let i = cx - half; i < cx + half; i++) {
        if (known(i, j)) continue;
        const x = i * CELL_SIZE;
        const z = j * CELL_SIZE;
        const glow = blockGlow(this.seed, x, z, districtKindAt(this.noise, x, z));
        const o = ((((j % SIZE) + SIZE) % SIZE) * SIZE + (((i % SIZE) + SIZE) % SIZE)) * 4;
        for (let c = 0; c < 3; c++) this.data[o + c] = Math.round(glow[c] * 255);
      }
    }
    this.x = cx;
    this.z = cz;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
