import { Vector2, Mesh } from 'three';

import { generateTrafficCell } from '../generation/traffic.ts';
import type { CarSpawn } from '../generation/traffic.ts';
import type { GeneratorItem } from './Generator.ts';
import type { GroundCars } from './RoadKit.ts';
import type { WorldContext } from './WorldContext.ts';

// Spawns and moves the cars of one traffic cell.
class GeneratorItem_Traffic implements GeneratorItem {
  x: number;
  z: number;
  cars: Car[];
  ground: GroundCars[];

  constructor(
    x: number,
    z: number,
    readonly context: WorldContext,
  ) {
    this.x = x;
    this.z = z;

    this.ground = context.roads?.traffic(x, z) ?? [];
    this.updateGround();
    this.cars = generateTrafficCell({ seed: context.seed, x, z }).map((c) => new Car(c, context));
  }
  private updateGround(): void {
    for (const cars of this.ground) cars.update(this.context.player.camera.position);
  }
  remove(): void {
    for (const cars of this.ground) cars.remove();
    for (var i = 0; i < this.cars.length; i++) {
      this.cars[i].remove();
    }
  }
  update(k: number): void {
    this.updateGround();
    for (var i = 0; i < this.cars.length; i++) {
      this.cars[i].update(k);
    }
  }
}

class Car {
  context: WorldContext;
  x: number;
  z: number;
  alt: number;
  alt_offset: number;
  speed_factor: number;
  reverseDistance: number;
  v: Vector2;
  mesh: Mesh;

  constructor(c: CarSpawn, context: WorldContext) {
    this.context = context;

    this.x = c.x;
    this.z = c.z;
    this.alt = c.alt;
    this.alt_offset = c.altOffset;
    this.speed_factor = c.speedFactor;
    this.reverseDistance = c.reverseDistance;
    this.v = new Vector2(c.vx, c.vz);

    this.mesh = new Mesh(context.vehicles.geometry(c.vehicle), context.vehicles.material);
    this.mesh.position.set(c.spawnX, 0, c.spawnZ + c.meshZOffset);
    context.scene.add(this.mesh);
    if (c.rotation !== null) this.mesh.rotateY(c.rotation);
  }
  remove(): void {
    this.context.scene.remove(this.mesh);
  }
  update(k: number): void {
    if (this.mesh != null) {
      this.x += this.v.x * this.speed_factor * k;
      this.z += this.v.y * this.speed_factor * k;

      this.mesh.position.set(this.x, this.alt + this.alt_offset, this.z);

      // Turn around when too far past the player, measured along the car's own
      // road: right after a turn that distance is negative. With the straight
      // distance, a car still too far after turning (a fast player, or one
      // high above) turned every frame.
      const { x, z } = this.context.player.body.position;
      const past = ((this.x - x) * this.v.x + (this.z - z) * this.v.y) / this.v.length();
      if (past > this.reverseDistance) {
        this.v.multiplyScalar(-1);
        this.mesh.rotateY(Math.PI); // and fly nose first
      }
    }
  }
}

export { GeneratorItem_Traffic };
