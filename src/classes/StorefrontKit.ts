import { Matrix4, type Texture } from 'three';
import { BUSINESSES, type Shop } from '../generation/storefronts.ts';
import { PAVEMENT_HEIGHT } from '../generation/streetFurniture.ts';
import { shopGeometry, shopMaterial } from '../rendering/storefronts.ts';
import { AD_ATLASES } from '../rendering/adArt.ts';
import type { InstancesLike } from './WorldContext.ts';

const signage = new Map(AD_ATLASES.neon.entries.map((art) => [art.id, art.uv]));
const blank = [0, 0, 0, 0];

export class StorefrontKit {
  readonly near = shopGeometry(true);
  readonly far = shopGeometry(false);
  readonly material;
  private matrix = new Matrix4();
  constructor(rooms: Texture, lettering: Texture, skyline: Texture) {
    this.material = shopMaterial(rooms, lettering, skyline);
  }
  add(pool: InstancesLike, shop: Shop, near: boolean) {
    const { x, z, yaw, width, height, cell, gain, variation, sign } = shop;
    const m = this.matrix.makeRotationY(yaw);
    for (let i = 0; i < 3; i++) m.elements[i] *= width;
    m.elements[5] = height;
    m.setPosition(x, PAVEMENT_HEIGHT, z);
    return pool.add(near ? this.near : this.far, this.material, m, undefined, [
      cell,
      gain,
      variation,
      width,
      ...(signage.get(sign) ?? blank),
      ...BUSINESSES[cell].light,
      height,
    ]);
  }
  setDetailScale(scale: number) {
    this.material.detailScale.value = scale;
  }
  dispose() {
    this.near.dispose();
    this.far.dispose();
    this.material.dispose();
  }
}

// Constrain light to the pavement in front of this lease.
export function shopLight(out: number[], shop: Shop) {
  if (!shop.gain) return;
  const { x, z, yaw, cell, width, gain } = shop;
  const nx = Math.sin(yaw),
    nz = Math.cos(yaw);
  const reach = width * 0.5 + 2;
  const cx = x + nx * 4,
    cz = z + nz * 4;
  const dx = Math.abs(nx) * 4 + Math.abs(nz) * reach;
  const dz = Math.abs(nz) * 4 + Math.abs(nx) * reach;
  const [r, g, b] = BUSINESSES[cell].light;
  const k = 0.23 * gain;
  out.push(
    x + nx * 1.35,
    z + nz * 1.35,
    reach + 2,
    1.6,
    r * k,
    g * k,
    b * k,
    cx - dx,
    cz - dz,
    cx + dx,
    cz + dz,
  );
}
