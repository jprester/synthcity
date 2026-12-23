// The monorail that hangs under the viaducts. Its trains run on one clock:
// where each is follows from the time and the distance along the line, so the
// pieces of a line (built by different blocks) agree about them without
// knowing of each other. A piece draws the cars whose middle is on it.
//
// The cars are lacquered shells that reflect the city. Windows, doors and the
// glass canopy over each nose are drawn on the shell, and what is behind the
// glass is found by casting the view ray into the car: seats, poles, lights.

import { MeshStandardMaterial, type Texture } from 'three';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';

export const MONORAIL = {
  cars: 4,
  car: 9.6, // length of one, with its joint
  joint: 0.5,
  width: 2.6,
  height: 2.95,
  nose: 2.9, // length of the rounded end
  headway: 290, // between trains; longer than any piece
  speed: 15, // metres a second
};
export const SHELL = 0; // surfaces, by the attribute kind
export const DARK = 1;
export const STEEL = 2;

// height of the cars' floor, from the walk above (SkywayKit.ts hangs them)
export const MONORAIL_FLOOR = -2.6 - 1 - 0.42 - MONORAIL.height;
const HALF = (MONORAIL.car - MONORAIL.joint) / 2;

const glsl = (v: number) => v.toFixed(3);

const VARYINGS = /* glsl */ `
  varying vec3 vTrain, vTrainRay, vTrainWorld, vTrainN;
  flat varying vec4 vTrainLook; // kind, car, tint, distance off
`;

const PLACE = /* glsl */ `
  float curve = instanceData.x, tint = instanceData.w, dir = sign(car.x);
  float s0 = instanceData.z - instancePrev.x, s1 = instanceData.z + instanceData.y + instancePrev.y;
  float from = dir > 0. ? s0 : -s1, to = dir > 0. ? s1 : -s0;
  float gone = worldTime * ${glsl(MONORAIL.speed)} + (tint * 7. + dir * .27) * ${glsl(MONORAIL.headway)};
  float behind = car.y * ${glsl(MONORAIL.car)};
  float n = ceil((from + behind - gone) / ${glsl(MONORAIL.headway)});
  float at = n * ${glsl(MONORAIL.headway)} + gone - behind;
  float there = at >= from && at < to ? 1. : 0.;
  float s = dir * at - instanceData.z;
  float on = clamp(s, 0., instanceData.y), over = s - on, turn = curve * on;
  vec2 middle = (curve == 0. ? vec2(0., on) : vec2((1. - cos(turn)) / curve, sin(turn) / curve))
    + over * vec2(sin(turn), cos(turn));
  vec2 cs = vec2(cos(turn), sin(turn)) * dir;
  // the car's own axes, on the piece
  vec3 aside = vec3(cs.x, 0., -cs.y), ahead = vec3(cs.y, 0., cs.x);
  vec3 objectNormal = aside * normal.x + vec3(0., normal.y, 0.) + ahead * normal.z;
`;

