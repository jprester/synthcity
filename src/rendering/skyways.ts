// The shading of the skyways (src/generation/skyways.ts): the decks with
// their lamps, structure, trees and lit tubes. The lamps are
// not lights: every surface knows its place along the walk, and works out the
// pools of light from that.

import { MeshBasicMaterial } from 'three';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';

export const PART = {
  walk: 0,
  concrete: 1,
  edge: 2,
  lamp: 3,
  glass: 4,
  portal: 5,
  beacon: 6,
  steel: 7,
  rail: 8,
  leaf: 9,
  bark: 10,
  track: 11,
} as const;
export const LAMP_PITCH = 11; // about; fitted to each piece
export const LAMP_HEIGHT = 3.5;

const LAMP = 'vec3(1., .56, .24)';

const SURFACE = /* glsl */ `
  float skyLine(float d, float width, float aa) { return 1. - smoothstep(width - aa, width + aa, abs(d)); }
  float skyGrit(vec2 p) {
    vec3 v = fract(vec3(p.xyx) * vec3(.1031, .103, .0973));
    v += dot(v, v.yzx + 33.33);
    return fract((v.x + v.y) * v.z);
  }
  float skyNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(skyGrit(i), skyGrit(i + vec2(1., 0.)), f.x),
               mix(skyGrit(i + vec2(0., 1.)), skyGrit(i + vec2(1., 1.)), f.x), f.y);
  }
  // the light of the lamps on both sides at a place on the deck
  float lampPool(float aside, float half_, float phase, float h) {
    float along = (fract(phase) - .5) * ${LAMP_PITCH}.;
    float side = half_ - 1. - abs(aside);
    float up = ${LAMP_HEIGHT} - h;
    float d2 = along * along + side * side + up * up;
    return 11. * max(up, .5) / (d2 * sqrt(d2) + 4.);
  }
`;

