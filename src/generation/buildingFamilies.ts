// Building families for the procedural architecture system (SynthCity 2.0).
//
// A family is a table of ranges and rules; buildingPlan.ts turns it into a
// concrete plan for one lot. Plain data only: no three.js.

export type FamilyName =
  | 'corporate'
  | 'industrial'
  | 'residential'
  | 'office'
  | 'midrise'
  | 'megatower'
  | 'walkup'
  | 'arcade'
  | 'drum'
  | 'galleria'
  | 'cluster'
  | 'anchored'
  | 'monolith'
  | 'machine'
  | 'spire'
  | 'colossus'
  | 'emporium';
// new families go at the end: a family's index keys its catalogue plans
export const FAMILY_NAMES: readonly FamilyName[] = [
  'corporate',
  'industrial',
  'residential',
  'office',
  'midrise',
  'megatower',
  'walkup',
  'arcade',
  'drum',
  'galleria',
  'cluster',
  'anchored',
  'monolith',
  'machine',
  'spire',
  'colossus',
  'emporium',
];

// What a glazed facade run looks like from outside, and which room the
// facade shader draws behind it. The numbers are the shader's window kinds.
export const WINDOW_KINDS = {
  office: 0,
  lobby: 1,
  podium: 2,
  apartment: 3,
  workshop: 4,
  stair: 5, // a stair core's landing windows: small, dim, mostly lit
} as const;
export type WindowKind = keyof typeof WINDOW_KINDS;

// What a floor is for. Occupancy and light colour follow from it.
export type FloorUse =
  'lobby' | 'office' | 'executive' | 'mechanical' | 'podium' | 'apartment' | 'workshop' | 'service';

// Surface roles. Only glass receives apertures and window light; every other
// role is opaque and has zero window emission. The numbers are the shader's.
export const ROLES = {
  glass: 0,
  metal: 1,
  concrete: 2,
  louver: 3,
  roof: 4,
  soffit: 5,
  lamp: 6,
  beacon: 7,
  shutter: 8,
  frame: 9,
  accent: 10, // steady red line light (the corporate core only)
  pipe: 11, // painted steel pipework
  panel: 12, // perforated balcony and screen panels (cut out up close)
  plant: 13, // foliage
  tile: 14, // dark glazed mosaic (residential stair cores)
  timber: 15, // ochre folding shutters
  furnace: 16, // warm glass lit from deep inside (the megatower's slot): a broad, steady glow
  plate: 17, // large armour panels with grooves, vents and the odd lit slit (monolith, machine)
  canopy: 19, // warm, low-output diffuser over a shopfront
  channel: 18, // stacked red light tubes in a dark recess
} as const;
export type SurfaceRole = keyof typeof ROLES;

export type Range = readonly [number, number];

// Material palette: linear RGB. The facade shader receives the table as a
// uniform array, so buildings share one material.
export interface Palette {
  name: string;
  metal: readonly [number, number, number]; // cladding and panels
  frame: readonly [number, number, number]; // mullions, reveals, fins
  glass: readonly [number, number, number]; // glass tint (transmission)
  concrete: readonly [number, number, number];
}

export const PALETTES: readonly Palette[] = [
  {
    name: 'graphite',
    metal: [0.03, 0.032, 0.036],
    frame: [0.05, 0.052, 0.056],
    glass: [0.62, 0.72, 0.78],
    concrete: [0.16, 0.16, 0.155],
  },
  {
    name: 'bronze',
    metal: [0.05, 0.036, 0.024],
    frame: [0.07, 0.05, 0.034],
    glass: [0.72, 0.66, 0.56],
    concrete: [0.17, 0.155, 0.14],
  },
  {
    name: 'gunmetal',
    metal: [0.028, 0.036, 0.046],
    frame: [0.045, 0.055, 0.068],
    glass: [0.56, 0.7, 0.76],
    concrete: [0.14, 0.15, 0.16],
  },
  {
    name: 'pale steel',
    metal: [0.09, 0.095, 0.1],
    frame: [0.12, 0.125, 0.13],
    glass: [0.6, 0.68, 0.7],
    concrete: [0.2, 0.2, 0.19],
  },
  {
    name: 'oxide',
    metal: [0.05, 0.03, 0.025],
    frame: [0.04, 0.035, 0.032],
    glass: [0.66, 0.68, 0.64],
    concrete: [0.12, 0.11, 0.1],
  },
  {
    name: 'cast plate',
    metal: [0.05, 0.053, 0.058],
    frame: [0.035, 0.037, 0.041],
    glass: [0.6, 0.68, 0.72],
    concrete: [0.19, 0.197, 0.205],
  },
  {
    name: 'basalt',
    metal: [0.02, 0.022, 0.026],
    frame: [0.03, 0.032, 0.037],
    glass: [0.6, 0.6, 0.62],
    concrete: [0.06, 0.066, 0.077],
  },
];

