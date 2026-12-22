// Ad art: the two atlases (built by scripts/assets/build_ad_atlases.py) and how
// wall signs (src/generation/signs.ts) are drawn from them.
//
// Every sign is one instance of a unit quad in the InstancePool. Its art's
// rectangle in the atlas and its animation are per-instance data
// (INSTANCE_DATA); the sign material's shader maps the quad's UVs into that
// rectangle and animates it on the world clock.

import type { Material } from 'three';
import { INSTANCE_DATA } from '../classes/InstancePool.ts';
import atlasData from '../assets/adAtlases.json';
import type { SignAtlas, SignEffect } from '../generation/signs.ts';

export interface AdArt {
  id: string;
  kind: string; // 'neon' | 'ad' | 'design' | 'picture' | 'video'
  aspect: number; // width / height
  uv: [number, number, number, number]; // u0, v0, u1, v1 in the atlas
  brightness: number; // how bright it reads (see the build script)
  edge: number; // how bright its border is: dark-background art works as a hologram
  gain: number; // emission multiplier that evens out brightness across all art
  light: [number, number, number]; // mean linear colour: the light it spills (signLight.ts)
}

export interface AdAtlas {
  file: string;
  fallback?: string; // videos: the H.264 file
  size: number; // width
  height?: number; // when not square
  entries: AdArt[];
}

export const AD_ATLASES = atlasData as unknown as Record<SignAtlas, AdAtlas>;

// material and quad model per atlas (AssetManager). Each atlas has its own quad
// geometry because the pool keeps per-instance data on the geometry.
export const AD_MATERIALS: Record<SignAtlas, string> = {
  neon: 'ads_neon',
  posters: 'ads_posters',
  screens: 'ads_screens',
  videos: 'ads_videos',
  billboards: 'ads_billboards',
  lightshow: 'film_lightshow', // always light over glass
  logos: 'film_logos',
};
export const SIGN_MODELS: Record<SignAtlas, string> = {
  neon: 'sign_neon',
  posters: 'sign_posters',
  screens: 'sign_screens',
  videos: 'sign_videos',
  billboards: 'sign_billboards',
  lightshow: 'film_lightshow',
  logos: 'film_logos',
};

// A film's, by atlas: see-through light over a tower's glass (AssetManager).
// Its quads are its own, as each batch needs a geometry to itself.
export const FILM_ATLASES = ['posters', 'screens', 'videos', 'billboards', 'lightshow', 'logos'] as const;
export const filmKey = (atlas: SignAtlas) => 'film_' + atlas;

// effect codes in the instance data
export const SIGN_EFFECTS: Record<SignEffect, number> = {
  none: 0,
  video: 1,
  flicker: 2,
  show: 3,
  holo: 4,
  led: 5,
  logo: 6,
};
// how long a screen takes to wipe from one ad to the next, seconds
export const SWITCH_TIME = 0.9;

// The part of the art a sign of this aspect (width / height) shows: all of it
// when the shapes match, else the middle, cropped at the sides (or top and
// bottom). Only video signs differ from their art's shape.
export function artRect(art: AdArt, aspect: number): [number, number, number, number] {
  const [u0, v0, u1, v1] = art.uv;
  const r = aspect / art.aspect;
  if (Math.abs(r - 1) < 1e-3) return art.uv;
  if (r < 1) {
    const c = ((u1 - u0) * (1 - r)) / 2;
    return [u0 + c, v0, u1 - c, v1];
  }
  const c = ((v1 - v0) * (1 - 1 / r)) / 2;
  return [u0, v0 + c, u1, v1 - c];
}

// A sign instance's data (InstancePool INSTANCE_DATA): its art rectangle, the
// rectangle it is switching from, then effect, phase (0..1), world time the
// switch started (-1: none) and the old art's brightness. aspect: the sign's
// shape (see artRect).
export function signData(
  art: AdArt,
  aspect: number,
  effect: SignEffect,
  phase: number,
  from: AdArt | null = null,
  switchedAt = -1,
  fromGain = 0,
): number[] {
  return [
    ...artRect(art, aspect),
    ...artRect(from ?? art, aspect),
    SIGN_EFFECTS[effect],
    phase,
    switchedAt,
    fromGain,
  ];
}

