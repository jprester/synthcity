import { describe, it, expect } from 'vitest';
import { GeneratorItem_Traffic } from '../src/classes/GeneratorItem_Traffic.ts';
import { CELL_SIZE } from '../src/generation/world.ts';
import { makeWorld } from './helpers.ts';

function cars(context: ReturnType<typeof makeWorld>) {
  const items = Array.from({ length: 12 }, (_, i) => new GeneratorItem_Traffic(i * CELL_SIZE, 0, context));
  return items.flatMap((i) => i.cars);
}

// how often each car turns over some frames
function turns(list: ReturnType<typeof cars>, frames: number, step: () => void) {
  return list.map((car) => {
    let n = 0;
    for (let f = 0; f < frames; f++) {
      const { x, y } = car.v;
      step();
      car.update(1);
      if (car.v.x * x + car.v.y * y < 0) n++;
    }
    return n;
  });
}

describe('traffic turning round', () => {
  it('does not flip back and forth under a camera high above', () => {
    const context = makeWorld();
    context.player.body.position.set(6 * CELL_SIZE, 1800, 0);
    const list = cars(context);
    expect(list.length).toBeGreaterThan(5);
    expect(Math.max(...turns(list, 600, () => {}))).toBeLessThanOrEqual(1);
  });

  it('does not flip back and forth when the player outruns it', () => {
    const context = makeWorld();
    const p = context.player.body.position;
    const list = cars(context);
    for (const car of list) {
      p.set(car.x + 900, 200, car.z);
      expect(turns([car], 600, () => (p.x += 4))[0]).toBeLessThanOrEqual(1);
    }
  });

  it('still turns back towards the player', () => {
    const context = makeWorld();
    for (const car of cars(context)) {
      context.player.body.position.set(car.x, 200, car.z);
      for (let f = 0; f < 4000; f++) car.update(1);
      const { x, z } = context.player.body.position;
      expect(Math.hypot(car.x - x, car.z - z)).toBeLessThan(car.reverseDistance + 5);
    }
  });
});
