// The material of the vehicles on the roads near the camera: that of the flying
// ones (vehicles.ts), with each vertex taken from the packed models
// (classes/GroundVehicleKit.ts) by the kind of the car in its slot. Where the
// cars are and what they are is in roads.ts, shared with their light on the
// asphalt and with the plain shapes that stand in for them further off.

import type { MeshStandardMaterial, Texture } from 'three';
import { groundModels, TEXELS } from '../classes/GroundVehicleKit.ts';
import { ROAD_FLOW } from './roads.ts';
import { vehicleMaterial } from './vehicles.ts';

// position: the vertex's index in the model, the car's lane and its slot
export function groundVehicleMaterial(
  time: { readonly value: number },
  environment: Texture | null,
): MeshStandardMaterial {
  const material = vehicleMaterial(time, environment, {
    key: '-ground',
    uniforms: { carModels: { value: groundModels().texture }, worldTime: time },
    declare: `${ROAD_FLOW}
      uniform highp sampler2D carModels;
      attribute vec4 instanceData;
      vec3 paint, glow, carPosition, carLocal;
      vec2 blink, surface;
      vec4 panel, edge;`,
    place: `
      float lane = position.y, slot = position.z, turn = sign(lane);
      vec4 road = instanceData;
      vec3 origin = instanceMatrix[3].xyz;
      float segment = floor((road.z > .5 ? origin.x : origin.z) / span + .5);
      float travelled = travel(lane, road) + slot * spacing(road.y) + variation(slot, lane, road);
      float center = wrapRoad(travelled);
      Car car = carAt(carId(segment, lane, center, travelled), slot, lane, road);
      ivec2 at = ivec2(int(position.x + .5), car.kind * ${TEXELS});
      vec4 t0 = texelFetch(carModels, at, 0);
      vec4 t1 = texelFetch(carModels, at + ivec2(0, 1), 0);
      vec4 t2 = texelFetch(carModels, at + ivec2(0, 2), 0);
      vec4 t3 = texelFetch(carModels, at + ivec2(0, 3), 0);
      panel = texelFetch(carModels, at + ivec2(0, 4), 0);
      edge = texelFetch(carModels, at + ivec2(0, 5), 0);
      carLocal = t0.xyz;
      surface = vec2(t0.w, t1.w);
      vec3 objectNormal = t1.xyz * vec3(turn, 1., turn);
      carPosition = vec3(lane + car.side + t0.x * turn, t0.y, (center + car.drift + t0.z) * turn) * car.present;
      paint = t2.r < -1.5 ? secondPaint(car.kind, car.paint) * t2.g
        : t2.r < 0. ? bodyPaint(car.kind, car.paint) * t2.g : t2.rgb;
      glow = t3.r < -1.5 ? tailLamp(car.brake) * 1.15 * t3.g
        : t3.r < 0. ? headLamp(car.head) * 1.25 * t3.g : t3.rgb;
      blink = vec2(t2.a, car.paint * 9.);`,
  });
  material.name = 'ground-vehicles';
  return material;
}
