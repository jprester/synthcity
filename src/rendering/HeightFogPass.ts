import {
  Color,
  DataTexture,
  LinearFilter,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  UnsignedByteType,
  WebGLRenderTarget,
  HalfFloatType,
  RepeatWrapping,
} from 'three';
import type { Fog, PerspectiveCamera, WebGLRenderer } from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SIGN_LIGHT_GLSL, signLightUniforms } from './signLight.ts';
import { DISTRICT_GLOW_GLSL, DistrictGlow } from './districtGlow.ts';
import { skylineWeather, hazeWeather, HAZE_CELL_SIZE } from '../generation/atmosphere.ts';
import { mistNoise, rainWind } from '../generation/weather.ts';
import { districtKindAt } from '../generation/districts.ts';
import type { Perlin } from '../lib/perlin.js';
import type { Seed } from '../hash.ts';

const GRID_SIZE = 16;
// The signs' light in the air: how strongly it scatters, how much
// more in rain, how far out along the view ray and in how many steps.
const SIGN_HAZE = 0.0014;
const SIGN_HAZE_RAIN = 3;
const SIGN_REACH = 260;
const SIGN_STEPS = 12;
const SIGN_HAZE_MAX = '0.035'; // the brightest the glow gets (linear)

// The districts' light in the low haze (districtGlow.ts): its brightness per
// unit of air, the most it gets, how high it reaches and how far it is summed.
const GLOW_HAZE = 0.0014;
const GLOW_HAZE_MAX = '0.11';
const GLOW_TOP = 240;
const GLOW_REACH = 1900;
const GLOW_STEPS = 12;

// The night sky: the fog colour at the horizon falls to this share
// of itself at ZENITH (the view direction's y), over the sky and over the fog
// in front of tall towers alike, so far silhouettes still melt into it.
const SKY_TOP = 0.14;
const SKY_ZENITH = '0.5';

// Integrate four height bands along the view ray, stopping at scene depth.
// A small, world-aligned weather texture supplies seeded cloud banks.
// Calculate haze at reduced resolution, then upsample against full scene depth
// to preserve sharp silhouettes. No alpha-sorted meshes or new point lights.
export class HeightFogPass extends Pass {
  divisor = 2;
  density = 1;
  fog: Fog | null = null; // the scene's fog, whose colour is also the sky's
  readonly data = new Uint8Array(GRID_SIZE * GRID_SIZE * 4);
  readonly weather = new DataTexture(this.data, GRID_SIZE, GRID_SIZE, RGBAFormat, UnsignedByteType);
  readonly material: ShaderMaterial;
  readonly composite: ShaderMaterial;
  readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  // The signs' coloured light scattered by the air round them
  // (signLight.ts), at the haze's resolution
  readonly signHaze: ShaderMaterial;
  readonly signTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  readonly glow: DistrictGlow; // the districts' light, in the same target
  readonly quad: FullScreenQuad;
  originX = Infinity;
  originZ = Infinity;
  readonly mist: DataTexture;
  banks = 1;
  scatter = 1;
  // rain thickens the air and adds drifting ground mist
  mistDensity = 1;

