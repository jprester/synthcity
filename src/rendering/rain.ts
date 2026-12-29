import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';
import {
  AdditiveBlending,
  DataTexture,
  FloatType,
  RedFormat,
  DoubleSide,
  Float32BufferAttribute,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import type { PerspectiveCamera, WebGLRenderer } from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Seed } from '../hash.ts';
import {
  RAIN_FALL_SPEED,
  RAIN_LAYERS,
  rainDrops,
  rainFront,
  rainWind,
  sheltersNear,
  type Shelter,
} from '../generation/weather.ts';
import type { DistrictKind } from '../generation/districts.ts';
import { COVER_SIZE, SHELTER_STEP, skyCover, type SkywaysAt } from '../generation/skyCover.ts';
import { SteamPlumes } from './steam.ts';

export const MAX_SHELTERS = 8;
// how strongly drops catch the signs' light (signLight.ts)
const SIGN_GAIN = 6;

const SHELTER_RADIUS = RAIN_LAYERS[RAIN_LAYERS.length - 1].box / 2 + 10;

const quadVertex = `varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// Four bilinear taps at ±offset texels: an exact box filter at offset 1
// (4×4 texels) and a wider, softer kernel for larger offsets.
const blurFragment = `
  varying vec2 vUv;
  uniform sampler2D tInput;
  uniform vec2 texel;
  uniform float offset;
  void main() {
    vec2 o = texel * offset;
    vec3 c = texture2D(tInput, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tInput, vUv + vec2(o.x, -o.y)).rgb
      + texture2D(tInput, vUv + vec2(-o.x, o.y)).rgb + texture2D(tInput, vUv + vec2(o.x, o.y)).rgb;
    gl_FragColor = vec4(c * .25, 1.);
  }`;

// Streaks are camera-facing quads stretched along the drop's velocity
// relative to the camera (motion blur over the exposure time). Drops wrap
// into a sphere around the camera, fade at its rim (where the wrap jumps)
// and stay at least one pixel wide, trading width for opacity, so far
// drops thin out instead of aliasing.
const rainVertex = `
  attribute vec2 corner;
  attribute vec4 drop;
  uniform vec3 cameraPos, cameraVelocity;
  uniform float worldTime, box, minDistance, nearClip, fallSpeed, exposure, maxLength, pixelAngle, dropWidth, intensity;
  uniform vec2 wind;
  uniform sampler2D tCover;
  uniform vec2 coverOrigin;
  uniform vec4 shelterRect[${MAX_SHELTERS}];
  uniform float shelterTop[${MAX_SHELTERS}];
  varying vec2 vCorner;
  varying float vAlpha;
  varying vec3 vWorld;
  void main() {
    float speed = fallSpeed * (.82 + .36 * drop.w);
    vec3 velocity = vec3(wind.x, -speed, wind.y);
    vec3 p = drop.xyz * box + velocity * worldTime;
    vec3 rel = mod(p - cameraPos, box) - .5 * box;
    p = cameraPos + rel;
    float d = length(rel);
    float halfBox = .5 * box;
    float fade = (1. - smoothstep(.6 * halfBox, .95 * halfBox, d))
      * (minDistance > 0. ? smoothstep(minDistance, minDistance + 5., d) : 1.)
      * smoothstep(nearClip, nearClip + 1.2, d)
      * step(0., p.y);
    for (int i = 0; i < ${MAX_SHELTERS}; i++) {
      vec4 r = shelterRect[i];
      if (p.y < shelterTop[i] && abs(p.x - r.x) < r.z && abs(p.z - r.y) < r.w) fade = 0.;
    }
    if (p.y < texture2D(tCover, (p.xz - coverOrigin) / ${COVER_SIZE}.).r) fade = 0.;
    vCorner = corner;
    vAlpha = 0.;
    if (fade * intensity <= 0.) {
      gl_Position = vec4(2., 2., 2., 1.); // outside the clip volume: no fragments
      return;
    }
    // Only a little of the camera's own motion: fully relative streaks
    // turn horizontal at drive speed and read as flying at the viewer.
    vec3 relVelocity = velocity - cameraVelocity * .12;
    float relSpeed = max(length(relVelocity), 1e-3);
    vec3 dir = relVelocity / relSpeed;
    vec3 view = rel / max(d, 1e-3);
    vec3 side = cross(dir, view);
    float sideLength = length(side);
    side = sideLength > 1e-3 ? side / sideLength : vec3(1., 0., 0.);
    float pixel = pixelAngle * d;
    float width = max(dropWidth, pixel * 1.4);
    // Fast flight would stretch streaks across the screen; cap them and
    // dim the longest, as a shorter exposure would.
    float blur = relSpeed * exposure;
    float len = max(min(blur, maxLength), pixel * 2.);
    // Opacity follows the drop's real cross-section on screen.
    vAlpha = fade * intensity * (dropWidth / width) * min(1., blur / len) * min(1., maxLength / blur)
      * (.55 + .9 * fract(drop.w * 7.31));
    vec3 position = p + dir * (corner.y - .5) * len + side * corner.x * .5 * width;
    vWorld = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  }`;

// Rain shows what lies behind and around it: light from the blurred city
// (signs, windows, street pools), plus a faint cool ambient, and the coloured
// light of the signs round each drop (signLight.ts), also those off screen.
const rainFragment = `
  uniform sampler2D tLight;
  uniform vec2 resolution;
  uniform vec3 ambient;
  uniform float gain, signGain;
  varying vec2 vCorner;
  varying float vAlpha;
  varying vec3 vWorld;
  ${SIGN_LIGHT_GLSL}
  void main() {
    float across = 1. - vCorner.x * vCorner.x;
    float along = smoothstep(0., .3, vCorner.y) * (1. - smoothstep(.55, 1., vCorner.y));
    vec3 light = texture2D(tLight, gl_FragCoord.xy / resolution).rgb;
    // Bright surroundings saturate rather than scale without bound.
    light += signLight(vWorld, vec3(0.), 0.) * signGain;
    light = light / (1. + .35 * light);
    gl_FragColor = vec4((light * gain + ambient) * across * along * vAlpha, 1.);
  }`;

function streakGeometry(seed: Seed, layer: number, count: number) {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('corner', new Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  // three.js needs a position attribute to count vertices
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('drop', new InstancedBufferAttribute(rainDrops(seed, layer, count), 4));
  geometry.instanceCount = count;
  return geometry;
}

// Draws rain into the scene buffer after the RenderPass, before haze.
// It reads the scene colour (blurred, as the light falling on the rain),
// then draws streaks depth-tested against the city's depth attachment.
// It writes no depth and needs no swap, so later passes see the same depth.
export class RainPass extends Pass {
  amount: number; // the setting: 0 (dry) to 1
  front = 1; // the local rain front, 0.5 (light rain) to 1 (downpour)
  readonly steam: SteamPlumes | null = null;
  readonly scene = new Scene();
  readonly materials: ShaderMaterial[] = [];
  readonly cameraVelocity = new Vector3();
  readonly lightA = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  readonly lightB = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  readonly blur: ShaderMaterial;
  readonly quad: FullScreenQuad;
  piecesAt?: SkywaysAt;
  readonly heights = new Float32Array(COVER_SIZE * COVER_SIZE);
  readonly cover = new DataTexture(this.heights, COVER_SIZE, COVER_SIZE, RedFormat, FloatType);
  readonly coverOrigin = new Vector2();
  readonly shelterRect = Array.from({ length: MAX_SHELTERS }, () => new Vector4());
  readonly shelterTop = new Array<number>(MAX_SHELTERS).fill(-1e6);
  readonly resolution = new Vector2(1, 1);
  // Shelter grid cell of the last update (NaN: none yet).
  shelterX = NaN;
  shelterZ = NaN;

  constructor(
    readonly camera: PerspectiveCamera,
    readonly seed: Seed,
    readonly time: { readonly value: number },
    amount: number,
    readonly nearClip: number,
    districtAt?: (x: number, z: number) => DistrictKind,
  ) {
    super();
    this.needsSwap = false;
    this.amount = amount;
    for (const target of [this.lightA, this.lightB]) {
      target.texture.minFilter = target.texture.magFilter = LinearFilter;
    }
    const wind = new Vector2(...rainWind(seed));
    if (districtAt) {
      this.steam = new SteamPlumes(
        seed,
        time,
        rainWind(seed),
        this.lightB.texture,
        this.resolution,
        districtAt,
      );
      this.scene.add(this.steam.mesh);
    }
    for (const [i, layer] of RAIN_LAYERS.entries()) {
      const material = new ShaderMaterial({
        uniforms: {
          worldTime: time,
          cameraPos: { value: new Vector3() },
          cameraVelocity: { value: this.cameraVelocity },
          box: { value: layer.box },
          minDistance: { value: layer.minDistance },
          nearClip: { value: nearClip },
          fallSpeed: { value: RAIN_FALL_SPEED },
          wind: { value: wind },
          exposure: { value: 0.08 },
          maxLength: { value: 2.6 },
          pixelAngle: { value: 0.001 },
          dropWidth: { value: 0.024 },
          intensity: { value: amount },
          tCover: { value: this.cover },
          coverOrigin: { value: this.coverOrigin },
          shelterRect: { value: this.shelterRect },
          shelterTop: { value: this.shelterTop },
          tLight: { value: this.lightB.texture },
          resolution: { value: this.resolution },
          ambient: { value: new Vector3(0.012, 0.022, 0.03) },
          gain: { value: 1.45 },
          signGain: { value: SIGN_GAIN },
          ...signLightUniforms,
        },
        vertexShader: rainVertex,
        fragmentShader: rainFragment,
        blending: AdditiveBlending,
        side: DoubleSide, // the billboard's winding depends on the view
        transparent: true,
        depthTest: true,
        depthWrite: false,
      });
      const mesh = new Mesh(streakGeometry(seed, i, layer.count), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1; // over the steam
      this.scene.add(mesh);
      this.materials.push(material);
    }
    this.blur = new ShaderMaterial({
      uniforms: { tInput: { value: null }, texel: { value: new Vector2() }, offset: { value: 1 } },
      vertexShader: quadVertex,
      fragmentShader: blurFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.blur);
  }

  // shared tunables (dev panel); applied to every layer
  setUniform(name: string, value: number): void {
    for (const m of this.materials) m.uniforms[name].value = value;
  }
  getUniform(name: string): number {
    return this.materials[0].uniforms[name].value;
  }

  override setSize(width: number, height: number): void {
    this.lightA.setSize(Math.max(1, Math.ceil(width / 4)), Math.max(1, Math.ceil(height / 4)));
    this.lightB.setSize(Math.max(1, Math.ceil(width / 8)), Math.max(1, Math.ceil(height / 8)));
  }

  updateShelters(): void {
    const p = this.camera.position;
    const x = Math.floor(p.x / SHELTER_STEP),
      z = Math.floor(p.z / SHELTER_STEP);
    if (x === this.shelterX && z === this.shelterZ) return;
    this.shelterX = x;
    this.shelterZ = z;
    this.coverOrigin.set(x * SHELTER_STEP - COVER_SIZE / 2, z * SHELTER_STEP - COVER_SIZE / 2);
    if (this.piecesAt) skyCover(this.heights, this.coverOrigin.x, this.coverOrigin.y, this.piecesAt);
    this.cover.needsUpdate = true;
    const shelters: Shelter[] = sheltersNear(this.seed, p.x, p.z, SHELTER_RADIUS);
    shelters.sort(
      (a, b) =>
        Math.max(Math.abs(a.cx - p.x) - a.hx, Math.abs(a.cz - p.z) - a.hz) -
        Math.max(Math.abs(b.cx - p.x) - b.hx, Math.abs(b.cz - p.z) - b.hz),
    );
    for (let i = 0; i < MAX_SHELTERS; i++) {
      const s = shelters[i];
      // World coordinates; unused slots sit below the world.
      if (s) this.shelterRect[i].set(s.cx, s.cz, s.hx, s.hz);
      this.shelterTop[i] = s ? s.top : -1e6;
    }
  }

  private pass(renderer: WebGLRenderer, input: WebGLRenderTarget, output: WebGLRenderTarget, offset: number) {
    this.blur.uniforms.tInput.value = input.texture;
    this.blur.uniforms.texel.value.set(1 / input.width, 1 / input.height);
    this.blur.uniforms.offset.value = offset;
    renderer.setRenderTarget(output);
    this.quad.render(renderer);
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    if (this.amount <= 0) return;
    this.updateShelters();
    const camera = this.camera;
    this.front = rainFront(this.seed, camera.position.x, camera.position.z, this.time.value);
    this.steam?.update(camera.position);
    // Light: full → 1/4 (an exact 4×4 box) → 1/8 with a wider kernel.
    this.pass(renderer, readBuffer, this.lightA, 1);
    this.pass(renderer, this.lightA, this.lightB, 1.5);

    this.resolution.set(readBuffer.width, readBuffer.height);
    const pixelAngle = (2 * Math.tan((camera.fov * Math.PI) / 360)) / readBuffer.height;
    for (const m of this.materials) {
      m.uniforms.cameraPos.value.copy(camera.position);
      m.uniforms.pixelAngle.value = pixelAngle;
      m.uniforms.intensity.value = this.amount * this.front;
    }
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(readBuffer);
    renderer.render(this.scene, camera);
    renderer.autoClear = autoClear;
  }

  // Is this place under an expressway or a skyway?
  covers({ x, y, z }: { x: number; y: number; z: number }): boolean {
    const i = Math.floor(x - this.coverOrigin.x);
    const j = Math.floor(z - this.coverOrigin.y);
    const inside = i >= 0 && j >= 0 && i < COVER_SIZE && j < COVER_SIZE;
    if (inside && y < this.heights[j * COVER_SIZE + i]) return true;
    return this.shelterRect.some(
      (r, n) => y < this.shelterTop[n] && Math.abs(x - r.x) < r.z && Math.abs(z - r.y) < r.w,
    );
  }

  override dispose(): void {
    for (const mesh of this.scene.children as Mesh[]) mesh.geometry.dispose();
    for (const m of this.materials) m.dispose();
    this.cover.dispose();
    this.steam?.dispose();
    this.blur.dispose();
    this.quad.dispose();
    this.lightA.dispose();
    this.lightB.dispose();
  }
}
