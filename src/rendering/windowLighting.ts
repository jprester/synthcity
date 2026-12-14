import { hashFloat, type Seed } from '../hash.ts';
import { ShaderChunk, type MeshPhongMaterial } from 'three';

// For facade textures that carry their own lit windows (building_*): the
// texture repeats, so the same lit windows would repeat up every tall
// building. A smooth noise field in model space (about 25 units across,
// stretched along the floors, offset per building) dims and brightens
// patches of them. It changes over far more than a window, so it never
// cuts a window in two as a room grid would.
export function installFacadeLighting(material: MeshPhongMaterial, seed: Seed, mega = false): void {
  material.onBeforeCompile = (shader) => {
    // Mega OBJ UV islands rotate on different faces. Project the square
    // foundry tile in model space so neighbouring panels share floor heights.
    if (mega) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
        #include <uv_vertex>
        vec2 axis = normal.xz / max(length(normal.xz), 0.001);
        vec2 foundryUV = abs(normal.y) > 0.65 ? position.xz / 48. :
          vec2(dot(position.xz, vec2(axis.y, -axis.x)) / 66., position.y / 40.);
        vMapUv = vNormalMapUv = vEmissiveMapUv = foundryUV;
      `,
      );
    }
    // The measured facade profiles share one linear sample for tangent
    // normal (RGB) and specular intensity (A). Keep Three's TBN handling.
    if (material.normalMap) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <specularmap_fragment>',
          `
          vec4 facadeSurface = texture2D(normalMap, vNormalMapUv);
          float specularStrength = facadeSurface.a;
        `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          ShaderChunk.normal_fragment_maps.replaceAll(
            'texture2D( normalMap, vNormalMapUv )',
            'facadeSurface',
          ),
        );
    }
    shader.uniforms.patchSeed = { value: hashFloat(seed, 'facade-patches') * 127 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vWindowBrightness;\nvarying vec3 vFacade;\nuniform float patchSeed;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWindowBrightness = 1.0;
        vFacade = position / vec3(30., 11., 30.) + patchSeed;
        #ifdef USE_INSTANCING_COLOR
          vWindowBrightness = instanceColor.r;
        #endif
        ${mega ? 'vWindowBrightness *= 1. - smoothstep(.35, .65, abs(normal.y));' : ''}
        #ifdef USE_INSTANCING
          vFacade += mod(instanceMatrix[3].xzx, 8191.) * vec3(.0371, .0293, .0517);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vWindowBrightness;
        varying vec3 vFacade;
        float patchHash(vec3 p) {
          p = fract(p * vec3(.1031, .1030, .0973));
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float patchNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3. - 2. * f);
          return mix(
            mix(mix(patchHash(i), patchHash(i + vec3(1, 0, 0)), f.x),
                mix(patchHash(i + vec3(0, 1, 0)), patchHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(patchHash(i + vec3(0, 0, 1)), patchHash(i + vec3(1, 0, 1)), f.x),
                mix(patchHash(i + vec3(0, 1, 1)), patchHash(i + vec3(1, 1, 1)), f.x), f.y),
            f.z);
        }`,
      )
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float n = .65 * patchNoise(vFacade) + .35 * patchNoise(vFacade * 2.3 + 17.);
        // dark patches, ordinary ones and a few busy floors
        float patches = smoothstep(.36, .62, n) * (.55 + .9 * smoothstep(.55, .8, n));
        totalEmissiveRadiance *= vWindowBrightness * patches;`,
      );
  };
  material.customProgramCacheKey = () =>
    mega ? 'foundry-v1' : material.normalMap ? 'facade-surface-v1' : 'facade-patches-v1';
  material.needsUpdate = true;
}
