// The street furniture's shading: one material for every prop
// (src/classes/StreetFurnitureKit.ts) and the soft shadow under them.
//
// Each face has a finish and a position on the face; panels, louvres, stripes
// and lamps are drawn here instead of with textures. Each instance carries its
// paint, the colour of its light and whether that light works.

import {
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshPhongMaterial,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { CELL_SIZE, ROAD_WIDTH } from '../generation/world.ts';
import type { Glow, Tone } from '../generation/streetFurniture.ts';
import { STREET_GLSL } from './sidewalk.ts';
import { band, LARGE_BAND, SHOW_GLSL, SMALL_BAND } from './fade.ts';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';

export const FINISH = {
  fixed: 0, // the vertex colour as it is
  paint: 1, // the instance's paint, shaded by the vertex colour
  lamp: 2, // a lamp in the instance's light
  goods: 3, // a vending machine's window (u, v 0 to 1)
  map: 4, // a route map or directions (u, v 0 to 1)
  louvre: 5, // slats (v in metres)
  stripes: 6, // hazard stripes (u, v in metres)
  status: 7, // a small status light
  band: 8, // a reflector
  glass: 9, // dark glass
  pad: 10, // a payment pad (u, v 0 to 1)
  rail: 11, // paint, or hazard stripes when the paint is the hazard yellow
} as const;
export type Finish = (typeof FINISH)[keyof typeof FINISH];

// linear colours
export const TONES: Record<Tone, readonly [number, number, number]> = {
  graphite: [0.035, 0.04, 0.047],
  steel: [0.17, 0.19, 0.21],
  bronze: [0.1, 0.066, 0.042],
  olive: [0.068, 0.082, 0.052],
  rust: [0.13, 0.055, 0.028],
  teal: [0.02, 0.105, 0.115],
  red: [0.2, 0.018, 0.016],
  cream: [0.3, 0.26, 0.19],
  hazard: [0.42, 0.21, 0.018],
};
export const GLOWS: Record<Glow, readonly [number, number, number]> = {
  warm: [1, 0.62, 0.3],
  cool: [0.62, 0.86, 1],
  amber: [1, 0.46, 0.12],
  cyan: [0.2, 0.85, 1],
  magenta: [1, 0.22, 0.62],
  green: [0.3, 1, 0.55],
};

const surface = /* glsl */ `
  flat varying float vFinish;
  flat varying vec4 vPaint; // paint, variation
  flat varying vec4 vGlow; // light, 1 if it works
  varying vec3 vTint; // vertex colour
  varying vec2 vFace;
  varying float vShade; // contact and cavity darkening
  varying vec3 vPropP, vPropN;
  uniform float worldTime, uFar;

  float box2(vec2 p, vec2 c, vec2 r, vec2 aa) {
    vec2 q = smoothstep(r + aa, r - aa, abs(p - c));
    return q.x * q.y;
  }
  float hash2(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(.1031, .103, .0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  // rows of cans and bottles on lit shelves
  vec3 goods(vec2 uv, float seed, vec3 light, float on) {
    vec2 grid = vec2(7., 5.);
    vec2 cell = uv * grid;
    vec2 id = floor(cell), q = fract(cell);
    vec2 aa = fwidth(cell);
    float detail = 1. - smoothstep(.25, .9, max(aa.x, aa.y));
    float r = hash2(id + seed * 91.), k = hash2(id.yy + vec2(floor(id.x / 2.), seed * 57.));
    vec3 can = k < .22 ? vec3(.85, .06, .05) : k < .4 ? vec3(.9, .5, .06) : k < .58 ? vec3(.06, .4, .75)
      : k < .74 ? vec3(.1, .55, .25) : vec3(.75, .74, .68);
    float tall = .3 + .07 * hash2(id.yy + seed * 13.);
    float body = box2(q, vec2(.5, .12 + tall), vec2(.31, tall), aa + .02) * step(.1, r);
    float label = box2(q, vec2(.5, .12 + tall), vec2(.31, tall * .36), aa + .02) * step(.1, r);
    float shelf = box2(q, vec2(.5, .05), vec2(.6, .05), aa + .01);
    // the light runs down the sides and falls off over each shelf
    vec3 back = light * (.025 + .07 * q.y);
    vec3 c = mix(back, can * (.16 + .34 * q.y), body);
    c = mix(c, mix(vec3(.8), can, .35) * .42, label * .7);
    c += light * shelf * .3;
    c = mix(light * .1 + can * .05, c, detail);
    return c * mix(.03, 1., on);
  }

  // A line map (even seeds) or directions with arrows: shapes that read as
  // such from a few steps away, never as text.
  vec3 wayMap(vec2 uv, float seed, vec3 light, float on) {
    vec2 aa = max(fwidth(uv), vec2(.001)) * .7;
    float far = smoothstep(.03, .16, max(aa.x, aa.y));
    vec3 ground = light * .012, ink = light * .6;
    vec3 c = ground;
    float head = box2(uv, vec2(.5, .92), vec2(.5, .08), aa);
    c = mix(c, light * .26, head);
    c = mix(c, ground, box2(uv, vec2(.2, .92), vec2(.1, .035), aa));
    if (fract(seed * 7.) < .55) {
      // three lines with their stops
      for (int i = 0; i < 3; i++) {
        float f = float(i), x = .25 + .25 * f;
        vec3 hue = i == 0 ? vec3(1., .5, .1) : i == 1 ? vec3(.2, .8, 1.) : vec3(.95, .25, .45);
        float bend = .1 * (hash2(vec2(f, seed * 31.)) - .5);
        float path = x + bend * smoothstep(.35, .5, uv.y);
        float line = box2(vec2(uv.x - path, uv.y), vec2(0., .44), vec2(.022, .33), aa);
        vec2 stop = vec2((uv.x - path) * .5, fract(uv.y * 8. + f * .33) / 8. - .0625);
        c = mix(c, hue * .55, line);
        c = mix(c, vec3(1.), line * smoothstep(.02, .012, length(stop)));
      }
    } else {
      // four rows: an arrow, a name and a distance
      float row = floor(uv.y * 5.), v = fract(uv.y * 5.);
      if (row < 4.) {
        float a = .12 + .05;
        vec2 p = vec2(hash2(vec2(row, seed * 17.)) < .5 ? uv.x - a : a - uv.x, v - .5);
        float arrow = step(abs(p.y) * .4, p.x + .05) * step(p.x, .05) * step(abs(p.y), .3);
        float word = .16 + .2 * hash2(vec2(row, seed * 43.));
        c = mix(c, ink, arrow * .9);
        c = mix(c, ink * .75, box2(vec2(uv.x, v), vec2(.3 + word * .5, .56), vec2(word * .5, .13), aa * vec2(1., 5.)));
        c = mix(c, ink * .3, box2(vec2(uv.x, v), vec2(.4, .24), vec2(.1, .06), aa * vec2(1., 5.)));
      }
    }
    c = mix(c, light * .09, far);
    return c * mix(.04, 1., on);
  }

  struct Prop { vec3 albedo; vec3 emit; };
  Prop propSurface() {
    Prop s;
    float on = vGlow.a;
    s.albedo = vTint;
    s.emit = vec3(0.);
    float pixel = max(fwidth(vFace.x), fwidth(vFace.y));
    // the lit parts fade out before the props are dropped
    float near = 1. - smoothstep(.72, .97, distance(cameraPosition, vPropP) / uFar);
    int f = int(vFinish + .5);
    if (f == ${FINISH.paint} || f == ${FINISH.rail}) {
      // worn, streaked paint: dirtier towards the ground
      vec2 q = vec2(vFace.x * 5. + vPaint.a * 40., vPropP.y * 1.6);
      float close = 1. - smoothstep(.02, .12, length(fwidth(vPropP)));
      float wear = streetNoise(q * 1.7) * .6 + streetNoise(q * vec2(5., 9.)) * .4;
      s.albedo = vPaint.rgb * vTint * (1. + (wear - .5) * .55 * close);
      s.albedo *= .68 + .32 * smoothstep(0., .9, vPropP.y - .2);
      if (f == ${FINISH.rail} && vPaint.r > .4) {
        float d = fract((vFace.x + vFace.y) * 2.6);
        float w = fwidth((vFace.x + vFace.y) * 2.6);
        s.albedo = mix(vec3(.02), s.albedo, mix(smoothstep(.5 - w, .5 + w, d), .5, smoothstep(.3, 1., w)));
      }
    } else if (f == ${FINISH.lamp}) {
      s.emit = vGlow.rgb * 1.25 * on * near * vTint;
      s.albedo = vec3(.18);
    } else if (f == ${FINISH.goods}) {
      s.emit = goods(vFace, vPaint.a, mix(vec3(.86, .93, 1.), vGlow.rgb, .45), on) * .62 * near;
      s.albedo = vec3(.03);
    } else if (f == ${FINISH.map}) {
      s.emit = wayMap(vFace, vPaint.a, vGlow.rgb, on) * .6 * near;
      s.albedo = vec3(.03);
    } else if (f == ${FINISH.louvre}) {
      float v = fract(vFace.y / .06);
      float w = fwidth(vFace.y / .06);
      float slat = mix(.35 + .95 * smoothstep(.0, .75, v) * smoothstep(1., .9, v), .8, smoothstep(.3, 1., w));
      s.albedo = vPaint.rgb * vTint * slat;
    } else if (f == ${FINISH.stripes}) {
      float d = fract((vFace.x + vFace.y) * 4.);
      float w = fwidth((vFace.x + vFace.y) * 4.);
      s.albedo = mix(vec3(.022), vec3(.34, .18, .02), mix(smoothstep(.5 - w, .5 + w, d), .5, smoothstep(.3, 1., w)));
    } else if (f == ${FINISH.status}) {
      // most steady green, some a slow blinking amber
      vec3 c = vPaint.a < .7 ? vec3(.1, 1., .45) : vec3(1., .3, .03) * step(.5, fract(worldTime * .6 + vPaint.a * 9.));
      s.emit = c * 1.4 * on * near;
      s.albedo = vec3(.04);
    } else if (f == ${FINISH.band}) {
      s.albedo = vec3(.55, .5, .42);
      s.emit = vec3(.05, .042, .03) * near;
    } else if (f == ${FINISH.glass}) {
      vec3 V = normalize(cameraPosition - vPropP);
      float rim = pow(1. - abs(dot(V, vPropN)), 3.);
      s.albedo = mix(vec3(.012, .018, .023), vec3(.09, .13, .16), rim);
    } else if (f == ${FINISH.pad}) {
      vec2 aa = fwidth(vFace);
      float screen = box2(vFace, vec2(.5, .72), vec2(.36, .16), aa);
      vec2 k = fract(vFace * vec2(3.6, 9.)) - .5;
      float keys = step(.12, vFace.y) * step(vFace.y, .46) * smoothstep(.36, .3, max(abs(k.x), abs(k.y)));
      s.albedo = vec3(.016) + .05 * keys;
      s.emit = vec3(.25, .95, .7) * .45 * screen * on * near;
    }
    s.albedo *= vShade;
    return s;
  }
`;

// The street lamp's light on an upright thing. Its colour and fall-off are the
// pavement's (sidewalk.ts), its direction comes from the nearest lamp head.
const light = /* glsl */ `
  vec3 lampPool(vec3 p, vec3 n) {
    const float cell = ${CELL_SIZE.toFixed(1)};
    vec2 q = p.xz + ${(ROAD_WIDTH / 2).toFixed(1)};
    vec2 r = q - cell * floor(q / cell + .5); // from the nearest crossing, along both axes
    bool east = abs(r.y) < abs(r.x);
    float across = east ? r.y : r.x;
    float along = east ? r.x : r.y;
    vec2 head = vec2(sign(across) * 8.2 - across, sign(along) * 38. - along);
    vec3 L = east ? vec3(head.y, 6.3 - p.y, head.x) : vec3(head.x, 6.3 - p.y, head.y);
    float facing = max(0., dot(n, normalize(L)) * .8 + .2);
    float fall = exp(-.023 * head.x * head.x - .011 * head.y * head.y);
    return fixture(p.xz, east) * (1.25 * fall * facing + .1 * exp(-length(head) * .09));
  }
`;

export interface FurnitureMaterial extends MeshPhongMaterial {
  // distance at which the furniture is dropped
  readonly far: { value: number };
  readonly detailScale: { value: number };
}

export function furnitureMaterial(time: { readonly value: number }, streetSeed: number): FurnitureMaterial {
  const far = { value: 300 };
  const detailScale = { value: 1 };
  const material = new MeshPhongMaterial({ color: 0xffffff, specular: 0x14181c, shininess: 28 });
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, signLightUniforms, {
      worldTime: time,
      uFar: far,
      uDetailScale: detailScale,
      streetSeed: { value: streetSeed },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 tint;
        attribute vec4 face; // finish, u, v, shade
        attribute vec4 instanceData, instancePrev, instanceAnim; // instanceAnim.x: 1 for a large prop's far version
        uniform float uDetailScale;
        flat varying vec2 vShow;
        flat varying float vFinish;
        flat varying vec4 vPaint, vGlow;
        varying vec3 vTint, vPropP, vPropN;
        varying vec2 vFace;
        varying float vShade;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFinish = face.x;
        vFace = face.yz;
        vShade = face.w;
        vTint = tint;
        vPaint = instanceData;
        vGlow = instancePrev;
        float away = distance(cameraPosition, (modelMatrix * instanceMatrix[3]).xyz) / uDetailScale;
        float small = ${band(SMALL_BAND, 'away')};
        vShow = instanceAnim.x > .5 ? vec2(small, ${band(LARGE_BAND, 'away')}) : vec2(0., small);
        if (vShow.y <= vShow.x) transformed = vec3(0.);
        vPropP = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;
        vPropN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\n' + SHOW_GLSL + SIGN_LIGHT_GLSL + STREET_GLSL + surface + light,
      )
      .replace(
        '#include <map_fragment>',
        `if (hidden()) discard;
        Prop prop = propSurface();
        diffuseColor.rgb = prop.albedo;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `vec3 fill = mix(vec3(.02, .032, .042), vec3(.05, .08, .1), vPropN.y * .5 + .5);
        // the signs' light; a roof hides its top from the lamps below it
        float lid = 1. - .85 * step(.5, vPropN.y) * step(2.2, vPropP.y);
        vec3 spill = signLight(vPropP, vec3(vPropN.x, 0., vPropN.z) * (1. - abs(vPropN.y)), 1.2) * lid;
        vec3 received = fill + spill * 2.2;
        received += lampPool(vPropP, vPropN);
        totalEmissiveRadiance = prop.emit + prop.albedo * received;`,
      );
  };
  material.customProgramCacheKey = () => 'street-furniture-2';
  return Object.assign(material, { far, detailScale });
}

// A soft dark patch under a prop, on a unit quad (x and z from -1 to 1),
// scaled to the footprint; the attribute face.xy is its position there.
export function contactMaterial(): MeshBasicMaterial & { detailScale: { value: number } } {
  const detailScale = { value: 1 };
  const material = new MeshBasicMaterial({
    color: new Color(0, 0, 0),
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailScale = detailScale;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vPatch;\nflat varying float vNear;\nuniform float uDetailScale;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPatch = position.xz;
        float away = distance(cameraPosition, (modelMatrix * instanceMatrix[3]).xyz) / uDetailScale;
        vNear = ${band(SMALL_BAND, 'away')};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPatch;\nflat varying float vNear;')
      .replace(
        '#include <map_fragment>',
        `vec2 e = 1. - smoothstep(.35, 1., abs(vPatch));
        diffuseColor.a = .62 * e.x * e.y * vNear;`,
      );
  };
  material.customProgramCacheKey = () => 'street-contact-2';
  return Object.assign(material, { detailScale });
}
