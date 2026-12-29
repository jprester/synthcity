// The sign light map: the coloured light the city's signs spill onto walls
// and streets, painted from above into one small texture that follows the
// camera, instead of thousands of real lights (after future-cityscape's
// lampmap.ts).
//
// Every sign registers a light: a point a little in front of its face, a
// radius, its art's mean colour (adAtlases.json light) and its height. The map
// adds up a soft round glow per light, RGB the light, alpha the light-weighted
// height, so a shader can tell how high the light hangs at a spot (alpha / luma)
// and fade it on walls above and below. Facades, the ground and the roads read
// it through signLightUniforms and SIGN_LIGHT_GLSL.

import {
  CustomBlending,
  DataTexture,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector4,
  WebGLRenderTarget,
  type Texture,
  type Vector3,
  type WebGLRenderer,
} from 'three';

const SIZE = 512; // texels per side
const TEXEL = 2; // world units per texel: the map spans 1024 units round the camera
const HALF = (SIZE * TEXEL) / 2;
// The light buffer holds only the lights round the map and is rebuilt when
// blocks come or go (at most every REBUILD_FRAMES frames: they stream in far
// out, where a short delay doesn't show) or the camera has moved MOVE units.
// Uploading every light every frame stalled the GPU.
const REBUILD_FRAMES = 20;
const MOVE = 128;
const REACH = HALF + MOVE + 48; // lights kept: the map after a move, plus a light's radius

// one light: x, z, radius, height; r, g, b (linear, already scaled by strength);
// the area it can reach: min x, min z, max x, max z (UNBOUNDED for all round)
export const LIGHT_FLOATS = 11;
export const UNBOUNDED = [-1e6, -1e6, 1e6, 1e6] as const;

const black = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, RGBAFormat);
black.needsUpdate = true;

// Shared by every material that reads the map: the texture and its world
// rectangle (min x, min z, 1 / width, 1 / depth).
export const signLightUniforms = {
  uSignLight: { value: black as Texture },
  uSignLightRect: { value: new Vector4(0, 0, 0, 0) },
};

// The same for rooftop lamps (roofscape.ts), on a map of their own: a spot holds
// one mean height, so a lamp under a tall sign would move both lights to the
// empty air between them. Each lamp lights only its own roof, or two at
// different heights would draw a streak up the wall between them.
export const lampLightUniforms = {
  uLampLight: { value: black as Texture },
  uLampLightRect: { value: new Vector4(0, 0, 0, 0) },
};

// Light from nearby signs at world point p, for a surface with normal n:
// sampled reach in front of it and compared with a sample behind it, so a wall
// facing away from the signs takes little of their light (level surfaces,
// reach 0, take it all); faded with the height difference to the signs.
export const SIGN_LIGHT_GLSL = /* glsl */ `
  uniform sampler2D uSignLight;
  uniform vec4 uSignLightRect;
  vec3 mapLight(sampler2D map, vec4 rect, vec3 p, vec3 n, float reach, float heightScale) {
    vec2 uv = (p.xz + n.xz * reach - rect.xy) * rect.zw;
    vec4 L = texture2D(map, uv);
    float w = dot(L.rgb, vec3(.2126, .7152, .0722));
    float facing = 1.;
    if (reach > 0.) {
      vec4 B = texture2D(map, (p.xz - n.xz * reach - rect.xy) * rect.zw);
      float wb = dot(B.rgb, vec3(.2126, .7152, .0722));
      facing = clamp(.5 + 2. * (w - wb) / max(w + wb, 1e-5), 0., 1.);
    }
    float height = L.a / max(w, 1e-5);
    // full strength within a couple of metres of the lights' height, then fading
    float fall = exp(-max(abs(p.y - height) - 2., 0.) / heightScale);
    vec2 edge = min(uv, 1. - uv);
    return L.rgb * fall * facing * smoothstep(0., .08, min(edge.x, edge.y));
  }
  vec3 signLight(vec3 p, vec3 n, float reach) {
    return mapLight(uSignLight, uSignLightRect, p, n, reach, 5.);
  }
`;

// after SIGN_LIGHT_GLSL
export const LAMP_LIGHT_GLSL = /* glsl */ `
  uniform sampler2D uLampLight;
  uniform vec4 uLampLightRect;
  vec3 lampLight(vec3 p, vec3 n, float reach) {
    return mapLight(uLampLight, uLampLightRect, p, n, reach, 5.);
  }
`;

