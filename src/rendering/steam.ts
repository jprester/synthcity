import {
  CustomBlending,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { Texture } from 'three';
import type { Seed } from '../hash.ts';
import type { DistrictKind } from '../generation/districts.ts';
import { steamVents } from '../generation/weather.ts';
import { CELL_SIZE } from '../generation/world.ts';

export const MAX_VENTS = 80;
const VENT_RADIUS = 2; // cells around the camera's cell
const FADE_DISTANCE = 300;

// Plumes are vertical billboards turned towards the camera. Rising,
// widening value noise forms the steam; it bends downwind with height.
// Like the rain, it is lit by the blurred city behind it, plus the
// brighter street below.
const vertex = `
  attribute vec2 corner;
  attribute vec4 vent;
  uniform vec3 cameraPos;
  uniform vec2 wind;
  varying vec2 vCorner;
  varying float vStrength, vPhase, vFade, vHeight, vWidth;
  void main() {
    float strength = vent.z;
    float height = 14. + 20. * strength;
    float width = 7. + 9. * strength;
    vec3 base = vec3(vent.x, 0., vent.y);
    vec2 toCamera = cameraPos.xz - base.xz;
    float distance = length(toCamera);
    vec2 facing = distance > 1e-3 ? toCamera / distance : vec2(0., 1.);
    vec3 right = vec3(facing.y, 0., -facing.x);
    float y = corner.y * height;
    vec3 p = base + right * corner.x * .5 * width * mix(.6, 1.6, corner.y) + vec3(0., y, 0.);
    p.xz += wind * corner.y * corner.y * height * .18;
    vCorner = corner;
    vStrength = strength;
    vPhase = vent.w;
    vHeight = height;
    vWidth = width;
    vFade = (1. - smoothstep(.6, 1., distance / ${FADE_DISTANCE}.)) * smoothstep(2., 6., distance);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }`;

const fragment = `
  uniform sampler2D tLight;
  uniform vec2 resolution;
  uniform float worldTime, intensity, gain;
  uniform vec3 ambient;
  varying vec2 vCorner;
  varying float vStrength, vPhase, vFade, vHeight, vWidth;
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3. - 2. * f);
    return mix(mix(hash12(i), hash12(i + vec2(1., 0.)), u.x),
      mix(hash12(i + vec2(0., 1.)), hash12(i + vec2(1., 1.)), u.x), u.y);
  }
  float fbm(vec2 p) {
    return .55 * noise(p) + .3 * noise(p * 2.1 + 5.2) + .15 * noise(p * 4.3 + 1.7);
  }
  void main() {
    float y = vCorner.y;
    // Noise in world units (cells of about 5), rising at 2-3 units/s,
    // warped by a second noise into billows.
    float t = worldTime * (2. + 1.2 * vStrength);
    vec2 q = vec2(vCorner.x * .5 * vWidth * mix(.6, 1.6, y), y * vHeight - t) / 5. + vPhase * 37.;
    vec2 warp = vec2(fbm(q * .7 + worldTime * .05), fbm(q * .7 + 4.1 - worldTime * .05)) - .5;
    float n = fbm(q + warp * 1.8);
    float spread = mix(.32, 1., sqrt(y));
    float profile = exp(-2.2 * (vCorner.x / spread) * (vCorner.x / spread));
    float ends = smoothstep(0., .05, y) * (1. - smoothstep(.3, 1., y));
    float density = smoothstep(.3, .68, n) * profile * ends * mix(1.25, .55, y)
      * mix(.6, 1., vStrength) * vFade * intensity;
    if (density <= .002) discard;
    vec2 uv = gl_FragCoord.xy / resolution;
    vec3 light = texture2D(tLight, uv).rgb + texture2D(tLight, uv - vec2(0., .06)).rgb;
    light = light / (1. + .4 * light);
    vec3 color = (light * gain + ambient) * (1. - .45 * y);
    // premultiplied: the steam scatters light and hides some of the scene
    gl_FragColor = vec4(color * density, density * .6);
  }`;

export class SteamPlumes {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly vents = new Float32Array(MAX_VENTS * 4);
  readonly attribute = new InstancedBufferAttribute(this.vents, 4);
  cellX = NaN; // camera cell of the last update (NaN: none yet)
  cellZ = NaN;

  constructor(
    readonly seed: Seed,
    time: { readonly value: number },
    wind: [number, number],
    light: Texture,
    resolution: Vector2,
    readonly districtAt: (x: number, z: number) => DistrictKind,
  ) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('corner', new Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('vent', this.attribute);
    geometry.instanceCount = 0;
    const material = new ShaderMaterial({
      uniforms: {
        worldTime: time,
        cameraPos: { value: new Vector3() },
        wind: { value: new Vector2(...wind) },
        tLight: { value: light },
        resolution: { value: resolution },
        intensity: { value: 1 },
        gain: { value: 2.6 },
        ambient: { value: new Vector3(0.05, 0.08, 0.095) },
      },
      vertexShader: vertex,
      fragmentShader: fragment,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      side: DoubleSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  // Gather the vents of the cells around the camera. Plain data per cell:
  // the same cell always has the same vents.
  update(camera: Vector3): void {
    this.mesh.material.uniforms.cameraPos.value.copy(camera);
    const cx = Math.floor(camera.x / CELL_SIZE),
      cz = Math.floor(camera.z / CELL_SIZE);
    if (cx === this.cellX && cz === this.cellZ) return;
    this.cellX = cx;
    this.cellZ = cz;
    let n = 0;
    for (let i = -VENT_RADIUS; i <= VENT_RADIUS + 1; i++) {
      for (let j = -VENT_RADIUS; j <= VENT_RADIUS + 1; j++) {
        const x = (cx + i) * CELL_SIZE,
          z = (cz + j) * CELL_SIZE;
        for (const v of steamVents(this.seed, x, z, this.districtAt(x, z))) {
          if (n >= MAX_VENTS) break;
          const o = n * 4;
          this.vents[o] = v.x;
          this.vents[o + 1] = v.z;
          this.vents[o + 2] = v.strength;
          this.vents[o + 3] = v.phase;
          n++;
        }
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.attribute.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
