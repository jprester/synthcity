// Shared facade material of the procedural architecture system.
//
// One MeshStandardMaterial (lit by the scene and the night environment map)
// whose surface is decided per fragment from the building attributes written
// by BuildingKit: glazed runs draw their bay grid, a ray-cast window recess
// (jambs, sill, head), the glass and the room behind it; opaque roles draw
// panels, louvers, roofs, lamps and beacons. The room is a box per suite in
// facade space, so it stays fixed behind the mullions while the camera moves.
// As windows become small on screen, the detail blends into the
// occupancy-weighted mean of the bay, then of the floor.

import { band, FADE_GLSL, PROP_BAND, TRIM_BAND } from './fade.ts';
import { LAMP_LIGHT_GLSL, SIGN_LIGHT_GLSL, lampLightUniforms, signLightUniforms } from './signLight.ts';
import { Color, MeshStandardMaterial, Vector3 } from 'three';
import type { Texture } from 'three';
import { PALETTES } from '../generation/buildingFamilies.ts';

// interior atlas cells (scripts/assets/build_architecture.py)
export const INTERIOR_CELLS = [
  'office_warm',
  'office_cool',
  'corridor',
  'executive',
  'server',
  'apartment_warm',
  'apartment_kitchen',
  'workshop',
] as const;

export const FACADE_DEBUG_VIEWS = {
  off: 0,
  'surface role': 1,
  aperture: 2,
  'raw emission': 3,
  'room id': 4,
  occupancy: 5,
} as const;

export interface FacadeTextures {
  interiors: Texture;
  windows: Texture;
  walls: Texture;
  metal: Texture;
  concrete: Texture;
  roof: Texture;
  environment: Texture;
}

export interface FacadeMaterial extends MeshStandardMaterial {
  facade: {
    time: { value: number };
    recessScale: { value: number };
    interiorDepth: { value: number };
    occupancy: { value: number };
    glassRoughness: { value: number };
    windowGain: { value: number };
    debug: { value: number };
    detail: { value: number };
    detailScale: { value: number };
  };
}

// how strongly the walls take the signs' light (times their albedo)
const SIGN_SPILL = 3;
const LIGHT_KNEE = 0.25; // direct light on a wall at night, linear

// mean linear luminance of the office and apartment rows of windows.webp, as
// printed by scripts/assets/build_windows.py
const WINDOW_MEANS = [0.0642, 0.1269];

const common = /* glsl */ `
  uniform float uTime, uRecessScale, uInteriorDepth, uOccupancy, uGlassRoughness;
  uniform float uWindowGain, uDebug, uDetail, uDetailScale;
  uniform sampler2D tInteriors, tWindows, tWalls, tMetal, tConcrete, tRoof;
  uniform vec3 uPalette[${PALETTES.length * 4}];
  flat varying float vRole;
  varying vec2 vFacade;
  flat varying vec4 vGrid, vZone, vWin, vStyle;
  varying vec3 vEyeLocal;
  flat varying vec3 vT, vB, vN;
  varying vec3 vWorldP; // for the sign light map
  flat varying vec3 vWorldN;
  flat varying float vFade; // how much of a part that only shows near is there
`;

const vertexHooks = /* glsl */ `
  vRole = aRole;
  vFacade = aUv;
  vGrid = aGrid;
  vZone = aZone;
  vWin = aWin;
  vStyle = aStyle;
  vFade = 1.;
  #ifdef USE_INSTANCING_COLOR
    // city instances: the pool's brightness is a per-instance seed, so copies
    // of one catalogue plan light different rooms (and never tint the albedo)
    float instSeed = floor(instanceColor.r * 997.);
    vZone.w = aZone.w + instSeed;
    vStyle.z = aStyle.z + instSeed * .37;
    vColor = vColor * 0. + 1.;
  #endif
  mat4 toWorld = modelMatrix;
  #ifdef USE_INSTANCING
    toWorld = modelMatrix * instanceMatrix;
    // parts that only show near (Part in BuildingKit.ts)
    if (aStyle.w < -1.5) {
      float away = distance(cameraPosition.xz, toWorld[3].xz) / uDetailScale;
      vFade = aStyle.w > -2.5 ? ${band(PROP_BAND, 'away')} : ${band(TRIM_BAND, 'away')};
      vStyle.w = -1.;
      if (vFade <= 0.) transformed = vec3(0.); // nothing to draw
    }
  #endif
  // beacons grow about their centre to stay ~1.2 pixels across far off
  if (abs(aRole - 7.) < .5) {
    float dist = length((viewMatrix * toWorld * vec4(aGrid.xyz, 1.)).xyz);
    float grow = max(1., dist * .0016 / (2. * aGrid.w));
    transformed = aGrid.xyz + (position - aGrid.xyz) * grow;
  }
  vec3 nW = normalize(mat3(toWorld) * normal);
  bool level = abs(normal.y) > .5;
  vec3 tW = level ? normalize(mat3(toWorld) * vec3(1., 0., 0.))
                  : normalize(cross(normalize(mat3(toWorld) * vec3(0., 1., 0.)), nW));
  vec3 bW = cross(nW, tW);
  vWorldP = (toWorld * vec4(transformed, 1.)).xyz;
  vWorldN = nW;
  vec3 toEye = cameraPosition - vWorldP;
  vEyeLocal = vec3(dot(toEye, tW), dot(toEye, bW), dot(toEye, nW));
  vT = normalize((viewMatrix * vec4(tW, 0.)).xyz);
  vB = normalize((viewMatrix * vec4(bW, 0.)).xyz);
  vN = normalize((viewMatrix * vec4(nW, 0.)).xyz);
`;