// Makes a material with an emissive map sample each instance's art rectangle,
// scaled by the instance's brightness (the art's gain, InstancePool
// brightness), and animates it on the world clock: the sign's effect and the
// glitch wipe when a screen switches its art.
export function useInstanceArt(material: Material, time: { value: number }, film = false): void {
  const [data, prev, anim] = INSTANCE_DATA;
  const varyings = film ? VARYINGS + 'varying vec2 vFilm;\n' : VARYINGS;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader =
      `attribute vec4 ${data};\nattribute vec4 ${prev};\nattribute vec4 ${anim};\n${varyings}` +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vQuadUv = uv;
        vRect = ${data};
        vPrev = ${prev};
        vAnim = ${anim};${film ? '\nvFilm = uv * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));' : ''}`,
      );
    // a floating ad bobs a little in the air
    if (film)
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (abs(${anim}.x - 4.) < .5) transformed.y += .5 * sin(uTime * .6 + ${anim}.y * 40.) / length(instanceMatrix[1].xyz);`,
        );
    shader.fragmentShader =
      `uniform float uTime;\n${varyings}${ART_FRAGMENT_FUNCTIONS}` +
      shader.fragmentShader
        .replace('#include <emissivemap_fragment>', film ? ART_FRAGMENT + FILM_FRAGMENT : ART_FRAGMENT)
        .replace('#include <fog_fragment>', film ? FILM_FOG : ART_FOG)
        // a film's light is not scaled by how much its mesh hides
        .replace(
          '#include <premultiplied_alpha_fragment>',
          film ? '' : '#include <premultiplied_alpha_fragment>',
        );
  };
  // share one program between the sign materials
  material.customProgramCacheKey = () => (film ? 'instance-art-film' : 'instance-art');
}

// A film is only light: the haze takes some of it and adds none of its own (the
// wall behind has that already).
const FILM_FOG = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb *= 1.0 - 0.4 * fogFactor;
#endif
gl_FragColor.a = filmVeil;`;

// Opaque signs (picture ads) with fog: the panel's black ground takes the haze
// fully, like the wall it hangs on, while the art's light shines through it
// undimmed: the light added over the fogged wall, as when the signs were
// additive and unfogged. The colour before fog is the art's emission alone.
const ART_FOG = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb += fogColor * fogFactor;
#endif`;

