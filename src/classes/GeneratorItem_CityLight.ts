import { cityLightHue } from '../generation/cityLight.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE } from '../generation/world.ts';
import type { GeneratorItem } from './Generator.ts';
import type { CityLight, WorldContext } from './WorldContext.ts';

export interface LightSpot {
  x: number;
  z: number;
  hue: number;
}

// A district edge cell that wants a light: shareCityLights hands them out.
class GeneratorItem_CityLight implements GeneratorItem {
  private spot: LightSpot | null = null;

  constructor(
    x: number,
    z: number,
    private readonly context: WorldContext,
  ) {
    const hue = cityLightHue({ seed: context.seed, noise: context.noise, x, z });
    if (hue === null) return;
    // over the middle of the crossing: at the block's corner it would hang
    // right against a tower's wall and burn it out
    const road = (CELL_SIZE - CITY_BLOCK_SIZE) / 2;
    this.spot = { x: x - road, z: z - road, hue };
    context.lightSpots.add(this.spot);
  }
  remove(): void {
    if (this.spot) this.context.lightSpots.delete(this.spot);
  }
}

// The few lights go to the nearest spots, whatever way the camera came. A
// light dims to nothing before its spot is out of range (the streaming disc
// reaches further) or loses it to a nearer one, so none is seen to jump.
const RANGE = 1800;
const FULL = 0.55; // of the distance at which it has gone
export function shareCityLights(
  spots: Iterable<LightSpot>,
  lights: readonly CityLight[],
  camera: { x: number; z: number },
): void {
  const near = [...spots]
    .map((spot) => ({ spot, d: Math.hypot(spot.x - camera.x, spot.z - camera.z) }))
    .sort((a, b) => a.d - b.d || a.spot.x - b.spot.x || a.spot.z - b.spot.z);
  const gone = Math.min(RANGE, near[lights.length]?.d ?? RANGE);
  lights.forEach(({ light, power }, i) => {
    const at = near[i];
    const t = at ? Math.min(Math.max((gone - at.d) / (gone * (1 - FULL)), 0), 1) : 0;
    light.intensity = power * t * t * (3 - 2 * t);
    if (t === 0) return;
    light.position.set(at.spot.x, 100, at.spot.z);
    light.color.setHSL(at.spot.hue, 1, 0.5);
  });
}

export { GeneratorItem_CityLight };