  constructor(
    readonly camera: PerspectiveCamera,
    readonly seed: Seed,
    readonly noise: Perlin,
    readonly rain: { readonly amount: number; readonly front: number } | null = null,
    time: { readonly value: number } = { value: 0 },
  ) {
    super();
    this.weather.minFilter = this.weather.magFilter = LinearFilter;
    const defines: Record<string, number> = {};
    if (rain) defines.MIST = 1;
    this.mist = new DataTexture(mistNoise(seed), 64, 64, RGBAFormat, UnsignedByteType);
    this.mist.wrapS = this.mist.wrapT = RepeatWrapping;
    this.mist.minFilter = this.mist.magFilter = LinearFilter;
    this.mist.needsUpdate = true;
    this.material = new ShaderMaterial({
      defines,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null },
        tWeather: { value: this.weather },
        inverseProjection: { value: camera.projectionMatrixInverse },
        cameraWorld: { value: camera.matrixWorld },
        weatherOrigin: { value: new Vector2() },
        weatherSize: { value: GRID_SIZE * HAZE_CELL_SIZE },
        density: { value: this.density },
        tMist: { value: this.mist },
        banks: { value: 1 },
        worldTime: time,
        wind: { value: new Vector2(...rainWind(seed)) },
        rain: { value: 0 },
        mistDensity: { value: 1 },
      },
      vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDepth, tWeather;
        uniform mat4 inverseProjection, cameraWorld;
        uniform vec2 weatherOrigin;
        uniform float weatherSize, density;
        uniform float banks;
        uniform sampler2D tMist;
        uniform float worldTime, rain, mistDensity;
        uniform vec2 wind;
        // Drifting mist density at a world position, 0.25 to 1.6.
        float drift(vec2 p, float scale) {
          vec2 d = wind * worldTime;
          float n = texture2D(tMist, (p - d * .9) / (scale * 2.9)).r * .65
            + texture2D(tMist, (p - d * 1.7) / scale).g * .35;
          return .25 + 1.35 * smoothstep(.2, .85, n);
        }
        float erfApprox(float x) {
          float t = 1.0 / (1.0 + 0.3275911 * abs(x));
          float p = (((((1.061405429 * t - 1.453152027) * t)
            + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
          return sign(x) * (1.0 - p * exp(-x * x));
        }
        float band(vec3 start, vec3 ray, float height, float thickness, bool upper, out float column) {
          float distanceToSurface = length(ray);
          float integral;
          float center = 0.5;
          float spread = 0.4;
          if (abs(ray.y) < 0.01) {
            float y = (start.y - height) / thickness;
            integral = distanceToSurface * exp(-y * y);
          } else {
            float a = (start.y - height) / thickness;
            float b = (start.y + ray.y - height) / thickness;
            integral = max(0.0, thickness * 0.886226925 * distanceToSurface
              / ray.y * (erfApprox(b) - erfApprox(a)));
            center = clamp((height - start.y) / ray.y, 0.0, 1.0);
            spread = min(0.5, thickness / abs(ray.y));
          }
            // A level ray has no unique band crossing. Gradually return to
            // its midpoint instead of switching weather cells at the horizon.
            center = mix(.5,center,smoothstep(0.,thickness,abs(ray.y)));
          vec2 uv = (start.xz + ray.xz * center - weatherOrigin) / weatherSize;
          vec2 uvA = (start.xz + ray.xz * max(0.0, center - spread) - weatherOrigin) / weatherSize;
          vec2 uvB = (start.xz + ray.xz * min(1.0, center + spread) - weatherOrigin) / weatherSize;
          vec2 weather = texture2D(tWeather, uv).rg * 0.6
            + (texture2D(tWeather, uvA).rg + texture2D(tWeather, uvB).rg) * 0.2;
          column = integral;
          return integral * (upper ? weather.g * 0.0005 : weather.r * 0.00065);
        }
        void main() {
          float depth = texture2D(tDepth, vUv).r;
          vec4 view = inverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec3 end = (cameraWorld * vec4(view.xyz / view.w, 1.0)).xyz;
          vec3 start = cameraWorld[3].xyz;
          vec3 ray = end - start;
          // Analytic height integration avoids thin layers being skipped by
          // large ray-march steps in aerial views. No temporal history/noise.
          float street, mid, high, cirrus;
          float low = band(start, ray, 45.0, 38.0, false, street);
          #ifdef MIST
            // The low band drifts with the wind. Sample where the ray
            // crosses it, or near the camera for level rays.
            float lowAt = min(.5, 120. / max(length(ray), 1.));
            if (abs(ray.y) > .01) lowAt = mix(lowAt, clamp((45. - start.y) / ray.y, 0., 1.), smoothstep(0.,38.,abs(ray.y)));
            low *= mix(1., drift(start.xz + ray.xz * lowAt, 300.), rain);
          #endif
          float opticalDepth = low
            + band(start, ray, 185.0, 65.0, true, mid);
          // Sample the city below the sightline, clamped to the first
          // visible surface so light cannot bleed through nearer roofs.
          float t = clamp((250.0-start.y) / (abs(ray.y)<.01 ? .01 : ray.y),0.,1.);
          t = mix(.5,t,smoothstep(0.,250.,abs(ray.y)));
          vec2 uv = (start.xz + ray.xz*t - weatherOrigin)/weatherSize;
          vec2 sky = texture2D(tWeather,uv).ba;
          float upper = band(start,ray,470.,175.,false,high) + band(start,ray,820.,260.,true,cirrus);
          opticalDepth += upper * sky.y + length(ray) * .000045;
          float glow = sky.x * exp(-max(0.,start.y + ray.y*t - 260.) / 360.);
          // Sample the wind field at the crossing of the tower layer.
          // Keep the first block clear and preserve gaps between banks.
          float crossing = .5;
          if (abs(ray.y) > .01) crossing = mix(.5, clamp((185. - start.y) / ray.y, 0., 1.), smoothstep(0., 120., abs(ray.y)));
          float cloud = smoothstep(.5, 1.5, drift(start.xz + ray.xz * crossing, 1250.));
          float depthFade = smoothstep(65., 540., length(ray)) * banks;
          float veil = depthFade * (.22 + cloud * sky.y);
          opticalDepth += veil * (.00048 * street + .00085 * mid + .00032 * high + .00012 * cirrus);
          glow *= 1. + veil * .85;
          #ifdef MIST
            // Ground mist: a thin layer on the streets, drifting in banks.
            // Integrated like the bands; its density is sampled along the
            // first stretch of the ray, where it is seen through.
            float thickness = 9.;
            float a = start.y / thickness, b = (start.y + ray.y) / thickness;
            float seen = abs(ray.y) < .01 ? length(ray) * exp(-a * a)
              : max(0., thickness * .886226925 * length(ray) / ray.y * (erfApprox(b) - erfApprox(a)));
            float near = min(1., 60. / max(length(ray), 1.));
            vec2 m = start.xz + ray.xz * near;
            float ground = seen * .008 * drift(m, 70.);
            opticalDepth = opticalDepth * (1. + .45 * rain) + ground * rain * mistDensity;
          #endif
          float alpha = 1.0 - exp(-opticalDepth * density);
          gl_FragColor = vec4(alpha, length(ray) / 2800.0, 0.0, 1.0);
            gl_FragColor.b = glow;
        }`,
    });
    this.glow = new DistrictGlow(seed, noise);
    this.signHaze = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDepth: { value: null },
        inverseProjection: { value: camera.projectionMatrixInverse },
        cameraWorld: { value: camera.matrixWorld },
        strength: { value: SIGN_HAZE },
        glowStrength: { value: GLOW_HAZE },
        uGlow: { value: this.glow.texture },
        ...signLightUniforms,
      },
      vertexShader: this.material.vertexShader,
      fragmentShader: `
          varying vec2 vUv;
          uniform sampler2D tDepth;
          uniform mat4 inverseProjection, cameraWorld;
          uniform float strength, glowStrength;
          ${SIGN_LIGHT_GLSL}
          ${DISTRICT_GLOW_GLSL}
          // The districts' light along the part of the ray in the low haze.
          vec3 cityGlow(vec3 start, vec3 dir, float len) {
            float a = 0., b = min(len, ${GLOW_REACH.toFixed(1)});
            if (start.y > ${GLOW_TOP.toFixed(1)}) {
              if (dir.y >= -1e-3) return vec3(0.);
              a = (${GLOW_TOP.toFixed(1)} - start.y) / dir.y;
            } else if (dir.y > 1e-3) b = min(b, (${GLOW_TOP.toFixed(1)} - start.y) / dir.y);
            if (b <= a) return vec3(0.);
            vec3 sum = vec3(0.);
            for (int i = 0; i < ${GLOW_STEPS}; i++) {
              float u = (float(i) + .5) / ${GLOW_STEPS}.;
              // from inside the haze the steps grow with distance
              float t = a > 0. ? mix(a, b, u) : b * u * u;
              float dt = (b - a) * (a > 0. ? 1. : 2. * u) / ${GLOW_STEPS}.;
              vec3 q = start + dir * t;
              // It builds up over distance, so the air close by stays clear, and
              // reaches higher far off, so it has no hard edge at the horizon.
              float near = smoothstep(80., 600., t);
              float top = 1. - smoothstep(.3, 1., q.y / ${GLOW_TOP.toFixed(1)});
              sum += districtGlow(q.xz) * near * top * exp(-max(q.y, 0.) / (33. + .05 * t) - t / 1000.) * dt;
            }
            sum *= glowStrength;
            return sum / (1. + max(sum.r, max(sum.g, sum.b)) / ${GLOW_HAZE_MAX});
          }
          // Sum the sign light along the view ray, up to the first surface
          // and SIGN_REACH out: steps grow with distance (near glows fill
          // more of the screen), fixed along the ray, so nothing crawls.
          void main() {
            float depth = texture2D(tDepth, vUv).r;
            vec4 view = inverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
            vec3 end = (cameraWorld * vec4(view.xyz / view.w, 1.0)).xyz;
            vec3 start = cameraWorld[3].xyz;
            vec3 ray = end - start;
            float len = length(ray);
            float reach = min(len, ${SIGN_REACH.toFixed(1)});
            vec3 dir = ray / max(len, 1e-3);
            vec3 sum = vec3(0.);
            float last = 0.;
            for (int i = 1; i <= ${SIGN_STEPS}; i++) {
              float u = float(i) / ${SIGN_STEPS}.;
              float t = reach * u * u;
              vec3 q = start + dir * (last + t) * .5;
              // the air thins with height, like the low haze band
              float air = .24 + .76 * exp(-max(q.y - 60., 0.) / 135.);
              sum += mapLight(uSignLight, uSignLightRect, q, vec3(0.), 0., 9.) * air * (t - last);
              last = t;
            }
            // Saturate: next to a big screen the air glows, but never as
            // a sheet over the sky (keeps the hue: scaled by the brightest).
            vec3 glow = sum * strength;
            glow /= 1. + max(glow.r, max(glow.g, glow.b)) / ${SIGN_HAZE_MAX};
            gl_FragColor = vec4(glow + cityGlow(start, dir, len), 1.);
          }`,
    });
    this.composite = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        tFog: { value: this.target.texture },
        tSign: { value: this.signTarget.texture },
        inverseProjection: { value: camera.projectionMatrixInverse },
        fogSize: { value: new Vector2(1, 1) },
        cameraWorld: { value: camera.matrixWorld },
        skyColor: { value: new Color(0) },
        skyFog: { value: new Vector2(0, 1) }, // the scene fog's near and far
        skyTop: { value: SKY_TOP },
        airBase: { value: new Vector3() }, // the looks set these (looks.ts)
        airGlow: { value: new Vector3() },
      },
      vertexShader: this.material.vertexShader,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDiffuse, tDepth, tFog, tSign;
        uniform mat4 inverseProjection;
        uniform vec2 fogSize;
        uniform vec3 skyColor;
        uniform mat4 cameraWorld;
        uniform float skyTop;
        uniform vec3 airBase, airGlow;
        uniform vec2 skyFog;
        void main() {
          vec4 scene = texture2D(tDiffuse, vUv);
          float depth = texture2D(tDepth, vUv).r;
          vec4 view = inverseProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          float distanceToSurface = length(view.xyz / view.w) / 2800.0;
          vec2 pixel = vUv * fogSize - 0.5;
          vec2 f = fract(pixel);
          vec2 uv = (floor(pixel) + 0.5) / fogSize;
          vec2 stepUv = 1.0 / fogSize;
          vec3 a = texture2D(tFog, uv).rgb;
          vec3 b = texture2D(tFog, uv + vec2(stepUv.x, 0.0)).rgb;
          vec3 c = texture2D(tFog, uv + vec2(0.0, stepUv.y)).rgb;
          vec3 d = texture2D(tFog, uv + stepUv).rgb;
          vec4 weights = vec4((1.0-f.x)*(1.0-f.y), f.x*(1.0-f.y), (1.0-f.x)*f.y, f.x*f.y);
          // Reject haze from a different surface at depth discontinuities.
          weights /= 1.0 + abs(vec4(a.y, b.y, c.y, d.y) - distanceToSurface) * 1200.0;
          float alpha = dot(vec4(a.x, b.x, c.x, d.x), weights) / dot(weights, vec4(1.0));
            // Take the fog's light back out where the sky is darker.
            float up = normalize(mat3(cameraWorld) * view.xyz).y;
            float fogged = depth >= 1. ? 1. : clamp((-view.z / view.w - skyFog.x) / (skyFog.y - skyFog.x), 0., 1.);
            scene.rgb = max(scene.rgb - skyColor * fogged * (1. - skyTop) * smoothstep(-.02, ${SKY_ZENITH}, up), 0.);
            float glow = dot(vec4(a.b,b.b,c.b,d.b), weights) / dot(weights,vec4(1.));
            vec3 air = airBase + glow * airGlow;
            // the signs' light in the air in front of the surface (same
            // depth-aware upsampling as the haze)
            vec3 signs = (texture2D(tSign, uv).rgb * weights.x + texture2D(tSign, uv + vec2(stepUv.x, 0.0)).rgb * weights.y
              + texture2D(tSign, uv + vec2(0.0, stepUv.y)).rgb * weights.z + texture2D(tSign, uv + stepUv).rgb * weights.w)
              / dot(weights, vec4(1.));
            gl_FragColor = vec4(mix(scene.rgb, air, alpha) + signs, scene.a);
        }`,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(
      Math.max(1, Math.ceil(width / this.divisor)),
      Math.max(1, Math.ceil(height / this.divisor)),
    );
    this.signTarget.setSize(this.target.width, this.target.height);
    this.composite.uniforms.fogSize.value.set(this.target.width, this.target.height);
  }

  updateWeather(): void {
    const cx = Math.floor(this.camera.position.x / HAZE_CELL_SIZE) - GRID_SIZE / 2;
    const cz = Math.floor(this.camera.position.z / HAZE_CELL_SIZE) - GRID_SIZE / 2;
    if (cx === this.originX && cz === this.originZ) return;
    this.originX = cx;
    this.originZ = cz;
    for (let z = 0; z < GRID_SIZE; z++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const wx = (cx + x) * HAZE_CELL_SIZE,
          wz = (cz + z) * HAZE_CELL_SIZE;
        const district = districtKindAt(this.noise, wx, wz);
        const [low, high] = hazeWeather(this.seed, wx, wz, district);
        const i = (z * GRID_SIZE + x) * 4;
        this.data[i] = Math.round(low * 255);
        this.data[i + 1] = Math.round(high * 255);
        const [glow, cloud] = skylineWeather(this.seed, wx, wz, district);
        this.data[i + 2] = Math.round(glow * 255);
        this.data[i + 3] = Math.round(cloud * 255);
      }
    }
    this.material.uniforms.weatherOrigin.value.set(cx * HAZE_CELL_SIZE, cz * HAZE_CELL_SIZE);
    this.weather.needsUpdate = true;
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    this.updateWeather();
    this.glow.update(this.camera.position);
    this.material.uniforms.tDepth.value = readBuffer.depthTexture;
    this.material.uniforms.density.value = this.density;
    this.material.uniforms.banks.value = this.glow.enabled ? this.banks : 0;
    if (this.rain) {
      this.material.uniforms.rain.value = this.rain.amount * this.rain.front;
      this.material.uniforms.mistDensity.value = this.mistDensity;
    }
    this.quad.material = this.material;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    this.signHaze.uniforms.tDepth.value = readBuffer.depthTexture;
    // rain thickens the air: more of the signs' light scatters
    const wet = this.rain ? this.rain.amount * this.rain.front : 0;
    this.signHaze.uniforms.strength.value = this.scatter * SIGN_HAZE * (1 + SIGN_HAZE_RAIN * wet);
    this.quad.material = this.signHaze;
    renderer.setRenderTarget(this.signTarget);
    this.quad.render(renderer);
    if (this.fog) {
      this.composite.uniforms.skyColor.value.copy(this.fog.color);
      this.composite.uniforms.skyFog.value.set(this.fog.near, this.fog.far);
    }
    this.composite.uniforms.tDiffuse.value = readBuffer.texture;
    this.composite.uniforms.tDepth.value = readBuffer.depthTexture;
    this.quad.material = this.composite;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.weather.dispose();
    this.mist.dispose();
    this.material.dispose();
    this.composite.dispose();
    this.target.dispose();
    this.signHaze.dispose();
    this.glow.dispose();
    this.signTarget.dispose();
    this.quad.dispose();
  }
}