// A film of LEDs on dark mesh: its light is added over the glass behind, which
// the mesh dims a little (filmVeil). The art's dark ground gives no light, its
// edges fade out, and close by the light breaks up into the mesh's rows.
const FILM_FRAGMENT = `
float filmVeil;
bool show = abs(vAnim.x - 3.) < .5;
if (show || vAnim.x > 5.5) {
  // a company's sign, or a word down a tower: solid glowing letters on clear
  // ground, and their light on the wall behind them (the art again, blurred by
  // its smaller mips)
  vec2 span = vRect.zw - vRect.xy, at = vRect.xy + vQuadUv * span;
  vec2 gx = dFdx(vQuadUv) * span, gy = dFdy(vQuadUv) * span;
  vec3 art = textureGrad(emissiveMap, at, gx, gy).rgb;
  float wide = 26. / 3072.; // atlas units the glow spreads
  vec3 halo = vec3(0.);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .7854;
    vec2 p = at + vec2(cos(a), sin(a)) * wide * (mod(float(i), 2.) < .5 ? .5 : 1.);
    halo += textureGrad(emissiveMap, clamp(p, vRect.xy, vRect.zw), vec2(wide, 0.), vec2(0., wide)).rgb;
  }
  vec2 rim = smoothstep(vec2(0.), show ? vec2(.1, .015) : vec2(.05, .1), min(vQuadUv, 1. - vQuadUv));
  float lum = max(art.r, max(art.g, art.b));
  // white lamps are dimmer than coloured ones, or the bloom swallows the name
  float white = dot(art, vec3(.2126, .7152, .0722));
  vec3 light = art * 1.7 / (1. + 1.5 * white * white) + halo / 8. * .3 * rim.x * rim.y * (1. - lum);
  filmVeil = smoothstep(.05, .5, lum);
  if (show) {
    // every 20 s it writes itself downwards, holds while a glint runs over it
    // now and then, and is wiped off the same way
    float t = fract(uTime / 20. + vAnim.y) * 20.;
    float down = 1. - vQuadUv.y;
    float drawn = clamp(t / 3., 0., 1.) * 1.05, wiped = clamp((t - 17.) / 2., 0., 1.) * 1.05;
    float on = smoothstep(0., .02, drawn - down) * smoothstep(0., .02, down - wiped + .02);
    float line = (1. - smoothstep(0., .05, abs(down - drawn))) * step(t, 3.);
    float glint = down - fract(t / 5.) * 1.6 + .3;
    light *= on * (1. + line + .4 * exp(-glint * glint * 160.));
    filmVeil *= on;
  }
  totalEmissiveRadiance = emissive * light;
  #ifdef USE_COLOR
    totalEmissiveRadiance *= vColor.r;
  #endif
} else if (vAnim.x > 4.5) {
  // a media wall: a dark screen of LED rows in panels, lamps down its sides.
  // Close by the rows and dots show; from afar it is a plain bright picture
  vec2 size = vFilm / max(vQuadUv, vec2(1e-3)); // metres
  float t = uTime + vAnim.y * 100.;
  const float RIM = 1.1; // the dark border the lamps sit on
  vec2 q = (vFilm - RIM) / (size - 2. * RIM);
  float inside = step(0., min(min(q.x, q.y), min(1. - q.x, 1. - q.y)));
  vec2 span = vRect.zw - vRect.xy;
  vec3 art = textureGrad(emissiveMap, vRect.xy + clamp(q, 0., 1.) * span, dFdx(vQuadUv) * span, dFdy(vQuadUv) * span).rgb;
  float px = max(fwidth(vFilm.x), fwidth(vFilm.y));
  float near = 1. - smoothstep(.12, .4, px);
  float rows = mix(.68, smoothstep(.1, .3, abs(fract(vFilm.y / .8) - .5) * 2.) * .9, near);
  float dots = mix(1., .8 + .2 * cos(vFilm.x * 6.2832 / .4), 1. - smoothstep(.05, .16, px));
  vec2 panel = size / max(floor(size / vec2(6., 9.) + .5), 1.);
  vec2 seam = min(mod(vFilm, panel), panel - mod(vFilm, panel));
  float joint = mix(.55, 1., smoothstep(.06, .06 + max(.08, px), min(seam.x, seam.y)));
  float roll = fract(vQuadUv.y + t * .05) - .5;
  vec3 light = art * inside * rows * dots * joint * (1. + .25 * exp(-roll * roll * 60.)) * mix(2.5, 2., near);
  light /= 1. + .55 * dot(art, vec3(.2126, .7152, .0722)); // pale pictures would burn out
  // lamps every few metres, a few of them twinkling
  vec2 lamp = vec2(min(vFilm.x, size.x - vFilm.x) - RIM * .5, mod(vFilm.y, 4.) - 2.);
  float id = floor(vFilm.y / 4.) + (vQuadUv.x > .5 ? 57. : 0.);
  float on = .55 + .45 * step(.3, signHash(id + floor(t * .8 + signHash(id) * 9.)));
  float r = max(.3, px);
  light += vec3(1., .86, .62) * on * 2.2 * (1. - smoothstep(r * .6, r * 1.3, length(lamp))) * min(1., .3 / px);
  totalEmissiveRadiance = emissive * light;
  #ifdef USE_COLOR
    totalEmissiveRadiance *= vColor.r;
  #endif
  filmVeil = 1.;
} else if (vAnim.x > 3.5) {
  // a floating ad: a picture of light in thin air. Its dark parts are clear,
  // its bright ones half hide the windows behind; fine scan lines, colours
  // that part a little at the sides, and now and then a glitch
  vec2 size = vFilm / max(vQuadUv, vec2(1e-3)); // metres
  float t = uTime + vAnim.y * 100.;
  float glitch = step(.93, signHash(floor(t * .7))) * step(.5, signHash(floor(t * 14.)));
  float shift = (signHash(floor(vFilm.y * .8) + floor(t * 14.)) - .5) * .045 * glitch;
  vec2 q = vec2(vQuadUv.x + shift, vQuadUv.y);
  float split = .12 / size.x + abs(vQuadUv.x - .5) * .006 + .012 * glitch;
  vec2 span = vRect.zw - vRect.xy;
  vec2 gx = dFdx(vQuadUv) * span, gy = dFdy(vQuadUv) * span;
  vec3 art = vec3(
    textureGrad(emissiveMap, vRect.xy + clamp(q - vec2(split, 0.), 0., 1.) * span, gx, gy).r,
    textureGrad(emissiveMap, vRect.xy + clamp(q, 0., 1.) * span, gx, gy).g,
    textureGrad(emissiveMap, vRect.xy + clamp(q + vec2(split, 0.), 0., 1.) * span, gx, gy).b);
  float px = fwidth(vFilm.y);
  float rows = mix(.7, .55 + .45 * cos(vFilm.y * 6.2832 / .4), 1. - smoothstep(.06, .2, px));
  float roll = fract(vQuadUv.y + t * .09) - .5;
  vec2 rim = min(vFilm, size - vFilm);
  float lum = max(art.r, max(art.g, art.b));
  float fade = smoothstep(0., .9, min(rim.x, rim.y));
  vec3 light = art * smoothstep(.02, .25, lum) * rows * (1. + .5 * exp(-roll * roll * 160.)) * fade;
  // the projector's frame: a hairline, and brighter corners
  float width = max(.14, px);
  float line = 1. - smoothstep(width, width * 2., min(rim.x, rim.y));
  float corner = step(max(rim.x, rim.y), min(size.x, size.y) * .14);
  vec3 tint = mix(vec3(.25, .8, 1.), vec3(1., .35, .8), step(.6, vAnim.y));
  light = light * 2.3 / (1. + .8 * lum) + tint * (.018 * rows * fade + line * (.15 + .8 * corner));
  totalEmissiveRadiance = emissive * light;
  #ifdef USE_COLOR
    totalEmissiveRadiance *= vColor.r;
  #endif
  filmVeil = fade * mix(.72, .95, smoothstep(.03, .4, lum));
} else {
  float lum = max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b));
  totalEmissiveRadiance *= smoothstep(.03, .3, lum);
  vec2 rim = smoothstep(vec2(0.), vec2(.07, .035), min(vQuadUv, 1. - vQuadUv));
  totalEmissiveRadiance *= rim.x * rim.y;
  float px = fwidth(vFilm.y); // metres
  float rows = mix(.55, .5 + .5 * cos(vFilm.y * 6.2832 / .5), .75 * (1. - smoothstep(.08, .25, px)));
  // bright enough to stand out across the skyline, dark art lifted the most
  totalEmissiveRadiance *= (.35 + .65 * rows) * 5.5 / (1. + 2. * lum + 14. * lum * lum);
  filmVeil = mix(.55, .9, smoothstep(.03, .4, lum)) * rim.x * rim.y;
}
`;

