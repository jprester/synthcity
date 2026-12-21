// Shared resources of the SynthCity 2.0 city (src/generation/cityPlan.ts):
// the catalogue plans for the world seed, their geometry per detail level and
// their collision proxies, all built on first use; and the one facade
// material every planned building is drawn with. Blocks draw their building
// as an instance of a catalogue geometry through the InstancePool.

import { BufferGeometry, Float32BufferAttribute, RepeatWrapping, SRGBColorSpace, TextureLoader } from 'three';
import type { Texture } from 'three';
import type { InstancePool } from './InstancePool.ts';
import type { Seed } from '../hash.ts';
import { FACES, type BuildingPlan } from '../generation/buildingPlan.ts';
import { cataloguePlan, catalogueKey, type CatalogueEntry } from '../generation/cityPlan.ts';
import { createFacadeMaterial, type FacadeMaterial } from '../rendering/facade.ts';
import {
  appendLandmarkCollision,
  buildBuildingGeometry,
  perimeter,
  type BuildingDetail,
} from './BuildingKit.ts';

export interface ArchitectureTextures {
  interiors: Texture;
  windows: Texture;
  walls: Texture;
  metal: Texture;
  concrete: Texture;
  roof: Texture;
}

// Loads the facade textures (public/assets/architecture/).
export function loadArchitectureTextures(path: string, anisotropy = 8): Promise<ArchitectureTextures> {
  const loader = new TextureLoader();
  const load = (file: string, tiled: boolean) =>
    new Promise<Texture>((resolve, reject) => {
      loader.load(
        path + file,
        (t) => {
          t.colorSpace = SRGBColorSpace;
          if (tiled) t.wrapS = t.wrapT = RepeatWrapping;
          t.anisotropy = anisotropy;
          resolve(t);
        },
        undefined,
        reject,
      );
    });
  return Promise.all([
    load('architecture/interiors.webp', false),
    load('architecture/windows.webp', true),
    load('architecture/walls.webp', true),
    load('architecture/metal.webp', true),
    load('architecture/concrete.webp', true),
    load('architecture/roof.webp', true),
  ]).then(([interiors, windows, walls, metal, concrete, roof]) => ({
    interiors,
    windows,
    walls,
    metal,
    concrete,
    roof,
  }));
}

export class PlannedKit {
  detailScale = 1;
  // Beyond this distance (times detailScale) buildings drop their sub-pixel trim.
  distant = 1200;
  // New meshes that detail switches may still build this frame (Game resets
  // it): several towers coming into range together take turns.
  switchBudget = 1;
  readonly material: FacadeMaterial;
  private plans = new Map<string, BuildingPlan>();
  // In acquisition order. Plans and collision BVHs have independent lifetimes.
  private geometries = new Map<string, { geometry: BufferGeometry; detail: BuildingDetail; bytes: number }>();
  private checkedVersion = -1;
  private checkedBudget = -1;
  geometryBytes = 0;
  evictions = 0;
  builds = 0;
  private colliders = new Map<string, BufferGeometry>();

  constructor(
    readonly seed: Seed,
    textures: ArchitectureTextures,
    environment: Texture,
    time: { value: number },
    night: boolean,
  ) {
    this.material = createFacadeMaterial({ ...textures, environment }, time, night);
  }

  plan(e: CatalogueEntry): BuildingPlan {
    const key = catalogueKey(e);
    let plan = this.plans.get(key);
    if (!plan) this.plans.set(key, (plan = cataloguePlan(this.seed, e)));
    return plan;
  }

  // whether a detail switch may use this geometry now: built already, or the
  // frame still has room to build it
  ready(e: CatalogueEntry, detail: BuildingDetail): boolean {
    return this.geometries.has(catalogueKey(e) + '/' + detail) || this.switchBudget > 0;
  }

