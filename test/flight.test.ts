// The camera's flight: the cruise keeps to the streets, clear of the city's
// real walls, and manual flight stops at them.
import { describe, it, expect } from 'vitest';
import { Mesh, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { Collider } from '../src/classes/Collider.ts';
import { Controls } from '../src/classes/Controls.ts';
import { Flyer } from '../src/classes/Flyer.ts';
import { GeneratorItem_CityBlock } from '../src/classes/GeneratorItem_CityBlock.ts';
import { SkywayKit } from '../src/classes/SkywayKit.ts';
import { CruiseRoute } from '../src/generation/cruise.ts';
import { CELL_SIZE } from '../src/generation/world.ts';
import { makeWorld } from './helpers.ts';

function flyer(at: { x?: number; y?: number; z?: number }, walls: Collider | null = null) {
  const controls = new Controls();
  controls.enabled = true;
  return { controls, flyer: new Flyer(controls, 9746, 1, at, walls) };
}

describe('the cruise route', () => {
  it('is the same for a seed, and smooth: no jumps in place, height or heading', () => {
    for (const seed of [9746, 4217, 'tokyo']) {
      const route = new CruiseRoute(seed, 30, 140, -500);
      const again = new CruiseRoute(seed, 30, 140, -500);
      let last = route.at(0);
      let turned = 0;
      for (let s = 1; s < 20000; s++) {
        const p = route.at(s);
        expect(again.at(s)).toEqual(p);
        const step = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
        expect(step).toBeGreaterThan(0.9);
        expect(step).toBeLessThan(1.25);
        const turn = Math.abs(Math.sin((p.heading - last.heading) / 2)) * 2;
        expect(turn).toBeLessThan(0.05);
        turned += turn;
        last = p;
      }
      expect(turned).toBeGreaterThan(Math.PI); // it does take corners
    }
  });

  it('can be asked about a little way back', () => {
    const route = new CruiseRoute(9746, 0, 140, 0);
    for (let s = 0; s < 8000; s += 10) {
      const here = route.at(s);
      route.at(s + 85);
      expect(route.at(s)).toEqual(here);
    }
  });

  it.each([9746, 4217, 6362])('keeps clear of every wall in the city (seed %i)', (seed) => {
    const collider = new Collider();
    collider.enabled = true;
    const world = makeWorld({ worldSeed: seed });
    world.collider = collider;
    world.skyways = new SkywayKit(world.instances, world.time);
    const built = new Set<string>();
    const route = new CruiseRoute(seed, 0, 140, 0);
    const p = new Vector3();
    for (let s = 0; s < 6000; s += 3) {
      const at = route.at(s);
      const i = Math.floor(at.x / CELL_SIZE);
      const j = Math.floor(at.z / CELL_SIZE);
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++) {
          const key = a + ',' + b;
          if (built.has(key)) continue;
          built.add(key);
          new GeneratorItem_CityBlock(a * CELL_SIZE, b * CELL_SIZE, world);
        }
      if (collider.intersectsSphere(p.set(at.x, at.y, at.z), 4))
        throw new Error(`hits a wall at ${at.x.toFixed()},${at.y.toFixed()},${at.z.toFixed()} (s=${s})`);
    }
    expect(collider.meshes.length).toBeGreaterThan(50);
  });
});

describe('flying', () => {
  it('cruises until a movement key is held, and Space hands back', () => {
    const { controls, flyer: f } = flyer({ x: -12, y: 140 });
    f.startCruise();
    for (let i = 0; i < 300; i++) f.update(1);
    expect(f.body.position.length()).toBeGreaterThan(20);
    const looking = f.camera.getWorldDirection(new Vector3());
    controls.onKey({ code: 'KeyW' }, true);
    f.update(1);
    controls.endFrame();
    expect(f.route).toBeNull();
    // taking over does not swing the view
    expect(f.camera.getWorldDirection(new Vector3()).distanceTo(looking)).toBeLessThan(0.02);
    controls.onKey({ code: 'KeyW' }, false);
    controls.onKey({ code: 'Space' }, true);
    const before = f.body.position.clone();
    f.update(1);
    expect(f.route).not.toBeNull();
    expect(f.body.position.distanceTo(before)).toBeLessThan(3); // drifts over, no cut
  });

  it('glides back to the cruise from high up, without a jolt', () => {
    const { flyer: f } = flyer({ x: 40, y: 1500, z: 30 });
    f.startCruise();
    const last = f.body.position.clone();
    let speed = 0;
    for (let i = 0; i < 900; i++) {
      f.update(1);
      const now = f.body.position.distanceTo(last);
      expect(Math.abs(now - speed)).toBeLessThan(0.05);
      speed = now;
      last.copy(f.body.position);
    }
    expect(f.body.position.y).toBeLessThan(400);
  });

  it('goes where the keys say, and glides to a stop', () => {
    const { controls, flyer: f } = flyer({ y: 200 });
    controls.onKey({ code: 'KeyD' }, true); // looking along +z, right is -x
    for (let i = 0; i < 60; i++) f.update(1);
    expect(f.body.position.x).toBeLessThan(-20);
    expect(Math.abs(f.body.position.z)).toBeLessThan(1e-6);
    controls.onKey({ code: 'KeyD' }, false);
    const released = f.body.position.x;
    for (let i = 0; i < 200; i++) f.update(1);
    expect(f.body.position.x).toBeLessThan(released - 2);
    expect(f.velocity.length()).toBeLessThan(1e-3);
  });

  it('stops at a wall at full speed, and slides along it', () => {
    const collider = new Collider();
    collider.enabled = true;
    const world = makeWorld();
    world.collider = collider;
    new GeneratorItem_CityBlock(0, 0, world);
    for (const mesh of collider.meshes as Mesh[]) mesh.geometry.boundsTree ??= new MeshBVH(mesh.geometry);
    const { controls, flyer: f } = flyer({ x: 64, y: 20, z: -40 }, collider);
    f.yaw = 0.4;
    controls.onKey({ code: 'KeyW' }, true);
    controls.onKey({ code: 'ShiftLeft' }, true);
    f.slow = f.fast = 60; // far more than a wall's thickness per frame
    for (let i = 0; i < 30; i++) {
      f.update(1);
      expect(collider.intersectsSphere(f.body.position, f.radius)).toBe(false);
    }
    expect(f.body.position.x).toBeGreaterThan(70); // it slid
  });
});
