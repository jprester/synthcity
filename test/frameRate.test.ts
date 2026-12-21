// Motion must not depend on the display refresh rate. Simulate the same
// wall-clock time at different rates and compare where things end up.
import { describe, it, expect } from 'vitest';
import type { Vector3 } from 'three';
import { frameScale, decay, ease, paceFrame } from '../src/classes/frameRate.ts';
import { Controls } from '../src/classes/Controls.ts';
import { Flyer } from '../src/classes/Flyer.ts';
import { GeneratorItem_Traffic } from '../src/classes/GeneratorItem_Traffic.ts';
import { makeWorld } from './helpers.ts';

// run update(k) for `seconds` at `hz`
function simulate(update: (k: number) => void, hz: number, seconds: number): void {
  const k = frameScale(1 / hz);
  for (let i = 0; i < Math.round(seconds * hz); i++) update(k);
}

describe('frameScale', () => {
  it('is exactly 1 at 60 Hz, including float noise and the first frame', () => {
    expect(frameScale(1 / 60)).toBe(1);
    expect(frameScale((1000 / 60 + 1e-10) / 1000)).toBe(1);
    expect(frameScale(null)).toBe(1);
  });

  it('scales with frame time and caps long frames', () => {
    expect(frameScale(1 / 144)).toBeCloseTo(60 / 144, 12);
    expect(frameScale(1)).toBe(4);
  });

  it('reduces to the per-frame maths at k = 1', () => {
    expect(decay(0.965, 1)).toBe(0.965);
    expect(ease(0.1, 1)).toBe(0.1);
    expect(ease(0.15, 1)).toBe(0.15);
  });

  it('composes: two half frames equal one frame', () => {
    expect(decay(0.965, 0.5) ** 2).toBeCloseTo(0.965, 12);
    const half = ease(0.1, 0.5);
    expect(1 - (1 - half) ** 2).toBeCloseTo(0.1, 12);
  });
});

describe('frame-rate independence', () => {
  function fly(hz: number, seconds: number, keys: string[], cruise = false): Vector3 {
    const controls = new Controls();
    controls.enabled = true;
    const flyer = new Flyer(controls, 9746, 16 / 9, { x: -12, y: 140 });
    if (cruise) flyer.startCruise();
    for (const code of keys) controls.onKey({ code }, true);
    simulate((k) => flyer.update(k), hz, seconds);
    return flyer.camera.position.clone();
  }

  it('manual flight ends up in the same place at 30, 60 and 144 Hz', () => {
    const at60 = fly(60, 3, ['KeyW', 'KeyR']);
    const travelled = at60.distanceTo(fly(60, 0, []));
    expect(travelled).toBeGreaterThan(100);
    for (const hz of [30, 144])
      expect(fly(hz, 3, ['KeyW', 'KeyR']).distanceTo(at60)).toBeLessThan(travelled * 0.03);
  });

  it('the cruise ends up in the same place at 30, 60 and 144 Hz', () => {
    const at60 = fly(60, 90, [], true);
    for (const hz of [30, 144]) expect(fly(hz, 90, [], true).distanceTo(at60)).toBeLessThan(5);
  });

  it('traffic moves at the same speed at 60 and 144 Hz', () => {
    const drive = (hz: number) => {
      const world = makeWorld();
      world.player.body.position.set(0, 0, 0);
      const cell = new GeneratorItem_Traffic(152 * 2, 152 * 3, world);
      simulate((k: number) => cell.update(k), hz, 5);
      return cell.cars.map((c) => [c.x, c.z]);
    };
    const at60 = drive(60);
    const at144 = drive(144);
    expect(at60.length).toBeGreaterThan(0);
    at60.forEach(([x, z], i) => {
      expect(at144[i][0]).toBeCloseTo(x, 6);
      expect(at144[i][1]).toBeCloseTo(z, 6);
    });
  });
});

describe('paceFrame', () => {
  // display frames at hz for one second; how many render under the cap
  function rendered(hz: number, maxFps: number, jitter = 0) {
    let clock: number | null = null;
    let count = 0;
    for (let i = 0; i < hz; i++) {
      const now = 1000 + (i * 1000) / hz + (i % 2 ? jitter : -jitter);
      const pace = paceFrame(now, clock, maxFps);
      clock = pace.clock;
      if (pace.render) count++;
    }
    return count;
  }

  it('renders every frame of a display at or below the cap', () => {
    expect(rendered(60, 60)).toBe(60);
    expect(rendered(60, 60, 0.4)).toBe(60);
    expect(rendered(30, 60)).toBe(30);
  });

  it('holds faster displays to the cap on average', () => {
    for (const hz of [90, 100, 120, 144, 165, 240]) {
      expect(Math.abs(rendered(hz, 60) - 60), `${hz} Hz`).toBeLessThanOrEqual(1);
      expect(Math.abs(rendered(hz, 60, 0.4) - 60), `${hz} Hz with jitter`).toBeLessThanOrEqual(1);
    }
    expect(rendered(120, 30)).toBe(30);
  });

  it('renders every frame without a cap', () => {
    expect(rendered(144, 0)).toBe(144);
  });
});