const INSIDE = /* glsl */ `
  // a rounded rectangle: distance to its edge, negative inside
  float trainPane(vec2 p, vec2 size, float r) {
    vec2 q = abs(p) - size + r;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
  }
  float trainIn(float d, float aa) { return 1. - smoothstep(-aa, aa, d); }

  // the side's windows and doors at z along the car (h: metres over its floor)
  // x: glass, y: the seams and rubber round it, z: a door's leaf
  vec3 trainSide(float z, float h, bool ends, float aa) {
    float glass, seam, leaf;
    float door = ends ? z + 2.15 : abs(z) - 2.3;
    float wide = ends ? trainPane(vec2(z - .12, h - 1.83), vec2(1.42, .56), .2)
                      : trainPane(vec2(z, h - 1.83), vec2(1.46, .56), .2);
    float narrow = ends ? trainPane(vec2(z + 3.66, h - 1.83), vec2(.66, .56), .2)
                        : trainPane(vec2(abs(z) - 3.7, h - 1.83), vec2(.56, .56), .2);
    float pane = min(wide, narrow);
    float light = trainPane(vec2(abs(door) - .33, h - 1.62), vec2(.24, .80), .12);
    float d = min(pane, light);
    glass = trainIn(d, aa);
    float outline = trainPane(vec2(door, h - 1.46), vec2(.68, 1.14), .1);
    leaf = trainIn(outline, aa);
    seam = trainIn(abs(outline) - .016, aa) + leaf * trainIn(abs(door) - .012, aa);
    seam += trainIn(abs(d - .035) - .035, aa) * .9;
    return vec3(glass, min(seam, 1.), leaf);
  }

  // where a ray meets a box; -1 where it doesn't
  float trainBox(vec3 o, vec3 inv, vec3 lo, vec3 hi) {
    vec3 a = (lo - o) * inv, b = (hi - o) * inv;
    vec3 near = min(a, b), far = max(a, b);
    float t0 = max(near.x, max(near.y, near.z)), t1 = min(far.x, min(far.y, far.z));
    return t1 > max(t0, 0.) ? max(t0, 0.) : -1.;
  }

  // the inside of the car, seen from p on its shell along ray
  vec3 trainInside(vec3 p, vec3 ray, bool ends, vec3 lit, vec3 cloth) {
    const float wall = 1.16, low = .34, high = 2.62;
    ray = mix(ray, vec3(.001), vec3(lessThan(abs(ray), vec3(.001))));
    vec3 inv = 1. / ray;
    p.x = clamp(p.x, -wall + .01, wall - .01);
    p.y = clamp(p.y, low + .01, high - .01);
    float front = ends ? ${glsl(HALF - 0.9)} : ${glsl(HALF - 0.1)};
    p.z = clamp(p.z, -${glsl(HALF - 0.12)}, front - .01);
    vec3 t = (vec3(ray.x > 0. ? wall : -wall, ray.y > 0. ? high : low,
      ray.z > 0. ? front : -${glsl(HALF - 0.1)}) - p) * inv;
    float hit = min(t.x, min(t.y, t.z));
    vec3 q = p + ray * hit;
    // light falls from the ceiling's strips
    float fall = .5 + .5 * smoothstep(low, high, q.y);
    vec3 c;
    if (hit == t.y) {
      float strip = trainIn(abs(abs(q.x) - .52) - .055, .012) * step(abs(q.z), ${glsl(HALF - 0.9)});
      c = ray.y > 0. ? vec3(.055) + .75 * strip
        : vec3(.035, .037, .04) * (.75 + .5 * exp(-2.5 * (abs(q.x) - .3) * (abs(q.x) - .3)));
    } else if (hit == t.x) {
      vec3 side = trainSide(q.z, q.y, ends, .012);
      c = mix(vec3(.085) * fall, vec3(.004, .010, .014), side.x);
      c *= 1. - .6 * side.y;
    } else {
      // the way through to the next car, or the desk under the windscreen
      float way = trainIn(trainPane(vec2(q.x, q.y - 1.3), vec2(.5, .95), .12), .01);
      bool desk = ends && ray.z > 0.;
      c = desk ? mix(vec3(.05), vec3(.004, .009, .013), step(1.25, q.y)) : mix(vec3(.08) * fall, vec3(.04) * fall, way);
    }
    // benches along the walls, between the doors
    float best = hit;
    for2SIDES
    // poles by the doors, and the rails overhead that they carry
    for2POLES
    return c * lit;
  }
`;
// (written out twice each: a loop would cost far more on Metal, see AGENTS.md)
const bench = (k: number) => /* glsl */ `{
      vec2 reach = ends ? vec2(-1.3, 1.45) : vec2(-1.45, 1.45);
      vec3 lo = vec3(${glsl(k > 0 ? 0.66 : -1.16)}, .62, reach.x), hi = vec3(${glsl(k > 0 ? 1.16 : -0.66)}, .80, reach.y);
      float a = trainBox(p, inv, lo, hi);
      float b = trainBox(p, inv, vec3(${glsl(k > 0 ? 1.02 : -1.16)}, .8, reach.x), vec3(${glsl(k > 0 ? 1.16 : -1.02)}, 1.26, reach.y));
      float d = a < 0. ? b : b < 0. ? a : min(a, b);
      if (d >= 0. && d < best) {
        best = d;
        vec3 r = p + ray * d;
        float gap = smoothstep(.0, .05, abs(fract(r.z / .48) - .5) * .48);
        gap = min(gap, smoothstep(0., .04, (.5 - abs(fract(r.z / .48) - .5)) * .48));
        c = cloth * (.35 + .65 * smoothstep(.6, 1.3, r.y)) * (.45 + .55 * gap) * (d == a ? 1.25 : .8);
      }
    }`;
