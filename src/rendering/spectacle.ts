// Draws the skyline's big gestures (src/generation/spectacle.ts): holograms,
// their projector beams and the searchlights, as instanced quads placed and
// animated in the shaders on the world clock.
//
// A pass of its own after the haze, like the plumes: the haze works from the
// depth of what is behind, and would put as much air in front of a hologram as
// in front of the far skyline. So they dim with their own distance here, and
// test against the scene's depth in the shader.

import {
  AdditiveBlending,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  Scene,
  ShaderMaterial,
  Vector2,
} from 'three';
import type { IUniform, PerspectiveCamera, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import type { SignAtlas } from '../generation/signs.ts';
import type { SpectacleObject } from '../generation/spectacle.ts';
import { AD_ATLASES } from './adArt.ts';

const FIGURE_INTENSITY = 0.72; // the signs' is 0.34, without the shoulder below
const PROJECTOR_INTENSITY = 0.05;
const SEARCHLIGHT_INTENSITY = 0.0182;
const CAPACITY = 1024; // per batch; about 1250 blocks are loaded at a time
const ATLASES = ['posters', 'screens', 'videos', 'billboards'] as const satisfies readonly SignAtlas[];

const COMMON = /* glsl */ `
  uniform float uTime;
  float holoHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
`;
// how much of a point shows: behind the scene none of it, all of it from
// soft units in front
const DEPTH = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 resolution;
  uniform float near, far;
  varying float vViewZ, vFade;
  float visible(float soft) {
    float d = texture2D(tDepth, gl_FragCoord.xy / resolution).r;
    float scene = (near * far) / ((far - near) * d - far);
    return clamp((vViewZ - scene) / soft, 0., 1.) * vFade;
  }
`;

// The figure stands upright and turns about its axis to face the camera.
const FIGURE_VERTEX = /* glsl */ `
  attribute vec4 place; // its bottom's centre, height
  attribute vec4 rect; // in the atlas
  attribute vec4 look; // width, phase, brightness, the art's background level
  attribute vec3 tint;
  varying vec2 vUv;
  varying vec4 vRect, vLook;
  varying vec3 vTint;
  varying float vHeight, vViewZ, vFade;
  void main() {
    vec2 to = cameraPosition.xz - place.xz;
    vec2 facing = to / max(length(to), 1e-3);
    vec3 p = place.xyz + vec3(facing.y, 0., -facing.x) * position.x * look.x;
    p.y += position.y * place.w;
    vUv = position.xy + vec2(.5, 0.);
    vRect = rect;
    vLook = look;
    vTint = tint;
    vHeight = place.w;
    float distance = length(cameraPosition - p);
    // dimmer close by, where it fills the view and the bloom would burn it out
    vFade = smoothstep(8., 45., distance) * mix(.65, 1., smoothstep(40., 130., distance)) * exp(-distance / 1500.);
    vec4 view = viewMatrix * vec4(p, 1.);
    vViewZ = view.z;
    gl_Position = projectionMatrix * view;
  }`;

// low-frequency effects only; the scanlines fade out where they would get
// finer than a few pixels, so distant holograms don't shimmer
const FIGURE_FRAGMENT = /* glsl */ `
  uniform sampler2D map;
  uniform float intensity;
  varying vec2 vUv;
  varying vec4 vRect, vLook;
  varying vec3 vTint;
  varying float vHeight;
  ${COMMON}
  ${DEPTH}
  vec3 art(vec2 q) {
    return texture2D(map, vRect.xy + clamp(q, .004, .996) * (vRect.zw - vRect.xy)).rgb;
  }
  void main() {
    float t = uTime + vLook.y * 100.;
    // glitch: rarely (about once in 40 s) rows jump sideways and the colours split
    float burst = step(.97, holoHash(floor(t * .8)));
    vec2 q = vUv;
    q.x += burst * (holoHash(floor(vUv.y * 20.) + floor(t * 30.)) - .5) * .05;
    float split = .002 + burst * .008;
    vec3 c = vec3(art(q + vec2(split, 0.)).r, art(q).g, art(q - vec2(split, 0.)).b);
    // the dark background is see-through; the art takes on some of the tint
    float lum = dot(c, vec3(.2126, .7152, .0722));
    c *= smoothstep(vLook.w * 1.1 + .004, vLook.w * 1.8 + .07, lum);
    c = mix(c, vTint * lum * 2., .22) * vLook.z;
    // even out dim and bright art: lift the shadows, hold back the highlights
    float l = dot(c, vec3(.2126, .7152, .0722)) + 1e-4;
    c = max(mix(vec3(l), c, 1.35), 0.) * pow(l, -.2) / (1. + 2.6 * l);
    // the air round it glows: the art again, blurred by its smaller mips
    vec2 span = vRect.zw - vRect.xy;
    vec2 wide = vec2(.07 * vHeight / vLook.x, .07);
    vec3 air = vec3(0.);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * .7854;
      vec2 p = clamp(q + vec2(cos(a), sin(a)) * wide * (mod(float(i), 2.) < .5 ? .5 : 1.), .004, .996);
      air += textureGrad(map, vRect.xy + p * span, vec2(wide.x * span.x, 0.), vec2(0., wide.y * span.y)).rgb;
    }
    c += max(air / 8. - vLook.w * 1.2, 0.) * vLook.z * .16;
    // scanlines, one every 1.6 world units, running upwards
    float lines = vUv.y * vHeight / 1.6;
    float scan = .82 + .18 * sin((lines - t * .6) * 6.2832);
    scan = mix(scan, .9, smoothstep(.2, .45, fwidth(lines)));
    // a bright band rising through the figure
    float band = fract(vUv.y - t * .08) - .5;
    float glow = 1. + .3 * exp(-band * band * 160.);
    // flicker, with the odd dropout
    float flicker = .95 + .05 * holoHash(floor(t * 18.));
    flicker *= 1. - .25 * step(.985, holoHash(floor(t * 4.) + 7.));
    // no hard edges: fades in from the beam, out at the top and the sides
    float fade = smoothstep(0., .14, vUv.y) * smoothstep(1., .93, vUv.y)
      * smoothstep(0., .1, vUv.x) * smoothstep(1., .9, vUv.x);
    gl_FragColor = vec4(c * intensity * scan * glow * flicker * fade * visible(4.), 1.);
  }`;

// A beam is a ribbon along its axis, turned to the camera, bright in the
// middle: a cone of lit air. sweep > 0: a searchlight, else straight up.
const BEAM_VERTEX = /* glsl */ `
  attribute vec4 place; // foot, length
  attribute vec4 look; // widths at the foot and the end, phase, sweep
  attribute vec3 tint;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vPhase, vSweep, vViewZ, vFade;
  ${COMMON}
  void main() {
    float turn = look.z * 6.2832 + sin(uTime * .11 + look.z * 17.) * 1.1;
    float lean = look.w * (.42 + .2 * sin(uTime * .16 + look.z * 29.));
    vec3 axis = vec3(sin(turn) * sin(lean), cos(lean), cos(turn) * sin(lean));
    vec3 p = place.xyz + axis * position.y * place.w;
    vec3 eye = cameraPosition - p;
    float distance = length(eye);
    vec3 side = cross(axis, eye / max(distance, 1e-3));
    float across = length(side);
    p += side / max(across, 1e-3) * position.x * mix(look.x, look.y, position.y);
    vUv = position.xy;
    vTint = tint;
    vPhase = look.z;
    vSweep = look.w;
    // looking along it the ribbon has no shape left: fade it out
    vFade = smoothstep(.04, .25, across) * smoothstep(5., mix(60., 260., look.w), distance)
      * exp(-distance / mix(1500., 2600., look.w));
    vec4 view = viewMatrix * vec4(p, 1.);
    vViewZ = view.z;
    gl_Position = projectionMatrix * view;
  }`;

const BEAM_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vPhase, vSweep;
  ${COMMON}
  ${DEPTH}
  void main() {
    float t = uTime + vPhase * 100.;
    float x = vUv.x * 2.; // -1 to 1 across
    float y = clamp(vUv.y, 0., 1.);
    float shape = max(1. - x * x, 0.);
    // a projector's beam: soft streaks of light running up into the figure
    float projector = shape * pow(1. - y, 1.4)
      * (.75 + .25 * sin(x * 9. + sin(x * 4.)) * sin(y * 9. - t * 2.))
      * (.95 + .05 * holoHash(floor(t * 18.)));
    // a searchlight: a bright core that spreads and thins out with the length
    float core = shape * shape * (.75 + .25 * shape * shape);
    float search = core * (1. - smoothstep(.35, 1., y)) / (.5 + 2.2 * y);
    float light = mix(projector * ${PROJECTOR_INTENSITY.toFixed(3)}, search * ${SEARCHLIGHT_INTENSITY.toFixed(3)}, vSweep);
    gl_FragColor = vec4(vTint * light * visible(mix(4., 14., vSweep)), 1.);
  }`;

