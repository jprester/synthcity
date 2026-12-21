import {
  AdditiveBlending,
  HalfFloatType,
  LinearFilter,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import type { PerspectiveCamera, WebGLRenderer } from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

import { CELL_SIZE, ROAD_WIDTH } from '../generation/world.ts';
import { ROAD_HALF } from '../generation/roads.ts';

const quadVertex = `varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// Screen-space reflections on wet, up-facing surfaces (roads, decks, roofs).
// Normals come from the depth buffer. Puddles are world-space noise with
// raindrop ripples; outside them the reflection is rougher and gets the
// vertical smear of wet asphalt in the second pass.
// Output: rgb = sharp reflection (already weighted), a = mirror amount.
const traceFragment = `
  varying vec2 vUv;
  uniform sampler2D tColor, tDepth;
  uniform mat4 projection, inverseProjection, cameraWorld, view;
  uniform vec2 resolution;
  uniform float near, far, worldTime, wetness, strength, pixelAngle;
  uniform vec3 skyColor;

  float viewZ(float d) { return (near * far) / ((far - near) * d - far); }
  vec3 viewPosition(vec2 uv, float d) {
    vec4 v = inverseProjection * vec4(uv * 2. - 1., d * 2. - 1., 1.);
    return v.xyz / v.w;
  }
  vec3 at(vec2 uv) { return viewPosition(uv, texture2D(tDepth, uv).r); }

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
  // Rings from drops landing in a puddle: one drop per cell and cycle,
  // at a hashed spot and time. Returns the surface slope.
  vec2 ripples(vec2 p, float t) {
    vec2 slope = vec2(0.);
    for (int layer = 0; layer < 2; layer++) {
      vec2 q = p * (layer == 0 ? 1.7 : 2.9) + float(layer) * 7.3;
      vec2 cell = floor(q);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = cell + vec2(i, j);
        vec2 centre = c + .2 + .6 * vec2(hash12(c), hash12(c + 17.1));
        float phase = fract(t * .9 + hash12(c + 3.7));
        vec2 d = q - centre;
        float r = length(d);
        float ring = r - phase * .75;
        float wave = sin(ring * 16.) * exp(-ring * ring * 40.) * (1. - phase) * (1. - phase);
        slope += d / max(r, 1e-3) * wave;
      }
    }
    return slope * .05;
  }

  void main() {
    float depth = texture2D(tDepth, vUv).r;
    if (depth >= 1.) { gl_FragColor = vec4(0.); return; }
    vec3 P = viewPosition(vUv, depth);
    // Normal from the neighbour with the smaller depth step on each axis,
    // so silhouettes do not tilt the surface.
    vec2 t = 1. / resolution;
    vec3 xa = at(vUv + vec2(t.x, 0.)) - P, xb = P - at(vUv - vec2(t.x, 0.));
    vec3 ya = at(vUv + vec2(0., t.y)) - P, yb = P - at(vUv - vec2(0., t.y));
    vec3 dx = abs(xa.z) < abs(xb.z) ? xa : xb;
    vec3 dy = abs(ya.z) < abs(yb.z) ? ya : yb;
    vec3 N = normalize(cross(dx, dy));
    if (dot(N, P) > 0.) N = -N;
    vec3 up = normalize(mat3(view) * vec3(0., 1., 0.));
    float level = smoothstep(.9, .98, dot(N, up));
    float distanceFade = 1. - smoothstep(350., 900., -P.z);
    if (level * distanceFade <= 0.) { gl_FragColor = vec4(0.); return; }

    vec3 W = (cameraWorld * vec4(P, 1.)).xyz;
    float n = noise(W.xz * .085) * .65 + noise(W.xz * .31) * .35;
    // Water stands on streets and expressway decks; cars and roofs only
    // carry a film.
    float ground = max(1. - smoothstep(.25, .6, W.y),
      max(1. - smoothstep(.1, .3, abs(W.y - 11.08)), 1. - smoothstep(.1, .3, abs(W.y - 26.08))));
    #ifdef CITY_CURBS
    // More standing water in the gutter, including the low points near drains.
    vec2 block=abs(mod(W.xz+${ROAD_WIDTH / 2}.,${CELL_SIZE}.)-${CELL_SIZE / 2}.);
    float gutter=max(block.x,block.y)-${CELL_SIZE / 2 - ROAD_HALF}.;
    n += .19 * (1.-smoothstep(.15,.83,abs(gutter-.26))) * (1.-smoothstep(.2,.35,W.y));
    #endif
    float puddle = smoothstep(.5, .64, n) * wetness * ground;
    vec3 Nw = vec3(0., 1., 0.);
    // Ground covered by one (half-resolution) pixel, stretched at grazing
    // angles. Ripples fade before they become smaller than that.
    float grazing = max(abs(dot(normalize(P), up)), .08);
    float footprint = pixelAngle * 2. * length(P) / grazing;
    float rippleFade = 1. - smoothstep(.06, .16, footprint);
    if (puddle * rippleFade > 0.) {
      vec2 s = ripples(W.xz, worldTime) * puddle * rippleFade * wetness;
      Nw = normalize(vec3(s.x, 1., s.y));
    }
    vec3 Nv = normalize(mat3(view) * Nw);
    vec3 V = normalize(P);
    vec3 R = reflect(V, Nv);

    // Geometric steps from 0.4 units out to about 400, with a per-pixel
    // offset (fixed pattern, no history) to break up banding.
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float stepLength = .4;
    float travelled = stepLength * jitter;
    float previous = 0.;
    vec2 hitUv = vec2(-1.);
    for (int i = 0; i < 24; i++) {
      previous = travelled;
      travelled += stepLength;
      stepLength *= 1.27;
      vec3 Q = P + R * travelled;
      if (Q.z > -near) break;
      vec4 clip = projection * vec4(Q, 1.);
      vec2 uv = clip.xy / clip.w * .5 + .5;
      if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) break;
      float behind = viewZ(texture2D(tDepth, uv).r) - Q.z;
      if (behind > 0.) {
        // Thin objects: a ray passing far behind a surface did not hit it.
        if (behind > max(2.5, stepLength * 2.)) continue;
        float a = previous, b = travelled;
        hitUv = uv;
        for (int j = 0; j < 5; j++) {
          float m = .5 * (a + b);
          vec3 Qm = P + R * m;
          vec4 cm = projection * vec4(Qm, 1.);
          vec2 um = cm.xy / cm.w * .5 + .5;
          if (viewZ(texture2D(tDepth, um).r) - Qm.z > 0.) { b = m; hitUv = um; } else a = m;
        }
        break;
      }
    }

    float cosine = clamp(dot(-V, Nv), 0., 1.);
    float fresnel = .02 + .98 * pow(1. - cosine, 5.);
    // A film of water on asphalt reflects less than standing water.
    float reflectance = mix(.6 * fresnel + .05, min(1., 1.3 * fresnel + .04), puddle) * wetness;
    vec3 color = skyColor * smoothstep(0., .3, R.y) * .5;
    if (hitUv.x >= 0.) {
      vec2 edge = min(hitUv, 1. - hitUv);
      float fade = smoothstep(0., .07, min(edge.x, edge.y));
      vec3 hit = min(texture2D(tColor, hitUv).rgb, vec3(12.));
      // The smear is longer than a distant roof is tall on screen: a roof lamp's
      // reflection would stand there as a white bar. Roofs mirror faintly.
      float roof = smoothstep(3.5, 4.5, W.y) * (1. - ground);
      hit *= mix(1., min(1., .25 / max(max(hit.r, max(hit.g, hit.b)), 1e-4)), roof);
      color = mix(color, hit, fade);
    }
    gl_FragColor = vec4(color * reflectance * strength * level * distanceFade, puddle * level);
  }`;

// Vertical smear: light on wet asphalt stretches towards the viewer.
const smearFragment = `
  varying vec2 vUv;
  uniform sampler2D tInput;
  uniform vec2 texel;
  uniform float reach;
  void main() {
    vec3 sum = vec3(0.);
    float total = 0.;
    for (int i = -10; i <= 10; i++) {
      float x = float(i) / 10.;
      float w = exp(-3. * x * x);
      sum += texture2D(tInput, vUv + vec2(0., texel.y * float(i) * reach)).rgb * w;
      total += w;
    }
    vec4 here = texture2D(tInput, vUv);
    gl_FragColor = vec4(sum / total, here.a);
  }`;

// Adds the reflection to the scene buffer: smeared on rough asphalt,
// sharp in puddles. Samples no depth, so it can draw into the buffer whose
// depth attachment the city wrote.
const compositeFragment = `
  varying vec2 vUv;
  uniform sampler2D tSharp, tSmear;
  void main() {
    vec4 sharp = texture2D(tSharp, vUv);
    vec3 smear = texture2D(tSmear, vUv).rgb;
    gl_FragColor = vec4(mix(smear, sharp.rgb, sharp.a), 1.);
  }`;

export class WetPass extends Pass {
  wetness: number;
  readonly trace: ShaderMaterial;
  readonly smear: ShaderMaterial;
  readonly composite: ShaderMaterial;
  readonly quad: FullScreenQuad;
  readonly sharp = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  readonly smeared = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });

  constructor(
    readonly camera: PerspectiveCamera,
    time: { readonly value: number },
    wetness: number,
    skyColor: { r: number; g: number; b: number },
    curbs = false,
  ) {
    super();
    this.needsSwap = false;
    this.wetness = wetness;
    for (const target of [this.sharp, this.smeared]) {
      target.texture.minFilter = target.texture.magFilter = LinearFilter;
    }
    this.trace = new ShaderMaterial({
      defines: curbs ? { CITY_CURBS: 1 } : {},
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        projection: { value: camera.projectionMatrix },
        inverseProjection: { value: camera.projectionMatrixInverse },
        cameraWorld: { value: camera.matrixWorld },
        view: { value: camera.matrixWorldInverse },
        resolution: { value: new Vector2(1, 1) },
        near: { value: camera.near },
        far: { value: camera.far },
        worldTime: time,
        wetness: { value: wetness },
        strength: { value: 2.5 },
        pixelAngle: { value: 0.002 },
        skyColor: { value: skyColor },
      },
      vertexShader: quadVertex,
      fragmentShader: traceFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.smear = new ShaderMaterial({
      uniforms: {
        tInput: { value: this.sharp.texture },
        texel: { value: new Vector2() },
        reach: { value: 2.2 },
      },
      vertexShader: quadVertex,
      fragmentShader: smearFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.composite = new ShaderMaterial({
      uniforms: { tSharp: { value: this.sharp.texture }, tSmear: { value: this.smeared.texture } },
      vertexShader: quadVertex,
      fragmentShader: compositeFragment,
      blending: AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.trace);
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.ceil(width / 2)),
      h = Math.max(1, Math.ceil(height / 2));
    this.sharp.setSize(w, h);
    this.smeared.setSize(w, h);
    this.smear.uniforms.texel.value.set(1 / w, 1 / h);
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    if (this.wetness <= 0) return;
    const u = this.trace.uniforms;
    u.tColor.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    u.resolution.value.set(readBuffer.width, readBuffer.height);
    u.near.value = this.camera.near;
    u.far.value = this.camera.far;
    u.wetness.value = this.wetness;
    u.pixelAngle.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / readBuffer.height;
    this.quad.material = this.trace;
    renderer.setRenderTarget(this.sharp);
    this.quad.render(renderer);
    this.quad.material = this.smear;
    renderer.setRenderTarget(this.smeared);
    this.quad.render(renderer);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    this.quad.material = this.composite;
    renderer.setRenderTarget(readBuffer);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.trace.dispose();
    this.smear.dispose();
    this.composite.dispose();
    this.quad.dispose();
    this.sharp.dispose();
    this.smeared.dispose();
  }
}
