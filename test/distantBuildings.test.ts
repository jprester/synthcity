import { expect, it } from 'vitest';
import { buildBuildingGeometry } from '../src/classes/BuildingKit.ts';
import { ROLES } from '../src/generation/buildingFamilies.ts';
import { cataloguePlan, HEIGHT_CLASSES } from '../src/generation/cityPlan.ts';

// area of each surface role, from the triangles
function areas(g: ReturnType<typeof buildBuildingGeometry>) {
  const p = g.getAttribute('position').array;
  const role = g.getAttribute('aRole').array;
  const index = g.index!.array;
  const out = new Map<number, number>();
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]);
    const v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const area =
      Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    out.set(role[index[i]], (out.get(role[index[i]]) ?? 0) + area);
  }
  return out;
}

it('keeps the windows, lights and height of distant buildings', () => {
  let far = 0;
  let distant = 0;
  for (const family of Object.keys(HEIGHT_CLASSES) as (keyof typeof HEIGHT_CLASSES)[]) {
    const plan = cataloguePlan(9746, { family, heightClass: 0, variant: 0 });
    const a = buildBuildingGeometry(plan, 0);
    const b = buildBuildingGeometry(plan, -1);
    far += a.index!.count;
    distant += b.index!.count;
    expect(b.index!.count, family).toBeLessThanOrEqual(a.index!.count);
    const [before, after] = [areas(a), areas(b)];
    for (const role of ['glass', 'lamp', 'accent', 'furnace', 'channel', 'beacon'] as const) {
      const area = before.get(ROLES[role]) ?? 0;
      // rounded corners and lamps with fewer sides lose a little
      expect(Math.abs((after.get(ROLES[role]) ?? 0) - area), `${family} ${role}`).toBeLessThanOrEqual(
        area * 0.2,
      );
    }
    expect(Math.abs(b.boundingBox!.max.y - a.boundingBox!.max.y), family).toBeLessThan(1.5);
  }
  expect(distant).toBeLessThan(far * 0.7);
});
