import { hashFloat, type Seed } from '../hash.ts';
import type { MeshPhongMaterial } from 'three';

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
      float warm = step(.86,occupancy(room+13.));
      vec3 tint = mix(vec3(.39,.84,1.),vec3(1.,.57,.22),warm);
      vec3 emission = mix(vec3(.032,.055,.075),tint * (0.65+0.65*floorLight),occupied);
      // Fade to the average occupancy when floors become subpixel.
      float distant = smoothstep(.5,1.6,fwidth(vRoom.y));
      totalEmissiveRadiance *= vWindowBrightness * mix(emission,vec3(.24,.38,.43),distant);
    `,
      );
  };
  material.customProgramCacheKey = () =>
    seed === undefined ? 'window-brightness-v1' : 'occupied-windows-v1';
  material.needsUpdate = true;
}
