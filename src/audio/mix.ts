// How loud each of the city's sounds is, from where the camera is and what
// happens around it. Pure numbers; Soundscape.ts plays them.

import type { DistrictKind } from '../generation/districts.ts';

export type Bed = 'city' | 'crowd' | 'vents' | 'wind' | 'rain' | 'hum' | 'industry';

// Sounds that come now and then, from somewhere out in the city
export type Event = 'siren-a' | 'siren-b' | 'chime-a' | 'chime-b' | 'clank-a' | 'clank-b' | 'horn';

export interface Surroundings {
  altitude: number;
  speed: number; // of the camera, units per second
  rain: number; // 0 (dry) to 1 (downpour)
  sheltered: boolean; // under a deck
  district: DistrictKind;
}

const smooth = (from: number, to: number, v: number) => {
  const t = Math.min(Math.max((v - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// people out on the street, by district
const CROWD: Record<DistrictKind, number> = {
  neon: 1,
  downtown: 0.7,
  mixed: 0.55,
  residential: 0.25,
  industrial: 0.05,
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
  return {
    // The city's murmur: no traffic in it, since the cars are electric. It is
    // left behind on the way up; the cruise's lower storey is at 96 to 146.
    city: 1 - 0.75 * smooth(5, 150, altitude) - 0.17 * smooth(150, 500, altitude),
    crowd: CROWD[at.district] * (1 - 0.5 * Math.min(Math.max(rain, 0), 1)) * (1 - smooth(4, 110, altitude)),
    // air conditioners: walls full of them where people live
    vents: (at.district === 'residential' ? 1 : 0.6) * (1 - smooth(8, 90, altitude)),
    wind: Math.min(1, 0.05 + 0.55 * smooth(80, 900, altitude) + 0.4 * smooth(15, 160, at.speed)),
    rain: Math.sqrt(Math.max(rain, 0)) * cover * (1 - 0.35 * smooth(150, 900, altitude)),
    hum: HUM[at.district] * (1 - smooth(8, 90, altitude)),
    industry: at.district === 'industrial' ? 1 - 0.85 * smooth(40, 500, altitude) : 0,
  };
}

// How likely each event is here, and how loud: 0 (never) to 1.
export function eventLevels(at: Surroundings): Record<Event, number> {
  const { altitude, district } = at;
  const low = 1 - smooth(30, 260, altitude);
  const far = 1 - 0.6 * smooth(60, 500, altitude); // these carry a long way
  const works = district === 'industrial' ? 1 : district === 'mixed' ? 0.5 : 0.2;
  const station = district === 'downtown' || district === 'neon' ? 1 : 0.5;
  return {
    'siren-a': 0.7 * far,
    'siren-b': 0.7 * far,
    'chime-a': station * low,
    'chime-b': station * low,
    'clank-a': works * low,
    'clank-b': works * low,
    horn: 0.6 * far,
  };
}

// Pitch of a passing source: the Doppler shift, softened, since the crafts'
// speeds are a game's. closing: units per second towards the listener.
export function doppler(closing: number): number {
  const c = 340;
  return Math.min(1.35, Math.max(0.74, c / (c - Math.min(Math.max(closing, -200), 200) * 0.7)));
}