const VARYINGS = `varying vec2 vQuadUv;
varying vec4 vRect;
varying vec4 vPrev;
varying vec4 vAnim;
`;

const ART_FRAGMENT_FUNCTIONS = `float signHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
`;

// Effects stay low-frequency (no fine scanlines): the bloom and distance would
// turn fine patterns into shimmer.
const ART_FRAGMENT = `#ifdef USE_EMISSIVEMAP
{
  vec2 q = vQuadUv;
  float t = uTime + vAnim.y * 100.0;
  float glow = 1.0;
  if (abs(vAnim.x - 1.0) < 0.5) {
    // video: a slow zoom and pan inside the art, a soft bright band rolling down
    float zoom = 1.0 - 0.15 * (0.5 + 0.5 * sin(t * 0.45));
    q = (q - 0.5) * zoom + 0.5 + vec2(sin(t * 0.23), cos(t * 0.31)) * 0.5 * (1.0 - zoom);
    float roll = fract(vQuadUv.y + t * 0.12) - 0.5;
    glow += 0.3 * exp(-roll * roll * 120.0);
  } else if (abs(vAnim.x - 2.0) < 0.5) {
    // flicker: now and then the tube stutters for a moment
    float bad = step(0.75, signHash(floor(t * 0.4)));
    glow *= 1.0 - 0.9 * bad * step(0.4, signHash(floor(t * 15.0)));
  }
  // switching: the new art wipes down over the old one behind a glitch band
  float p = vAnim.z < 0.0 ? 1.0 : clamp((uTime - vAnim.z) / ${SWITCH_TIME.toFixed(2)}, 0.0, 1.0);
  float edge = 1.1 - 1.2 * p; // the wipe line, top (1) to bottom (0)
  bool fresh = p >= 1.0 || vQuadUv.y > edge;
  if (p < 1.0) {
    float band = 1.0 - smoothstep(0.0, 0.1, abs(vQuadUv.y - edge));
    q.x += (signHash(floor(vQuadUv.y * 30.0) + floor(uTime * 24.0)) - 0.5) * 0.25 * band;
    glow += 1.5 * band;
  }
  q = clamp(q, 0.0, 1.0);
  vec4 rect = fresh ? vRect : vPrev;
  // mip level from the unanimated mapping, so the glitch rows don't seam
  vec2 base = vRect.xy + vQuadUv * (vRect.zw - vRect.xy);
  vec4 emissiveColor = textureGrad(emissiveMap, rect.xy + q * (rect.zw - rect.xy), dFdx(base), dFdy(base));
  totalEmissiveRadiance *= emissiveColor.rgb * glow;
  #ifdef USE_COLOR
    totalEmissiveRadiance *= fresh ? vColor.r : vAnim.w;
  #endif
}
#endif`;
