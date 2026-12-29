import { describe, expect, it } from 'vitest';
import { COVER_SIZE, SHELTER_STEP, skyCover } from '../src/generation/skyCover.ts';
import { pointOn, type SkywayPiece } from '../src/generation/skyways.ts';
import { RAIN_LAYERS } from '../src/generation/weather.ts';

const deck: SkywayPiece = {
  x: -20,
  y: 52.5,
  z: -12,
  style: 'viaduct',
  heading: 0,
  curve: 0,
  half: 7,
  length: 80,
  s: 0,
  tint: 0,
  rails: [[], []],
  portals: [],
  pylons: [],
};
function sample(pieces: SkywayPiece[], origin = -152, heights = new Float32Array(COVER_SIZE ** 2)) {
  skyCover(heights, origin, origin, (x, z) => (x === 0 && z === 0 ? pieces : []));
  return ({ x, z }: { x: number; z: number }) =>
    heights[(Math.floor(z) - origin) * COVER_SIZE + Math.floor(x) - origin];
}

describe('rain cover', () => {
  it('covers the farthest drop even before the next grid update', () => {
    for (const layer of RAIN_LAYERS) expect(layer.box / 2 + SHELTER_STEP).toBeLessThan(COVER_SIZE / 2);
  });
  it('uses the highest overlapping roof and keeps open truss slots', () => {
    const truss: SkywayPiece = { ...deck, y: 85, half: 3, style: 'truss' };
    const tube: SkywayPiece = { ...deck, y: 67, half: 2.6, style: 'tube' };
    expect(sample([tube, deck])(pointOn(deck, 10))).toBe(71);
    for (const pieces of [
      [deck, truss],
      [truss, deck],
    ]) {
      const at = sample(pieces);
      expect(at(pointOn(deck, 10))).toBeCloseTo(89.24);
      expect(at(pointOn(deck, 10, 2.5))).toBe(85);
      expect(at(pointOn(deck, 10, 4))).toBe(52.5);
      expect(at(pointOn(deck, 10, 8))).toBe(0);
    }
  });
  it.each([-1, 1])('follows a signed bend (%i) across grid shifts and clears after teleport', (sign) => {
    const ramp: SkywayPiece = {
      ...deck,
      style: 'ramp',
      heading: Math.PI / 2,
      half: 2.6,
      curve: sign / 18,
      length: 9 * Math.PI,
    };
    const heights = new Float32Array(COVER_SIZE ** 2);
    for (const origin of [-152, -114]) {
      const at = sample([ramp], origin, heights);
      for (let s = 1; s < ramp.length - 1; s++) {
        expect(at(pointOn(ramp, s))).toBe(deck.y);
        expect(at(pointOn(ramp, s, sign * 5))).toBe(0);
      }
    }
    sample([ramp], 15200, heights);
    expect(heights.some(Boolean)).toBe(false);
  });
});
