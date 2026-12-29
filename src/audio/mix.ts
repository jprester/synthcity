// How loud each of the city's sounds is, from where the camera is and what
// happens around it. Pure numbers; Soundscape.ts plays them.

import { hashFloat, type Seed } from '../hash.ts';
import type { DistrictKind } from '../generation/districts.ts';

// city: the murmur of all of it; plaza: the decks between the towers; street,
// crossing, alley, market, arcade: people down on the street
export type Crowd = 'street' | 'crossing' | 'alley' | 'market' | 'arcade';
export type Bed = Crowd | 'traffic' | 'city' | 'plaza' | 'vents' | 'wind' | 'rain' | 'hum' | 'machines';

// Sounds that come now and then: from somewhere out in the city, or close by
export const FAR_EVENTS = [
  ...(['siren-a', 'siren-b', 'station-a', 'station-b', 'clank-a', 'clank-b', 'horn'] as const),
  ...(['flyby-a', 'flyby-b', 'flyby-police'] as const),
] as const;
export const NEAR_EVENTS = ['vending', 'shopdoor', 'signal', 'drone', 'sparks'] as const;
export type Event = (typeof FAR_EVENTS)[number] | (typeof NEAR_EVENTS)[number];

export interface Surroundings {
  altitude: number;
  speed: number; // of the camera, units per second
  rain: number; // 0 (dry) to 1 (downpour)
  sheltered: boolean; // under a deck
  district: DistrictKind;
  lively: number; // how many people are out here: 0 to 1, see livelyAt
}

const smooth = (from: number, to: number, v: number) => {
  const t = Math.min(Math.max((v - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// who is out on the street, by district
const CROWDS: Record<DistrictKind, Partial<Record<Crowd, number>>> = {
  neon: { street: 0.8, crossing: 0.4, market: 0.5, arcade: 0.8 },
  downtown: { street: 0.7, crossing: 1 },
  mixed: { street: 0.8, alley: 0.4 },
  residential: { street: 0.3, alley: 0.3 },
  industrial: {},
};
// Crowds gather in some places and leave others quiet: smooth patches a few
// hundred units wide, empty over about half of the city.
const PATCH = 230;
export function livelyAt(seed: Seed, x: number, z: number): number {
  const [i, j] = [Math.floor(x / PATCH), Math.floor(z / PATCH)];
  const [u, v] = [smooth(0, 1, x / PATCH - i), smooth(0, 1, z / PATCH - j)];
  const at = (a: number, b: number) => hashFloat(seed, i + a, j + b, 'crowd-sound');
  const top = at(0, 0) * (1 - u) + at(1, 0) * u;
  const bottom = at(0, 1) * (1 - u) + at(1, 1) * u;
  return smooth(0.45, 0.8, top * (1 - v) + bottom * v);
}
// how busy the roads are
const TRAFFIC: Record<DistrictKind, number> = {
  neon: 0.9,
  downtown: 1,
  mixed: 0.9,
  industrial: 0.8,
  residential: 0.6,
};
// and up on the decks
const PLAZA: Record<DistrictKind, number> = {
  neon: 1,
  downtown: 1,
  mixed: 0.8,
  residential: 0.5,
  industrial: 0.3,
};
// the neon's buzz
const HUM: Record<DistrictKind, number> = {
  neon: 1,
  downtown: 0.6,
  mixed: 0.35,
  industrial: 0.2,
  residential: 0.1,
};

export function bedLevels(at: Surroundings): Record<Bed, number> {
  const { altitude, rain } = at;
  const cover = at.sheltered ? 0.45 : 1;
  // the rain sends some of them home
  const out = (1 - 0.5 * Math.min(Math.max(rain, 0), 1)) * (1 - smooth(4, 110, altitude));
  const crowd = (kind: Crowd) => (CROWDS[at.district][kind] ?? 0) * out * (0.08 + 0.92 * at.lively);
  // The street is left behind on the way up; the cruise's lower storey is at
  // 96 to 146.
  const below = 1 - 0.75 * smooth(5, 150, altitude) - 0.17 * smooth(150, 500, altitude);
  return {
    // what is heard most down on the street
    traffic: TRAFFIC[at.district] * below,
    city: below,
    street: crowd('street'),
    crossing: crowd('crossing'),
    alley: crowd('alley'),
    market: crowd('market'),
    arcade: crowd('arcade'),
    plaza:
      PLAZA[at.district] *
      (0.3 + 0.7 * at.lively) *
      smooth(5, 50, altitude) *
      (1 - smooth(130, 400, altitude)),
    // air conditioners: walls full of them where people live
    vents: (at.district === 'residential' ? 1 : 0.6) * (1 - smooth(8, 90, altitude)),
    wind: Math.min(1, 0.05 + 0.55 * smooth(80, 900, altitude) + 0.4 * smooth(15, 160, at.speed)),
    rain: Math.sqrt(Math.max(rain, 0)) * cover * (1 - 0.35 * smooth(150, 900, altitude)),
    hum: HUM[at.district] * (1 - smooth(8, 90, altitude)),
    machines: at.district === 'industrial' ? 1 - 0.85 * smooth(40, 500, altitude) : 0,
  };
}

// How likely each event is here, and how loud: 0 (never) to 1.
export function eventLevels(at: Surroundings): Record<Event, number> {
  const { altitude, district } = at;
  const low = 1 - smooth(30, 260, altitude);
  const near = 1 - smooth(15, 100, altitude);
  const far = 1 - 0.6 * smooth(60, 500, altitude); // these carry a long way
  const works = district === 'industrial' ? 1 : district === 'mixed' ? 0.5 : 0.2;
  const busy = district === 'downtown' || district === 'neon' ? 1 : 0.5;
  const shops = district === 'industrial' ? 0.1 : busy;
  return {
    'siren-a': 0.7 * far,
    'siren-b': 0.7 * far,
    'station-a': busy * low,
    'station-b': busy * low,
    'clank-a': works * low,
    'clank-b': works * low,
    horn: 0.4 * far,
    'flyby-a': 0.8 * far,
    'flyby-b': 0.8 * far,
    'flyby-police': 0.4 * far,
    vending: shops * near,
    shopdoor: shops * near,
    signal: busy * near,
    drone: 0.6 * near,
    sparks: 0.4 * near,
  };
}

// Pitch of a passing source: the Doppler shift, softened, since the crafts'
// speeds are a game's. closing: units per second towards the listener.
export function doppler(closing: number): number {
  const c = 340;
  return Math.min(1.35, Math.max(0.74, c / (c - Math.min(Math.max(closing, -200), 200) * 0.7)));
}
