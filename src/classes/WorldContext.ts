import type { SignLightMap } from '../rendering/signLight.ts';
import type { PlumePass } from '../rendering/plumes.ts';
import type { SpectaclePass } from '../rendering/spectacle.ts';
import type { StreetFurnitureKit } from './StreetFurnitureKit.ts';
import type { RoadKit } from './RoadKit.ts';
import type { SkywayKit } from './SkywayKit.ts';
import type { PlannedKit } from './PlannedKit.ts';
import type { LightSpot } from './GeneratorItem_CityLight.ts';
import type { VehicleKit } from './VehicleKit.ts';
// What generator items (city blocks, lights, traffic) get from the game.
// Game.init builds one and passes it through each Generator. The members are
// narrow structural types so tests can pass lightweight fakes.

import type { BufferGeometry, Material, Matrix4, Mesh, Object3D, PointLight, Vector3 } from 'three';
import type { Seed } from '../hash.ts';
import type { Perlin } from '../lib/perlin.js';

export interface AssetSource {
  getModel(key: string): BufferGeometry;
  getMaterial(key: string): Material;
}

export interface SceneLike {
  add(object: Object3D): unknown;
  remove(object: Object3D): unknown;
}

export interface ColliderLike {
  add(mesh: Mesh): void;
  remove(uuid: string): void;
}

// opaque handle for one instance in the pool
export interface InstanceHandle {
  readonly index?: number;
}

export interface InstancesLike {
  add(
    geometry: BufferGeometry,
    material: Material,
    matrix: Matrix4,
    brightness?: number,
    data?: ArrayLike<number>, // per-instance data (InstancePool INSTANCE_DATA)
  ): InstanceHandle;
  setData(handle: InstanceHandle, data: ArrayLike<number>, offset?: number): void;
  setBrightness(handle: InstanceHandle, brightness: number): void;
  remove(handle: InstanceHandle): void;
  releaseUnused?(geometry: BufferGeometry): boolean;
}

// the player as seen by the world: decorations face the camera, traffic turns
// around relative to the body
export interface Viewer {
  camera: { position: Vector3 };
  body: { position: Vector3 };
}

// a pooled district light (see GeneratorItem_CityLight)
export interface CityLight {
  light: PointLight;
  power: number; // its intensity at full strength
}

export interface WorldContext {
  seed: Seed;
  noise: Perlin;
  assets: AssetSource;
  scene: SceneLike;
  collider: ColliderLike;
  player: Viewer;
  lightSpots: Set<LightSpot>; // where the district lights may go
  instances: InstancesLike;
  roads?: RoadKit;
  skyways?: SkywayKit; // bridges and viaducts between the towers
  vehicles: VehicleKit; // the flying traffic's
  signLights?: SignLightMap; // the light signs spill onto walls and streets
  lampLights?: SignLightMap; // the light rooftop lamps spill
  plumes?: PlumePass; // rooftop steam and smoke
  spectacle?: SpectaclePass; // holograms and searchlights
  furniture?: StreetFurnitureKit; // on the pavements of the planned city
  planned?: PlannedKit; // the city's buildings (absent in the lab)
  time: { readonly value: number }; // world time in seconds, the shaders' animation clock
}
