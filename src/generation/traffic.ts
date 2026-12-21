// Pure generation of the flying cars spawned by one traffic cell. Motion is
// simulated by GeneratorItem_Traffic; this only returns the starting state.

import { hashFloat, hashRandom } from '../hash.ts';
import type { Random, Seed } from '../hash.ts';
import { ROAD_WIDTH } from './world.ts';

const SPEED = 1.2;

// The vehicles (built in src/classes/VehicleKit.ts): private and hired cars,
// by their share of the traffic, and the service vehicles, which take the
// place of a car.
const CARS = {
  sedan: 0.22,
  coupe: 0.2,
  compact: 0.17,
  van: 0.14,
  taxi: 0.13,
  pickup: 0.09,
  limousine: 0.05,
};
const SERVICE = { police: 0.05, hauler: 0.1, bus: 0.1 };
export type CarKind = keyof typeof CARS;
export type ServiceKind = keyof typeof SERVICE;
export interface Vehicle {
  kind: CarKind | ServiceKind;
  variant: number; // paint, lights and blink phase
}
export const CAR_KINDS = Object.keys(CARS) as CarKind[];
export const SERVICE_KINDS = Object.keys(SERVICE) as ServiceKind[];
export const VEHICLE_VARIANTS = 6;

export interface CarSpawn {
  dir: 0 | 1 | 2 | 3; // 0 east, 1 west, 2 north, 3 south
  vehicle: Vehicle;
  spawnX: number;
  spawnZ: number;
  x: number; // starting position along the lane
  z: number;
  meshZOffset: number; // initial mesh offset along z (until the first update)
  rotation: number | null; // radians, applied with rotateY; null for none
  vx: number; // velocity per 60 Hz frame
  vz: number;
  alt: number; // lane altitude
  altOffset: number; // altitude band on top of the lane
  speedFactor: number;
  reverseDistance: number; // distance from the player at which the car turns around
}

export function generateTrafficCell({ seed, x, z }: { seed: Seed; x: number; z: number }): CarSpawn[] {
  // one stream per cell: car counts per lane, then each car's parameters
  const random = hashRandom(seed, x, z, 'traffic');
  const cars: CarSpawn[] = [];
  for (let dir = 0 as CarSpawn['dir']; dir < 3; dir++) {
    // the count is re-rolled every iteration (0.89 cars on average)
    for (let k = 0; k < Math.floor(random() * 3); k++) {
      const c = car(dir, x - ROAD_WIDTH / 2, z - ROAD_WIDTH / 2, random);
      const roll = hashFloat(seed, x, z, 'traffic-variant', dir, k);
      c.vehicle.variant = Math.floor(roll * VEHICLE_VARIANTS);
      const service = serviceKind(hashFloat(seed, x, z, 'traffic-special', dir, k), c.speedFactor > 1);
      if (service) c.vehicle.kind = service;
      cars.push(c);
    }
  }
  return cars;
}

function serviceKind(r: number, fast: boolean): ServiceKind | null {
  const { police, hauler, bus } = SERVICE;
  if (r < police) return 'police';
  if (fast) return null; // haulers and buses keep out of the fast lanes
  if (r < police + hauler) return 'hauler';
  if (r < police + hauler + bus) return 'bus';
  return null;
}

function carKind(r: number): CarKind {
  for (const kind of CAR_KINDS) if ((r -= CARS[kind]) < 0) return kind;
  return 'sedan';
}

function car(dir: CarSpawn['dir'], spawnX: number, spawnZ: number, random: Random): CarSpawn {
  const c: CarSpawn = {
    dir, // 0 east, 1 west, 2 north, 3 south
    vehicle: { kind: carKind(random()), variant: 0 },
    spawnX,
    spawnZ,
    x: spawnX,
    z: spawnZ,
    meshZOffset: 0,
    rotation: null,
    vx: 0,
    vz: 0,
    alt: 0,
    altOffset: 0,
    speedFactor: 1,
    reverseDistance: 0,
  };

  if (dir == 0) {
    c.vx = SPEED;
    c.alt = 20;
    c.rotation = Math.PI / 2;
    c.x -= Math.floor(random() * 20) * 4;
  }
  if (dir == 1) {
    c.vx = -SPEED;
    c.alt = 60;
    c.rotation = -Math.PI / 2;
    c.x -= Math.floor(random() * 20) * 4;
  }
  if (dir == 2) {
    c.vz = -SPEED;
    c.alt = 40;
    c.rotation = Math.PI;
    c.meshZOffset = -random() * 2;
    c.z -= Math.floor(random() * 20) * 4;
  }
  if (dir == 3) {
    c.vz = SPEED;
    c.alt = 80;
    c.meshZOffset = -random() * 2;
    c.z -= Math.floor(random() * 20) * 4;
  }

  // adjust alt
  if (random() < 0.5) c.altOffset = 200;
  if (random() < 0.2) {
    c.altOffset = 400;
    c.speedFactor = 2;
  }

  // distance from the player at which the car turns around
  c.reverseDistance = 1000 + random() * 500;
  return c;
}