export class SignLightMap {
  readonly target = new WebGLRenderTarget(SIZE, SIZE, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  private lights = new Map<number, Float32Array>();
  private nextId = 1;
  private dirty = false;
  private capacity = 0;
  private since = 0; // frames since the last rebuild
  private built = { x: Infinity, z: Infinity }; // camera at the last rebuild
  private geometry = new InstancedBufferGeometry();
  private material: ShaderMaterial;
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private centre = new Vector4(); // x, z, 1 / half span

  // map, rect: the uniforms this map feeds
  constructor(
    private readonly map: { value: Texture } = signLightUniforms.uSignLight,
    private readonly rect: { value: Vector4 } = signLightUniforms.uSignLightRect,
  ) {
    const quad = new PlaneGeometry(2, 2);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.material = new ShaderMaterial({
      uniforms: { uCentre: { value: this.centre } },
      vertexShader: /* glsl */ `
        uniform vec4 uCentre;
        attribute vec4 aLight; // x, z, radius, height
        attribute vec3 aColor;
        attribute vec4 aArea; // min x, min z, max x, max z
        varying vec2 vOffset;
        varying vec4 vColor;
        void main() {
          vColor = vec4(aColor, aLight.w);
          vec2 corner = aLight.xy + position.xy * aLight.z;
          vec2 world = clamp(corner, aArea.xy, aArea.zw);
          vOffset = position.xy + (world - corner) / aLight.z;
          // map +z down the texture like uv.y, so shaders sample (x, z) directly
          gl_Position = vec4((world - uCentre.xy) * uCentre.z, 0., 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vOffset;
        varying vec4 vColor;
        void main() {
          float d = dot(vOffset, vOffset);
          if (d > 1.) discard;
          float f = (1. - d) * (1. - d);
          vec3 c = vColor.rgb * f;
          gl_FragColor = vec4(c, vColor.a * dot(c, vec3(.2126, .7152, .0722)));
        }
      `,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneFactor,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.map.value = this.target.texture;
  }

  // a block's lights (LIGHT_FLOATS each); returns a handle for remove()
  add(lights: Float32Array): number {
    const id = this.nextId++;
    if (lights.length > 0) {
      this.lights.set(id, lights);
      this.dirty = true;
    }
    return id;
  }

  remove(id: number): void {
    if (this.lights.delete(id)) this.dirty = true;
  }

  // repaint round the camera (snapped to whole texels, so the glow holds still)
  update(renderer: WebGLRenderer, camera: Vector3): void {
    this.since++;
    const moved = Math.max(Math.abs(camera.x - this.built.x), Math.abs(camera.z - this.built.z)) > MOVE;
    if (moved || (this.dirty && this.since >= REBUILD_FRAMES)) this.rebuild(camera.x, camera.z);
    const half = HALF;
    const x = Math.round(camera.x / TEXEL) * TEXEL;
    const z = Math.round(camera.z / TEXEL) * TEXEL;
    this.centre.set(x, z, 1 / half, 0);
    this.rect.value.set(x - half, z - half, 1 / (2 * half), 1 / (2 * half));
    const previous = renderer.getRenderTarget();
    const clearAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.target);
    renderer.setClearAlpha(0);
    renderer.clear(true, false, false);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    renderer.setClearAlpha(clearAlpha);
  }

  private rebuild(cx: number, cz: number): void {
    this.dirty = false;
    this.since = 0;
    this.built = { x: cx, z: cz };
    const near = (l: Float32Array, k: number) =>
      Math.abs(l[k] - cx) < REACH && Math.abs(l[k + 1] - cz) < REACH;
    let count = 0;
    for (const l of this.lights.values())
      for (let k = 0; k < l.length; k += LIGHT_FLOATS) if (near(l, k)) count++;
    if (count > this.capacity || this.capacity === 0) {
      // grow: a new pair of buffers (dispose frees the old ones on the GPU)
      this.capacity = Math.max(1024, 2 ** Math.ceil(Math.log2(count)));
      this.geometry.dispose();
      this.geometry.setAttribute(
        'aLight',
        new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4),
      );
      this.geometry.setAttribute(
        'aColor',
        new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3),
      );
      this.geometry.setAttribute(
        'aArea',
        new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4),
      );
    }
    const lightAttr = this.geometry.getAttribute('aLight') as InstancedBufferAttribute;
    const colorAttr = this.geometry.getAttribute('aColor') as InstancedBufferAttribute;
    const areaAttr = this.geometry.getAttribute('aArea') as InstancedBufferAttribute;
    const light = lightAttr.array as Float32Array;
    const color = colorAttr.array as Float32Array;
    const area = areaAttr.array as Float32Array;
    let i = 0;
    for (const l of this.lights.values()) {
      for (let k = 0; k < l.length; k += LIGHT_FLOATS) {
        if (!near(l, k)) continue;
        light.set(l.subarray(k, k + 4), i * 4);
        color.set(l.subarray(k + 4, k + 7), i * 3);
        area.set(l.subarray(k + 7, k + 11), i * 4);
        i++;
      }
    }
    lightAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;
    areaAttr.needsUpdate = true;
    this.geometry.instanceCount = count;
  }

  dispose(): void {
    this.target.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.map.value = black;
  }
}
