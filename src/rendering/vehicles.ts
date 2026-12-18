// The traffic's shading: how flying vehicles fade with distance, and the
// material of the built vehicles (src/classes/VehicleKit.ts), whose colours
// and lights come from vertex attributes.

import { MeshPhongMaterial } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';

// Traffic cells spawn their cars about 760 units out, in view; fade cars out
// with horizontal distance before that, so lanes of cars do not pop in as the
// camera crosses traffic cells.
export function fadeTraffic(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCarWorld;')
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvCarWorld = (modelMatrix * vec4(transformed, 1.)).xyz;',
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

// Vertex attributes: paint (albedo), glow (emission), blink (mode, phase).
export function vehicleMaterial(time: { readonly value: number }): MeshPhongMaterial {
  const material = new MeshPhongMaterial({ color: 0xffffff, specular: 0x30363c, shininess: 35 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    fadeTraffic(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 paint, glow;
        attribute vec2 blink;
        uniform float uTime;
        varying vec3 vPaint, vGlow;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPaint = paint;
        float t = uTime + blink.y, on = 1.;
        // police: two quick flashes a side, the sides taking turns
        if (blink.x > .5 && blink.x < 2.5) {
          float f = fract(t * 1.25 + (blink.x > 1.5 ? .5 : 0.));
          on = .12 + step(f, .5) * step(fract(f * 4.), .6);
        } else if (blink.x > 2.5) {
          on = .2 + smoothstep(.2, .6, sin(t * 5.));
        }
        // the night sky's fill, stronger from above: the district lights are
        // far apart, and a vehicle between them would be a black cut-out
        float up = normalize(mat3(modelMatrix) * normal).y * .5 + .5;
        vGlow = glow * on + paint * mix(vec3(.02, .032, .042), vec3(.07, .115, .14), up * up);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaint, vGlow;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= vPaint;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vGlow;');
  };
  material.customProgramCacheKey = () => 'vehicles-1';
  return material;
}
