// Detail comes and goes gradually: what a mesh swap adds or drops has faded
// out by then, and the district lights dim before they move.
import { describe, expect, it } from 'vitest';
import { Color, PointLight } from 'three';
import { shareCityLights, type LightSpot } from '../src/classes/GeneratorItem_CityLight.ts';
import { DISTANT_MARGIN, NEAR as BUILDING_NEAR } from '../src/classes/GeneratorItem_CityBlock.ts';
import { FAR, NEAR } from '../src/classes/StreetFurnitureKit.ts';
import { buildBuildingGeometry, Part } from '../src/classes/BuildingKit.ts';
import { cataloguePlan } from '../src/generation/cityPlan.ts';
import { hashFloat } from '../src/hash.ts';
import { CAR_BANDS, LARGE_BAND, PROP_BAND, SMALL_BAND, TRIM_BAND } from '../src/rendering/fade.ts';
import { makeWorld } from './helpers.ts';

describe('fading detail', () => {
  it('is gone before its mesh is swapped', () => {
    expect(PROP_BAND[1]).toBeLessThan(BUILDING_NEAR);
    expect(TRIM_BAND[1]).toBeLessThan(makeWorld().planned!.distant - DISTANT_MARGIN);
    expect(SMALL_BAND[1]).toBeLessThan(NEAR);
    expect(LARGE_BAND[1]).toBeLessThan(FAR);
    for (const [full, gone] of [PROP_BAND, TRIM_BAND, SMALL_BAND, LARGE_BAND, ...CAR_BANDS])
      expect(gone).toBeGreaterThan(full * 1.2); // wide enough not to be seen as a line
  });

  it('marks all that a nearer building mesh adds, and nothing else', () => {
    // vertices per part of the mesh
    const parts = (detail: number) => {
      const plan = cataloguePlan(9746, { family: 'corporate', heightClass: 0, variant: 0 });
      const style = buildBuildingGeometry(plan, detail).getAttribute('aStyle');
      const n = { always: 0, prop: 0, trim: 0 };
      for (let i = 0; i < style.count; i++) {
        const id = style.getW(i);
        n[id === Part.prop ? 'prop' : id === Part.trim ? 'trim' : 'always']++;
      }
      return n;
    };
    const [distant, far, near] = [-1, 0, 1].map(parts);
    expect(near.prop).toBeGreaterThan(0);
    expect(far.trim).toBeGreaterThan(0);
    expect(far.prop).toBe(0);
    expect(distant).toMatchObject({ prop: 0, trim: 0 });
    expect(near.trim).toBe(far.trim);
  });
});

describe('district lights', () => {
  const spots: LightSpot[] = Array.from({ length: 60 }, (_, i) => ({
    x: hashFloat(1, i, 'x') * 5000 - 2500,
    z: hashFloat(1, i, 'z') * 5000 - 2500,
    hue: hashFloat(1, i, 'hue'),
  }));
  const pool = () => Array.from({ length: 10 }, () => ({ light: new PointLight(0, 0), power: 100 }));
  // the light each spot gives, by its place
  const shine = (x: number, order = spots) => {
    const lights = pool();
    shareCityLights(order, lights, { x, z: 0 });
    return new Map(
      lights
        .filter((l) => l.light.intensity > 0)
        .map(({ light }) => [`${light.position.x},${light.position.z}`, light.intensity]),
    );
  };

  it('change smoothly as the camera moves, however they are handed out', () => {
    let before = shine(-1000);
    expect(before.size).toBeGreaterThan(3);
    for (let x = -998; x <= 1000; x += 2) {
      const now = shine(x);
      for (const spot of new Set([...before.keys(), ...now.keys()]))
        expect(Math.abs((now.get(spot) ?? 0) - (before.get(spot) ?? 0))).toBeLessThan(2);
      before = now;
    }
  });

  it('depend on the place only, not on the way there', () => {
    expect(shine(200, [...spots].reverse())).toEqual(shine(200));
    const lights = pool();
    shareCityLights([], lights, { x: 0, z: 0 });
    expect(lights.every((l) => l.light.intensity === 0)).toBe(true);
    shareCityLights([spots[0]], lights, spots[0]);
    expect(lights[0].light.color).toEqual(new Color().setHSL(spots[0].hue, 1, 0.5));
  });
});
