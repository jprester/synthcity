import { describe, expect, it } from 'vitest';
import { MeshPhongMaterial, ShaderLib, Texture, type WebGLRenderer } from 'three';
import { TEXTURES } from '../src/assets/manifest.ts';
import { installFacadeLighting } from '../src/rendering/windowLighting.ts';

function facadeShader(packed: boolean, mega = false) {
  const material = new MeshPhongMaterial(
    packed ? { normalMap: new Texture() } : { specularMap: new Texture() },
  );
  installFacadeLighting(material, 9746, mega);
  const shader = { ...ShaderLib.phong, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return { vertex: shader.vertexShader, code: shader.fragmentShader, key: material.customProgramCacheKey() };
}

describe('packed facade surfaces', () => {
  it('uses one linear surface instead of a separate specular texture per facade', () => {
    const facades = TEXTURES.filter(({ key }) => /^(mega_)?building_\d+$/.test(key));
    expect(facades).toHaveLength(14);
    for (const { key: prefix } of facades) {
      const maps = TEXTURES.filter(({ key }) => key.startsWith(prefix));
      expect(maps).toHaveLength(3);
      const surface = maps.find(({ key }) => key.endsWith('_surface'));
      expect(surface?.file).toMatch(/_surface\.webp$/);
      expect(surface?.tiled).toBe(true);
      expect(surface?.srgb).toBeFalsy();
    }
  });

  it('projects only mega walls upright and suppresses roof lights', () => {
    const tower = facadeShader(true);
    const mega = facadeShader(true, true);
    expect(mega.key).not.toBe(tower.key);
    expect(mega.vertex).toContain('vMapUv = vNormalMapUv = vEmissiveMapUv = foundryUV');
    expect(mega.vertex).toContain('smoothstep(.35, .65, abs(normal.y))');
    expect(tower.vertex).not.toContain('foundryUV');
  });

  it('reads both channels from one sample and keeps the legacy shader separate', () => {
    const packed = facadeShader(true);
    const legacy = facadeShader(false);
    expect(packed.key).not.toBe(legacy.key);
    expect(packed.code.match(/texture2D\(\s*normalMap\s*,/g)).toHaveLength(1);
    expect(packed.code).toContain('specularStrength = facadeSurface.a');
    expect(packed.code).toContain('vec3 mapN = facadeSurface.xyz');
    expect(legacy.code).toContain('#include <specularmap_fragment>');
    expect(legacy.code).not.toContain('facadeSurface');
  });
});
