import { describe, it, expect } from 'vitest';
import { MeshPhongMaterial, Texture, Vector3 } from 'three';
import { landmarkAt, serviceShaft } from '../src/generation/architecture.ts';
import { generateBlock } from '../src/generation/cityBlock.ts';
import { createDistrictNoise, CELL_SIZE } from '../src/generation/world.ts';
import { DISTRICT_STYLES } from '../src/generation/districts.ts';
import { ArchitectureKit } from '../src/classes/ArchitectureKit.ts';
import { GeneratorItem_CityBlock } from '../src/classes/GeneratorItem_CityBlock.ts';
import { InstancePool } from '../src/classes/InstancePool.ts';
import { Collider } from '../src/classes/Collider.ts';
import { makeWorld } from './helpers.ts';

describe('architectural landmarks', () => {
  it('reserves two adjacent lots per complex with one bridge owner, including at negative coordinates', () => {
    for (const district of ['downtown', 'industrial', 'neon', 'residential'] as const) {
      let count = 0;
      for (let u = -3; u < 3; u++)
        for (let v = -3; v < 3; v++) {
          const cells = [];
          for (let i = 0; i < 4; i++)
            for (let j = 0; j < 4; j++) {
              const x = (4 * u + i) * CELL_SIZE,
                z = (4 * v + j) * CELL_SIZE;
              const cell = landmarkAt(9746, x, z, district);
              if (cell.length) {
                expect(cell).toEqual(landmarkAt('9746', x, z, district));
                cells.push(cell);
              }
            }
          if (!cells.length) continue;
          count++;
          expect(cells).toHaveLength(2);
          const [[main, ...spans], [partner, ...other]] = cells;
          expect(other).toHaveLength(0);
          expect(partner.x).toBeCloseTo(main.x + CELL_SIZE * Math.sin(main.yaw));
          expect(partner.z).toBeCloseTo(main.z + CELL_SIZE * Math.cos(main.yaw));
          expect(partner.scaleY).toEqual(main.scaleY);
          expect(spans.length).toBeGreaterThan(0);
          for (const span of spans) {
            expect(span.model).toBe('span');
            expect(span.y).toBeGreaterThan(125);
            for (const lane of [220, 240, 260, 420, 440, 460])
              expect(Math.abs(span.y - lane)).toBeGreaterThan(12);
          }
        }
      expect(count).toBeGreaterThan(0);
    }
  });

  it('preserves mixed and retains ground and street furniture while replacing landmark lots', () => {
    const noise = createDistrictNoise(9746);
    for (let i = -4; i < 4; i++)
      for (let j = -4; j < 4; j++) {
        const options = {
          seed: 9746,
          noise,
          x: i * CELL_SIZE,
          z: j * CELL_SIZE,
          style: DISTRICT_STYLES.mixed,
        };
        expect(generateBlock({ ...options, architecture: true })).toEqual(generateBlock(options));
      }
    const options = { seed: 9746, noise, x: CELL_SIZE, z: 0 };
    const objects = generateBlock({ ...options, architecture: true });
    expect(objects.filter((o) => o.kind === 'structure').map((o) => o.model)).toEqual([
      'needle',
      'span',
      'span',
    ]);
    expect(objects.filter((o) => o.kind !== 'structure')).toEqual(
      generateBlock(options).filter((o) => o.kind === 'ground' || o.kind === 'storefront'),
    );
  });

  it('keeps trusses collidable, the space between links open, and removes all streamed instances', () => {
    const world = makeWorld();
    const kit = (world.architecture = new ArchitectureKit(
      world.time,
      () => new MeshPhongMaterial(),
      new Texture(),
    ));
    const pool = (world.instances = new InstancePool(world.scene));
    const collider = (world.collider = new Collider());
    collider.enabled = true;
    const block = new GeneratorItem_CityBlock(CELL_SIZE, 0, world);
    const peer = new GeneratorItem_CityBlock(CELL_SIZE * 2, 0, world);
    const links = block.detailMeshes.filter((m) => m.geometry === kit.shapes.get('span'));
    expect(links).toHaveLength(2);
    expect(links[0].geometry).toBe(links[1].geometry);
    // Ignore the fixture world's unmodelled storefront.
    collider.meshes = collider.meshes.filter((m) => !!m.geometry.boundsTree);
    const hit = (y: number) => collider.intersectsSphere(new Vector3(292, y, 64), 1);
    expect(hit(links[0].position.y + 6)).toBe(true);
    expect(hit(links[1].position.y - 6)).toBe(true);
    expect(hit(220)).toBe(false);
    expect(collider.intersectsSphere(new Vector3(-12, 153, 64), 1)).toBe(false);
    block.remove();
    peer.remove();
    expect(collider.meshes).toHaveLength(0);
    expect(collider.meshesInRange).toHaveLength(0);
    for (const batches of pool.batches.values())
      for (const batch of batches.values()) expect(batch.handles).toHaveLength(0);
  });

  it('shares all three facade maps and keeps cap UVs off the glass half', () => {
    const facade = new MeshPhongMaterial({
      map: new Texture(),
      emissiveMap: new Texture(),
      normalMap: new Texture(),
    });
    const kit = new ArchitectureKit({ value: 0 }, () => facade, new Texture());
    for (const model of ['gateway', 'refinery', 'needle', 'plant', 'terraces'] as const) {
      const placement = {
        kind: 'structure' as const,
        model,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        scaleY: 1,
        variation: 0.5,
      };
      const { geometry, material } = kit.build(placement);
      expect(material).toBe(kit.build(placement).material);
      expect(material.map).toBe(facade.map);
      expect(material.emissiveMap).toBe(facade.emissiveMap);
      expect(material.normalMap).toBe(facade.normalMap);
      const { uv, finish, roofFace } = geometry.attributes;
      let caps = 0,
        sides = 0;
      for (let i = 0; i < uv.count; i++) {
        if (finish.getX(i) !== 1) continue;
        const cap = roofFace.getX(i) === 1;
        if (cap) caps++;
        else sides++;
        expect(Math.abs(uv.getX(i) - (cap ? 0.75 : 0.25))).toBeLessThan(0.25);
        expect(Number.isFinite(uv.getY(i))).toBe(true);
      }
      expect(caps).toBeGreaterThan(0);
      expect(sides).toBeGreaterThan(0);
    }
  });

  it('preserves local light profiles when merging vertical and horizontal fixtures', () => {
    const kit = new ArchitectureKit({ value: 0 }, () => new MeshPhongMaterial(), new Texture());
    for (const model of ['gateway', 'span', 'refinery', 'needle', 'plant', 'terraces', 'service'] as const) {
      const mesh = kit.build({
        kind: 'structure',
        model,
        x: 152,
        y: 0,
        z: -304,
        yaw: Math.PI / 2,
        scaleY: 1.04,
        variation: 0.7,
      });
      const rail = mesh.geometry.getAttribute('rail');
      expect(rail.count).toBe(mesh.geometry.getAttribute('position').count);
      expect(rail.array.every(Number.isFinite)).toBe(true);
      let longest = 0,
        halfWidth = 0;
      for (let i = 0; i < rail.count; i++) {
        longest = Math.max(longest, Math.abs(rail.getX(i)));
        halfWidth = Math.max(halfWidth, Math.abs(rail.getY(i)));
      }
      expect(halfWidth).toBeCloseTo(1);
      if (model === 'span') expect(longest).toBeCloseTo(55);
      if (model === 'gateway') expect(longest).toBeGreaterThan(200);
    }
  });

  it('avoids covering ads with mechanical shafts', () => {
    const noise = createDistrictNoise(9746);
    let shafts = 0;
    for (let i = -5; i < 5; i++)
      for (let j = -5; j < 5; j++) {
        const objects = generateBlock({ seed: 9746, noise, x: i * CELL_SIZE, z: j * CELL_SIZE });
        const signs = objects.filter((o) => o.kind === 'sign');
        for (const b of objects.filter((o) => o.kind === 'building')) {
          const shaft = serviceShaft(9746, b, signs);
          if (!shaft) continue;
          shafts++;
          for (const sign of signs)
            if (
              sign.y + sign.height / 2 > shaft.y &&
              sign.y - sign.height / 2 < shaft.y + 100 * shaft.scaleY
            ) {
              expect(Math.hypot(sign.x - shaft.x, sign.z - shaft.z)).toBeGreaterThanOrEqual(
                sign.width / 2 + 8,
              );
            }
        }
      }
    expect(shafts).toBeGreaterThan(0);
  });
});