// Occupancy of a group of floors: busy is the share of lit suites, warmth
// 0 (cool office white) to 1 (warm amber).
export interface OccupancyProfile {
  // weighted busy levels for a floor group: [busy, weight]
  busy: readonly (readonly [number, number])[];
  warmth: Range;
  groupFloors: Range; // floors per occupancy group
}

export interface FamilySpec {
  name: FamilyName;
  floorHeight: Range;
  bayPitch: Range;
  recess: Range;
  pier: Range; // corner pier width
  sill: Range; // spandrel height under the glass
  head: Range; // spandrel above the glass
  lobbyHeight: Range;
  podiumFloors: Range; // above the lobby
  sections: Range; // stepped shaft sections
  floors: Range; // floors above the podium
  narrowShaft: Range; // shaft width (narrow silhouette)
  broadShaft: Range; // shaft width (broad silhouette)
  setback: Range;
  structuralBays: Range; // a major fin every n bays
  mechanicalFloors: Range;
  crown: Range; // height of the crown screen above the top roof
  palettes: readonly number[];
  occupancy: OccupancyProfile;
}

const corporate: FamilySpec = {
  name: 'corporate',
  floorHeight: [3.8, 4.4],
  bayPitch: [2.8, 4.2],
  recess: [0.15, 0.35],
  pier: [1.2, 2.2],
  sill: [0.3, 0.55],
  head: [0.55, 0.75],
  lobbyHeight: [7.5, 9.5],
  podiumFloors: [0, 2],
  sections: [2, 3],
  floors: [38, 58],
  narrowShaft: [50, 62],
  broadShaft: [64, 80],
  setback: [3.5, 8],
  structuralBays: [3, 4],
  mechanicalFloors: [1, 2],
  crown: [12, 24],
  palettes: [0, 1, 2, 3],
  occupancy: {
    busy: [
      [0.04, 3],
      [0.2, 3],
      [0.5, 2],
      [0.85, 1.2],
    ],
    warmth: [0.15, 0.75],
    groupFloors: [2, 6],
  },
};
// the towers of the tall city; their shapes are in families/tower.ts
const spire: FamilySpec = {
  ...corporate,
  name: 'spire',
  floorHeight: [3.6, 4.1],
  bayPitch: [2.6, 3.4],
  pier: [0.9, 1.3],
  lobbyHeight: [6, 8],
  floors: [26, 92],
  palettes: [0, 1, 2, 3, 4, 6],
  occupancy: {
    busy: [
      [0.1, 2],
      [0.3, 3],
      [0.55, 2.5],
      [0.85, 1],
    ],
    warmth: [0.2, 0.9],
    groupFloors: [2, 6],
  },
};
export const FAMILIES: Record<FamilyName, FamilySpec> = {
  // commercial blocks full of ads (families/emporium.ts)
  emporium: {
    ...corporate,
    name: 'emporium',
    floorHeight: [4, 4.5],
    lobbyHeight: [5.6, 6.6],
    pier: [0.6, 0.9],
    floors: [5, 11],
    crown: [0, 0],
    palettes: [0, 2, 3, 6],
    occupancy: { ...corporate.occupancy, warmth: [0.25, 0.7] },
  },
  spire,
  colossus: {
    ...spire,
    name: 'colossus',
    floorHeight: [3.9, 4.3],
    bayPitch: [2.9, 3.8],
    floors: [92, 178],
    occupancy: { ...spire.occupancy, groupFloors: [3, 8] },
  },
  corporate,
  drum: {
    ...corporate,
    name: 'drum',
    floors: [58, 84],
    bayPitch: [3.1, 3.8],
    palettes: [0, 1],
    sill: [0.2, 0.36],
    head: [0.32, 0.56],
  },
  galleria: {
    ...corporate,
    name: 'galleria',
    floors: [12, 20],
    floorHeight: [5, 5.6],
    palettes: [1, 3],
    bayPitch: [3.8, 4.6],
  },
  industrial: {
    name: 'industrial',
    floorHeight: [4.8, 5.6],
    bayPitch: [2.4, 3.2],
    recess: [0.35, 0.6],
    pier: [2.5, 4],
    sill: [0.9, 1.2], // workshop floors between the masses
    head: [0.6, 0.9],
    lobbyHeight: [9, 11.5], // dock hall
    podiumFloors: [1, 2],
    sections: [2, 3],
    floors: [12, 22],
    narrowShaft: [44, 56],
    broadShaft: [60, 80],
    setback: [5, 12],
    structuralBays: [3, 5],
    mechanicalFloors: [1, 2],
    crown: [3, 6],
    palettes: [4, 3, 0],
    occupancy: {
      busy: [
        [0.08, 2],
        [0.3, 3],
        [0.6, 2],
      ],
      warmth: [0.82, 1],
      groupFloors: [1, 4],
    },
  },
  residential: {
    name: 'residential',
    floorHeight: [3.1, 3.4],
    bayPitch: [2.6, 3.1],
    recess: [0.15, 0.3],
    pier: [1, 1.6],
    sill: [0.85, 1.0],
    head: [0.45, 0.6],
    lobbyHeight: [5, 6], // shops
    podiumFloors: [0, 1],
    sections: [1, 2],
    floors: [24, 42],
    narrowShaft: [30, 40],
    broadShaft: [44, 60],
    setback: [2.5, 6],
    structuralBays: [2, 3],
    mechanicalFloors: [1, 1],
    crown: [2, 4],
    palettes: [4, 0, 1],
    occupancy: {
      busy: [
        [0.25, 2],
        [0.45, 3],
        [0.65, 1],
      ],
      warmth: [0.55, 1],
      groupFloors: [1, 3],
    },
  },
  office: {
    name: 'office',
    floorHeight: [3.9, 4.3],
    bayPitch: [2.7, 3.3],
    recess: [0.1, 0.22],
    pier: [0.9, 1.4],
    sill: [0.15, 0.3],
    head: [0.35, 0.5],
    lobbyHeight: [6.5, 8.5],
    podiumFloors: [1, 2],
    sections: [1, 1],
    floors: [14, 40],
    narrowShaft: [34, 46],
    broadShaft: [48, 62],
    setback: [2, 4],
    structuralBays: [2, 4],
    mechanicalFloors: [1, 2],
    crown: [0, 0],
    palettes: [0, 2, 3, 1],
    occupancy: {
      busy: [
        [0.12, 2],
        [0.35, 3],
        [0.65, 2],
        [0.9, 0.8],
      ],
      warmth: [0.2, 0.7],
      groupFloors: [2, 5],
    },
  },
  midrise: {
    name: 'midrise',
    floorHeight: [3.3, 3.6],
    bayPitch: [2.5, 3.1],
    recess: [0.15, 0.3],
    pier: [1, 1.4],
    sill: [0.9, 1],
    head: [0.5, 0.7],
    lobbyHeight: [4.8, 5.8], // shops
    podiumFloors: [0, 0],
    sections: [1, 1],
    floors: [7, 17],
    narrowShaft: [0, 0], // the cluster fills the lot
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [2, 2],
    mechanicalFloors: [0, 0],
    crown: [0, 0],
    palettes: [4, 0, 1, 3],
    occupancy: {
      busy: [
        [0.2, 2],
        [0.4, 3],
        [0.65, 1.5],
      ],
      warmth: [0.35, 0.95],
      groupFloors: [1, 3],
    },
  },
  megatower: {
    name: 'megatower',
    floorHeight: [4, 4.4],
    bayPitch: [2.8, 3.4],
    recess: [0.2, 0.35],
    pier: [1.2, 1.8],
    sill: [0.3, 0.5],
    head: [0.5, 0.7],
    lobbyHeight: [8, 10],
    podiumFloors: [0, 0], // the base is planned by the family
    sections: [1, 1],
    floors: [70, 115],
    narrowShaft: [0, 0], // four shafts, sized by the family
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [3, 4],
    mechanicalFloors: [1, 2],
    crown: [0, 0],
    palettes: [0, 2, 4],
    occupancy: {
      busy: [
        [0.1, 2],
        [0.35, 3],
        [0.7, 2],
      ],
      warmth: [0.6, 0.95],
      groupFloors: [2, 5],
    },
  },
  monolith: {
    name: 'monolith',
    floorHeight: [4, 4.4],
    bayPitch: [2.6, 3.2],
    recess: [0.25, 0.4],
    pier: [0.8, 1.2],
    sill: [0.5, 0.8],
    head: [0.6, 0.8],
    lobbyHeight: [8, 10],
    podiumFloors: [0, 0], // base, core and legs are planned by the family
    sections: [1, 1],
    floors: [60, 105],
    narrowShaft: [0, 0],
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [3, 4],
    mechanicalFloors: [1, 2],
    crown: [0, 0],
    palettes: [5],
    occupancy: {
      busy: [
        [0.08, 3],
        [0.3, 3],
        [0.6, 1],
      ],
      warmth: [0.6, 0.95],
      groupFloors: [2, 6],
    },
  },
  machine: {
    name: 'machine',
    floorHeight: [4, 4.5],
    bayPitch: [2.6, 3.2],
    recess: [0.25, 0.4],
    pier: [0.8, 1.2],
    sill: [0.5, 0.8],
    head: [0.6, 0.8],
    lobbyHeight: [8, 10],
    podiumFloors: [0, 0],
    sections: [1, 1],
    floors: [48, 88],
    narrowShaft: [0, 0],
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [3, 4],
    mechanicalFloors: [1, 2],
    crown: [0, 0],
    palettes: [6],
    occupancy: {
      busy: [
        [0.15, 2],
        [0.4, 3],
        [0.7, 1],
      ],
      warmth: [0.3, 0.8],
      groupFloors: [1, 4],
    },
  },
  cluster: {
    name: 'cluster',
    floorHeight: [3.1, 3.4],
    bayPitch: [2.4, 3],
    recess: [0.15, 0.3],
    pier: [0.9, 1.2],
    sill: [0.9, 1],
    head: [0.5, 0.6],
    lobbyHeight: [4, 4.8], // shops and entrances
    podiumFloors: [0, 0],
    sections: [1, 1],
    floors: [6, 20],
    narrowShaft: [0, 0], // many small buildings, one per parcel
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [2, 2],
    mechanicalFloors: [0, 0],
    crown: [0, 0],
    palettes: [4, 1, 3, 0, 2],
    occupancy: {
      busy: [
        [0.45, 2],
        [0.65, 3],
        [0.85, 1.5],
      ],
      warmth: [0.45, 1],
      groupFloors: [1, 2],
    },
  },
  anchored: {
    name: 'anchored',
    floorHeight: [3.1, 3.4],
    bayPitch: [2.4, 3],
    recess: [0.15, 0.3],
    pier: [0.9, 1.2],
    sill: [0.9, 1],
    head: [0.5, 0.6],
    lobbyHeight: [4, 4.8], // shops and entrances
    podiumFloors: [0, 0],
    sections: [1, 1],
    floors: [18, 48], // the anchor tower; the fabric round it is 6-11
    narrowShaft: [0, 0], // a tower among small buildings
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [2, 2],
    mechanicalFloors: [0, 0],
    crown: [0, 0],
    palettes: [4, 1, 3, 0, 2],
    occupancy: {
      busy: [
        [0.45, 2],
        [0.65, 3],
        [0.85, 1.5],
      ],
      warmth: [0.45, 1],
      groupFloors: [1, 2],
    },
  },
  walkup: {
    name: 'walkup',
    floorHeight: [3, 3.3],
    bayPitch: [2.4, 3],
    recess: [0.15, 0.3],
    pier: [0.9, 1.2],
    sill: [0.9, 1],
    head: [0.5, 0.6],
    lobbyHeight: [4, 4.8], // ground floor: shops and entrances
    podiumFloors: [0, 0],
    sections: [1, 1],
    floors: [3, 7],
    narrowShaft: [0, 0], // a ring of houses round the block
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [2, 2],
    mechanicalFloors: [0, 0],
    crown: [0, 0],
    palettes: [4, 1, 3, 0],
    occupancy: {
      busy: [
        [0.45, 2],
        [0.65, 3],
        [0.85, 1.5],
      ],
      warmth: [0.55, 1],
      groupFloors: [1, 2],
    },
  },
  arcade: {
    name: 'arcade',
    floorHeight: [3.4, 3.8],
    bayPitch: [2.2, 2.8],
    recess: [0.15, 0.3],
    pier: [0.6, 0.9],
    sill: [0.9, 1],
    head: [0.6, 0.8],
    lobbyHeight: [5, 6], // shopfronts
    podiumFloors: [0, 0],
    sections: [1, 1],
    floors: [1, 4],
    narrowShaft: [0, 0], // rows of shops round a hall or a parking deck
    broadShaft: [0, 0],
    setback: [0, 0],
    structuralBays: [2, 2],
    mechanicalFloors: [0, 0],
    crown: [0, 0],
    palettes: [3, 4, 0, 1],
    occupancy: {
      busy: [
        [0.3, 2],
        [0.55, 3],
        [0.8, 2],
      ],
      warmth: [0.3, 0.9],
      groupFloors: [1, 2],
    },
  },
};

// A value in a range from a uniform number in [0, 1).
export const lerpRange = ([a, b]: Range, t: number): number => a + (b - a) * t;
// An integer in an inclusive range from a uniform number in [0, 1).
export const intRange = ([a, b]: Range, t: number): number => Math.min(b, a + Math.floor((b - a + 1) * t));

// A weighted pick from [value, weight] pairs with a uniform number in [0, 1).
export function weighted(options: readonly (readonly [number, number])[], t: number): number {
  const total = options.reduce((s, [, w]) => s + w, 0);
  let x = t * total;
  for (const [value, w] of options) {
    if (x < w) return value;
    x -= w;
  }
  return options[options.length - 1][0];
}