// One instanced draw: a strip of quads (segments along y), its instances
// packed in one buffer.
class Batch {
  readonly geometry = new InstancedBufferGeometry();
  readonly buffer: InstancedInterleavedBuffer;
  readonly mesh: Mesh;
  count = 0;

  constructor(
    readonly material: ShaderMaterial,
    layout: Record<string, number>, // attribute sizes, in order
    segments: number,
  ) {
    const corners: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= segments; i++) {
      corners.push(-0.5, i / segments, 0, 0.5, i / segments, 0);
      if (i < segments) index.push(2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2);
    }
    this.geometry.setAttribute('position', new Float32BufferAttribute(corners, 3));
    this.geometry.setIndex(index);
    const stride = Object.values(layout).reduce((a, b) => a + b, 0);
    this.buffer = new InstancedInterleavedBuffer(new Float32Array(CAPACITY * stride), stride);
    this.buffer.setUsage(DynamicDrawUsage);
    let offset = 0;
    for (const [name, size] of Object.entries(layout)) {
      this.geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, size, offset));
      offset += size;
    }
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  push(...values: number[]): void {
    if (this.count >= CAPACITY) return;
    this.buffer.array.set(values, this.count++ * this.buffer.stride);
  }

  finish(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.buffer.needsUpdate = true;
  }
}

