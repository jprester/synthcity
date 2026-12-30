// How detail comes and goes with the distance. Swapping a mesh in one frame
// shows, so whatever is only drawn near is blended in over a band of distance
// instead, pixel by pixel in a fixed fine pattern. It stays opaque: no sorting
// and nothing drawn twice. Of two versions of a thing each pixel shows one.
//
// A mesh may be swapped (GeneratorItem_CityBlock, StreetFurnitureKit, RoadKit)
// only where its shader has faded it out, so every band here ends short of the
// distance at which the mesh goes.

export type Band = readonly [full: number, gone: number]; // metres

// buildings, by the distance on the ground to the middle of the lot, times the
// quality preset's detail scale
export const PROP_BAND: Band = [220, 335]; // rooftop plant, fins, sign frames
export const TRIM_BAND: Band = [880, 1130]; // what is thinner than a pixel far off
// street furniture and shop fronts, times the detail scale
export const SMALL_BAND: Band = [85, 130]; // small props; the detailed versions of large ones
export const LARGE_BAND: Band = [185, 258];
// road vehicles: the full models, the simple ones, the plain shapes
export const CAR_BANDS: readonly [Band, Band, Band] = [
  [70, 120],
  [190, 280],
  [660, 800],
];

export const band = ([full, gone]: Band, distance: string) =>
  `(1. - smoothstep(${full.toFixed(1)}, ${gone.toFixed(1)}, ${distance}))`;

// fadeNoise: 0 to 1, evenly spread over neighbouring pixels (interleaved
// gradient noise). Draw a pixel when it is under the share that shows; the
// other version of the same thing draws the rest.
export const FADE_GLSL = /* glsl */ `
  float fadeNoise() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))); }
`;
// vShow: the part of the pattern, from x up to y, that this version fills
export const SHOW_GLSL = /* glsl */ `
  flat varying vec2 vShow;
  ${FADE_GLSL}
  bool hidden() { float n = fadeNoise(); return n < vShow.x || n >= vShow.y; }
`;