const surfaces = /* glsl */ `
  float hash3(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float gCut = 0.; // set by perforated panels: the fragment is a hole
  float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
  // coverage of [a, b] at x, antialiased over w
  float band(float x, float a, float b, float w) {
    return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x));
  }

  // Share of [x - w/2, x + w/2] inside the periodic opening [a, b] of
  // period p: an exact box filter while the footprint is under a period,
  // the open fraction beyond it.
  float boxCover(float x, float a, float b, float w, float p) {
    float lo = x - w * .5, hi = x + w * .5;
    float c = clamp((min(hi, b) - max(lo, a)) / w, 0., 1.)
      + clamp((min(hi, b - p) - max(lo, a - p)) / w, 0., 1.)
      + clamp((min(hi, b + p) - max(lo, a + p)) / w, 0., 1.);
    return mix(clamp(c, 0., 1.), (b - a) / p, smoothstep(.5 * p, p, w));
  }

  struct Surface {
    vec3 albedo;
    float rough;
    float metal;
    float envSpec; // share of the environment's specular reflection this material keeps
    vec3 n;      // facade-local normal (along, up, out)
    vec3 emit;
    float aperture;
    float room;  // room id for debugging
    float lit;   // occupancy for debugging
  };

  vec3 paletteColor(int slot) {
    int i = int(vStyle.x + .5) * 4 + slot;
    return uPalette[i];
  }

  vec3 lightColor(float warmth) {
    vec3 cool = vec3(.62, .86, 1.16);
    vec3 neutral = vec3(1.04, .88, .66);
    vec3 warm = vec3(1.16, .68, .3);
    return warmth < .5 ? mix(cool, neutral, warmth * 2.) : mix(neutral, warm, warmth * 2. - 1.);
  }

  // Wall materials (walls.webp, scripts/assets/build_walls.py): 0 concrete,
  // 1 stained render, 2 stone, 3 fluted panels, 4 metal cassettes, 5 steel
  // siding. One per building. kind: the window kind, or -1 for bare concrete
  // and -2 for bare metal, which take the building's nearest relative.
  int wallMaterial(int kind) {
    float h = hash3(vec3(vStyle.z, vStyle.x, 149.));
    if (kind == -1) return h < .4 ? 0 : h < .7 ? 1 : 2;
    if (kind == -2) return h < .6 ? 4 : 5;
    if (kind == 3) return h < .4 ? 0 : h < .7 ? 1 : h < .88 ? 2 : 3;
    if (kind == 4) return h < .4 ? 5 : h < .7 ? 1 : 0;
    return h < .34 ? 4 : h < .58 ? 3 : h < .78 ? 2 : h < .9 ? 0 : 5;
  }
  float wallSize(int m) { // metres a tile covers
    return m == 0 ? 7. : m == 1 ? 6. : m == 2 ? 3.6 : m == 3 ? 8. : m == 4 ? 7.5 : 5.;
  }
  // the tile as detail over a wall colour: mean 1
  vec3 wallTile(int m, vec2 p, vec2 dx, vec2 dy) {
    float size = wallSize(m);
    vec2 scale = vec2(1. / size, (512. / 3456.) / size);
    // each building starts elsewhere in the tile
    vec2 q = p / size + vec2(hash3(vec3(vStyle.z, 1., 151.)), hash3(vec3(vStyle.z, 2., 151.)));
    float v = 1. - (float(m) * 576. + 32. + (1. - fract(q.y)) * 512.) / 3456.;
    return textureGrad(tWalls, vec2(q.x, v), dx * scale, dy * scale).rgb / .2;
  }
  // its relief as a normal, up close: dark joints and grooves lie deeper
  vec3 wallNormal(int m, vec2 p, float here, float pix, vec2 dx, vec2 dy) {
    float amount = 1. - smoothstep(.03, .1, pix);
    if (amount <= 0.) return vec3(0., 0., 1.);
    float e = max(pix, wallSize(m) / 512.);
    vec2 slope = vec2(luma(wallTile(m, p + vec2(e, 0.), dx, dy)), luma(wallTile(m, p + vec2(0., e), dx, dy))) - here;
    return normalize(vec3(-clamp(slope * .55, -.6, .6) * amount, 1.));
  }

  // The window grid and openings being drawn: vGrid and vWin, reshaped per
  // building by shapeWindows.
  vec4 gGrid, gWin;
  float gBoost; // smaller openings are lit a little brighter, so the city keeps its glow
  float gPier; // wall on each side of a bay's glass, beyond its mullion

  // Window shapes: as planned, a low horizontal ribbon, narrow upright pairs,
  // or tall slots between piers. One per building (per part of a cluster: the
  // parts' planned sills differ), by instance. Openings only ever shrink, so
  // signs, balconies and fins placed round the planned ones still fit. The
  // ground floor, lobbies, podiums and stairs keep theirs.
  void shapeWindows(int kind) {
    gGrid = vGrid;
    gWin = vWin;
    gPier = 0.;
    gBoost = 1.;
    if (kind == 1 || kind == 2 || kind == 5 || vZone.x < .5) return;
    float h = hash3(vec3(vStyle.z, vWin.x * 37. + vWin.y * 61., 139.));
    float glass = vGrid.y - vWin.x - vWin.y;
    if (h < .28) return;
    gBoost = 1.35;
    if (h < .54) {
      float cut = glass - clamp(glass * .5, min(1.05, glass), 1.7);
      gWin.x += cut * .7;
      gWin.y += cut * .3;
    } else if (h < .78 && vGrid.x > 2.5 && kind != 3) {
      gGrid.x *= .5;
      gGrid.w *= 2.;
      gPier = gGrid.x * .13;
    } else gPier = vGrid.x * (vGrid.x > 2.2 ? .27 : .17);
  }

  // Per-building occupancy around the plan's zone value. Catalogue copies
  // would otherwise light their windows identically at distance; the instance
  // seed already varies hue and blinds, and now the busy share too.
  float buildingOccupancy() {
    return .76 + .48 * hash3(vec3(vStyle.z, 79., 113.));
  }

  // How busy a floor is against its building (mean 1): uneven enough for rows
  // to form, not so much that whole floors stand out.
  float floorActivity(float floorId, float seed) {
    float h = hash3(vec3(floorId, seed, 3.));
    return .6 + 1.2 * h * h;
  }

  // Each building leans warm or cool as a whole.
  float buildingWarmth() {
    return clamp(vZone.z + (hash3(vec3(vStyle.z, 83., 127.)) - .5) * .7, 0., 1.);
  }

  // Light levels of rooms: most are dim, some normal, a few far brighter. The
  // bright ones are what the bloom picks up. Mean about .85.
  float roomLevel(float h) {
    return .35 + .6 * h + 1.2 * pow(h, 7.);
  }

  // A bay shut behind a blackout blind, or its own room with the light off:
  // it breaks a suite's row of lit windows into uneven pieces.
  float bayShut(float floorId, float bay, int kind) {
    return kind == 1 || kind == 5 ? 0. : step(hash3(vec3(floorId, bay, vZone.w + 93.)), .24);
  }

  // Suites: per floor, bays group into suites of 1-5 (offices) sharing one
  // room, its occupancy and light.
  struct Suite { float id; float start; float end; float lit; float warmth; float level; float cell; vec3 accent; };

  Suite suiteAt(float floorId, float bay, int kind) {
    Suite s;
    float seed = vZone.w + vStyle.w * 17.;
    float bays = gGrid.w;
    float size = kind == 1 ? bays : kind == 5 ? 1. : kind == 3 ? 1. + floor(hash3(vec3(floorId, seed, 11.)) * 3.)
      : 1. + floor(hash3(vec3(floorId, seed, 11.)) * 5.);
    float offset = floor(hash3(vec3(floorId, seed, 12.)) * size);
    float index = floor((bay + offset) / size);
    s.id = index;
    s.start = max(0., index * size - offset);
    s.end = min(bays, index * size - offset + size);
    float busy = kind == 1 ? clamp(vZone.y * uOccupancy, 0., 1.)
      : clamp(vZone.y * uOccupancy * buildingOccupancy(), 0., 1.);
    float chance = clamp(busy * floorActivity(floorId, seed), 0., 1.);
    s.lit = kind == 1 ? 1. : step(hash3(vec3(floorId, index, seed + 7.)), kind == 5 ? .85 : chance);
    // rooms share the building's tone; about one in ten has lamps of its own
    float tone = hash3(vec3(floorId, index, 9.)) - .5;
    s.warmth = clamp(buildingWarmth() + tone * (abs(tone) > .45 ? .7 : .2), 0., 1.);
    // the odd room in coloured light: a magenta or teal LED wash, a greenish
    // old fluorescent tube
    float a = hash3(vec3(floorId, index, seed + 31.));
    s.accent = a < .01 ? vec3(1.1, .42, .95) : a < .018 ? vec3(.45, 1., 1.05) : a < .035 ? vec3(.85, 1.05, .72) : vec3(1.);
    float bright = hash3(vec3(floorId, index, seed + 13.));
    s.level = kind == 1 || kind == 5 ? .55 + .6 * bright : roomLevel(bright);
    float r = hash3(vec3(floorId, index, seed + 5.));
    if (kind == 1) s.cell = 3.;
    else if (kind == 3) s.cell = r < .62 ? 5. : 6.;
    else if (kind == 4) s.cell = r < .7 ? 7. : 4.;
    else if (kind == 5) { s.cell = 2.; s.level *= .45; s.warmth = .78; }
    else s.cell = r < .4 ? 0. : r < .7 ? 1. : r < .82 ? 2. : r < .9 ? 4. : 3.;
    if (kind == 1 || kind == 5) s.accent = vec3(1.);
    return s;
  }

  vec3 suiteLight(Suite s) { return lightColor(s.warmth) * s.accent * s.level; }

  // a cell of the interior atlas: 8 cells stacked, 1/32 gutters
  vec3 atlas(float cell, vec2 uv, float lod) {
    float g = 1. / 32.;
    vec2 a = vec2(fract(uv.x), (cell + g + clamp(uv.y, 0., 1.) * (1. - 2. * g)) / 8.);
    a.y = 1. - a.y;
    return textureLod(tInteriors, a, lod).rgb;
  }

  // Office furniture seen on a plane parallel to the glass: desks, monitors,
  // chairs. x in suite metres, y above the floor. Returns coverage; glow is
  // a screen's light.
  float furniture(vec2 p, float seed, float pix, int kind, out float glow) {
    glow = 0.;
    float w = max(pix, .01);
    if (kind == 5) {
      // stair landing: a handrail and balusters
      float rail = band(p.y, .9, .96, w);
      float post = band(fract(p.x / .15) * .15, -1., .025, w) * band(p.y, 0., .93, w);
      return max(rail, post);
    }
    if (kind == 1) {
      // lobby: a long reception counter and a few planters
      float counter = band(p.y, -1., 1.08, w) * band(fract(p.x / 11. + seed) * 11., 2., 8.5, w);
      float plant = 0.;
      float cell = floor(p.x / 6.);
      if (hash3(vec3(cell, seed, 31.)) > .55) {
        vec2 q = vec2(fract(p.x / 6.) * 6. - 3., p.y - 1.3);
        plant = 1. - smoothstep(.55 - w, .55 + w, length(q * vec2(1., .8)));
        plant = max(plant, band(p.y, 0., .6, w) * band(q.x, -.35, .35, w));
      }
      return max(counter, plant);
    }
    float period = kind == 3 ? 2.6 : 1.7;
    float cell = floor(p.x / period);
    float x = fract(p.x / period) * period;
    float h = hash3(vec3(cell, seed, 17.));
    if (h < .18) return 0.;
    float desk = band(x, .1, period - .2, w) * band(p.y, .7, .77, w);
    float leg = band(x, .14, .2, w) * band(p.y, 0., .72, w) + band(x, period - .26, period - .2, w) * band(p.y, 0., .72, w);
    float c = max(desk, min(leg, 1.) * .9);
    if (kind == 3) {
      // apartments: a sofa back or a shelf instead of desks
      float sofa = band(x, .2, period - .4, w) * band(p.y, 0., .85, w);
      float shelf = band(x, .3, .9, w) * band(p.y, 0., 1.9, w);
      return h < .6 ? sofa : shelf;
    }
    if (h > .35) {
      float mx = .45 + .5 * fract(h * 7.);
      float screen = band(x, mx, mx + .55, w) * band(p.y, .82, 1.16, w);
      c = max(c, screen);
      glow = screen * step(.6, fract(h * 13.));
    }
    if (h > .5) {
      // chair back
      vec2 q = vec2(x - (.6 + .3 * fract(h * 3.)), p.y - .82);
      float chair = 1. - smoothstep(.24 - w, .24 + w, length(q * vec2(1., .75)));
      c = max(c, chair);
    }
    return c;
  }

  // The room behind a pane. g: point on the glass (bay-local metres), d: ray
  // into the room (along, up, out; d.z < 0).
  vec3 interior(vec2 g, vec3 d, float bay, Suite s, int kind, float pix, float floorId, out float roomCover) {
    float pitch = gGrid.x;
    float fh = gGrid.y;
    float ceiling = min(fh - gWin.y + .02, fh - .3);
    if (kind == 1) ceiling = fh - .2;
    float depth = uInteriorDepth * (.75 + .5 * hash3(vec3(floorId, s.id, 19.))) * (kind == 1 ? 1.8 : kind == 5 ? .35 : 1.);
    float xA = (s.start - bay) * pitch + .05;
    float xB = (s.end - bay) * pitch - .05;
    vec3 L = suiteLight(s);
    vec3 dark = vec3(.006, .009, .015) * (.6 + .8 * hash3(vec3(floorId, s.id, 23.)));
    vec3 light = s.lit > .5 ? L : dark;

    // The caller may pass a glass point outside this suite's opening (the
    // reveal, before masking). Start the ray inside the box, so every exit
    // distance is nonnegative: a negative t made z negative, and the
    // exp(-z) falloffs below overflowed to Inf, which the bloom spread into
    // full-screen white bursts.
    g = clamp(g, vec2(xA, 0.), vec2(xB, ceiling));
    float tX = abs(d.x) < 1e-4 ? 1e4 : (d.x > 0. ? xB - g.x : xA - g.x) / d.x;
    float tY = abs(d.y) < 1e-4 ? 1e4 : (d.y > 0. ? ceiling - g.y : -g.y) / d.y;
    float tZ = depth / -d.z;
    float t = max(min(tZ, min(tX, tY)), 0.);
    vec2 hit = g + d.xy * t;
    float z = t * -d.z;
    float suiteX = hit.x + bay * pitch; // run metres, shared by every bay of the suite
    float lod = log2(max(pix * 512. / ceiling * (1. + z * .15), 1.));
    vec3 col;
    if (t == tZ) {
      // back wall: the atlas image, its height the room's
      vec2 uv = vec2((suiteX + 31. * hash3(vec3(floorId, s.id, 29.))) / (ceiling * 2.), hit.y / ceiling);
      vec3 img = atlas(s.cell, uv, lod);
      col = s.lit > .5 ? img * L * .62 : img * dark * 5.;
      // a little falloff toward the corners
      col *= .75 + .25 * smoothstep(0., .6, min(hit.x - xA, xB - hit.x));
    } else if (t == tX) {
      // side wall (partition): plaster, darker with depth
      // partitions catch less ceiling light than the back wall, falling off with depth and toward the floor
      col = vec3(.2, .19, .18) * light * (.3 + .5 * exp(-z * .35)) * (.55 + .45 * smoothstep(0., ceiling, hit.y));
      float door = band(fract((z + floorId) / 7.) * 7., 2., 3., .02) * band(hit.y, 0., 2.2, .02);
      col *= 1. - .5 * door;
    } else if (d.y < 0.) {
      // floor: carpet with light pools under the luminaires
      float pool = .6 + .4 * smoothstep(.9, 0., abs(fract(z / 2.4) - .5) * 2.4);
      col = vec3(.075, .075, .08) * light * pool;
    } else {
      // ceiling: tiles and recessed luminaires every 2.4 m
      vec2 c = vec2(suiteX, z);
      vec2 tile = abs(fract(c / .6) - .5);
      float grid = smoothstep(.47, .5, max(tile.x, tile.y));
      col = vec3(.5, .5, .5) * light * .45 * (1. - .4 * grid);
      vec2 cell = abs(fract(c / vec2(2.4, 2.4) + .25) - .5) * 2.4;
      float lamp = band(cell.x, -1., .3, .02) * band(cell.y, -1., .6, .02);
      if (kind == 1) lamp = 1. - smoothstep(.12, .2, length(fract(c / 1.8) - .5));
      if (kind == 3 || kind == 5) {
        // homes and stairs: a plain ceiling and one warm pendant per room
        col = vec3(.4, .38, .35) * light * .3;
        lamp = 1. - smoothstep(.14, .22, length(c - vec2((s.start + s.end) * .5 * pitch, kind == 5 ? 1. : 2.2)));
      }
      col += lamp * (s.lit > .5 ? L * 4.5 : vec3(.004, .005, .007));
    }
    // fade toward the back so the box never reads as a flat card
    col *= .55 + .45 * exp(-z * .12);

    // Two furniture layers, back to front. Unrolled by three.js on purpose: a
    // loop left in this shader, even one that never runs, doubles the cost of
    // every facade pixel on Metal (ANGLE adds a volatile write to each loop).
    float glow;
    #pragma unroll_loop_start
    for ( int i = 0; i < 2; i ++ ) {
      {
        float layer = 1. - float(UNROLLED_LOOP_INDEX);
        float zf = (kind == 1 ? 3.5 : 1.2) + layer * (kind == 1 ? 4. : 2.3) + .4 * hash3(vec3(floorId, s.id, 40. + layer));
        if (zf < z) {
          vec2 fp = g + d.xy * (zf / -d.z);
          float fx = fp.x + bay * pitch;
          float cover = furniture(vec2(fx, fp.y), hash3(vec3(floorId, s.id, layer)) * 37., pix * (1. + zf * .2), kind, glow);
          vec3 shade = s.lit > .5 ? L * vec3(.035, .034, .036) * (1. + .6 * fp.y) : dark * .4;
          col = mix(col, shade, cover);
          // screens: on in lit rooms, rarely in dark ones
          float on = s.lit > .5 ? 1. : step(.93, hash3(vec3(floorId, s.id, 43. + layer)));
          col += glow * on * vec3(.16, .3, .55) * (s.lit > .5 ? .7 : .45);
        }
      }
    }
    #pragma unroll_loop_end
    roomCover = 1.;
    return col;
  }

  // window coverings: venetian blinds or a roller blind, close to the glass
  vec3 blinds(vec3 room, vec2 g, vec3 d, float bay, Suite s, float floorId, float pix, int kind) {
    float hb = hash3(vec3(floorId, bay, vZone.w + 21.));
    float drop = hb < .42 ? 0. : (hb - .42) / .58;
    if (kind == 1) drop = 0.;
    float top = gGrid.y - gWin.y;
    float bottom = gWin.x;
    vec2 pb = g + d.xy * (.07 / -d.z);
    float edge = top - drop * (top - bottom);
    vec3 L = suiteLight(s);
    if (kind == 5) return room;
    if (bayShut(floorId, bay, kind) > .5) return mix(room, s.lit > .5 ? L * vec3(.028, .026, .024) : vec3(.006, .007, .009), .96);
    if (kind == 3 && hash3(vec3(floorId, bay, 57.)) < .72) {
      // apartments: curtains drawn in from the sides, folds catching the light
      float c1 = hash3(vec3(floorId, bay, 58.)), c2 = hash3(vec3(floorId, bay, 59.));
      float pitch = gGrid.x;
      float xa = pitch * .5 * c1 * c1 + .1, xb = pitch - pitch * .5 * c2 * c2 - .1;
      float cov = 1. - band(pb.x, xa, xb, pix);
      float fine = smoothstep(.01, .04, pix);
      float folds = mix(.72 + .28 * sin(pb.x * 23. + floorId * 1.7), .86, fine);
      vec3 fab = mix(vec3(.95, .78, .58), vec3(.72, .76, .8), hash3(vec3(floorId, bay, 60.)));
      vec3 lit = s.lit > .5 ? L * fab * .42 * folds : vec3(.008, .009, .012) * folds;
      return mix(room, lit, cov * .93);
    }
    float cover = smoothstep(edge - pix, edge + pix, pb.y);
    if (cover <= 0.) return room;
    bool roller = hash3(vec3(floorId, bay, 47.)) < (kind == 3 ? .6 : .3);
    vec3 fabric = kind == 3 ? mix(vec3(.9, .55, .3), vec3(.6, .65, .7), hash3(vec3(floorId, bay, 49.))) : vec3(.75, .72, .66);
    vec3 glowing = s.lit > .5 ? L * fabric * .32 : vec3(.008, .009, .012);
    if (roller) return mix(room, glowing, cover * .94);
    float slat = fract(pb.y / .055);
    float open = .25 + .3 * hash3(vec3(floorId, bay, 51.));
    float gap = smoothstep(.5 - open * .5 - pix * 12., .5 - open * .5 + pix * 12., abs(slat - .5)); // 1 inside a gap
    float fine = smoothstep(.02, .06, pix);
    gap = mix(gap, open, fine);
    vec3 v = mix(glowing * (1. + .4 * (1. - slat)), room, gap);
    return mix(room, v, cover);
  }

  // A lit window seen from outside (windows.webp): uneven light, ceiling
  // lamps, blinds and columns, none of which a flat fill has. x, y: point in the
  // bay (metres). An office suite shows neighbouring panes of one photographed
  // floor, so light runs on across its windows; wide bays hold two panes. A home
  // shows one apartment window per bay. Mean 1 over the atlas. dx, dy: screen
  // derivatives of the facade point, whose mip levels average whole panes.
  vec3 windowPhoto(float x, float y, float x0, float x1, float y0, float y1, float bay, Suite s, int kind, float floorId, vec2 dx, vec2 dy) {
    float pitch = gGrid.x;
    float seed = vZone.w + 151.;
    float up = clamp((y - y0) / (y1 - y0), .01, .99);
    bool home = kind == 3;
    vec2 scale; // atlas units per metre
    vec2 uv;
    if (home) {
      float cell = floor(hash3(vec3(floorId, bay, seed)) * 16.);
      float along = clamp((x - x0) / (x1 - x0), .01, .99);
      // keep the picture's proportions: one sash of it in a narrow window, the
      // middle of it in a low one
      float shape = (x1 - x0) / (y1 - y0);
      float across = shape < .8 ? .5 : 1.;
      float tall = shape > 1.5 ? max(.5, 1.5 / shape) : 1.;
      if (across < 1.) along = along * .5 + (hash3(vec3(floorId, bay, seed + 3.)) < .5 ? 0. : .5);
      up = (1. - tall) * .4 + up * tall;
      uv = vec2((mod(cell, 8.) + along) / 8., (1. - floor(cell / 8.) + up) / 16.);
      scale = vec2(.125 * across / (x1 - x0), .0625 * tall / (y1 - y0));
    } else {
      float panes = x1 - x0 > 2.2 ? 2. : 1.;
      // low windows show the top of the panes, with the ceiling lamps
      float tall = clamp((y1 - y0) * panes / (1.67 * (x1 - x0)), .4, 1.);
      up = 1. - (1. - up) * tall;
      float first = floor(hash3(vec3(floorId, s.id, seed)) * 16.);
      float row = floor(hash3(vec3(floorId, s.id, seed + 1.)) * 14.);
      float along = first + (bay + (gPier > 0. ? clamp((x - x0) / (x1 - x0), .03, .97) : x / pitch)) * panes;
      // half the suites mirrored
      float side = hash3(vec3(floorId, s.id, seed + 2.)) < .5 ? -1. : 1.;
      uv = vec2(side * along / 16., (15. - row + up) / 16.);
      scale = vec2(side * panes / ((gPier > 0. ? x1 - x0 : pitch) * 16.), .0625 * tall / (y1 - y0));
    }
    vec3 c = textureGrad(tWindows, uv, dx * scale, dy * scale).rgb;
    float l = luma(c);
    // the photographs clip their lamps: give them back some range
    c = mix(vec3(l), c, home ? .4 : .45) * (1. + .8 * l);
    return c / (home ? ${WINDOW_MEANS[1]} : ${WINDOW_MEANS[0]});
  }

  // A lit room seen from mid distance, where the ray-traced interior has
  // faded out but a window still covers many pixels: a flat sketch of what
  // the interior shows (ceiling luminaires, furniture and screens against
  // the back wall, darker corners, the blind or curtains from blinds()),
  // antialiased over the pixel footprint w. Relative to the bay's mean
  // radiance (mean about 1), so it fades into the far means without a jump.
  vec3 midRoom(float lx, float ly, float x0, float x1, float y0, float y1, float bay, Suite s, int kind, float floorId, float w) {
    float pitch = gGrid.x;
    float sx = lx + bay * pitch; // run metres, shared by the bays of the suite
    float v = clamp((ly - y0) / (y1 - y0), 0., 1.);
    // back wall brighter toward the ceiling, partitions darker
    vec3 c = vec3(.42 + .85 * v * v);
    float e = min(sx - s.start * pitch, s.end * pitch - sx);
    c *= .45 + .55 * smoothstep(0., 1.6, e);
    // luminaires along the top of the opening; homes a pendant per room
    if (kind == 3 || kind == 5) {
      vec2 lp = vec2(sx - (s.start + s.end) * .5 * pitch, ly - (y1 - .45));
      c += 1.6 * exp(-dot(lp, lp) / (.35 + w * w));
    } else {
      float off = 2.4 * hash3(vec3(floorId, s.id, 103.));
      float strip = band(mod(sx + off, 2.4), .35, 1.55, w) * band(ly, y1 - .32, y1 - .08, w);
      c += (kind == 1 ? 1.4 : 3.6) * strip;
      // and the pools they throw on the back wall
      c *= .75 + .5 * band(mod(sx + off, 2.4), .1, 1.8, .5 + w);
    }
    // furniture tops against the back wall: desks, shelves, chairs, sofas
    float col = floor(sx / .55);
    float hf = hash3(vec3(floorId, col, 107.));
    float top = y0 + (kind == 1 ? .2 + 1.4 * hf : .1 + .75 * hf);
    float has = step(.32, hash3(vec3(floorId, col, 109.)));
    float stuff = has * (1. - smoothstep(top - w, top + w, ly));
    // silhouettes soften before the windows get small: hard ones read as torn
    // edges from across the street
    float crisp = 1. - smoothstep(.04, .16, w);
    c = mix(c, c * mix(vec3(.45, .43, .47), vec3(.1, .095, .11), crisp), stuff);
    // screens on the desks: offices and homes
    if (kind != 1 && kind != 5) {
      float scr = has * step(.62, hf) * band(ly, top, top + .32, w) * band(fract(sx / .55) * .55, .12, .43, w);
      c += scr * vec3(.25, .55, 1.1) * (kind == 3 ? .7 : 1.);
    }
    // the blind or curtains (the same hashes as blinds())
    float hb = hash3(vec3(floorId, bay, vZone.w + 21.));
    float drop = kind == 1 ? 0. : hb < .42 ? 0. : (hb - .42) / .58;
    if (kind == 5) return c;
    if (kind == 3 && hash3(vec3(floorId, bay, 57.)) < .72) {
      float c1 = hash3(vec3(floorId, bay, 58.)), c2 = hash3(vec3(floorId, bay, 59.));
      float xa = pitch * .5 * c1 * c1 + .1, xb = pitch - pitch * .5 * c2 * c2 - .1;
      float cov = 1. - band(lx, xa, xb, w);
      vec3 fab = mix(vec3(.95, .78, .58), vec3(.72, .76, .8), hash3(vec3(floorId, bay, 60.)));
      return mix(c, fab * 1.9 * (.85 + .15 * sin(lx * 9. + floorId)), cov * .93);
    }
    float edge = y1 - drop * (y1 - y0);
    float cover = smoothstep(edge - w, edge + w, ly);
    vec3 fabric = kind == 3 ? mix(vec3(.9, .55, .3), vec3(.6, .65, .7), hash3(vec3(floorId, bay, 49.))) : vec3(.75, .72, .66);
    return mix(c, fabric * (.75 + .5 * v), cover * .94);
  }

  Surface glazing(vec3 eye, float pix) {
    Surface S;
    S.n = vec3(0., 0., 1.);
    S.emit = vec3(0.);
    S.room = 0.;
    int kind = int(vWin.w + .5);
    shapeWindows(kind);
    float pitch = gGrid.x, fh = gGrid.y, margin = gGrid.z, bays = gGrid.w;
    float sill = gWin.x, head = gWin.y;
    float recess = gWin.z * uRecessScale;
    vec3 frameC = paletteColor(1);
    vec3 metalC = paletteColor(0);
    vec3 tint = paletteColor(2);

    vec2 p = vFacade;
    vec2 px = dFdx(vFacade), py = dFdy(vFacade);
    float floorLocal = floor(p.y / fh);
    float floorId = vZone.x + floorLocal;
    float ly = p.y - floorLocal * fh;
    float bu = p.x - margin;
    float bay = clamp(floor(bu / pitch), 0., bays - 1.);
    float lx = bu - bay * pitch;
    float inRun = band(bu, 0., bays * pitch, pix * .5);

    float mull = kind == 1 ? .09 : .075;
    float x0 = mull + gPier, x1 = pitch - mull - gPier, y0 = sill, y1 = fh - head;
    float openFrac = (x1 - x0) * (y1 - y0) / (pitch * fh);
    float aperture = band(lx, x0, x1, pix * .5) * band(ly, y0, y1, pix * .5) * inRun;
    S.aperture = aperture;

    Suite s = suiteAt(floorId, bay, kind);
    S.room = s.id + floorId * 7.;
    S.lit = s.lit;
    float F = .04 + .96 * pow(1. - clamp(eye.z, 0., 1.), 5.);

    // Means for distant windows. Inside a lit suite each bay still varies:
    // blinds, a dimmer perimeter, the odd switched-off room.
    vec3 L = suiteLight(s);
    float busy = kind == 5 ? .4
      : kind == 1 ? clamp(vZone.y * uOccupancy, 0., 1.)
      : clamp(vZone.y * uOccupancy * buildingOccupancy(), 0., 1.);
    float hb = hash3(vec3(floorId, bay, vZone.w + 21.));
    float blindMean = hb < .42 ? 0. : (hb - .42) / .58;
    bool photo = kind != 1 && kind != 5;
    float bayOwn = (photo ? .65 + .3 * hash3(vec3(floorId, bay, 91.)) : .55 + .6 * hash3(vec3(floorId, bay, 91.))) * (1. - .92 * bayShut(floorId, bay, kind));
    float bayLevel = bayOwn * (1. - .55 * blindMean);
    vec3 darkRoom = vec3(.003, .0045, .008);
    vec3 bayRadiance = s.lit > .5 ? L * .2 * bayLevel : darkRoom;
    // mid distance: the room's sketch inside the opening, until a bay is a
    // few pixels wide (blinds are drawn, so the bay keeps its full level)
    float mid = (1. - smoothstep(pitch * .12, pitch * .4, pix)) * step(.5, s.lit);
    if (photo && s.lit > .5) {
      if (pix < pitch * 1.2) bayRadiance = L * .2 * bayOwn * windowPhoto(lx, ly, x0, x1, y0, y1, bay, s, kind, floorId, px, py);
    } else if (mid > 0.) {
      vec3 sketch = L * .2 * bayOwn * midRoom(lx, ly, x0, x1, y0, y1, bay, s, kind, floorId, pix);
      bayRadiance = mix(bayRadiance, sketch, mid);
    }
    vec3 zoneLight = lightColor(buildingWarmth()) * .2 * .55;
    vec3 floorRadiance = zoneLight * min(busy * floorActivity(floorId, vZone.w + vStyle.w * 17.), 1.) + darkRoom;
    vec3 zoneRadiance = zoneLight * busy + darkRoom;
    // aperture box-filtered over the pixel footprint: floor lines and
    // mullions stay until they are truly below a pixel
    float apertureF = boxCover(lx, x0, x1, pix, pitch) * boxCover(ly, y0, y1, pix, fh) * inRun;
    float floorsAway = smoothstep(fh * .5, fh * 1.4, pix);
    vec3 bayMean = mix(bayRadiance * apertureF, floorRadiance * openFrac, smoothstep(pitch * .45, pitch * 1.2, pix));
    vec3 floorMean = mix(floorRadiance * apertureF, zoneRadiance * openFrac, floorsAway);
    // the wall round the openings: cladding on offices, masonry on homes and
    // workshops (lighter, so the signs' light shows on it)
    int wall = wallMaterial(kind);
    bool masonry = wall < 3;
    vec3 spandrelC = masonry ? mix(metalC, paletteColor(3), .5) : metalC * 1.1;
    float apertureA = apertureF;
    vec3 meanAlbedo = mix(mix(frameC, spandrelC, .6), tint * .02, apertureA);

    float near = 1. - smoothstep(.06, .3, pix / uDetailScale);
    float far = smoothstep(pitch * .45, pitch * 1.2, pix);
    if (uDetail > -.5) {
      near = uDetail > 1.5 ? 1. : 0.;
      far = uDetail < .5 ? 1. : 0.;
    }
    // At the far mean, keep a little of the suite's actual lit state. It
    // varies at suite scale (2–5 bays), so it outlasts the single bays. Only
    // the suite's own light goes in: per-bay levels are below a pixel here and
    // would shimmer as the camera moves.
    float suiteDetail = far * .6 * (1. - smoothstep(pitch * 2., pitch * 4., pix));
    vec3 suiteRadiance = s.lit > .5 ? L * .2 * .65 : darkRoom;
    vec3 mean = mix(bayMean, floorMean, far);
    mean = mix(mean, suiteRadiance * openFrac, suiteDetail);
    // A soft glow on the mullions and spandrels round a lit opening. It is part
    // of the picture up close and at mid distance; the bloom does it far off.
    vec2 gapTo = max(max(vec2(x0 - lx, y0 - ly), vec2(lx - x1, ly - y1)), 0.);
    vec3 spill = s.lit > .5 ? L * bayLevel * .2 * .16 * exp(-length(gapTo) / .28) * inRun * (1. - apertureF) * (1. - far) : vec3(0.);
    vec3 emitMean = (mean * tint * (1. - F) + spill) * uWindowGain * gBoost;

    S.albedo = meanAlbedo;
    S.rough = mix(.35, uGlassRoughness, apertureA);
    S.metal = .2;
    S.emit = emitMean;
    if (near <= 0.) return S;

    /*--- front plane: mullions and spandrels ---*/
    vec3 frontAlbedo = frameC;
    float frontRough = .34;
    vec3 frontN = vec3(0., 0., 1.);
    // spandrel panels between floors, mullion caps at the bay lines
    float spandrel = 1. - band(ly, y0 - .02, y1 + .02, pix * .5);
    float capDist = min(lx, pitch - lx);
    bool frames = kind != 3 && gPier <= 0.; // mullions run on over the wall
    float frontMetal = .55;
    if (!frames || (capDist > mull + .01 && spandrel > .5)) {
      frontAlbedo = spandrelC * (.85 + .3 * hash3(vec3(floorId, bay, 61.)));
      vec3 tile = wallTile(wall, p, px, py);
      frontN = wallNormal(wall, p, luma(tile), pix, px, py);
      frontRough = masonry ? .9 : .5 + .15 * clamp(2. - luma(tile), 0., 1.);
      frontMetal = masonry ? 0. : .4;
      // dirt washed down the wall from the sills, longer on worn buildings
      float below = ly < y0 ? y0 - ly : fh - ly + y0;
      float lane = p.x / .16;
      float a = hash3(vec3(floor(lane), floorId + (ly < y0 ? 0. : 1.), vStyle.z + 157.));
      float length_ = (.3 + 2.2 * fract(a * 17.)) * (.4 + vStyle.y);
      float drip = step(.52, a) * (1. - smoothstep(length_ * .3, length_, below)) * smoothstep(.5, .2, abs(fract(lane) - .5));
      drip = mix(drip, .16, smoothstep(.06, .16, pix));
      tile *= 1. - .6 * drip;
      // a few leave pale lime
      tile += .9 * drip * step(.86, a) * (1. - smoothstep(.06, .16, pix));
      frontAlbedo *= tile;
      // slab joint just above the floor line
      float joint = band(ly, .03, .06, pix * .5);
      frontAlbedo *= 1. - .6 * joint;
    } else {
      // rounded mullion cap catches light on its edges
      float e = clamp(capDist / mull, 0., 1.);
      // (not once it is too thin to shade: it would break into bright dashes)
      float round_ = 1. - smoothstep(.015, .05, pix);
      frontN = normalize(vec3((lx < pitch * .5 ? -1. : 1.) * (1. - e) * .9 * round_, 0., 1.));
      frontRough = mix(.6, frontRough, round_);
    }
    frontAlbedo = mix(frameC * .7, frontAlbedo, inRun);

    /*--- recess: ray into the opening ---*/
    vec3 d = -eye;
    d.z = min(d.z, -.06);
    d = normalize(d);
    float tG = recess / -d.z;
    vec2 gp = vec2(lx, ly) + d.xy * tG;
    float tx = abs(d.x) < 1e-4 ? 1e4 : ((d.x < 0. ? x0 : x1) - lx) / d.x;
    float ty = abs(d.y) < 1e-4 ? 1e4 : ((d.y < 0. ? y0 : y1) - ly) / d.y;
    float tR = min(tx, ty);
    float revealDepth = clamp(tR * -d.z / max(recess, 1e-3), 0., 1.);
    vec3 revealN = tx < ty ? vec3(d.x < 0. ? 1. : -1., 0., 0.) : vec3(0., d.y < 0. ? 1. : -1., 0.);
    vec3 revealAlbedo = frameC * (1. - .55 * revealDepth);
    float glassCover = band(gp.x, x0, x1, pix * .7) * band(gp.y, y0, y1, pix * .7);

    /*--- glass: bead, sub-mullions, pane tilt, dirt ---*/
    vec2 q = gp;
    float bead = 1. - band(q.x, x0 + .04, x1 - .04, pix * .5) * band(q.y, y0 + .04, y1 - .04, pix * .5);
    float bars = 0.;
    if (kind == 0 && x1 - x0 > 2.6) bars = band(q.x, pitch * .5 - .03, pitch * .5 + .03, pix * .5);
    if (kind == 1) {
      bars = max(band(q.y, 3.05, 3.15, pix * .5), band(fract((q.x - x0) / ((x1 - x0) / 2.)) * ((x1 - x0) / 2.), -1., .05, pix * .5));
    }
    if (kind == 2) bars = band(q.x, pitch * .5 - .04, pitch * .5 + .04, pix * .5);
    if (kind == 3) bars = max(band(q.x, pitch * .62 - .03, pitch * .62 + .03, pix * .5), band(q.y, y1 - .55, y1 - .5, pix * .5));
    if (kind == 4) bars = max(band(fract(q.x / .7) * .7, -1., .03, pix * .5), band(fract(q.y / .6) * .6, -1., .03, pix * .5));
    float frameMask = max(bead, bars);
    float pane = floor(q.x / (pitch * .5)) + floor(q.y / 2.);
    float ph = hash3(vec3(floorId, bay * 2. + pane, 71.));
    vec3 paneN = normalize(vec3((ph - .5) * .014, (fract(ph * 9.) - .5) * .014, 1.));
    float dirt = vStyle.y * (.3 + .7 * hash3(vec3(floorId, bay, 73.))) * smoothstep(y0 + 1.2, y0, q.y);

    // the ray-traced room is for close-ups; further off the photographed window
    float inside = photo && s.lit > .5 ? 1. - smoothstep(.02, .06, pix / uDetailScale) : 1.;
    // The front panel masks both glass and reveal spill completely.
    // Keep every fractional edge sample, including the sill.
    vec3 room = vec3(0.);
    if (aperture > 0. && inside > 0.) {
      float roomCover;
      room = interior(q, d, bay, s, kind, pix, floorId, roomCover);
      room = blinds(room, q, d, bay, s, floorId, pix, kind);
    }
    // up close the brightest rooms ease off, so their interiors stay readable
    room *= min(1., 1.15 / s.level);
    if (inside < 1.) room = mix(L * .2 * bayOwn * windowPhoto(q.x, q.y, x0, x1, y0, y1, bay, s, kind, floorId, px, py), room, inside);
    vec3 glassEmit = room * tint * (1. - F) * (1. - .35 * dirt) * uWindowGain * gBoost;
    vec3 glassAlbedo = tint * .02 + vec3(.03) * dirt;
    float glassRough = uGlassRoughness + .12 * dirt + .04 * ph;

    // compose: pane or its frame, inside the recess or its reveal, inside the opening or the front
    vec3 innerAlbedo = mix(frameC * .8, glassAlbedo, 1. - frameMask);
    float innerRough = mix(.35, glassRough, 1. - frameMask);
    vec3 innerN = normalize(mix(vec3(0., 0., 1.), paneN, 1. - frameMask));
    vec3 innerEmit = glassEmit * (1. - frameMask);
    innerAlbedo = mix(revealAlbedo, innerAlbedo, glassCover);
    innerRough = mix(.4, innerRough, glassCover);
    innerN = normalize(mix(revealN, innerN, glassCover));
    innerEmit *= glassCover;
    // light spilling out onto the sill and jambs
    innerEmit += (1. - glassCover) * room * .05 * (1. - revealDepth);

    vec3 albedo = mix(frontAlbedo, innerAlbedo, aperture);
    float rough = mix(frontRough, innerRough, aperture);
    vec3 n = normalize(mix(frontN, innerN, aperture));
    vec3 emit = innerEmit * aperture + spill * uWindowGain * gBoost * (1. - aperture);
    float metal = mix(frontMetal, mix(.5, 0., glassCover * (1. - frameMask)), aperture);

    S.albedo = mix(S.albedo, albedo, near);
    S.rough = mix(S.rough, rough, near);
    S.n = normalize(mix(S.n, n, near));
    S.emit = mix(S.emit, emit, near);
    S.metal = mix(S.metal, metal, near);
    return S;
  }

  Surface opaque(int role, vec3 eye, float pix) {
    Surface S;
    S.n = vec3(0., 0., 1.);
    S.emit = vec3(0.);
    S.aperture = 0.;
    S.room = 0.;
    S.lit = 0.;
    vec2 p = vFacade;
    vec2 panel = vGrid.xy;
    vec2 f = p / panel;
    vec2 cell = floor(f);
    vec2 local = (f - cell) * panel; // metres inside the panel
    float jw = .012;
    float joint = 1. - band(local.x, jw, panel.x - jw, pix * .5) * band(local.y, jw, panel.y - jw, pix * .5);
    float ph = hash3(vec3(cell, vStyle.z));
    float lod = log2(max(pix * 256. / 3., 1.));
    vec2 px = dFdx(vFacade), py = dFdy(vFacade);
    vec3 metalTex = textureLod(tMetal, p / 3., lod).rgb;
    vec3 metalC = paletteColor(0);
    vec3 frameC = paletteColor(1);
    vec3 concreteC = paletteColor(3);
    // rain residue: faint streaks below panel joints, never a full-facade wash
    float streak = smoothstep(.5, 1., hash3(vec3(floor(p.x * 2.5), cell.y, 81.))) * smoothstep(panel.y, 0., local.y) * vStyle.y;

    if (role == 1 || role == 9) {
      vec3 base = role == 1 ? metalC : frameC;
      float m = luma(metalTex) / .2;
      S.albedo = base * (.75 + .35 * m) * (.9 + .2 * ph) * (1. - .55 * joint) * (1. - .25 * streak);
      // Painted or weathered architectural cladding: satin, not polished.
      S.rough = .55 + .22 * clamp(m * .5, 0., 1.) + .15 * streak;
      S.metal = .35;
      S.n = normalize(vec3((ph - .5) * .03, (fract(ph * 7.) - .5) * .03, 1.));
      if (role == 1) {
        int wall = wallMaterial(-2);
        vec3 tile = wallTile(wall, p, px, py);
        S.albedo = base * 1.1 * tile * (.9 + .2 * ph) * (1. - .25 * streak);
        S.n = wallNormal(wall, p, luma(tile), pix, px, py);
      }
      if (role == 9) { S.albedo = frameC * (.9 + .2 * m); S.rough = .42; S.metal = .55; S.n = vec3(0., 0., 1.); }
    } else if (role == 2) {
      int wall = wallMaterial(-1);
      vec3 c = wallTile(wall, p, px, py);
      S.n = wallNormal(wall, p, luma(c), pix, px, py);
      // cast panels: formwork tie holes, and rain wash darkening each storey from its ledge down
      vec2 tie = abs(fract(local / vec2(.75, .5) + .5) - .5) * vec2(.75, .5);
      float holes = (1. - smoothstep(.025, .025 + pix, length(tie))) * (1. - smoothstep(.02, .06, pix));
      float wash = smoothstep(.3, 1., hash3(vec3(floor(p.x * 1.3), floor(p.y / 6.), 85.))) * smoothstep(0., 6., mod(-p.y, 6.)) * (.3 + .7 * vStyle.y);
      S.albedo = concreteC * c * .45 * (.9 + .2 * ph) * (1. - .35 * joint) * (1. - .3 * streak) * (1. - .7 * holes) * (1. - .45 * wash);
      S.rough = .92;
      S.metal = 0.;
    } else if (role == 3) {
      // louvers: blades tilted down, dark plenum between them
      float t = fract(p.y / .3);
      float blade = band(t, .12, .88, pix / .3);
      float fine = smoothstep(.04, .12, pix);
      S.albedo = mix(vec3(.004), frameC * 1.1, mix(blade, .7, fine));
      S.n = normalize(mix(vec3(0., -.55, .83), vec3(0., 0., 1.), fine));
      S.rough = .55;
      S.metal = .4;
      float mullion = 1. - band(fract(p.x / 1.8) * 1.8, .06, 1.74, pix * .5);
      S.albedo = mix(S.albedo, frameC, mullion);
    } else if (role == 4) {
      vec3 c = textureLod(tRoof, p / 6., lod).rgb;
      S.albedo = concreteC * c * 1.8 * (1. - .4 * joint);
      S.rough = .88;
      S.metal = 0.;
    } else if (role == 5) {
      S.albedo = metalC * .7;
      S.rough = .55;
      S.metal = .45;
      // sparse recessed downlights (9 cm), some off. Energy-conserving: once
      // a spot is smaller than the pixel it spreads over it and dims, then
      // fades to the grid's mean, so distant soffits never sparkle
      vec2 sc = floor(p / 4.8);
      vec2 spot = abs(fract(p / 4.8) - .5) * 4.8;
      float on = step(.45, hash3(vec3(sc, vStyle.z + 3.)));
      float R = max(.09, pix * 1.5);
      float lamp = (1. - smoothstep(R * .6, R, length(spot))) * (.09 * .09) / (R * R) * on;
      lamp = mix(lamp, .55 * 3.1416 * .09 * .09 / (4.8 * 4.8), smoothstep(1.2, 2.4, pix));
      S.emit = lamp * vec3(1., .74, .45) * 2.2;
    } else if (role == 19) {
      // Recessed diffuser with a dark join between each length of glass.
      float gap = smoothstep(.015,.05,abs(fract(p.x / 3.) - .5));
      S.albedo = vec3(.12,.09,.07);
      S.rough = .44;
      S.metal = 0.;
      S.emit = vec3(.49,.26,.115) * mix(gap,1.,smoothstep(.04,.22,pix)) * min(1.,.15/pix);
    } else if (role == 6) {
      S.albedo = vec3(.8);
      S.rough = .3;
      S.metal = 0.;
      // Lamps are thin strips (6-25 cm). Energy-conserving: once the strip is
      // thinner than the pixel it only lights the pixels its geometry happens
      // to hit, so each gives the strip's share of a pixel instead of full
      // brightness, and distant lamp lines glow steadily rather than sparkle
      S.emit = vec3(1., .86, .66) * 4. * min(1., .15 / pix);
    } else if (role == 7) {
      float flash = .25 + 1.6 * smoothstep(.82, 1., cos(uTime * 2.4 + vStyle.z * 3.));
      S.albedo = vec3(.1, .01, .01);
      S.rough = .3;
      S.metal = 0.;
      S.emit = vec3(1., .02, .01) * flash * 4.;
    } else if (role == 10) {
      // the core's red line: a steady, slightly ribbed diffuser
      S.albedo = vec3(.2, .01, .01);
      S.rough = .3;
      S.metal = 0.;
      S.emit = vec3(1., .015, .008) * (2.2 + .4 * smoothstep(.3, .7, fract(p.y / 3.6)));
    } else if (role == 11) {
      // painted pipework: rust red or ochre per building, rust blooms
      vec3 paint = mix(vec3(.15, .028, .016), vec3(.19, .085, .018), step(.6, fract(vStyle.z * 3.7)));
      float rust = smoothstep(.55, 1., hash3(vec3(floor(p * vec2(1.6, .5)), 7.))) * (.4 + .6 * vStyle.y);
      S.albedo = mix(paint, vec3(.05, .03, .018), rust * .7) * (1. - .35 * streak);
      S.rough = .5 + .35 * rust;
      S.metal = .25;
    } else if (role == 12) {
      // perforated panel: 9 cm hole grid, cut out up close, a darker mean beyond
      vec3 paint = mix(vec3(.045, .07, .055), vec3(.07, .068, .062), step(.5, fract(vStyle.z * 5.3)));
      vec2 hp = fract(p / .09) - .5;
      float hole = 1. - smoothstep(.27 - pix / .09, .27 + pix / .09, length(hp));
      float fine = smoothstep(.012, .03, pix);
      if (fine < .5 && hole > .5) gCut = 1.;
      S.albedo = paint * (1. - .55 * mix(hole, .23, fine)) * (1. - .5 * joint) * (1. - .3 * streak);
      S.rough = .62;
      S.metal = .25;
    } else if (role == 13) {
      // foliage: clumped leaves, dark and slightly varied
      float n1 = hash3(vec3(floor(p * 3.), 13.));
      float n2 = hash3(vec3(floor(p * 8.), 14.));
      float n = mix(n1 * .6 + n2 * .4, .5, smoothstep(.04, .15, pix));
      S.albedo = mix(vec3(.01, .026, .01), vec3(.04, .075, .022), n);
      S.rough = .85;
      S.metal = 0.;
      S.n = normalize(vec3((n2 - .5) * .7, (fract(n2 * 7.) - .5) * .7, 1.));
    } else if (role == 14) {
      // dark glazed mosaic, 10 cm tiles
      vec2 tq = fract(p / .1);
      float fineT = smoothstep(.01, .04, pix);
      float jt = mix(1. - band(tq.x, .07, .93, pix / .1) * band(tq.y, .07, .93, pix / .1), .14, fineT);
      float tv = mix(hash3(vec3(floor(p / .1), 21.)), .5, fineT);
      S.albedo = mix(vec3(.016, .018, .022) * (.75 + .5 * tv), vec3(.045), jt * .7) * (1. - .3 * streak);
      S.rough = .2 + .35 * jt + .15 * streak;
      S.metal = 0.;
      S.n = normalize(vec3((tv - .5) * .06, (fract(tv * 5.) - .5) * .06, 1.));
    } else if (role == 16) {
      // the megatower's slot: warm floors behind dark glass (some dimmer,
      // some dark), and a fine line of light up the centre. Slabs and
      // mullions darken it up close and fade into the mean glow before they
      // get thin enough to alias; the line keeps its share of the pixel.
      vec2 cell = fract(p.xy / vec2(2.2, 4.2));
      float slab = smoothstep(.0, .06, cell.y) * (1. - smoothstep(.86, .92, cell.y));
      float mull = smoothstep(.0, .04, cell.x) * (1. - smoothstep(.96, 1., cell.x));
      float fineS = smoothstep(.03, .2, pix);
      float frame = mix(slab * mull, .78, fineS);
      float floorTone = hash3(vec3(floor(p.y / 4.2), vGrid.w, 7.));
      float tone = mix(smoothstep(.15, .5, floorTone) * (.5 + .7 * floorTone), .55, fineS);
      S.albedo = vec3(.05, .03, .02);
      S.rough = .25;
      S.metal = 0.;
      S.emit = vec3(1., .5, .2) * .16 * frame * tone;
      if (vGrid.w > 0.) {
        // Thin light tubes up the slot, ~1.3 m apart, box-filtered over the
        // pixel: crisp lines up close that blend into a soft band, and far
        // off (the face a couple of pixels wide) a band as bright as a
        // landmark's seam should be. Exact at any distance, so no dashes.
        float width = vGrid.w;
        float u = p.x - vGrid.z;
        float fx = max(fwidth(p.x), 1e-4);
        float count = max(2., floor(width / 1.3));
        float period = width / count;
        float duty = .14 / period;
        float a = (u - .5 * fx) / period - .5 + .5 * duty;
        float b = (u + .5 * fx) / period - .5 + .5 * duty;
        float cover = (floor(b) * duty + min(fract(b), duty) - floor(a) * duty - min(fract(a), duty)) / (b - a);
        float far = smoothstep(.25, .6, fx / width);
        S.emit += vec3(1., .62, .32) * 3. * cover * mix(1., .45 / duty, far);
      }
    } else if (role == 17) {
      // armour: panels of about 11 x 8 m, shifted per row, some split again;
      // a few carry a vent or a row of small lit slits
      float row = floor(p.y / panel.y);
      float qx = p.x + panel.x * hash3(vec3(row, vStyle.z, 41.));
      vec2 id = vec2(floor(qx / panel.x), row);
      vec2 q = vec2(qx - id.x * panel.x, p.y - row * panel.y);
      float k = hash3(vec3(id, vStyle.z + 43.));
      float k2 = hash3(vec3(id, vStyle.z + 47.));
      float split = k < .4 ? panel.x * (.25 + .5 * k2) : 0.;
      float splitY = k > .65 ? panel.y * (.3 + .4 * k2) : 0.;
      float x0 = split > 0. && q.x > split ? split : 0.;
      float x1 = split > 0. && q.x <= split ? split : panel.x;
      float y0 = splitY > 0. && q.y > splitY ? splitY : 0.;
      float y1 = splitY > 0. && q.y <= splitY ? splitY : panel.y;
      float groove = 1. - boxCover(q.x, x0 + .06, x1 - .06, pix, panel.x) * boxCover(q.y, y0 + .06, y1 - .06, pix, panel.y);
      float tone = hash3(vec3(id.x + x0, id.y + y0, 53.));
      float away = smoothstep(2., 7., pix); // panels blend before they alias
      vec3 c = textureLod(tConcrete, p / 4., lod).rgb;
      S.albedo = concreteC * mix(1., luma(c) * 2.6, .5) * mix(.72 + .5 * tone, .97, away) * (1. - .8 * groove);
      S.albedo *= 1. - .3 * streak;
      S.rough = .62 + .2 * tone;
      S.metal = .15;
      S.n = normalize(vec3((tone - .5) * .05, (fract(tone * 7.) - .5) * .05, 1.));
      float kind = fract(k2 * 13.7);
      if (kind < .13) {
        // a vent grille in the middle of the panel
        float in0 = band(q.x, x0 + (x1 - x0) * .25, x0 + (x1 - x0) * .75, pix * .5)
          * band(q.y, y0 + (y1 - y0) * .3, y0 + (y1 - y0) * .7, pix * .5);
        float blade = boxCover(mod(q.y, .4), .0, .2, pix, .4);
        S.albedo *= 1. - in0 * (1. - away) * (.35 + .5 * blade);
      } else if (kind > (luma(concreteC) < .08 ? .8 : .9)) {
        // lit slits: exact coverage, so they dim with distance and never sparkle
        float sy = y0 + (y1 - y0) * .5;
        float cell = floor(q.x / 1.3);
        float on = mix(step(.45, hash3(vec3(id.x * 9. + cell, id.y, 59.))), .55, smoothstep(.5, 1.3, pix));
        float slit = boxCover(q.x - cell * 1.3, .3, 1., pix, 1.3) * boxCover(q.y, sy, sy + .28, pix, panel.y) * on;
        // red in the black machine tower, warm white on pale plate
        vec3 tint = luma(concreteC) < .08 ? vec3(1., .05, .03) : vec3(1., .78, .5);
        S.emit = tint * 2.2 * slit * (1. - away);
      }
    } else if (role == 18) {
      // light channel: a column of short tubes in a dark recess, some out,
      // brighter and dimmer along its height. Each axis is filtered over its
      // own footprint, so it fades into a steady line far off
      float wx = max(fwidth(p.x), 1e-4), wy = max(fwidth(p.y), 1e-4);
      float width = max(vGrid.w, .1);
      float u = p.x - vGrid.z;
      float tube = boxCover(u, width * .28, width * .72, wx, width);
      float seg = floor(p.y / 1.2);
      float lit = boxCover(p.y - seg * 1.2, .12, 1.02, wy, 1.2);
      float far = smoothstep(.5, 1.8, wy);
      float on = mix(step(.3, hash3(vec3(seg, vGrid.z, vStyle.z + 61.))), .7, far);
      float zoneA = hash3(vec3(floor(p.y / 14.), vGrid.z, vStyle.z + 67.));
      float zoneB = hash3(vec3(floor(p.y / 14.) + 1., vGrid.z, vStyle.z + 67.));
      float level = .35 + .9 * mix(zoneA, zoneB, smoothstep(.0, 1., fract(p.y / 14.)));
      float halo = 1. - abs(u / width - .5) * 1.4;
      S.albedo = vec3(.03, .008, .008);
      S.rough = .4;
      S.metal = 0.;
      float hue = hash3(vec3(vStyle.z, 42., 15.));
      vec3 tubes = hue < .54 ? vec3(1.,.03,.018) : hue < .84 ? vec3(.02,.42,.78) : vec3(.9,.24,.025);
      S.emit = tubes * level * (2.8 * tube * lit * on + .16 * halo);
    } else if (role == 15) {
      // ochre timber louvres
      float sl = fract(p.y / .07);
      float fineS = smoothstep(.01, .04, pix);
      S.albedo = vec3(.3, .19, .05) * mix(.6 + .4 * smoothstep(.2, .8, sl), .8, fineS) * (.85 + .3 * ph) * (1. - .3 * streak);
      S.n = normalize(vec3(0., (sl - .5) * .8 * (1. - fineS), 1.));
      S.rough = .68;
      S.metal = 0.;
    } else {
      // roller shutter
      float rib = fract(p.y / .16);
      S.albedo = vec3(.05, .055, .06) * (.8 + .4 * smoothstep(.2, .8, rib));
      S.n = normalize(vec3(0., (rib - .5) * .9 * (1. - smoothstep(.02, .08, pix)), 1.));
      S.rough = .6;
      S.metal = .35;
    }
    return S;
  }

  Surface facadeSurface() {
    vec2 w = fwidth(vFacade);
    float pix = max(max(w.x, w.y), 1e-4);
    vec3 eye = normalize(vEyeLocal);
    int role = int(vRole + .5);
    gCut = 0.;
    Surface S;
    if (role == 0) S = glazing(eye, pix);
    else S = opaque(role, eye, pix);
    // Rough construction materials should read as matte concrete, roofing,
    // painted cladding, timber or foliage, not as wet lacquer. Keep the
    // environment's soft sky fill but remove most of its mirror-sharp
    // indirect specular. Glazing keeps its reflection, and polished low-
    // roughness trim such as window frames keeps most of it too.
    float matte = smoothstep(.32, .8, S.rough);
    S.envSpec = 1. - .9 * matte;
    // at night the glass stays dark, so the lit rooms stand out against it
    if (role == 0) S.envSpec *= .55;
    return S;
  }

  // The lit haze between the buildings, faintly on every wall: warmer and
  // stronger toward the street, and uneven by facing so corners keep their edge.
  vec3 cityGlow() {
    float low = exp(-max(vWorldP.y, 0.) / 90.);
    float facing = .75 + .25 * dot(vWorldN, normalize(vec3(.8, .2, .55)));
    return mix(vec3(.04, .075, .105), vec3(.105, .105, .145), low) * facing;
  }

  vec3 debugColor(Surface S) {
    int mode = int(uDebug + .5);
    int role = int(vRole + .5);
    if (mode == 1) {
      vec3 colors[20] = vec3[20](vec3(.1,.5,1.), vec3(.5), vec3(.7,.65,.55), vec3(.2,.8,.3), vec3(.9,.8,.1),
        vec3(.6,.2,.8), vec3(1.), vec3(1.,0.,0.), vec3(.9,.4,.1), vec3(.3,.3,.4), vec3(1.,.2,.5),
        vec3(.8,.3,.1), vec3(.3,.6,.5), vec3(.1,.6,.1), vec3(.15,.15,.25), vec3(.8,.6,.1),
        vec3(1.,.5,.2), vec3(.35,.4,.5), vec3(1.,.1,.1), vec3(.9,.6,.3));
      return colors[role] * (.4 + .6 * clamp(dot(normalize(vEyeLocal), vec3(0., 0., 1.)), 0., 1.));
    }
    if (mode == 2) return vec3(S.aperture);
    if (mode == 3) return S.emit;
    if (mode == 4) return role == 0 ? vec3(hash3(vec3(S.room, 1., 2.)), hash3(vec3(S.room, 3., 4.)), hash3(vec3(S.room, 5., 6.))) : vec3(0.);
    return role == 0 ? vec3(S.lit, S.lit * .7, .1) : vec3(0.);
  }
`;

