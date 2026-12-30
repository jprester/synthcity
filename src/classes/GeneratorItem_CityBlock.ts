import { band, PROP_BAND, SHOW_GLSL } from '../rendering/fade.ts';
import { UNBOUNDED } from '../rendering/signLight.ts';
import {
  BoxGeometry,
  BufferGeometry,
  Euler,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';

import { skywaysAt } from '../generation/skyways.ts';
import type { BlockSkyways } from './SkywayKit.ts';
import { hashFloat, hashRandom } from '../hash.ts';
import type { Random } from '../hash.ts';
import { AD_ATLASES, AD_MATERIALS, SIGN_MODELS, filmKey, signData } from '../rendering/adArt.ts';
import type { AdArt } from '../rendering/adArt.ts';
import type { PlannedBuildingObject } from '../generation/cityPlan.ts';
import type { PlanLight, PlanPlume } from '../generation/planContext.ts';
import { generateCityBlock, insideTower, type TowerObject } from '../generation/cityBlock.ts';
import type { HologramObject } from '../generation/spectacle.ts';
import { roofFrame } from '../generation/signs.ts';
import type { SignObject } from '../generation/signs.ts';
import type { BuildingDetail } from './BuildingKit.ts';
import type { GeneratorItem } from './Generator.ts';
import { BlockFurniture } from './StreetFurnitureKit.ts';
import type { InstanceHandle, WorldContext } from './WorldContext.ts';
import type { Material } from 'three';

type Placed = PlannedBuildingObject | TowerObject; // a catalogue plan standing somewhere

// a mesh with one material
type SingleMesh = Mesh<BufferGeometry, Material>;

// Builds one city block from the generated data (cityPlan.ts, cityBlock.ts):
// its planned building and towers as instances of their catalogue geometry,
// the ground and the signs, all drawn through the shared InstancePool. Each
// building has an off-scene Mesh as its collision proxy.
class GeneratorItem_CityBlock implements GeneratorItem {
  x: number;
  z: number;
  context: WorldContext;
  updateables: Updateable[] = [];
  instances: InstanceHandle[] = [];
  detailMeshes: SingleMesh[] = []; // the roads' collision proxies
  planned: PlannedInstance | null = null;
  towers: PlannedInstance[] = []; // the tall city's, standing in the planned building
  furniture: BlockFurniture | null = null;
  frames: Matrix4[] = []; // roof sign frame members, drawn while the block is near
  frameHandles: InstanceHandle[] = [];
  billboards: Billboard[] = [];
  lights: number[] = []; // the signs' spill (signLight.ts), LIGHT_FLOATS each
  lightHandle = 0;
  lampHandles: number[] = [];
  plumeHandles: number[] = [];
  spectacleHandle = 0;

  skyways: BlockSkyways | null = null;
  constructor(x: number, z: number, context: WorldContext) {
    this.x = x;
    this.z = z;
    this.context = context;
    this.build();
  }
  build(): void {
    const { x, z, context } = this;
    const kit = context.planned!;
    const objects = generateCityBlock(context.seed, context.noise, x, z, (e) => kit.plan(e));
    const towers = objects.filter((o) => o.kind === 'tower');
    if (context.furniture)
      this.furniture = new BlockFurniture(
        x,
        z,
        context,
        objects.filter((o) => o.kind !== 'tower' && o.kind !== 'hologram' && o.kind !== 'searchlight'),
      );
    for (const o of objects) {
      switch (o.kind) {
        case 'planned':
          this.planned = new PlannedInstance(o, context);
          this.addPlanLights(kit.plan(o).lights, o);
          this.addPlumes(kit.plan(o).plumes, o, towers);
          break;
        case 'tower':
          this.towers.push(new PlannedInstance(o, context));
          this.addPlanLights(kit.plan(o).lights, o);
          this.addPlumes(kit.plan(o).plumes, o);
          break;
        case 'ground': {
          const mesh = new Mesh(context.assets.getModel(o.model), context.assets.getMaterial(o.material));
          mesh.rotateX(-Math.PI / 2);
          mesh.position.set(o.x, 0, o.z);
          mesh.updateMatrixWorld();
          this.instances.push(context.instances.add(mesh.geometry, mesh.material, mesh.matrixWorld));
          break;
        }
        case 'sign':
          this.addSign(o);
          for (const m of roofFrame(o)) {
            _position.set(m.x, m.y, m.z);
            _euler.set(m.pitch, m.yaw, m.roll, 'YXZ');
            _scale.set(...m.size);
            this.frames.push(new Matrix4().compose(_position, _rotation.setFromEuler(_euler), _scale));
          }
          break;
      }
    }
    const spectacle = objects.filter((o) => o.kind === 'hologram' || o.kind === 'searchlight');
    if (context.spectacle && spectacle.length) {
      this.spectacleHandle = context.spectacle.add(spectacle);
      for (const o of spectacle) if (o.kind === 'hologram') this.lights.push(...hologramLight(o));
    }
    this.showFrames();
    if (context.signLights) this.lightHandle = context.signLights.add(new Float32Array(this.lights));
    // the roads draw themselves; their solid parts collide
    context.roads?.add(x, z, this.instances, this.detailMeshes);
    if (context.skyways) {
      const pieces = skywaysAt(context.seed, context.noise, x, z, (e) => kit.plan(e));
      this.skyways = context.skyways.add(pieces, x, z);
      this.instances.push(...this.skyways.handles);
      if (this.skyways.proxy) this.detailMeshes.push(this.skyways.proxy);
    }
    for (const mesh of this.detailMeshes) context.collider.add(mesh);
  }

  // the pools of light under a building's rooftop lamps
  addPlanLights(lights: readonly PlanLight[], o: Placed): void {
    if (!this.context.lampLights) return;
    const a = (o.rotation * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const world = (x: number, z: number) => [o.x + x * cos + z * sin, o.z - x * sin + z * cos];
    const out = lights.flatMap((l) => {
      const [ax, az] = world(l.deck.x0, l.deck.z0);
      const [bx, bz] = world(l.deck.x1, l.deck.z1);
      const area = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
      return [...world(l.x, l.z), l.radius, l.y, ...l.color, ...area];
    });
    this.lampHandles.push(this.context.lampLights.add(new Float32Array(out)));
  }

  // the steam and smoke off its roofs
  addPlumes(plumes: readonly PlanPlume[], o: Placed, towers: readonly TowerObject[] = []): void {
    if (!this.context.plumes) return;
    const a = (o.rotation * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const out = plumes.flatMap((p, i) => {
      const x = o.x + p.x * cos + p.z * sin;
      const z = o.z - p.x * sin + p.z * cos;
      if (insideTower(towers, x, z)) return [];
      return [x, p.y, z, p.strength, hashFloat(this.context.seed, o.x, o.z, 'plume-phase', i)];
    });
    this.plumeHandles.push(this.context.plumes.add(new Float32Array(out)));
  }

  // A sign: an instance of the atlas's single-sided sign quad, its art as
  // instance data. A blade sign (sticking out of the wall) is two quads back to
  // back, so it reads correctly from both sides of the street.
  addSign(o: SignObject): void {
    const { assets, instances } = this.context;
    const art = AD_ATLASES[o.atlas].entries[o.art];
    const faces = o.mount == 'blade' ? [o.yaw, o.yaw + Math.PI] : [o.yaw];
    const film =
      o.mount == 'film' || o.mount == 'holo' || o.mount == 'led' || o.mount == 'logo'
        ? filmKey(o.atlas)
        : null;
    if (o.atlas != 'lightshow') this.lights.push(...signLight(o, art)); // that comes and goes
    for (const yaw of faces) {
      _position.set(o.x, o.y, o.z);
      _rotation.setFromAxisAngle(_up, yaw);
      _scale.set(o.width, o.height, 1);
      _matrix.compose(_position, _rotation, _scale);
      const handle = instances.add(
        assets.getModel(film ?? SIGN_MODELS[o.atlas]),
        assets.getMaterial(film ?? AD_MATERIALS[o.atlas]),
        _matrix,
        art.gain * signSizeGain(o.width, o.height),
        signData(art, o.width / o.height, o.effect, o.counter / o.interval),
      );
      this.instances.push(handle);
      const switcher = o.switches ? new SignSwitcher(o, handle, this.context) : null;
      if (switcher) this.updateables.push(switcher);
      if (o.atlas === 'billboards') this.billboards.push({ sign: o, yaw, switcher });
    }
  }

  // the roof sign frames: only near (with the building's near geometry)
  showFrames(): void {
    const near = this.planned?.detail === 1;
    if (near === this.frameHandles.length > 0 || this.frames.length === 0) return;
    const { instances, planned } = this.context;
    if (near) {
      const { geometry, material } = frameParts();
      const { x, z } = this.planned!.o;
      for (const m of this.frames)
        this.frameHandles.push(instances.add(geometry, material, m, undefined, [x, z, planned!.detailScale]));
    } else {
      for (const h of this.frameHandles) instances.remove(h);
      this.frameHandles = [];
    }
  }

  remove(): void {
    const { collider, instances } = this.context;
    for (const h of this.frameHandles) instances.remove(h);
    if (this.lightHandle) this.context.signLights?.remove(this.lightHandle);
    for (const h of this.lampHandles) this.context.lampLights?.remove(h);
    for (const h of this.plumeHandles) this.context.plumes?.remove(h);
    if (this.spectacleHandle) this.context.spectacle?.remove(this.spectacleHandle);
    for (let i = 0; i < this.instances.length; i++) {
      instances.remove(this.instances[i]);
    }
    for (let i = 0; i < this.updateables.length; i++) {
      this.updateables[i].remove();
    }
    for (const mesh of this.detailMeshes) {
      collider.remove(mesh.uuid);
    }
    if (this.skyways) this.context.skyways!.release(this.skyways);
    this.planned?.remove();
    for (const t of this.towers) t.remove();
    this.furniture?.remove();
  }
  update(k: number): void {
    this.planned?.update();
    for (const t of this.towers) t.update();
    this.furniture?.update();
    this.showFrames();
    for (let i = 0; i < this.updateables.length; i++) {
      this.updateables[i].update(k);
    }
  }
}

// one face of a billboard; its switcher knows what it shows now
export interface Billboard {
  sign: SignObject;
  yaw: number;
  switcher: { current: number } | null;
}

// The light a sign spills (signLight.ts): a soft disc a little in front of its
// face (round a blade, which faces both ways), as wide as the sign and a bit;
// its art's mean colour, as bright as the sign is drawn, less for small signs.
const SPILL = 1.6;
function signLight(o: SignObject, art: AdArt): number[] {
  const size = Math.max(o.width, o.height);
  const radius = Math.min(3 + 0.9 * size, 40);
  const out = o.mount == 'blade' ? 0 : radius * 0.35;
  // a company's letters keep the roof and wall behind them dark enough to read
  const dim = o.mount == 'logo' ? 0.1 : 1;
  const k = SPILL * art.gain * dim * Math.min(1, (o.width * o.height) / 12);
  return [
    o.x + Math.sin(o.yaw) * out,
    o.z + Math.cos(o.yaw) * out,
    radius,
    o.y,
    art.light[0] * k,
    art.light[1] * k,
    art.light[2] * k,
    ...UNBOUNDED,
  ];
}

// a hologram's, on the walls and roofs round it
function hologramLight(o: HologramObject): number[] {
  const art = AD_ATLASES[o.atlas].entries[o.art];
  const k = SPILL * art.gain * 0.3;
  return [o.x, o.z, 45, o.y + o.lift + o.height * 0.4, ...art.light.map((c) => c * k), ...UNBOUNDED];
}

// the steel of roof sign frames: one unit box, one dark painted steel
let frameShared: { geometry: BoxGeometry; material: MeshStandardMaterial } | null = null;
function frameParts() {
  frameShared ??= {
    geometry: new BoxGeometry(1, 1, 1),
    material: frameMaterial(),
  };
  return frameShared;
}
// fades with its building's props; instanceData: the building's place
function frameMaterial() {
  const material = new MeshStandardMaterial({ color: 0x23272e, roughness: 0.55, metalness: 0.6 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 instanceData;\nflat varying vec2 vShow;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float away = distance(cameraPosition.xz, instanceData.xy) / instanceData.z;
        vShow = vec2(0., ${band(PROP_BAND, 'away')});`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SHOW_GLSL)
      .replace('#include <map_fragment>', 'if (hidden()) discard;');
  };
  material.customProgramCacheKey = () => 'roof-sign-frames';
  return material;
}
const _euler = new Euler();

// A planned building: an instance of the near, far or distant geometry of its
// catalogue plan, switched with the camera's distance, and a collision proxy.
// What a switch adds or drops has faded out there (PROP_BAND, TRIM_BAND in
// rendering/fade.ts), so nobody sees it.
export const NEAR = 350; // detail 1 inside this distance from the lot centre
const FAR = 380; // back to detail 0 beyond this one
export const DISTANT_MARGIN = 60; // detail -1 beyond kit.distant, back to 0 this much nearer
class PlannedInstance {
  handle: InstanceHandle;
  detail: BuildingDetail;
  matrix = new Matrix4();
  proxy: SingleMesh;
  constructor(
    readonly o: Placed,
    readonly context: WorldContext,
  ) {
    const kit = context.planned!;
    _position.set(o.x, 0, o.z);
    _rotation.setFromAxisAngle(_up, (o.rotation * Math.PI) / 180);
    _scale.set(1, 1, 1);
    this.matrix.compose(_position, _rotation, _scale);
    const d = this.distance() / kit.detailScale;
    this.detail = d < NEAR ? 1 : d > kit.distant ? -1 : 0;
    this.handle = context.instances.add(kit.geometry(o, this.detail), kit.material, this.matrix, o.variation);
    this.proxy = new Mesh(kit.collision(o), kit.material);
    this.proxy.matrixAutoUpdate = false;
    this.proxy.matrix.copy(this.matrix);
    this.proxy.matrixWorld.copy(this.matrix);
    context.collider.add(this.proxy);
  }
  distance(): number {
    const p = this.context.player.camera.position;
    return Math.hypot(p.x - this.o.x, p.z - this.o.z);
  }
  update(): void {
    const d = this.distance() / this.context.planned!.detailScale;
    const { distant } = this.context.planned!;
    let want = this.detail;
    if (d < NEAR) want = 1;
    else if (d > distant) want = -1;
    else if ((want === 1 && d > FAR) || (want === -1 && d < distant - DISTANT_MARGIN)) want = 0;
    const { instances, planned } = this.context;
    if (want === this.detail || !planned!.ready(this.o, want)) return;
    instances.remove(this.handle);
    this.detail = want;
    this.handle = instances.add(
      planned!.geometry(this.o, want),
      planned!.material,
      this.matrix,
      this.o.variation,
    );
  }
  remove(): void {
    this.context.instances.remove(this.handle);
    this.context.collider.remove(this.proxy.uuid);
  }
}

// Emitted light grows with a sign's area, so big signs glow far harder under
// the bloom than small ones at the same intensity. Scale intensity gently by
// size, so a 300-unit banner and a small neon sign read at a similar glow.
const SIGN_REFERENCE_AREA = 40 * 40;
export function signSizeGain(width: number, height: number): number {
  // gentle: big screens should still stand out across the skyline
  return Math.min(Math.max((SIGN_REFERENCE_AREA / (width * height)) ** 0.2, 0.6), 1.2);
}

interface Updateable {
  update(k: number): void;
  remove(): void;
}

const _matrix = new Matrix4();
const _position = new Vector3();
const _rotation = new Quaternion();
const _scale = new Vector3();
const _up = new Vector3(0, 1, 0);

// A screen that cycles its art, wiping from one ad to the next (the sign
// shader animates the wipe). It only picks art of the same shape, so the sign
// keeps its size on the wall.
class SignSwitcher implements Updateable {
  handle: InstanceHandle;
  context: WorldContext;
  sign: SignObject;
  choices: number[]; // art indices with the sign's aspect
  entries: AdArt[];
  current: number;
  counter: number;
  random: Random;
  sizeGain: number;

  constructor(o: SignObject, handle: InstanceHandle, context: WorldContext) {
    this.handle = handle;
    this.context = context;
    this.sign = o;
    const entries = AD_ATLASES[o.atlas].entries;
    const aspect = entries[o.art].aspect;
    this.entries = entries;
    this.choices = entries.flatMap((e, i) => (Math.abs(e.aspect / aspect - 1) < 0.03 ? [i] : []));
    this.current = o.art;
    this.sizeGain = signSizeGain(o.width, o.height);
    this.counter = o.counter;
    this.random = hashRandom(context.seed, o.x, o.z, 'sign-switch');
  }
  update(k: number): void {
    this.counter += k;
    if (this.counter > this.sign.interval) {
      this.counter = 0;
      const from = this.entries[this.current];
      this.current = this.choices[Math.floor(this.random() * this.choices.length)];
      const art = this.entries[this.current];
      const { instances, time } = this.context;
      const phase = this.sign.counter / this.sign.interval;
      const aspect = this.sign.width / this.sign.height;
      instances.setData(
        this.handle,
        signData(art, aspect, this.sign.effect, phase, from, time.value, from.gain * this.sizeGain),
      );
      instances.setBrightness(this.handle, art.gain * this.sizeGain);
    }
  }
  // the instance itself is freed with the block's other instances
  remove(): void {}
}

export { GeneratorItem_CityBlock };
