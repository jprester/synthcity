// The billboards that speak: ads with a spoken version of their own, by the
// art they show (src/assets/adAtlases.json). A screen that switches its art
// speaks for whatever is on it.

export const AD_VOICES: Readonly<Record<string, string>> = {
  'port-raijin': 'ad-raijin',
  'land-umami': 'ad-umami',
  'wide-hinode': 'ad-hinode',
  'land-kitsu': 'ad-kitsu',
  'port-sakura': 'ad-sakura',
  'wide-mochi': 'ad-mochi',
  'wide-tokaido': 'ad-tokaido',
  'land-arcadia': 'ad-arcadia',
};

export interface AdSource {
  art: string; // id of the art it shows
  x: number;
  y: number;
  z: number;
  yaw: number; // it faces (sin yaw, 0, cos yaw)
}

export const AD_RANGE = 130;

// The billboard to speak next: the nearest in range, seen from the front, that
// has a voice other than those just heard.
export function pickAd(
  ads: Iterable<AdSource>,
  at: { x: number; y: number; z: number },
  heard: readonly string[],
): AdSource | null {
  let best: AdSource | null = null;
  let nearest = AD_RANGE;
  for (const ad of ads) {
    const voice = AD_VOICES[ad.art];
    if (!voice || heard.includes(voice)) continue;
    const [dx, dy, dz] = [at.x - ad.x, at.y - ad.y, at.z - ad.z];
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= nearest || dx * Math.sin(ad.yaw) + dz * Math.cos(ad.yaw) <= 0) continue;
    nearest = distance;
    best = ad;
  }
  return best;
}