export function createFacadeMaterial(textures: FacadeTextures, time: { value: number }): FacadeMaterial {
  const material = new MeshStandardMaterial({
    color: new Color(1, 1, 1),
    roughness: 0.5,
    metalness: 0,
    envMap: textures.environment,
    envMapIntensity: 0.45,
  }) as FacadeMaterial;
  const palette: Vector3[] = [];
  for (const p of PALETTES) {
    for (const c of [p.metal, p.frame, p.glass, p.concrete]) palette.push(new Vector3(...c));
  }
  material.facade = {
    time,
    recessScale: { value: 1 },
    interiorDepth: { value: 6.5 },
    occupancy: { value: 1 },
    glassRoughness: { value: 0.06 },
    windowGain: { value: 1.1 },
    debug: { value: 0 },
    detail: { value: -1 },
    detailScale: { value: 1 },
  };
  const u = material.facade;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: u.time,
      uRecessScale: u.recessScale,
      uInteriorDepth: u.interiorDepth,
      uOccupancy: u.occupancy,
      uGlassRoughness: u.glassRoughness,
      uWindowGain: u.windowGain,
      uDebug: u.debug,
      uDetail: u.detail,
      uDetailScale: u.detailScale,
      tInteriors: { value: textures.interiors },
      tWindows: { value: textures.windows },
      tWalls: { value: textures.walls },
      tMetal: { value: textures.metal },
      tConcrete: { value: textures.concrete },
      tRoof: { value: textures.roof },
      uPalette: { value: palette },
      ...signLightUniforms,
      ...lampLightUniforms,
    });
    shader.vertexShader =
      'attribute float aRole;\nattribute vec2 aUv;\nattribute vec4 aGrid, aZone, aWin, aStyle;\n' +
      common +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertexHooks);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\n' + common + FADE_GLSL + SIGN_LIGHT_GLSL + LAMP_LIGHT_GLSL + surfaces,
      )
      .replace(
        '#include <map_fragment>',
        'if (vFade < 1. && fadeNoise() >= vFade) discard;\nSurface surf = facadeSurface();\nif (gCut > .5) discard;\ndiffuseColor.rgb = surf.albedo;',
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = surf.rough;',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor = surf.metal;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal = normalize(vT * surf.n.x + vB * surf.n.y + vN * surf.n.z);',
      )
      .replace(
        '#include <lights_fragment_maps>',
        '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\nradiance *= surf.envSpec;\n#endif',
      )
      .replace(
        '#include <lights_fragment_end>',
        // a district light near a wall would burn it out at night: above the
        // knee its light levels off at twice that, keeping its colour
        `#include <lights_fragment_end>
        vec3 direct = reflectedLight.directDiffuse + reflectedLight.directSpecular;
        float peak = max(direct.r, max(direct.g, direct.b));
        if (peak > LIGHT_KNEE) {
          float k = LIGHT_KNEE * (2. - exp(1. - peak / LIGHT_KNEE)) / peak;
          reflectedLight.directDiffuse *= k;
          reflectedLight.directSpecular *= k;
        }`.replaceAll('LIGHT_KNEE', LIGHT_KNEE.toFixed(2)),
      )
      .replace(
        '#include <emissivemap_fragment>',
        // the signs' coloured light on the walls round them, at night
        `totalEmissiveRadiance = surf.emit + surf.albedo * (signLight(vWorldP, vWorldN, 3.) + lampLight(vWorldP, vWorldN, 3.)) * ${SIGN_SPILL.toFixed(2)} + surf.albedo * cityGlow();`,
      )
      .replace(
        '#include <opaque_fragment>',
        'if (uDebug > .5) outgoingLight = uDebug > 2.5 && uDebug < 3.5 ? debugColor(surf) : debugColor(surf) * .09;\n#include <opaque_fragment>',
      );
  };
  material.customProgramCacheKey = () => 'facade-v15';
  return material;
}