  // the building's geometry: -1 distant (no sub-pixel trim), 0 far (silhouette, structure), 1 near (every prop)
  geometry(e: CatalogueEntry, detail: BuildingDetail): BufferGeometry {
    const key = catalogueKey(e) + '/' + detail;
    const hit = this.geometries.get(key);
    if (hit) {
      this.geometries.delete(key);
      this.geometries.set(key, hit);
      return hit.geometry;
    }
    const geometry = buildBuildingGeometry(this.plan(e), detail);
    // Allow room for beacons that grow in facade.ts.
    geometry.userData.cullBox = geometry.boundingBox!.clone().expandByScalar(8);
    let bytes = geometry.index?.array.byteLength ?? 0;
    for (const attribute of Object.values(geometry.attributes)) bytes += attribute.array.byteLength;
    this.geometries.set(key, { geometry, detail, bytes });
    this.geometryBytes += bytes;
    this.builds++;
    this.switchBudget = 0;
    this.checkedVersion = -1;
    return geometry;
  }

  // Run once after streaming and LOD changes, before culling. Prefer evicting
  // idle near meshes: far meshes are reused throughout the streaming disc.
  // Never remove active geometry even if it alone exceeds the soft budget.
  trim(pool: InstancePool, budget: number): void {
    if (
      this.geometryBytes <= budget ||
      (this.checkedVersion === pool.idleVersion && this.checkedBudget === budget)
    )
      return;
    let remaining = 2;
    for (const level of [1, 0, -1]) {
      for (const [key, entry] of this.geometries) {
        if (entry.detail !== level || !pool.releaseUnused(entry.geometry)) continue;
        this.geometries.delete(key);
        this.geometryBytes -= entry.bytes;
        this.evictions++;
        entry.geometry.dispose();
        if (this.geometryBytes <= budget || --remaining === 0) return;
      }
    }
    // Only live entries remain. Don't scan them again every frame.
    this.checkedBudget = budget;
    this.checkedVersion = pool.idleVersion;
  }

  // the plan's collision boxes as one mesh geometry with a BVH
  collision(e: CatalogueEntry): BufferGeometry {
    const key = catalogueKey(e);
    let g = this.colliders.get(key);
    if (!g) {
      const p: number[] = [];
      const plan = this.plan(e);
      for (const [id, b] of plan.colliders.entries()) {
        const tier = plan.tiers[id];
        if (tier?.radius) {
          // Keep the space beyond the curve flyable, including under overhangs.
          const cx = (b.x0 + b.x1) / 2,
            cz = (b.z0 + b.z1) / 2;
          for (const face of FACES) {
            const points = perimeter(tier, face);
            for (let i = 1; i < points.length; i++) {
              const [x, z] = points[i - 1],
                [u, v] = points[i];
              p.push(x, b.y0, z, u, b.y0, v, u, b.y1, v, x, b.y0, z, u, b.y1, v, x, b.y1, z);
              p.push(cx, b.y1, cz, x, b.y1, z, u, b.y1, v, cx, b.y0, cz, u, b.y0, v, x, b.y0, z);
            }
          }
          continue;
        }
        const c = [
          [b.x0, b.y0, b.z0],
          [b.x1, b.y0, b.z0],
          [b.x1, b.y1, b.z0],
          [b.x0, b.y1, b.z0],
          [b.x0, b.y0, b.z1],
          [b.x1, b.y0, b.z1],
          [b.x1, b.y1, b.z1],
          [b.x0, b.y1, b.z1],
        ];
        for (const [a, bb, cc, d] of [
          [0, 3, 2, 1],
          [4, 5, 6, 7],
          [0, 1, 5, 4],
          [3, 7, 6, 2],
          [0, 4, 7, 3],
          [1, 2, 6, 5],
        ]) {
          p.push(...c[a], ...c[bb], ...c[cc], ...c[a], ...c[cc], ...c[d]);
        }
      }
      if (e.landmark) appendLandmarkCollision(plan, p);
      g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(p, 3));
      g.computeBoundingSphere();
      g.computeBoundsTree();
      this.colliders.set(key, g);
    }
    return g;
  }

  dispose(): void {
    for (const entry of this.geometries.values()) entry.geometry.dispose();
    this.geometries.clear();
    this.geometryBytes = 0;
    for (const g of this.colliders.values()) g.dispose();
    this.colliders.clear();
    this.plans.clear();
    this.material.dispose();
  }
}
