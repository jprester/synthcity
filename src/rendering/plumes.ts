// Steam and smoke from rooftop plant (PlanPlume in planContext.ts): soft
// ribbons that rise, widen and lean downwind, one instance per source, lit by
// the signs and lamps round them and the glow of their district.
//
// Drawn after the haze, which would hide a plume in front of the far skyline
// behind as much air as that skyline. So the plumes thin out with their own
// distance, and test against the scene's depth in the shader, which also
// softens the edge where they touch a building.

import {
  CustomBlending,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
} from 'three';
import type { PerspectiveCamera, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { mistNoise, rainWind } from '../generation/weather.ts';
import type { Seed } from '../hash.ts';
import { DISTRICT_GLOW_GLSL } from './districtGlow.ts';
import { LAMP_LIGHT_GLSL, SIGN_LIGHT_GLSL, lampLightUniforms, signLightUniforms } from './signLight.ts';

// one plume: x, y, z, strength (0 to 1: size and density), phase
export const PLUME_FLOATS = 5;
const REACH = 1000; // plumes are drawn within this distance
const MOVE = 96; // the buffer is refilled after the camera has moved this far,
const REFILL_FRAMES = 20; // or when blocks came or went, at most this often
const SEGMENTS = 7;

const vertex = /* glsl */ `
  attribute vec2 corner; // across (-1 to 1), along (0 to 1)
  attribute vec4 plume;
  attribute float phase;
  uniform vec2 wind;
  varying vec2 vCorner;
  varying vec3 vWorld;
  varying float vStrength, vPhase, vFade, vLength, vWidth, vViewZ;
  vec3 centre(float t, float size) {
    return plume.xyz + vec3(0., size * (t - .22 * t * t), 0.) + vec3(wind.x, 0., wind.y) * size * .75 * pow(t, 1.5);
  }
  void main() {
    float size = mix(9., 62., plume.w * plume.w) + 32. * smoothstep(.65, 1., plume.w);
    float t = corner.y;
    vec3 p = centre(t, size);
    vec3 tangent = centre(t + .05, size) - p;
    vec3 side = normalize(cross(tangent, cameraPosition - p));
    float width = mix(mix(.5, 4.2, plume.w), size * .34, pow(t, .8));
    p += side * corner.x * width;
    float distance = length(cameraPosition - p);
    vCorner = corner;
    vWorld = p;
    vStrength = plume.w;
    vPhase = phase;
    vLength = size;
    vWidth = width;
    vFade = smoothstep(4., 22., distance) * (1. - smoothstep(.45, 1., distance / ${REACH}.));
    vec4 view = viewMatrix * vec4(p, 1.);
    vViewZ = view.z;
    gl_Position = projectionMatrix * view;
  }`;

const fragment = /* glsl */ `
  uniform sampler2D tNoise, tDepth;
  uniform vec2 resolution;
  uniform float worldTime, near, far, density;
  uniform vec3 ambient;
  varying vec2 vCorner;
  varying vec3 vWorld;
  varying float vStrength, vPhase, vFade, vLength, vWidth, vViewZ;
  ${SIGN_LIGHT_GLSL}
  ${LAMP_LIGHT_GLSL}
  ${DISTRICT_GLOW_GLSL}
  void main() {
    // how far in front of the scene: none of it behind, all of it 5 units out
    float d = texture2D(tDepth, gl_FragCoord.xy / resolution).r;
    float scene = (near * far) / ((far - near) * d - far);
    float soft = clamp((vViewZ - scene) / 5., 0., 1.);
    if (soft * vFade <= 0.) discard;
    float y = vCorner.y;
    // billows in world units, carried up the plume and warped as they go
    vec2 q = vec2(vCorner.x * vWidth, y * vLength * 1.25 - worldTime * mix(2.2, 4.2, vStrength));
    q /= mix(60., 150., vStrength);
    q += vPhase * vec2(7.3, 3.1);
    vec2 warp = texture2D(tNoise, q * .6 + worldTime * .004).rg - .5;
    float n = texture2D(tNoise, q + warp * .12).r * .62 + texture2D(tNoise, q * 1.7 - warp * .1).g * .38;
    float across = 1. - vCorner.x * vCorner.x;
    float body = smoothstep(0., .04, y) * (1. - smoothstep(.35, 1., y));
    // ragged: the noise eats further into the thinning edges
    float shape = smoothstep(.28, .72, n + .42 * across * across - .28 + .16 * (1. - y));
    float a = shape * across * body * mix(.6, .95, vStrength) * mix(1., .65, y) * vFade * soft * density;
    if (a <= .003) discard;
    vec3 light = signLight(vWorld, vec3(0.), 0.) + lampLight(vWorld, vec3(0.), 0.);
    light = light / (1. + .8 * light);
    // the side towards the light billows brighter than the hollows
    vec3 color = (ambient + districtGlow(vWorld.xz) * .13 + light * .3) * mix(.55, 1.2, n);
    gl_FragColor = vec4(color * a, a * .8);
  }`;

export class PlumePass extends Pass {
  readonly scene = new Scene();
  readonly material: ShaderMaterial;
  readonly geometry = new InstancedBufferGeometry();
  readonly noise: DataTexture;
  private plumes = new Map<number, Float32Array>();
  private nextId = 1;
  private dirty = false;
  private since = 0;
  private capacity = 0;
  private filled = { x: Infinity, z: Infinity };

  // depth: the scene's depth texture (the haze pass has swapped the buffers,
  // so the one drawn into holds none)
  constructor(
    readonly camera: PerspectiveCamera,
    seed: Seed,
    time: { readonly value: number },
    glow: Texture,
    readonly depth: () => Texture | null,
  ) {
    super();
    this.needsSwap = false;
    this.noise = new DataTexture(mistNoise(seed), 64, 64, RGBAFormat, UnsignedByteType);
    this.noise.wrapS = this.noise.wrapT = RepeatWrapping;
    this.noise.minFilter = this.noise.magFilter = LinearFilter;
    this.noise.needsUpdate = true;
    const corners: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      corners.push(-1, i / SEGMENTS, 1, i / SEGMENTS);
      if (i < SEGMENTS) index.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
    }
    this.geometry.setAttribute('corner', new Float32BufferAttribute(corners, 2));
    // three.js needs a position attribute to count vertices
    this.geometry.setAttribute(
      'position',
      new Float32BufferAttribute(new Float32Array((corners.length / 2) * 3), 3),
    );
    this.geometry.setIndex(index);
    this.geometry.instanceCount = 0;
    this.material = new ShaderMaterial({
      uniforms: {
        tNoise: { value: this.noise },
        tDepth: { value: null },
        uGlow: { value: glow },
        resolution: { value: new Vector2(1, 1) },
        worldTime: time,
        wind: { value: new Vector2(...rainWind(seed)).normalize() },
        near: { value: camera.near },
        far: { value: camera.far },
        density: { value: 1 },
        ambient: { value: new Vector3(0.03, 0.046, 0.058) },
        ...signLightUniforms,
        ...lampLightUniforms,
      },
      vertexShader: vertex,
      fragmentShader: fragment,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      side: DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  // a block's plumes (PLUME_FLOATS each); returns a handle for remove()
  add(plumes: Float32Array): number {
    const id = this.nextId++;
    if (plumes.length > 0) {
      this.plumes.set(id, plumes);
      this.dirty = true;
    }
    return id;
  }

  remove(id: number): void {
    if (this.plumes.delete(id)) this.dirty = true;
  }

  private refill(): void {
    const { x, z } = this.camera.position;
    this.since++;
    const moved = Math.max(Math.abs(x - this.filled.x), Math.abs(z - this.filled.z)) > MOVE;
    if (!moved && !(this.dirty && this.since >= REFILL_FRAMES)) return;
    this.dirty = false;
    this.since = 0;
    this.filled = { x, z };
    const near: [Float32Array, number][] = [];
    for (const p of this.plumes.values())
      for (let k = 0; k < p.length; k += PLUME_FLOATS)
        if (Math.hypot(p[k] - x, p[k + 2] - z) < REACH + MOVE * 1.5) near.push([p, k]);
    if (near.length > this.capacity || this.capacity === 0) {
      this.capacity = Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(1, near.length))));
      this.geometry.dispose(); // frees the old buffers on the GPU
      this.geometry.setAttribute(
        'plume',
        new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4),
      );
      this.geometry.setAttribute('phase', new InstancedBufferAttribute(new Float32Array(this.capacity), 1));
    }
    const plume = this.geometry.getAttribute('plume') as InstancedBufferAttribute;
    const phase = this.geometry.getAttribute('phase') as InstancedBufferAttribute;
    near.forEach(([p, k], i) => {
      plume.setXYZW(i, p[k], p[k + 1], p[k + 2], p[k + 3]);
      phase.setX(i, p[k + 4]);
    });
    plume.needsUpdate = true;
    phase.needsUpdate = true;
    this.geometry.instanceCount = near.length;
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    this.refill();
    const u = this.material.uniforms;
    u.tDepth.value = this.depth();
    if (this.geometry.instanceCount === 0 || !u.tDepth.value) return;
    u.resolution.value.set(readBuffer.width, readBuffer.height);
    u.near.value = this.camera.near;
    u.far.value = this.camera.far;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(readBuffer);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.noise.dispose();
  }
}
