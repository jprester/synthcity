// The traffic's shading: how flying vehicles fade with distance, and the
// material of the built vehicles (src/classes/VehicleKit.ts), whose colours
// and lights come from vertex attributes.

import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';
import { MeshStandardMaterial } from 'three';
import type { Texture, WebGLProgramParametersWithUniforms } from 'three';

// Traffic cells spawn their cars about 760 units out, in view; fade cars out
// with horizontal distance before that, so lanes of cars do not pop in as the
// camera crosses traffic cells.
export function fadeTraffic(shader: WebGLProgramParametersWithUniforms, instanced = false): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCarWorld;')
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
vCarWorld = (modelMatrix * ${instanced ? 'instanceMatrix * ' : ''}vec4(transformed, 1.)).xyz;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCarWorld;')
    .replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\ngl_FragColor.rgb *= 1. - smoothstep(560., 720., length(vCarWorld.xz - cameraPosition.xz));',
    );
}

// Blinking lights: seconds of phase are added per vehicle variant.
export const BLINK = { steady: 0, policeA: 1, policeB: 2, hazard: 3 } as const;

const HULL_PLATES = `// painted panels (thin seams, not window frames) are plated: finer
        // seams, each plate a shade of its own, grime streaked by the wind
        if (vEdge.w > 0. && vEdge.w < .052 && vGlow.x + vGlow.y + vGlow.z == 0.) {
          // rows by the angle around the hull: they never turn back on
          // themselves, as rows by height would on a curved flank
          float radius = length(vec2(vLocal.x, vLocal.y - .55));
          vec2 q = vec2(vLocal.z / .92, atan(vLocal.y - .55, abs(vLocal.x)) / .47);
          vec2 w = max(fwidth(q), 1e-4);
          q.x += plateHash(vec2(floor(q.y), 3.)) * .7;
          vec2 d = .5 - abs(fract(q) - .5), thin = vec2(.009, .018 / max(radius, .3));
          float near = 1. - smoothstep(.12, .5, max(w.x, w.y));
          vec2 cut = clamp((thin - d) / w + .5, 0., 1.) * min(vec2(1.), 2. * thin / w);
          wear = wearNoise(vec2(vLocal.z * .8, (vLocal.y + vLocal.x) * 5.)) * wearNoise(vLocal.zy * 1.7 + 9.);
          paintColor *= 1. + near * (plateHash(floor(q)) - .5) * .34;
          paintColor *= 1. - .6 * wear;
          paintColor *= 1. - near * .6 * max(cut.x, cut.y);
        }`;
// road cars are smooth pressed metal, dusty towards the ground
const ROAD_DIRT = `wear = wearNoise(vLocal.zy * vec2(1.3, 3.)) * smoothstep(.9, .2, vLocal.y) * .6;
        paintColor *= 1. - .6 * wear;`;

// Vertex attributes: paint (albedo), surface (roughness, metalness), glow
// (emission), blink (mode, phase), panel (distance to the panel's four borders,
// metres) and edge (colour and width of the seam or window frame along them).
//
// ground: for the vehicles on the roads, whose attributes come from elsewhere.
export interface VertexSource {
  key: string;
  declare: string; // GLSL that declares the attributes above, and any uniforms
  place: string; // sets them, and `vec3 objectNormal` and `carPosition`
  uniforms: Record<string, { value: unknown }>;
  fragment: string; // declared in the fragment shader
  skip: string; // discards the pixels it leaves out
}
export function vehicleMaterial(
  time: { readonly value: number },
  environment: Texture | null,
  ground: VertexSource | null = null,
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ envMap: environment, envMapIntensity: 1.15 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    fadeTraffic(shader, !!ground);
    if (ground) {
      Object.assign(shader.uniforms, ground.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', ground.place);
    }
    Object.assign(shader.uniforms, signLightUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${
          ground?.declare ??
          `attribute vec3 paint, glow;
        attribute vec2 blink, surface;
        attribute vec4 panel, edge;`
        }
        uniform float uTime;
        varying vec3 vPaint, vGlow;
        varying vec2 vSurface;
        varying vec4 vPanel, vEdge;
        varying float vUp;
        varying vec3 vLocal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${ground ? 'transformed = carPosition;' : ''}
        vPaint = paint;
        vSurface = surface;
        vPanel = panel;
        vEdge = edge;
        vLocal = ${ground ? 'carLocal' : 'position'};
        float t = uTime + blink.y, on = 1.;
        // police: two quick flashes a side, the sides taking turns
        if (blink.x > .5 && blink.x < 2.5) {
          float f = fract(t * 1.25 + (blink.x > 1.5 ? .5 : 0.));
          on = .12 + step(f, .5) * step(fract(f * 4.), .6);
        } else if (blink.x > 2.5) {
          on = .2 + smoothstep(.2, .6, sin(t * 5.));
        }
        vGlow = glow * on;
        vUp = normalize(mat3(modelMatrix) * ${ground ? 'objectNormal' : 'normal'}).y * .5 + .5;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${ground?.fragment ?? ''}
        ${SIGN_LIGHT_GLSL}
        varying vec3 vPaint, vGlow;
        varying vec2 vSurface;
        varying vec4 vPanel, vEdge;
        varying float vUp;
        varying vec3 vLocal;
        float plateHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float wearNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f *= f * (3. - 2. * f);
          return mix(mix(plateHash(i), plateHash(i + vec2(1., 0.)), f.x),
            mix(plateHash(i + vec2(0., 1.)), plateHash(i + 1.), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `${ground?.skip ?? ''}
        // seams and window frames: sharp close by, fading out as they get
        // thinner than a pixel
        float border = min(min(vPanel.x, vPanel.y), min(vPanel.z, vPanel.w));
        float pixel = max(fwidth(border), 1e-4);
        float seam = clamp((vEdge.w - border) / pixel + .5, 0., 1.) * min(1., 2. * vEdge.w / pixel);
        vec3 paintColor = vPaint;
        float wear = 0.;
        ${ground ? ROAD_DIRT : HULL_PLATES}
        paintColor = mix(paintColor, vEdge.rgb, seam);
        diffuseColor.rgb = paintColor;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = mix(min(vSurface.x + wear * .5, 1.), .5, seam);',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y * (1. - seam);')
      .replace(
        '#include <emissivemap_fragment>',
        `// the night sky's fill, stronger from above: the district lights are
        // far apart, and a vehicle between them would be a black cut-out
        totalEmissiveRadiance += paintColor * signLight(vCarWorld, vec3(0.), 0.) * 1.6;
        totalEmissiveRadiance += vGlow * (1. - seam) +
          paintColor * mix(vec3(.02, .032, .042), vec3(.06, .09, .11), vUp * vUp);`,
      );
  };
  material.customProgramCacheKey = () => 'vehicles-5' + (ground?.key ?? '');
  return material;
}
