import { UNBOUNDED } from '../rendering/signLight.ts';
import {
  BoxGeometry,
  BufferGeometry,
  Euler,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';

import { hashFloat, hashRandom } from '../hash.ts';
import type { Random } from '../hash.ts';
import { AD_ATLASES, AD_MATERIALS, SIGN_MODELS, signData } from '../rendering/adArt.ts';
import type { AdArt } from '../rendering/adArt.ts';
import { generateBlock } from '../generation/cityBlock.ts';
import { generatePlannedBlock, type PlannedBuildingObject } from '../generation/cityPlan.ts';
import type { PlanLight, PlanPlume } from '../generation/planContext.ts';
import { windowBrightness } from '../generation/buildingDetails.ts';
import { DISTRICT_STYLES, districtKindAt } from '../generation/districts.ts';
import { generateHybridBlock, insideTower, type TowerObject } from '../generation/hybridCity.ts';
import type { SmokeObject, SpotlightObject, TopperObject } from '../generation/cityBlock.ts';
import { roofFrame } from '../generation/signs.ts';
import type { SignObject } from '../generation/signs.ts';
import type { HologramObject } from '../generation/holograms.ts';
import { beamGeometry, figureGeometry } from '../rendering/hologram.ts';
import type { GeneratorItem } from './Generator.ts';
import { BlockFurniture } from './StreetFurnitureKit.ts';
import type { InstanceHandle, WorldContext } from './WorldContext.ts';
import type { Material } from 'three';

// a mesh with one material
type SingleMesh = Mesh<BufferGeometry, Material>;

// Builds one city block from generateBlock's data.
//
// Buildings, storefronts, ground and wall signs are drawn through the shared
// InstancePool. Buildings and storefronts still have an off-scene Mesh that
// holds their transform and serves as the collision proxy. Decorations are
// ordinary scene meshes.
//
class GeneratorItem_CityBlock implements GeneratorItem {
  x: number;
  z: number;
  context: WorldContext;
  meshes: SingleMesh[] = []; // ground; no collision
  meshesCollid: SingleMesh[] = []; // buildings and storefronts; collision proxies
  updateables: Updateable[] = [];
  instances: InstanceHandle[] = [];
  detailMeshes: SingleMesh[] = []; // rooftop and architectural collision proxies
  planned: PlannedInstance | null = null;
  furniture: BlockFurniture | null = null;
  frames: Matrix4[] = []; // roof sign frame members, drawn while the block is near
  frameHandles: InstanceHandle[] = [];
  lights: number[] = []; // the signs' spill (signLight.ts), LIGHT_FLOATS each
  lightHandle = 0;
  lampHandle = 0;
  plumeHandle = 0;

  constructor(x: number, z: number, context: WorldContext) {
    this.x = x;
    this.z = z;
    this.context = context;
    if (context.planned) {
      this.buildPlanned();
      return;
    }

    const { assets, collider } = context;
    const district = context.original ? 'mixed' : districtKindAt(context.noise, x, z);
    const brightness = new Map<SingleMesh, number>();
    const objects = generateBlock({
      seed: context.seed,
      noise: context.noise,
      x,
      z,
      architecture: !!context.architecture,
      spotLights: context.spotLights,
      style: context.original ? DISTRICT_STYLES.mixed : undefined, // the original generator's mix everywhere
    });
    const occupiedRoofs = new Set(
      objects
        .filter((o) => o.kind === 'topper' || o.kind === 'spotlight' || o.kind === 'hologram')
        .map((o) => `${o.x},${o.z}`),
    );

    // create in the generated order (it breaks ties in render sorting for
    // the decorations)
    for (const o of objects) {
      switch (o.kind) {
        case 'structure': {
          const mesh = context.architecture!.build(o);
          this.detailMeshes.push(mesh);
          brightness.set(mesh, o.variation);
          break;
        }
        case 'building': {
          const mesh = new Mesh(assets.getModel(o.model), assets.getMaterial(o.material));
          mesh.position.set(o.x, 0, o.z);
          mesh.scale.set(1, o.scaleY, 1);
          mesh.rotateY((o.rotation * Math.PI) / 180);
          this.meshesCollid.push(mesh);
          brightness.set(mesh, windowBrightness(context.seed, o.x, o.z, district));
          // extra parts in other materials (the commercial towers' beacons)
          if (o.parts) {
            mesh.updateMatrixWorld();
            for (const part of o.parts) {
              this.instances.push(
                context.instances.add(
                  assets.getModel(part.model),
                  assets.getMaterial(part.material),
                  mesh.matrixWorld,
                ),
              );
            }
          }
          if (context.rooftops && !occupiedRoofs.has(`${o.x},${o.z}`)) {
            this.detailMeshes.push(...context.rooftops.build(o, mesh.geometry, district));
          }
          break;
        }
        case 'storefront': {
          const mesh = new Mesh(assets.getModel(o.model), assets.getMaterial(o.material));
          mesh.position.set(o.x, 0, o.z);
          this.meshesCollid.push(mesh);
          break;
        }
        case 'lightbars': {
          // like the original tower ad: building position and height, rotation negated
          const holder = new Object3D();
          holder.position.set(o.x, 0, o.z);
          holder.scale.set(1, o.scaleY, 1);
          holder.rotateY((-o.rotation * Math.PI) / 180);
          holder.updateMatrixWorld();
          this.instances.push(
            context.instances.add(
              assets.getModel(o.model),
              assets.getMaterial(o.material),
              holder.matrixWorld,
            ),
          );
          break;
        }
        case 'ground': {
          const mesh = new Mesh(assets.getModel(o.model), assets.getMaterial(o.material));
          mesh.rotateX(-Math.PI / 2);
          mesh.position.set(o.x, 0, o.z);
          this.meshes.push(mesh);
          break;
        }
        case 'sign':
          this.addSign(o);
          break;
        case 'topper':
          this.updateables.push(new Topper(o, context));
          break;
        case 'hologram':
          this.updateables.push(new Hologram(o, context));
          break;
        case 'smoke':
          this.updateables.push(new Smoke(o, context));
          break;
        case 'spotlight':
          this.updateables.push(new Spotlight(o, context));
          break;
      }
    }

    // draw ground and buildings as instances
    for (const mesh of [...this.meshes, ...this.meshesCollid, ...this.detailMeshes]) {
      mesh.updateMatrixWorld();
      this.instances.push(
        context.instances.add(mesh.geometry, mesh.material, mesh.matrixWorld, brightness.get(mesh)),
      );
    }
    context.roads?.add(x, z, this.instances, this.detailMeshes);
    // buildings collide
    for (const mesh of [...this.meshesCollid, ...this.detailMeshes]) {
      collider.add(mesh);
    }
  }
  // SynthCity 2.0: the block's planned building as an instance of its
  // catalogue geometry, the ground and the signs.
  buildPlanned(): void {
    const { x, z, context } = this;
    const kit = context.planned!;
    const generate = context.hybrid ? generateHybridBlock : generatePlannedBlock;
    const objects = generate(context.seed, context.noise, x, z, (e) => kit.plan(e));
    const towers = objects.filter((o) => o.kind === 'tower');
    if (context.furniture)
      this.furniture = new BlockFurniture(
        x,
        z,
        context,
        objects.filter((o) => o.kind !== 'tower'),
      );
    for (const o of objects) {
      switch (o.kind) {
        case 'planned':
          this.planned = new PlannedInstance(o, context);
          this.addPlanLights(kit.plan(o).lights, o);
          this.addPlumes(kit.plan(o).plumes, o, towers);
          break;
        case 'tower':
          this.addTower(o);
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
    this.showFrames();
    if (context.signLights) this.lightHandle = context.signLights.add(new Float32Array(this.lights));
    // the roads draw themselves; their solid parts collide
    context.roads?.add(x, z, this.instances, this.detailMeshes);
    for (const mesh of this.detailMeshes) context.collider.add(mesh);
  }

  // a tower of the older models in a hybrid block
  addTower(o: TowerObject): void {
    const { assets, instances, seed, noise } = this.context;
    const mesh = new Mesh(assets.getModel(o.model), assets.getMaterial(o.material));
    mesh.position.set(o.x, 0, o.z);
    mesh.scale.set(o.scale, o.scaleY, o.scale);
    mesh.rotateY((o.rotation * Math.PI) / 180);
    mesh.updateMatrixWorld();
    const brightness = windowBrightness(seed, o.x, o.z, districtKindAt(noise, this.x, this.z));
    this.instances.push(instances.add(mesh.geometry, mesh.material, mesh.matrixWorld, brightness));
    if (o.beacons)
      this.instances.push(
        instances.add(assets.getModel(o.beacons), assets.getMaterial('beacon_red'), mesh.matrixWorld),
      );
    this.detailMeshes.push(mesh); // collides
  }

  // the pools of light under a building's rooftop lamps
  addPlanLights(lights: readonly PlanLight[], o: PlannedBuildingObject): void {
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
    this.lampHandle = this.context.lampLights.add(new Float32Array(out));
  }

  // the steam and smoke off its roofs
  addPlumes(plumes: readonly PlanPlume[], o: PlannedBuildingObject, towers: readonly TowerObject[]): void {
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
    this.plumeHandle = this.context.plumes.add(new Float32Array(out));
  }

  // A sign: an instance of the atlas's single-sided sign quad, its art as
  // instance data. A blade sign (sticking out of the wall) is two quads back to
  // back, so it reads correctly from both sides of the street.
  addSign(o: SignObject): void {
    const { assets, instances } = this.context;
    const art = AD_ATLASES[o.atlas].entries[o.art];
    const faces = o.mount == 'blade' ? [o.yaw, o.yaw + Math.PI] : [o.yaw];
    this.lights.push(...signLight(o, art));
    for (const yaw of faces) {
      _position.set(o.x, o.y, o.z);
      _rotation.setFromAxisAngle(_up, yaw);
      _scale.set(o.width, o.height, 1);
      _matrix.compose(_position, _rotation, _scale);
      const handle = instances.add(
        assets.getModel(SIGN_MODELS[o.atlas]),
        assets.getMaterial(AD_MATERIALS[o.atlas]),
        _matrix,
        art.gain * signSizeGain(o.width, o.height),
        signData(art, o.width / o.height, o.effect, o.counter / o.interval),
      );
      this.instances.push(handle);
      if (o.switches) this.updateables.push(new SignSwitcher(o, handle, this.context));
    }
  }

  // the roof sign frames: only near (with the building's near geometry)
  showFrames(): void {
    const near = this.planned?.detail === 1;
    if (near === this.frameHandles.length > 0 || this.frames.length === 0) return;
    const { instances } = this.context;
    if (near) {
      const { geometry, material } = frameParts();
      for (const m of this.frames) this.frameHandles.push(instances.add(geometry, material, m));
    } else {
      for (const h of this.frameHandles) instances.remove(h);
      this.frameHandles = [];
    }
  }

  remove(): void {
    const { collider, instances } = this.context;
    for (const h of this.frameHandles) instances.remove(h);
    if (this.lightHandle) this.context.signLights?.remove(this.lightHandle);
    if (this.lampHandle) this.context.lampLights?.remove(this.lampHandle);
    if (this.plumeHandle) this.context.plumes?.remove(this.plumeHandle);
    for (let i = 0; i < this.instances.length; i++) {
      instances.remove(this.instances[i]);
    }
    for (let i = 0; i < this.updateables.length; i++) {
      this.updateables[i].remove();
    }
    for (const mesh of [...this.meshesCollid, ...this.detailMeshes]) {
      collider.remove(mesh.uuid);
    }
    this.planned?.remove();
    this.furniture?.remove();
  }
  update(k: number): void {
    this.planned?.update();
    this.furniture?.update();
    this.showFrames();
    for (let i = 0; i < this.updateables.length; i++) {
      this.updateables[i].update(k);
    }
  }
}

// The light a sign spills (signLight.ts): a soft disc a little in front of its
// face (round a blade, which faces both ways), as wide as the sign and a bit;
// its art's mean colour, as bright as the sign is drawn, less for small signs.
const SPILL = 1.6;
function signLight(o: SignObject, art: AdArt): number[] {
  const size = Math.max(o.width, o.height);
  const radius = Math.min(3 + 0.9 * size, 40);
  const out = o.mount == 'blade' ? 0 : radius * 0.35;
  const k = SPILL * art.gain * Math.min(1, (o.width * o.height) / 12);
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

// the steel of roof sign frames: one unit box, one dark painted steel
let frameShared: { geometry: BoxGeometry; material: MeshStandardMaterial } | null = null;
function frameParts() {
  frameShared ??= {
    geometry: new BoxGeometry(1, 1, 1),
    material: new MeshStandardMaterial({ color: 0x23272e, roughness: 0.55, metalness: 0.6 }),
  };
  return frameShared;
}
const _euler = new Euler();

// A planned building: an instance of the near or far geometry of its
// catalogue plan, switched with the camera's distance, and a collision proxy.
const NEAR = 260; // detail 1 inside this distance from the lot centre
const FAR = 320; // back to detail 0 beyond this one
class PlannedInstance {
  handle: InstanceHandle;
  detail: 0 | 1;
  matrix = new Matrix4();
  proxy: SingleMesh;
  constructor(
    readonly o: PlannedBuildingObject,
    readonly context: WorldContext,
  ) {
    const kit = context.planned!;
    _position.set(o.x, 0, o.z);
    _rotation.setFromAxisAngle(_up, (o.rotation * Math.PI) / 180);
    _scale.set(1, 1, 1);
    this.matrix.compose(_position, _rotation, _scale);
    this.detail = this.distance() < NEAR * kit.detailScale ? 1 : 0;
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
    const want: 0 | 1 = d < NEAR ? 1 : d > FAR ? 0 : this.detail;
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

// building decorations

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

abstract class Decoration implements Updateable {
  context: WorldContext;
  mesh: Mesh;

  constructor(context: WorldContext, mesh: Mesh) {
    this.context = context;
    this.mesh = mesh;
    context.scene.add(mesh);
  }
  remove(): void {
    this.context.scene.remove(this.mesh);
  }
  abstract update(k: number): void;
}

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

// A hologram projection: the figure turns about its upright axis to face the
// camera (it is flat); the beam is round, so it stays put.
class Hologram implements Updateable {
  context: WorldContext;
  figure: Mesh;
  beam: Mesh;

  constructor(o: HologramObject, context: WorldContext) {
    this.context = context;
    const { assets, scene } = context;
    const art = AD_ATLASES[o.atlas].entries[o.art];
    this.figure = new Mesh(
      figureGeometry(art.uv, o.hue, o.phase, o.height, art.gain),
      assets.getMaterial('hologram_' + o.atlas),
    );
    this.figure.position.set(o.x, o.y + o.lift, o.z);
    this.figure.scale.set(o.width, o.height, 1);
    // the beam rises into the figure, at most 50 units across
    const beamHeight = o.lift + o.height * 0.25;
    const beamWidth = Math.min(o.width * 0.7, 50);
    this.beam = new Mesh(beamGeometry(o.hue, o.phase, beamHeight), assets.getMaterial('hologram_beam'));
    this.beam.position.set(o.x, o.y, o.z);
    this.beam.scale.set(beamWidth, beamHeight, beamWidth);
    scene.add(this.beam);
    scene.add(this.figure);
  }
  update(): void {
    const camera = this.context.player.camera.position;
    const p = this.figure.position;
    this.figure.rotation.y = Math.atan2(camera.x - p.x, camera.z - p.z);
  }
  remove(): void {
    for (const mesh of [this.figure, this.beam]) {
      this.context.scene.remove(mesh);
      mesh.geometry.dispose();
    }
  }
}

// A spinning rooftop hologram, bobbing gently (hologram shading: AssetManager)
class Topper extends Decoration {
  rdir: number;
  baseY: number;
  rstep: number;

  constructor(o: TopperObject, context: WorldContext) {
    const material = context.assets.getMaterial(o.material.replace('ads_large_', 'hologram_large_'));
    const mesh = new Mesh(context.assets.getModel(o.model), material);
    mesh.position.set(o.x, o.y, o.z);
    mesh.scale.set(o.scale, o.scale, o.scale);
    super(context, mesh);
    this.rdir = o.spin;
    this.baseY = o.y;
    this.rstep = o.spin * 1000; // phase, out of step between toppers
  }
  override update(k: number): void {
    this.mesh.rotation.y = this.mesh.rotation.y + this.rdir * k;
    this.rstep += 0.02 * k;
    this.mesh.position.y = this.baseY + Math.sin(this.rstep) * 2.5;
  }
}

class Smoke extends Decoration {
  rstep: number;

  constructor(o: SmokeObject, context: WorldContext) {
    const mesh = new Mesh(context.assets.getModel(o.model), context.assets.getMaterial(o.material));
    mesh.position.set(o.x, o.y, o.z);
    mesh.scale.set(o.scale, o.scaleY, o.scale);
    super(context, mesh);
    this.rstep = o.phase;
  }
  override update(k: number): void {
    this.rstep += 0.0025 * k;
    this.mesh.lookAt(this.context.player.camera.position);
    this.mesh.rotation.x += Math.cos(this.rstep) * 0.25;
  }
}

class Spotlight extends Decoration {
  rstep: number;

  constructor(o: SpotlightObject, context: WorldContext) {
    const mesh = new Mesh(context.assets.getModel(o.model), context.assets.getMaterial(o.material));
    mesh.position.set(o.x, o.y, o.z);
    mesh.scale.set(o.scale, o.scale, o.scale);
    super(context, mesh);
    this.rstep = o.phase;
  }
  override update(k: number): void {
    this.rstep += 0.01 * k;
    this.mesh.lookAt(this.context.player.camera.position);
    this.mesh.rotation.x += Math.cos(this.rstep) * 0.4;
  }
}

export { GeneratorItem_CityBlock };