const pole = (k: number) => /* glsl */ `{
      float d = (${glsl(0.6 * k)} - p.x) * inv.x;
      if (d > 0. && d < best) {
        vec3 r = p + ray * d;
        float post = min(abs(r.z - (ends ? -1.42 : 1.56)), ends ? abs(r.z - 1.5) : abs(r.z + 1.56));
        post = min(post, abs(r.z + 2.95));
        float rod = min(post, r.y > 2.1 ? abs(r.y - 2.2) : 9.);
        c = mix(c, vec3(.17, .175, .18), trainIn(rod - .02, .008 + .002 * d));
      }
    }`;
const INSIDE_GLSL = INSIDE.replace('for2SIDES', bench(-1) + bench(1)).replace(
  'for2POLES',
  pole(-1) + pole(1),
);

const SHADE = /* glsl */ `
  float kind = vTrainLook.x, tint_ = vTrainLook.z;
  vec3 livery = tint_ < .5 ? vec3(1., .34, .06) : tint_ < .8 ? vec3(.05, .75, 1.) : vec3(1., .1, .35);
  vec3 lit = mix(vec3(1., .80, .56), vec3(.80, .93, 1.), step(.55, fract(tint_ * 5.)));
  bool lead = vTrainLook.y < .5, tail = vTrainLook.y > ${glsl(MONORAIL.cars - 1.5)}, ends = lead || tail;
  // measured from the floor up, and towards the nose
  vec3 p_ = vec3(vTrain.x, vTrain.y - ${glsl(MONORAIL_FLOOR)}, tail ? -vTrain.z : vTrain.z);
  vec3 ray_ = normalize(vec3(vTrainRay.xy, tail ? -vTrainRay.z : vTrainRay.z));
  float aa = clamp(.7 * max(fwidth(p_.z), fwidth(p_.y)), .003, .5);
  vec3 glow = vec3(0.);
  float rough = .32, metal = 0., glass = 0.;
  vec3 paint = vec3(.22, .228, .24);
  if (kind < .5) {
    float t = ends ? clamp((p_.z - ${glsl(HALF - MONORAIL.nose)}) / ${glsl(MONORAIL.nose)}, 0., 1.) : 0.;
    // pearl over graphite
    float skirt = .64 + .06 * t * t;
    paint = mix(vec3(.022, .024, .028), paint, smoothstep(skirt - aa, skirt + aa, p_.y));
    // roof: darker, matt, with seams across
    float roof = smoothstep(2.60 - aa, 2.60 + aa, p_.y) * (1. - smoothstep(.0, .3, t));
    paint = mix(paint, vec3(.05, .053, .058), roof);
    rough = mix(rough, .6, roof);
    float seams = trainIn(abs(fract(p_.z / 1.52 + .5) - .5) * 1.52 - .008, aa) * step(p_.y, skirt) * (1. - smoothstep(.02, .3, aa));
    float flank = step(.8, abs(p_.x)) * (1. - step(.001, t));
    vec3 side = trainSide(p_.z, p_.y, ends, aa) * flank;
    seams = max(seams, side.y);
    glass = side.x;
    // the canopy: one sheet of glass over the nose, down to its lamps
    if (ends) {
      float sill = mix(1.36, .98, smoothstep(.1, .8, t));
      float brow = mix(2.30, 3.1, smoothstep(.06, .34, t));
      float canopy = max(max(sill - p_.y, p_.y - brow), (${glsl(HALF - MONORAIL.nose)} + .16 - p_.z + .22 * (p_.y - 1.8)));
      glass = max(glass, trainIn(canopy, aa));
      seams = max(seams, trainIn(abs(canopy - .03) - .03, aa));
      // a slim band of light round the nose, with the lamps at its ends
      float face = smoothstep(.55, .75, t);
      float band = trainIn(abs(p_.y - .86) - .022, aa);
      float lamp = trainIn(trainPane(vec2(abs(p_.x) - .62, p_.y - .86), vec2(.21, .055), .05), aa);
      glow += face * (lead ? vec3(1., .93, .82) * (.35 * band + 1.7 * lamp) : vec3(1., .012, .008) * (.35 * band + 1.7 * lamp));
    }
    paint *= 1. - .92 * min(seams, 1.);
    // the line's colour, lit, along the skirt's edge
    glow += livery * .55 * trainIn(abs(p_.y - skirt) - .018, aa) * step(.6, abs(p_.x)) * (1. - side.z * .7);
    if (glass > .001) {
      vec3 inside = trainInside(p_, ray_, ends, lit, mix(livery * .10, vec3(.03, .035, .045), .45));
      // tinted, the canopy more
      float through = ends && t > 0. ? .38 : .9;
      // mirrors at a slant
      through *= 1. - .75 * pow(1. - abs(dot(normalize(vTrainRayWorld), normalize(vTrainN))), 4.);
      glow += inside * through * glass;
      paint = mix(paint, vec3(.004, .005, .006), glass);
      rough = mix(rough, .04, glass);
    }
  } else if (kind < 1.5) {
    // bellows, and the gear under the floor
    paint = vec3(.018) * (.55 + .45 * step(.5, fract(p_.y * 7. + p_.z * 9.)));
    rough = .8;
  } else {
    paint = vec3(.10, .105, .115);
    rough = .42;
    metal = .7;
  }
  glow += paint * signLight(vTrainWorld, normalize(vTrainN), 0.) * 2.;
  diffuseColor.rgb = paint;
`;

