import { hashFloat, type Seed } from '../hash.ts';
import { ShaderChunk, type MeshPhongMaterial } from 'three';

// The pool packs a facade's brightness into three.js's native instanceColor
// buffer. Only emission uses it: the dark wall's diffuse colour stays intact.
export function installWindowLighting(material: MeshPhongMaterial, seed?: Seed): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWindowBrightness;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWindowBrightness = 1.0;
        #ifdef USE_INSTANCING_COLOR
          vWindowBrightness = instanceColor.r;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWindowBrightness;')
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vWindowBrightness;',
      );
    if (seed === undefined) return;
    // Use model space for the floor grid so it scales and rotates with the
    // facade. Instance translation is stable when the pool repacks slots.
    shader.uniforms.occupancySeed = { value: hashFloat(seed, 'window-occupancy') * 127 };
    shader.vertexShader =
      `
      varying vec3 vRoom;
      varying vec2 vLot;
      uniform float occupancySeed;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vRoom = position / vec3(12., 4.5, 12.);
      vLot = vec2(occupancySeed);
      #ifdef USE_INSTANCING
        vLot += mod(instanceMatrix[3].xz, 8191.) * 0.03125;
      #endif
    `,
      );
    shader.fragmentShader =
      `
      varying vec3 vRoom;
      varying vec2 vLot;
      float occupancy(vec3 cell) {
        vec3 p = fract((cell + vLot.xyx) * vec3(.1031,.1030,.0973));
        p += dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
    ` +
      shader.fragmentShader.replace(
        'totalEmissiveRadiance *= vWindowBrightness;',
        `
      vec3 room = floor(vRoom);
      float floorLight = occupancy(vec3(11.,room.y,37.));
      float occupied = step(.36,occupancy(room)) * step(.32,floorLight);
      // Mostly warm rooms (amber and warm white), some cool white offices:
      // colour comes from the signs, not the windows.
      float kind = occupancy(room+13.);
      vec3 tint = kind < .45 ? vec3(1.,.57,.22) : kind < .78 ? vec3(1.,.8,.55) : vec3(.62,.8,1.);
      vec3 emission = mix(vec3(.032,.055,.075),tint * (0.65+0.65*floorLight),occupied);
      // Fade to the average occupancy when floors become subpixel.
      float distant = smoothstep(.5,1.6,fwidth(vRoom.y));
      totalEmissiveRadiance *= vWindowBrightness * mix(emission,vec3(.46,.35,.25),distant);
    `,
      );
  };
  material.customProgramCacheKey = () =>
    seed === undefined ? 'window-brightness-v1' : 'occupied-windows-v2';
  material.needsUpdate = true;
}

// For facade textures that carry their own lit windows (building_*): the
// texture repeats, so the same lit windows would repeat up every tall
// building. A smooth noise field in model space (about 25 units across,
// stretched along the floors, offset per building) dims and brightens
// patches of them. It changes over far more than a window, so it never
// cuts a window in two as a room grid would.
export function installFacadeLighting(material: MeshPhongMaterial, seed: Seed): void {
  material.onBeforeCompile = (shader) => {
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
  material.customProgramCacheKey = () => (material.normalMap ? 'facade-surface-v1' : 'facade-patches-v1');
  material.needsUpdate = true;
}