const SHADE = /* glsl */ `
  float part = vLook.x, half_ = vLook.y, tint = vLook.z;
  float aside = vPlace.x, s = vPlace.y, h = vPlace.z, phase = vPlace.w;
  vec3 n = normalize(vSkyNormal);
  vec3 strip = tint < .5 ? vec3(1., .34, .06) : tint < .8 ? vec3(.05, .75, 1.) : vec3(1., .1, .35);
  vec3 paint = vec3(0.);
  if (part < .5) {
    // large pale slabs, with a strip of darker ones and lines of light let in
    float ax = abs(aside);
    float aa = clamp(fwidth(aside) * .6, .008, .5), as_ = clamp(fwidth(s) * .6, .008, 1.);
    float pool = lampPool(aside, half_, phase, 0.);
    bool bed = half_ > 6. && ax < 3.5;
    vec2 slab = vec2(floor(aside / 1.2), floor(s / 1.8 + .5 * mod(floor(aside / 1.2), 2.)));
    float near = 1. - smoothstep(.1, .6, max(aa, as_));
    float seam = max(skyLine(fract(aside / 1.2) * 1.2 - .6 - .58, .02, aa),
                     skyLine(fract(s / 1.8 + .5 * mod(slab.x, 2.)) * 1.8 - .9 - .88, .02, as_)) * near;
    float tone = mix(1., .72 + .5 * skyGrit(slab), near) * (.75 + .4 * skyNoise(vec2(aside, s * .4)));
    vec3 albedo = vec3(.085, .086, .09) * tone * (1. - .55 * seam);
    float border = half_ - .75;
    albedo *= 1. - .5 * step(border, ax);
    if (bed) albedo = vec3(.018, .02, .023) * (.6 + .7 * skyNoise(vec2(aside * 3., s * 2.)));
    paint = albedo * (vec3(.05, .085, .11) + ${LAMP} * .85 * pool);
    // rain-wet: the lamps and the signs glint on it
    paint += ${LAMP} * .02 * pool * smoothstep(.5, .95, skyNoise(vec2(aside * 1.3, s * .4)));
    paint += signLight(vSkyWorld, vec3(0., 1., 0.), 0.) * (bed ? .05 : .14);
    if (!bed) paint += strip * .34 * skyLine(ax - border, .035, aa) * step(.12, abs(fract(s / 3.6) - .5));
  } else if (part < 1.5 || (part > 6.5 && part < 7.5) || part > 10.5) {
    bool steel = part > 6.5 && part < 7.5;
    bool track = part > 10.5;
    float grime = .6 + .55 * skyNoise(vec2(s * .5, h * 1.6 + aside)) - .25 * skyNoise(vec2(s * 3.1, h * .3 + aside * .4));
    float joint = steel ? 0. : skyLine(mod(s, 6.) - 3., .05, clamp(fwidth(s) * .6, .02, 1.2));
    vec3 albedo = (steel ? vec3(.035, .042, .05) : vec3(.085, .087, .09)) * grime * (1. - .6 * joint);
    // a guide beam's running face is worn bright
    if (track && n.y > .5) albedo = vec3(.16, .165, .17) * grime;
    // the city's glow from below, and a little sky
    vec3 light = mix(vec3(.07, .11, .135), vec3(.13, .125, .13), .5 - .5 * n.y);
    // the lamps, on what faces the walk
    float inner = h > -.1 ? 1. : 0.;
    light += ${LAMP} * inner * lampPool(min(abs(aside), half_ - 1.2), half_, phase, h) * (.34 + .4 * max(n.y, 0.));
    // the light strip washes the side and the downlights the underside
    if (h < 1.3 && abs(aside) > half_ - .4) light += strip * .28 * exp(-1.9 * abs(h + .55));
    if (n.y < -.4) {
      float down = (fract(phase) - .5) * ${LAMP_PITCH}.;
      light += ${LAMP} * .5 * exp(-.16 * (down * down + aside * aside));
    }
    paint = albedo * light + albedo * signLight(vSkyWorld, n, 0.) * 3.;
  } else if (part < 2.5) {
    paint = strip * .62;
  } else if (part < 3.5) {
    paint = ${LAMP} * 3.4;
  } else if (part < 4.5) {
    // a glazed corridor, lit from its ceiling
    float bay = abs(fract(s / 2.4) - .5) * 2.4;
    float mullion = smoothstep(1.2 - .07 - fwidth(s) * .5, 1.2 - .07 + fwidth(s) * .5, bay);
    vec3 lit = tint < .5 ? vec3(1., .66, .34) : tint < .8 ? vec3(.5, .85, 1.) : vec3(1., .82, .6);
    float up = clamp((h - .4) / 3., 0., 1.);
    float room = skyGrit(vec2(floor(s / 2.4), 3.));
    paint = lit * (.07 + .34 * up * up + .5 * smoothstep(.86, .93, up)) * (.7 + .5 * room);
    paint *= 1. - .92 * mullion;
    paint *= 1. - .8 * skyLine(h - 1.25, .04, clamp(fwidth(h) * .6, .01, .3));
  } else if (part < 5.5) {
    // the mouth of a tunnel into the building, seen into by casting the view
    // ray at its walls
    vec3 look_ = normalize(vSkyWorld - cameraPosition);
    vec3 lateral = normalize(cross(vec3(0., 1., 0.), n));
    vec3 ray = vec3(dot(look_, lateral), look_.y, max(-dot(look_, n), .02));
    vec3 from = vec3((phase < .5 ? 1. : -1.) * aside, h, 0.);
    vec3 size = vec3(half_ + .15, half_ > 6. ? 6. : 4.5, half_ > 6. ? 26. : 14.);
    vec3 to = vec3((sign(ray.x) * size.x - from.x) / (abs(ray.x) < 1e-3 ? 1e-3 * sign(ray.x + 1e-6) : ray.x),
                   ((ray.y > 0. ? size.y : 0.) - from.y) / (abs(ray.y) < 1e-3 ? 1e-3 * sign(ray.y + 1e-6) : ray.y),
                   size.z / ray.z);
    float hit = min(to.x, min(to.y, to.z));
    vec3 at = from + ray * hit;
    vec3 warm = mix(vec3(1., .56, .24), vec3(.75, .9, 1.), step(.8, fract(tint * 7.)));
    float lampAlong = (fract(at.z / 5.2 + .5) - .5) * 5.2;
    float fade = exp(-.05 * at.z);
    float glow = .3 + .7 * exp(-.18 * lampAlong * lampAlong);
    paint = warm * fade * glow * (hit == to.y ? (ray.y > 0. ? .05 : .045) : .035 + .05 * at.y / size.y);
    if (hit == to.y && ray.y > 0.)
      paint += warm * 1.5 * fade * skyLine(abs(at.x) - size.x * .5, .3, .08) * skyLine(lampAlong, 1.5, .1);
    if (hit == to.x) paint *= .86 + .14 * step(.08, abs(fract(at.z / 2.6) - .5) * 2.);
    if (hit == to.z) paint = warm * .012;
  } else if (part > 7.5 && part < 8.5) {
    // frosted glass, lit from its foot
    float pane = skyLine(fract(s / 1.9) * 1.9 - .95, .03, clamp(fwidth(s) * .6, .01, .5));
    float up = clamp((h - .14) / .95, 0., 1.);
    paint = mix(vec3(.006, .013, .017), strip * .11, exp(-4.5 * up));
    paint += ${LAMP} * .003 * lampPool(half_ - 1.2, half_, phase, h);
    paint *= 1. - .75 * pane;
    paint += signLight(vSkyWorld, n, 0.) * .04;
  } else if (part > 8.5 && part < 10.5) {
    float leaf = skyNoise(vec2(s * 7. + h * 3., aside * 7. - h * 5.));
    // ragged edges: gaps between the leaves
    if (part < 9.5 && skyNoise(vec2(s * 9. - h * 4., aside * 9. + h * 8.)) < .36) discard;
    vec3 albedo = part > 9.5 ? vec3(.045, .032, .022)
      : mix(vec3(.012, .034, .012), vec3(.05, .085, .02), leaf * leaf);
    // lit from the lamps at the sides and by a spot in the planter
    vec3 light = vec3(.06, .10, .12) + ${LAMP} * (.28 * lampPool(aside, half_, phase, min(h, 2.6))
      + (.75 + .5 * max(-n.y, 0.)) * exp(-.55 * max(h - .6, 0.)));
    paint = albedo * light * (.35 + .9 * leaf);
  } else {
    paint = vec3(1.6, .02, .012) * (.25 + .75 * smoothstep(.2, .9, sin(worldTime * 1.6 + tint * 40.)));
  }
  diffuseColor.rgb = paint;
`;

export function skywayMaterial(time: { readonly value: number }): MeshBasicMaterial {
  const material = new MeshBasicMaterial();
  material.customProgramCacheKey = () => 'skyway-deck';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.worldTime = time;
    Object.assign(shader.uniforms, signLightUniforms);
    const varyings = `varying vec4 vPlace; flat varying vec3 vLook; varying vec3 vSkyNormal, vSkyWorld;`;
    shader.vertexShader =
      `attribute vec4 place; attribute vec3 look;\n${varyings}\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPlace = place;
        vLook = look;
        vSkyNormal = normal;
        vSkyWorld = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;`,
      );
    shader.fragmentShader =
      'uniform float worldTime;\n' +
      varyings +
      SIGN_LIGHT_GLSL +
      SURFACE +
      shader.fragmentShader.replace('#include <color_fragment>', SHADE);
  };
  return material;
}
