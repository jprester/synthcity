import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { Mesh, MeshPhongMaterial, ShaderLib, Texture, type WebGLRenderer } from 'three';
import { MODELS, TEXTURES } from '../src/assets/manifest.ts';
import { installFacadeLighting, markRoofFaces } from '../src/rendering/windowLighting.ts';

function facadeShader(packed: boolean, mega = false) {
  const material = new MeshPhongMaterial(
    packed ? { normalMap: new Texture() } : { specularMap: new Texture() },
  );
  installFacadeLighting(material, 9746, new Texture(), mega ? 'mega' : 'tower');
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
      expect(maps.find(({ key }) => key.endsWith('_em'))?.file).toMatch(/_em\.webp$/);
      expect(maps.every((m) => m.tiled)).toBe(true);
      const surface = maps.find(({ key }) => key.endsWith('_surface'));
      expect(surface?.file).toMatch(/_surface\.webp$/);
      expect(surface?.tiled).toBe(true);
      expect(surface?.srgb).toBeFalsy();
    }
  });

  it('classifies flat caps and vertical walls from positions on every imported building', () => {
    const loader = new OBJLoader();
    for (const { key, file } of MODELS.filter((m) => m.collides)) {
      const obj = loader.parse(readFileSync('public/assets/' + file, 'utf8'));
      const geometry = (obj.children[0] as Mesh).geometry;
      markRoofFaces(geometry);
      const p = geometry.getAttribute('position');
      const flags = geometry.getAttribute('roofFace');
      let caps = 0,
        walls = 0,
        wrong = 0;
      for (let i = 0; i < p.count; i += 3) {
        const dx = p.getX(i + 1) - p.getX(i),
          dz = p.getZ(i + 1) - p.getZ(i);
        const area = Math.abs(dx * (p.getZ(i + 2) - p.getZ(i)) - dz * (p.getX(i + 2) - p.getX(i)));
        const flat = p.getY(i) === p.getY(i + 1) && p.getY(i) === p.getY(i + 2);
        const flag = flags.getX(i);
        if (flag !== flags.getX(i + 1) || flag !== flags.getX(i + 2)) wrong++;
        if (flat && area > 0.001) {
          caps++;
          if (!flag) wrong++;
        }
        if (!flat && area === 0) {
          walls++;
          if (flag) wrong++;
        }
      }
      expect(wrong, key).toBe(0);
      expect(caps, key).toBeGreaterThan(0);
      expect(walls, key).toBeGreaterThan(0);
    }
  });

  it('projects only mega walls upright and suppresses roof lights', () => {
    const tower = facadeShader(true);
    const mega = facadeShader(true, true);
    for (const shader of [tower, mega]) {
      expect(shader.vertex).toContain('vRoof = roofFace');
      expect(shader.code).toContain('texture2D(roofPanels, vRoofUv)');
      expect(shader.code).toContain('if (vRoof > .5) totalEmissiveRadiance = vec3(0.)');
    }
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
