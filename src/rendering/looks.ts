// Looks: named settings of the Cinematic night (?look=<name>, or live from the
// dev panel). Each sets the sky, the haze, the light on the walls, bloom,
// exposure and the colour grade; the city itself is the same. 'night' is the
// default art direction; the others are alternatives to explore.

import type { Game } from '../Game.ts';

export const LOOK_NAMES = ['night', 'midnight', 'noir', 'neon', 'amber', 'smog'] as const;
export type LookName = (typeof LOOK_NAMES)[number];

export interface Look {
  sky: number; // the sky at the horizon, which is also the fog colour
  skyTop: number; // share of it left overhead (HeightFogPass)
  fogEnd: number; // where the fog hides the city completely
  haze: number; // density of the layered haze
  districtGlow: number; // the districts' coloured light in the low haze
  air: [number, number, number]; // the haze's own colour (linear)
  airGlow: [number, number, number]; // its colour where the city lights it from below
  sun: { color: number; intensity: number };
  ambient: { color: number; intensity: number };
  bloom: { strength: number; threshold: number; radius: number };
  exposure: number;
  grade: { contrast: number; saturation: number; highlights: number; tint: [number, number, number] };
}

const NIGHT: Look = {
  sky: 0x0d1c28,
  skyTop: 0.14,
  fogEnd: 2700,
  haze: 1,
  districtGlow: 0.0014,
  air: [0.0012, 0.0033, 0.0055],
  airGlow: [0.01, 0.034, 0.054],
  sun: { color: 0x89b6cf, intensity: 0.24 },
  ambient: { color: 0x18323e, intensity: 0.18 },
  bloom: { strength: 1.5, threshold: 0, radius: 1 },
  exposure: 1.7,
  grade: { contrast: 1.06, saturation: 0.91, highlights: 1.12, tint: [1, 1, 1] },
};

export const LOOKS: Record<LookName, Look> = {
  // dark navy-petrol sky, warm windows, neon (the default)
  night: NIGHT,
  // a clear night, like a city seen from a drone: thin haze, little bloom, crisp windows
  midnight: {
    ...NIGHT,
    sky: 0x0a1424,
    skyTop: 0.1,
    haze: 0.55,
    districtGlow: 0.0006,
    air: [0.0008, 0.002, 0.0045],
    airGlow: [0.006, 0.018, 0.04],
    sun: { ...NIGHT.sun, intensity: 0.2 },
    ambient: { ...NIGHT.ambient, intensity: 0.14 },
    bloom: { ...NIGHT.bloom, strength: 0.75 },
    exposure: 2.1,
    grade: { ...NIGHT.grade, saturation: 0.95 },
  },
  // almost no colour in the sky, faint bloom: dark and still
  noir: {
    ...NIGHT,
    sky: 0x161a1e,
    skyTop: 0.04,
    haze: 0.9,
    districtGlow: 0.0005,
    air: [0.003, 0.0036, 0.0042],
    airGlow: [0.02, 0.026, 0.032],
    sun: { color: 0xb8c2cc, intensity: 0.16 },
    ambient: { color: 0x252a30, intensity: 0.12 },
    bloom: { ...NIGHT.bloom, strength: 0.35 },
    exposure: 2.5,
    grade: { ...NIGHT.grade, contrast: 1.1, saturation: 0.72 },
  },
  // violet sky, magenta haze, saturated signs: synthwave
  neon: {
    ...NIGHT,
    sky: 0x1c1038,
    skyTop: 0.25,
    haze: 1.2,
    districtGlow: 0.0026,
    air: [0.005, 0.0025, 0.011],
    airGlow: [0.05, 0.02, 0.11],
    sun: { color: 0xa080ff, intensity: 0.35 },
    ambient: { color: 0x30206a, intensity: 0.3 },
    bloom: { ...NIGHT.bloom, strength: 1.7 },
    grade: { ...NIGHT.grade, saturation: 1.25 },
  },
  // orange dust in the air, the far city lost in it
  amber: {
    ...NIGHT,
    sky: 0x2e1608,
    skyTop: 0.35,
    fogEnd: 2300,
    haze: 1.4,
    districtGlow: 0.002,
    air: [0.012, 0.0046, 0.0013],
    airGlow: [0.12, 0.048, 0.014],
    sun: { color: 0xffa860, intensity: 0.32 },
    ambient: { color: 0x4a2c18, intensity: 0.28 },
    bloom: { ...NIGHT.bloom, strength: 1.1 },
    exposure: 1.5,
    grade: { ...NIGHT.grade, saturation: 0.85, tint: [1.12, 0.96, 0.74] },
  },
  // thick grey-green smog that swallows the towers within a kilometre or two
  smog: {
    ...NIGHT,
    sky: 0x1e282c,
    skyTop: 0.5,
    fogEnd: 1500,
    haze: 1.8,
    districtGlow: 0.0014,
    air: [0.006, 0.0095, 0.0115],
    airGlow: [0.04, 0.064, 0.076],
    sun: { color: 0xb0c4cc, intensity: 0.3 },
    ambient: { color: 0x30424a, intensity: 0.3 },
    bloom: { ...NIGHT.bloom, strength: 1 },
    exposure: 1.5,
    grade: { ...NIGHT.grade, saturation: 0.75 },
  },
};

// Set a look on a running Cinematic game (at launch, and from the panel).
export function applyLook(game: Game, look: Look): void {
  const fog = game.scene.fog;
  if (fog) {
    fog.color.setHex(look.sky); // the same Color as the sky and the wet reflections
    if ('far' in fog) fog.far = look.fogEnd;
  }
  game.sunLight.color.setHex(look.sun.color);
  game.sunLight.intensity = look.sun.intensity;
  game.ambientLight.color.setHex(look.ambient.color);
  game.ambientLight.intensity = look.ambient.intensity;
  const haze = game.heightFog;
  if (haze) {
    haze.density = look.haze;
    const u = haze.composite.uniforms;
    u.skyTop.value = look.skyTop;
    u.airBase.value.set(...look.air);
    u.airGlow.value.set(...look.airGlow);
    if (haze.signHaze) haze.signHaze.uniforms.glowStrength.value = look.districtGlow;
  }
  Object.assign(game.bloomPass, look.bloom);
  game.renderer.toneMappingExposure = look.exposure;
  if (game.grade) {
    const u = game.grade.uniforms;
    u.contrast.value = look.grade.contrast;
    u.saturation.value = look.grade.saturation;
    u.highlights.value = look.grade.highlights;
    u.tint.value.set(...look.grade.tint);
  }
}
