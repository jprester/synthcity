import {
  Color,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  Mesh,
  MeshBasicMaterial,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import type { Object3D, PerspectiveCamera, WebGLRenderer } from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const quadVertex = `varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// Where the drive camera looks through glass: the car's window mesh, drawn
// white over a depth-only cockpit, so the dash, pillars and frame in front
// of the glass hide it. (A depth threshold cannot tell glass from cockpit:
// the dash and hood reach farther than parts of the side glass.)
export class GlassMaskPass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  readonly scene = new Scene();
  readonly occluder: Mesh;
  readonly glass: Mesh;
  readonly clearColor = new Color();
  constructor(
    readonly camera: PerspectiveCamera,
    readonly car: Mesh,
    readonly windows: Mesh,
  ) {
    super();
    this.needsSwap = false;
    this.target.texture.minFilter = this.target.texture.magFilter = LinearFilter;
    this.occluder = new Mesh(car.geometry, new MeshBasicMaterial({ colorWrite: false, side: DoubleSide }));
    this.glass = new Mesh(
      windows.geometry,
      new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, depthWrite: false }),
    );
    for (const mesh of [this.occluder, this.glass]) {
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
    this.occluder.renderOrder = 0;
    this.glass.renderOrder = 1;
  }
  override setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }
  override render(renderer: WebGLRenderer): void {
    this.car.updateMatrixWorld();
    this.windows.updateMatrixWorld();
    this.occluder.matrix.copy(this.car.matrixWorld);
    this.glass.matrix.copy(this.windows.matrixWorld);
    this.occluder.visible = this.car.visible;
    this.glass.visible = this.windows.visible;
    renderer.getClearColor(this.clearColor);
    const clearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setClearColor(this.clearColor, clearAlpha);
  }
  override dispose(): void {
    this.target.dispose();
    (this.occluder.material as MeshBasicMaterial).dispose();
    (this.glass.material as MeshBasicMaterial).dispose();
  }
}

// Drops live in glass coordinates: azimuth and elevation of the view ray
// in the car's frame (radians), so they stay on the glass as the driver
// looks around. Each grid cell holds one drop with hashed position, size
// and arrival time. A drop appears once its cell has been clear longer
// than its arrival time; the wiper and the airflow clear cells.
// The drop field is smooth (drops sit out of focus, close to the eye), so
// it is evaluated at half resolution: lens slope (rg), coverage (b) and
// blade (a). The full-resolution composite only does the lens lookups.
const fieldFragment = `
  varying vec2 vUv;
  uniform sampler2D tMask;
  uniform mat4 inverseProjection, cameraWorld;
  uniform mat3 carInverse;
  uniform float worldTime, speed, rain, pixelAngle, wiperPeriod;

  const float SWEEP = .55;                 // seconds per stroke
  const vec2 PIVOT = vec2(0., -.42);       // wiper pivot, below the dash
  const float A0 = -1.35, A1 = 1.35;       // blade angle from vertical
  const float BLADE = .95;                 // blade length (radians of view)

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Wiper: one up-and-down stroke per period, at a constant angular speed.
  float bladeAngle(float t) {
    float c = mod(t, wiperPeriod);
    float u = c < SWEEP ? c / SWEEP : c < 2. * SWEEP ? 2. - c / SWEEP : 0.;
    return mix(A0, A1, u);
  }
  // Seconds since the blade last passed over glass point g (large if the
  // blade never reaches it).
  float sinceWipe(vec2 g, float t) {
    vec2 r = g - PIVOT;
    float reach = length(r);
    if (reach > BLADE || reach < .05) return 1e4;
    float u = (atan(r.x, r.y) - A0) / (A1 - A0);
    if (u < 0. || u > 1.) return 1e4;
    float c = mod(t, wiperPeriod);
    float up = u * SWEEP, down = (2. - u) * SWEEP;
    float last = c >= down ? down : c >= up ? up : down - wiperPeriod;
    return c - last;
  }

  // One layer of drops. Returns the lens slope (xy) and coverage (z).
  // flow: drift of a drop over the glass (radians per second).
  vec3 drops(vec2 g, float density, float cleared, float fill, vec2 flow, float seed) {
    vec2 q = g * density;
    vec2 cell = floor(q);
    vec3 result = vec3(0.);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(i, j);
      vec2 h = hash22(c + seed);
      float k = hash12(c + seed + 9.1);
      // Under airflow drops keep arriving and leaving: each has its own
      // cycle, offset so the glass never clears all at once.
      float life = mix(1e4, mix(2.2, .9, k), step(1e-3, length(flow)));
      float age = min(cleared, mod(worldTime + k * life, life));
      float arrival = k * fill;
      if (age < arrival) continue;
      float moved = age - arrival;
      float grow = smoothstep(0., .35, moved);
      vec2 centre = c + .15 + .7 * h + flow * density * moved;
      vec2 d = q - centre;
      // Moving drops stretch along their path.
      float stretch = 1. + 6. * length(flow) * (.6 + .8 * k);
      vec2 along = length(flow) > 1e-4 ? normalize(flow) : vec2(0., 1.);
      vec2 local = vec2(dot(d, vec2(along.y, -along.x)), dot(d, along) / stretch);
      float radius = (.12 + .15 * h.x * h.x) * grow;
      float r = length(local) / max(radius, 1e-3);
      if (r < 1.) {
        float edge = 1. - smoothstep(.72, 1., r);
        // A drop is a shallow lens: steep at the rim, flat in the middle.
        vec2 slope = local / max(radius, 1e-3) * (.35 + .65 * r * r);
        if (edge > result.z) result = vec3(slope, edge);
      }
    }
    return result;
  }

  void main() {
    float glass = texture2D(tMask, vUv).r;
    if (glass <= 0. || rain <= 0.) { gl_FragColor = vec4(0.); return; }
    vec4 view = inverseProjection * vec4(vUv * 2. - 1., 1., 1.);
    vec3 dir = normalize(mat3(cameraWorld) * (view.xyz / view.w));
    vec3 d = normalize(carInverse * dir);
    vec2 g = vec2(atan(d.x, d.z), asin(clamp(d.y, -1., 1.)));

    // At speed drops run down the glass, spreading a little; below about
    // 20 units/s they hold. The wiper clears the windscreen; side glass only by airflow.
    float airflow = smoothstep(20., 110., speed);
    vec2 flow = vec2(g.x * .25, -1.) * .07 * airflow;
    float cleared = sinceWipe(g, worldTime);
    float fill = mix(9., 4., rain);
    vec3 big = drops(g, 17., cleared, fill, flow, 0.);
    vec3 small = drops(g, 40., cleared, fill * .6, flow * 1.4, 17.);
    vec3 drop = big.z > small.z * .8 ? big : small;

    // The blade itself, dark against the glass while it moves. At rest it
    // lies below the glass.
    vec2 r = g - PIVOT;
    float angle = bladeAngle(worldTime);
    vec2 axis = vec2(sin(angle), cos(angle));
    float across = abs(dot(r, vec2(axis.y, -axis.x)));
    float onBlade = step(.18, dot(r, axis)) * step(dot(r, axis), BLADE);
    float moving = mod(worldTime, wiperPeriod) < 2. * SWEEP ? 1. : 0.;
    // Close to the eye and out of focus: a soft band about 1.4° wide.
    float blade = onBlade * (1. - smoothstep(.006, .014 + pixelAngle, across)) * .92 * moving;

    gl_FragColor = vec4(drop.xy, drop.z * glass, blade * glass);
  }`;

const compositeFragment = `
  varying vec2 vUv;
  uniform sampler2D tDiffuse, tField;
  uniform vec2 resolution;
  void main() {
    vec4 scene = texture2D(tDiffuse, vUv);
    vec4 field = texture2D(tField, vUv);
    if (field.b + field.a <= 0.) { gl_FragColor = scene; return; }
    vec2 slope = field.rg;

    // Seen through a drop, the scene is pulled in and flipped (a lens),
    // darker at the rim, with a highlight towards the light.
    vec2 offset = -slope * vec2(1., resolution.x / resolution.y) * .022;
    vec3 through = texture2D(tDiffuse, vUv + offset).rgb;
    through += texture2D(tDiffuse, vUv + offset * 1.35).rgb;
    through *= .5 * (.82 - .35 * dot(slope, slope));
    float highlight = pow(max(0., dot(normalize(vec3(-slope, .6)), normalize(vec3(-.4, .55, .7)))), 24.);
    vec3 color = through + highlight * .35 * (.4 + through);

    vec3 result = mix(scene.rgb, color, field.b);
    result = mix(result, vec3(.004, .005, .006), field.a);
    gl_FragColor = vec4(result, scene.a);
  }`;

export class WindshieldPass extends Pass {
  readonly field = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  readonly fieldMaterial: ShaderMaterial;
  readonly material: ShaderMaterial;
  readonly fieldQuad: FullScreenQuad;
  readonly quad: FullScreenQuad;
  readonly carInverse = new Matrix3();
  amount: number;

  constructor(
    readonly camera: PerspectiveCamera,
    readonly car: Object3D,
    mask: GlassMaskPass,
    time: { readonly value: number },
    amount: number,
    readonly speed: () => number, // units per second
    readonly front: () => number, // local rain front
  ) {
    super();
    this.amount = amount;
    this.field.texture.minFilter = this.field.texture.magFilter = LinearFilter;
    this.fieldMaterial = new ShaderMaterial({
      uniforms: {
        tMask: { value: mask.target.texture },
        inverseProjection: { value: camera.projectionMatrixInverse },
        cameraWorld: { value: camera.matrixWorld },
        carInverse: { value: this.carInverse },
        worldTime: time,
        speed: { value: 0 },
        rain: { value: amount },
        pixelAngle: { value: 0.002 },
        wiperPeriod: { value: 4 },
      },
      vertexShader: quadVertex,
      fragmentShader: fieldFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.material = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tField: { value: this.field.texture },
        resolution: { value: new Vector2(1, 1) },
      },
      vertexShader: quadVertex,
      fragmentShader: compositeFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.fieldQuad = new FullScreenQuad(this.fieldMaterial);
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    this.field.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    const f = this.fieldMaterial.uniforms;
    const rain = this.amount * this.front();
    f.rain.value = rain;
    f.speed.value = this.speed();
    // Faster strokes in heavier rain, as a driver would set them.
    f.wiperPeriod.value = 2.4 + 3.6 * (1 - rain);
    f.pixelAngle.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.field.height;
    this.car.updateMatrixWorld();
    this.carInverse.setFromMatrix4(this.car.matrixWorld).invert();
    renderer.setRenderTarget(this.field);
    this.fieldQuad.render(renderer);

    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.resolution.value.set(readBuffer.width, readBuffer.height);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.field.dispose();
    this.fieldMaterial.dispose();
    this.material.dispose();
    this.fieldQuad.dispose();
    this.quad.dispose();
  }
}
