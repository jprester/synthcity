// The material of the vehicles on the roads near the camera: that of the flying
// ones (vehicles.ts), with each vertex taken from the packed models
// (classes/GroundVehicleKit.ts) by the kind of the car in its slot. Where the
// cars are and what they are is in roads.ts, shared with their light on the
// asphalt and with the plain shapes that stand in for them further off.

import type { MeshStandardMaterial, Texture } from 'three';
import { groundModels, TEXELS } from '../classes/GroundVehicleKit.ts';
import { GROUND_KINDS } from '../generation/groundTraffic.ts';
import { SHOW_GLSL } from './fade.ts';
import { CAR_FADE_GLSL, ROAD_FLOW } from './roads.ts';
import { vehicleMaterial } from './vehicles.ts';

// position: the vertex's index in the model, the car's lane and its slot, plus
// SIMPLE for the simple models
export const SIMPLE = 100;
export function groundVehicleMaterial(
  time: { readonly value: number },
  environment: Texture | null,
): MeshStandardMaterial {
  const material = vehicleMaterial(time, environment, {
    key: '-ground',
    uniforms: { carModels: { value: groundModels().texture }, worldTime: time },
    declare: `${ROAD_FLOW}${CAR_FADE_GLSL}
      flat varying vec2 vShow;
      uniform highp sampler2D carModels;
      attribute vec4 instanceData;
      vec3 paint, glow, carPosition, carLocal;
      vec2 blink, surface;
      vec4 panel, edge;`,
    place: `
      float simple = step(${SIMPLE / 2}., position.z);
      float lane = position.y, slot = position.z - simple * ${SIMPLE}., turn = sign(lane);
      vec4 road = instanceData;
      vec3 origin = instanceMatrix[3].xyz;
      float segment = floor((road.z > .5 ? origin.x : origin.z) / span + .5);
      float travelled = travel(lane, road) + slot * spacing(road.y) + variation(slot, lane, road);
      float center = wrapRoad(travelled);
      Car car = carAt(carId(segment, lane, center, travelled), slot, lane, road);
      vec3 fades = carFades(vec3(lane + car.side, 0., (center + car.drift) * turn));
      vShow = simple > .5 ? fades.xy : vec2(0., fades.x);
      vec3 objectNormal = vec3(0., 1., 0.);
      carPosition = vec3(0.);
      // a car whose other version shows is left out: nothing to look up or draw
      if (car.present > .5 && vShow.y > vShow.x) {
      ivec2 at = ivec2(int(position.x + .5), (car.kind + int(simple) * ${GROUND_KINDS.length}) * ${TEXELS});
      vec4 t0 = texelFetch(carModels, at, 0);
      vec4 t1 = texelFetch(carModels, at + ivec2(0, 1), 0);
      vec4 t2 = texelFetch(carModels, at + ivec2(0, 2), 0);
      vec4 t3 = texelFetch(carModels, at + ivec2(0, 3), 0);
      panel = texelFetch(carModels, at + ivec2(0, 4), 0);
      edge = texelFetch(carModels, at + ivec2(0, 5), 0);
      carLocal = t0.xyz;
      surface = vec2(t0.w, t1.w);
      objectNormal = t1.xyz * vec3(turn, 1., turn);
      carPosition = vec3(lane + car.side + t0.x * turn, t0.y, (center + car.drift + t0.z) * turn);
      paint = t2.r < -1.5 ? secondPaint(car.kind, car.paint) * t2.g
        : t2.r < 0. ? bodyPaint(car.kind, car.paint) * t2.g : t2.rgb;
      glow = t3.r < -1.5 ? tailLamp(car.brake) * 1.15 * t3.g
        : t3.r < 0. ? headLamp(car.head) * 1.25 * t3.g : t3.rgb;
      blink = vec2(t2.a, car.paint * 9.);
      }`,
    fragment: SHOW_GLSL,
    skip: 'if (hidden()) discard;',
  });
  material.name = 'ground-vehicles';
  return material;
}
