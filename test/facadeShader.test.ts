import { ShaderLib, Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { createFacadeMaterial } from '../src/rendering/facade.ts';

// On Metal a loop anywhere in the facade shader, even in a branch that never
// runs, doubled the cost of every facade pixel (17 ms a frame instead of 8 at
// 2400x1350 on an M5). Loops there must use three.js's unroll_loop pragmas.
it('leaves no loop in the facade shader', () => {
  const t = new Texture();
  const textures = { interiors: t, windows: t, walls: t, metal: t, concrete: t, roof: t, environment: t };
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms;
  createFacadeMaterial(textures, { value: 0 }).onBeforeCompile(shader, null as unknown as WebGLRenderer);
  // the pattern three.js unrolls (WebGLProgram.js)
  const unrolled =
    /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*\d+\s*;\s*i\s*<\s*\d+\s*;\s*i\s*\+\+\s*\)\s*{[\s\S]+?}\s+#pragma unroll_loop_end/g;
  expect(shader.fragmentShader).toMatch(unrolled);
  const code = shader.fragmentShader.replace(unrolled, '').replace(/\/\/.*$/gm, '');
  expect(code).not.toMatch(/\b(for|while|do)\s*[({]/);
});