const _tint = new Color();

export class SpectaclePass extends Pass {
  readonly scene = new Scene();
  readonly figures = new Map<SignAtlas, Batch>();
  readonly beams: Batch;
  private readonly shared: Record<string, IUniform>;
  private readonly blocks = new Map<number, readonly SpectacleObject[]>();
  private nextId = 1;
  private dirty = false;

  // depth: the scene's depth texture (see PlumePass)
  constructor(
    readonly camera: PerspectiveCamera,
    time: { readonly value: number },
    texture: (key: string) => Texture,
    readonly depth: () => Texture | null,
  ) {
    super();
    this.needsSwap = false;
    this.shared = {
      uTime: time,
      tDepth: { value: null },
      resolution: { value: new Vector2(1, 1) },
      near: { value: camera.near },
      far: { value: camera.far },
    };
    const material = (vertexShader: string, fragmentShader: string, uniforms = {}) =>
      new ShaderMaterial({
        uniforms: { ...this.shared, ...uniforms },
        vertexShader,
        fragmentShader,
        blending: AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
      });
    this.beams = new Batch(material(BEAM_VERTEX, BEAM_FRAGMENT), { place: 4, look: 4, tint: 3 }, 10);
    this.scene.add(this.beams.mesh);
    for (const atlas of ATLASES) {
      const batch = new Batch(
        material(FIGURE_VERTEX, FIGURE_FRAGMENT, {
          map: { value: texture('ads_' + atlas) },
          intensity: { value: FIGURE_INTENSITY },
        }),
        { place: 4, rect: 4, look: 4, tint: 3 },
        1,
      );
      this.figures.set(atlas, batch);
      this.scene.add(batch.mesh);
    }
  }

  // a block's holograms and searchlights; returns a handle for remove()
  add(objects: readonly SpectacleObject[]): number {
    this.blocks.set(this.nextId, objects);
    this.dirty = true;
    return this.nextId++;
  }

  remove(id: number): void {
    if (this.blocks.delete(id)) this.dirty = true;
  }

  private refill(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const batches = [this.beams, ...this.figures.values()];
    for (const b of batches) b.count = 0;
    for (const objects of this.blocks.values())
      for (const o of objects) {
        if (o.kind === 'searchlight') {
          const { r, g, b } = _tint.setHSL(o.hue, o.saturation, 0.75);
          this.beams.push(o.x, o.y, o.z, o.length, 2.5, o.length * 0.11, o.phase, 1, r, g, b);
          continue;
        }
        const { r, g, b } = _tint.setHSL(o.hue, 1, 0.6);
        const art = AD_ATLASES[o.atlas].entries[o.art];
        this.figures
          .get(o.atlas)!
          .push(o.x, o.y + o.lift, o.z, o.height, ...art.uv, o.width, o.phase, art.gain, art.edge, r, g, b);
        const rise = o.lift + o.height * 0.35;
        this.beams.push(o.x, o.y, o.z, rise, 1.5, Math.min(o.width * 0.85, 60), o.phase, 0, r, g, b);
      }
    for (const b of batches) b.finish();
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    this.refill();
    const u = this.shared;
    u.tDepth.value = this.depth();
    if (this.blocks.size === 0 || !u.tDepth.value) return;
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
    for (const b of [this.beams, ...this.figures.values()]) {
      b.geometry.dispose();
      b.material.dispose();
    }
  }
}
