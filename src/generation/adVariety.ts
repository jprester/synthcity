// Keeps the same ad from turning up twice close together.

import atlasData from '../assets/adAtlases.json';

// an ad that is up somewhere, by its picture; a logo by its company
export interface ShownAd {
  id: string;
  x: number;
  z: number;
}

const ART = atlasData as unknown as Record<string, { entries: { id: string }[] }>;

// what an ad is told apart by: a picture that is in two atlases is one ad, and
// so are the two layouts of a company's logo
export function adId({ atlas, art }: { atlas: string; art: number }): string {
  const { id } = ART[atlas].entries[art];
  return atlas === 'logos' ? 'logo:' + id.slice(0, id.lastIndexOf('-')) : id;
}

// the ads among a block's objects; shop signs may repeat, as HOTEL does
export const adsOf = (objects: readonly { kind: string }[]): ShownAd[] =>
  objects.flatMap((o) => {
    if (o.kind !== 'sign' && o.kind !== 'hologram') return [];
    const ad = o as unknown as { atlas: string; art: number; x: number; z: number };
    return ad.atlas === 'neon' ? [] : [{ id: adId(ad), x: ad.x, z: ad.z }];
  });

// Chooses ads for a place at (x, z), given those already up around it.
export class AdChooser {
  private nearest = new Map<string, number>(); // distance to the nearest of each ad
  private crowding = new Map<string, number>(); // more for each of an ad, and the closer

  constructor(shown: readonly ShownAd[], x: number, z: number) {
    for (const ad of shown) this.add(ad.id, Math.hypot(ad.x - x, ad.z - z));
  }

  add(id: string, distance = 0): void {
    this.nearest.set(id, Math.min(distance, this.nearest.get(id) ?? Infinity));
    this.crowding.set(id, (this.crowding.get(id) ?? 0) + 1 / (distance + 20));
  }

  // those not up within reach; if all are, the ones that repeat least
  fresh<T>(ads: readonly T[], idOf: (ad: T) => string, reach = Infinity): T[] {
    const clear = ads.filter((ad) => (this.nearest.get(idOf(ad)) ?? Infinity) >= reach);
    if (clear.length || !ads.length) return clear;
    const crowd = ads.map((ad) => this.crowding.get(idOf(ad))!);
    const least = Math.min(...crowd);
    return ads.filter((_, i) => crowd[i] === least);
  }
}