export function monorailMaterial(
  time: { readonly value: number },
  environment: Texture | null = null,
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ envMap: environment, envMapIntensity: 0.9 });
  material.customProgramCacheKey = () => 'monorail';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.worldTime = time;
    Object.assign(shader.uniforms, signLightUniforms);
    // instanceData: curve, length, distance at its start, tint;
    // instancePrev: how far the trains go on before and after it, into a tower
    shader.vertexShader =
      `attribute vec4 instanceData, instancePrev;
      attribute vec2 car; // place across, which car
      attribute float kind;
      uniform float worldTime;
      varying vec3 vTrainRayWorld;
      ${VARYINGS}` +
      shader.vertexShader.replace('#include <beginnormal_vertex>', PLACE).replace(
        '#include <begin_vertex>',
        `vec3 transformed = there * (vec3(middle.x + car.x * cos(turn), 0., middle.y - car.x * sin(turn))
          + aside * position.x + vec3(0., position.y, 0.) + ahead * position.z);
        mat3 turned = mat3(modelMatrix) * mat3(instanceMatrix);
        vTrain = position;
        vTrainWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
        vTrainN = turned * objectNormal;
        vTrainRayWorld = vTrainWorld - cameraPosition;
        vTrainRay = vec3(dot(vTrainRayWorld, turned * aside), vTrainRayWorld.y, dot(vTrainRayWorld, turned * ahead));
        vTrainLook = vec4(kind, car.y, tint, 0.);`,
      );
    shader.fragmentShader =
      `varying vec3 vTrainRayWorld;\n${VARYINGS}${SIGN_LIGHT_GLSL}${INSIDE_GLSL}` +
      shader.fragmentShader
        .replace('#include <color_fragment>', SHADE)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow;');
  };
  return material;
}
