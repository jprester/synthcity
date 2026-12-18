// Architecture lab: one generated tower on a test lot, framed by repeatable
// camera poses, in place of the streaming city (?scene=architecture-lab).
//
// The lab reuses the game's renderer, environment, lights, weather and
// post-processing; Game skips the city block and district light generators.
// It adds the city's ground tiles and roads around the lot for scale and
// reflections, seeded context towers, and a few street-level lights that
// stand in for the district lights. Camera poses are separate from world
// generation: they only read the plan's bounds.

import { Matrix4, Mesh, PointLight, Vector3 } from 'three';
import type { BufferGeometry, Material, Scene, Texture } from 'three';
import { generateBuildingPlan, type BuildingPlan, type PlanOverrides } from '../generation/buildingPlan.ts';
import { CELL_SIZE, CITY_BLOCK_SIZE, ROAD_WIDTH } from '../generation/world.ts';
import { hashFloat, type Seed } from '../hash.ts';
import { createFacadeMaterial, type FacadeMaterial } from '../rendering/facade.ts';
import type { LabSettings, LabView, StartView } from '../settings.ts';
import { buildBuildingGeometry } from './BuildingKit.ts';
import type { FamilyName } from '../generation/buildingFamilies.ts';
import { loadArchitectureTextures, type ArchitectureTextures } from './PlannedKit.ts';
import type { InstanceHandle, InstancesLike } from './WorldContext.ts';
import type { RoadKit } from './RoadKit.ts';

export type LabTextures = ArchitectureTextures;
// Loads the lab's textures (the same as the city's planned buildings).
export const loadLabTextures = loadArchitectureTextures;

// a camera pose in world units, degrees
export interface LabPose extends StartView {
  alt: number;
  yaw: number;
  pitch: number;
  fov: number;
}

export interface LabContext {
  scene: Scene;
  seed: Seed;
  settings: LabSettings;
  textures: LabTextures;
  environment: Texture;
  time: { value: number };
  night: boolean;
  instances: InstancesLike;
  ground: { geometry: BufferGeometry; material: Material };
  roads?: RoadKit;
  legacy?: { geometry: BufferGeometry; material: Material };
}

// The test lot: the city block of cell (0, 0), less its sidewalks.
export const LAB_LOT = {
  x: CITY_BLOCK_SIZE / 2,
  z: CITY_BLOCK_SIZE / 2,
  width: CITY_BLOCK_SIZE - 16,
  depth: CITY_BLOCK_SIZE - 16,
};

export class ArchitectureLab {
  plan!: BuildingPlan;
  hero: Mesh | null = null;
  readonly material: FacadeMaterial;
  readonly context: Mesh[] = [];
  readonly neighbours: { family: FamilyName; plan: BuildingPlan; x: number }[] = [];
  readonly lights: PointLight[] = [];
  readonly handles: InstanceHandle[] = [];
  overrides: PlanOverrides;
  detail = 1;

  constructor(readonly lab: LabContext) {
    const { settings } = lab;
    this.material = createFacadeMaterial(
      { ...lab.textures, environment: lab.environment },
      lab.time,
      lab.night,
    );
    const f = this.material.facade;
    if (settings.occupancy !== undefined) f.occupancy.value = settings.occupancy;
    if (settings.interiorDepth !== undefined) f.interiorDepth.value = settings.interiorDepth;
    if (settings.windowGain !== undefined) f.windowGain.value = settings.windowGain;
    if (settings.detail !== undefined) f.detail.value = settings.detail;
    if (settings.debug) {
      f.debug.value = { role: 1, aperture: 2, emission: 3, room: 4, occupancy: 5 }[settings.debug];
    }
    this.overrides = {
      floors: settings.floors,
      bayPitch: settings.bayPitch,
      recess: settings.recess,
      silhouette: settings.silhouette,
    };
    this.buildGround();
    this.buildHero();
    if (settings.view === 'trio') this.buildTrio();
    if (settings.context) this.buildContext();
    this.buildLights();
  }

  // Regenerates the hero tower (structural changes from the dev panel).
  rebuild(overrides: PlanOverrides = this.overrides): void {
    this.overrides = overrides;
    if (this.hero) {
      this.lab.scene.remove(this.hero);
      this.hero.geometry.dispose();
    }
    this.buildHero();
  }

  buildHero(): void {
    const { seed, settings } = this.lab;
    this.plan = generateBuildingPlan({
      seed,
      lotX: LAB_LOT.x,
      lotZ: LAB_LOT.z,
      width: LAB_LOT.width,
      depth: LAB_LOT.depth,
      family: settings.family,
      overrides: this.overrides,
    });
    if (settings.reference === 'legacy' && this.lab.legacy) {
      this.hero = this.legacyReference(this.lab.legacy);
    } else {
      this.hero = new Mesh(buildBuildingGeometry(this.plan, this.detail), this.material);
    }
    this.hero.position.set(LAB_LOT.x, 0, LAB_LOT.z);
    this.hero.name = 'lab-hero';
    this.lab.scene.add(this.hero);
  }

  // An existing city tower fitted to the plan's shaft and height (A/B).
  legacyReference({ geometry, material }: { geometry: BufferGeometry; material: Material }): Mesh {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const section = this.plan.tiers.find((t) => t.kind === 'section')!;
    const w = section.rect.x1 - section.rect.x0;
    const d = section.rect.z1 - section.rect.z0;
    const top = Math.max(...this.plan.tiers.map((t) => t.y1));
    const mesh = new Mesh(geometry, material);
    const s = Math.min(w / (box.max.x - box.min.x), d / (box.max.z - box.min.z));
    mesh.scale.set(s, top / (box.max.y - box.min.y), s);
    return mesh;
  }

  buildGround(): void {
    const { ground, instances, roads } = this.lab;
    const matrix = new Matrix4();
    for (let i = -4; i <= 4; i++) {
      for (let j = -4; j <= 4; j++) {
        const x = i * CELL_SIZE;
        const z = j * CELL_SIZE;
        matrix.makeRotationX(-Math.PI / 2).setPosition(x + CITY_BLOCK_SIZE / 2, 0, z + CITY_BLOCK_SIZE / 2);
        this.handles.push(instances.add(ground.geometry, ground.material, matrix));
        roads?.add(x, z, this.handles, []);
      }
    }
  }

  // Seeded towers on the surrounding blocks, lower than the hero, facing
  // assorted directions. The far ring drops fins and rooftop plant.
  buildContext(): void {
    const { seed, settings } = this.lab;
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) {
        if (i === 0 && j === 0) continue;
        // the comparison row: its lots, and an open view from the street in front
        if (this.neighbours.length > 0 && (j > 0 || (j === 0 && Math.abs(i) <= 2))) continue;
        const x = i * CELL_SIZE + CITY_BLOCK_SIZE / 2;
        const z = j * CELL_SIZE + CITY_BLOCK_SIZE / 2;
        const ring = Math.max(Math.abs(i), Math.abs(j));
        const plan = generateBuildingPlan({
          seed,
          lotX: x,
          lotZ: z,
          width: LAB_LOT.width,
          depth: LAB_LOT.depth,
          // a landmark among ordinary blocks, not among its own kind
          family: ['megatower', 'monolith', 'machine', 'drum', 'galleria'].includes(settings.family)
            ? 'office'
            : settings.family,
          overrides: {
            floors:
              settings.family === 'walkup' || settings.family === 'arcade'
                ? 2 + Math.floor(hashFloat(seed, x, z, 'lab-context-floors') * 5)
                : settings.family === 'cluster' || settings.family === 'hybrid'
                  ? 6 + Math.floor(hashFloat(seed, x, z, 'lab-context-floors') * 12)
                  : 8 + Math.floor(hashFloat(seed, x, z, 'lab-context-floors') * (ring === 1 ? 18 : 26)),
          },
        });
        const mesh = new Mesh(buildBuildingGeometry(plan, ring === 1 ? 1 : 0), this.material);
        mesh.position.set(x, 0, z);
        mesh.rotation.y = (Math.floor(hashFloat(seed, x, z, 'lab-context-turn') * 4) * Math.PI) / 2;
        // face the hero more often than not
        if (hashFloat(seed, x, z, 'lab-context-face') < 0.6) mesh.rotation.y = Math.atan2(-i, -j);
        mesh.rotation.y = Math.round(mesh.rotation.y / (Math.PI / 2)) * (Math.PI / 2);
        this.context.push(mesh);
        this.lab.scene.add(mesh);
      }
    }
  }

  // The comparison row: the other two families on the lots either side of
  // the hero, fronts to the same street (industrial, corporate, residential).
  buildTrio(): void {
    const { seed, settings } = this.lab;
    const order: FamilyName[] = ['industrial', 'corporate', 'residential'];
    // a newer family as hero stands between corporate and residential
    const others = order.includes(settings.family)
      ? order.filter((f) => f !== settings.family)
      : (['corporate', 'residential'] as FamilyName[]);
    const slots =
      settings.family === 'industrial' ? [1, 2] : settings.family === 'residential' ? [-2, -1] : [-1, 1];
    others.forEach((family, k) => {
      const x = slots[k] * CELL_SIZE + CITY_BLOCK_SIZE / 2;
      const plan = generateBuildingPlan({
        seed,
        lotX: x,
        lotZ: LAB_LOT.z,
        width: LAB_LOT.width,
        depth: LAB_LOT.depth,
        family,
      });
      const mesh = new Mesh(buildBuildingGeometry(plan, this.detail), this.material);
      mesh.position.set(x, 0, LAB_LOT.z);
      mesh.name = 'lab-' + family;
      this.neighbours.push({ family, plan, x });
      this.context.push(mesh);
      this.lab.scene.add(mesh);
    });
  }

  // District lights as the city places them: coloured point lights 100 m up
  // over district edges a few blocks away (intensity 100, decay 1).
  buildLights(): void {
    if (!this.lab.night) return;
    const { seed } = this.lab;
    const spots: [number, number][] = [
      [-2, 2],
      [2, 2],
      [2, -2],
      [-2, -1],
    ];
    spots.forEach(([i, j], k) => {
      const hue = 0.5 + 0.5 * hashFloat(seed, i, j, 'lab-light-hue');
      const light = new PointLight(0xffffff, 100, 2000);
      light.decay = 1;
      light.color.setHSL(hue, 1, 0.5);
      // over road crossings, clear of the context towers' walls
      light.position.set(i * CELL_SIZE * 2 - ROAD_WIDTH / 2, 100, j * CELL_SIZE * 2 - ROAD_WIDTH / 2);
      light.name = 'lab-light-' + k;
      this.lights.push(light);
      this.lab.scene.add(light);
    });
  }

  // Camera poses framed on the tower's bounds (world units, degrees).
  pose(view: LabView): LabPose {
    const plan = this.plan;
    const ox = LAB_LOT.x;
    const oz = LAB_LOT.z;
    const top = plan.bounds.y1;
    const look = (from: Vector3, at: Vector3, fov: number): LabPose => {
      const d = at.clone().sub(from);
      return {
        x: from.x,
        z: from.z,
        alt: from.y,
        yaw: (Math.atan2(d.x, d.z) * 180) / Math.PI,
        pitch: (Math.atan2(d.y, Math.hypot(d.x, d.z)) * 180) / Math.PI,
        fov,
      };
    };
    const sections = plan.tiers.filter((t) => t.kind === 'section');
    switch (view) {
      case 'detail': {
        // close to the first office section's front, oblique, a few floors up
        const run =
          plan.runs.find((r) => r.face === 0 && r.tier === sections[0]?.id) ??
          plan.runs.find((r) => r.face === 0);
        if (!run) return this.pose('street');
        const s = plan.tiers[run.tier];
        const floor = Math.min(3, s.floors - 1);
        const y = s.y0 + (floor + 0.55) * s.floorHeight;
        const u = run.margin + run.pitch * Math.floor(run.bays * 0.4);
        const at = new Vector3(ox + run.origin[0] + u, y + 0.4, oz + run.origin[2]);
        const from = at.clone().add(new Vector3(-6.5, 0.3, 9.5));
        return look(from, at, 50);
      }
      case 'street': {
        // across the street from the entrance, eye level, looking up
        // the far sidewalk, across the road from the lot
        const from = new Vector3(ox + plan.bounds.x0 * 0.55, 1.7, oz + CITY_BLOCK_SIZE / 2 + ROAD_WIDTH + 3);
        const at = new Vector3(ox + plan.entrance.u + plan.bounds.x0 * 0.2, 34, oz + plan.bounds.z1 * 0.4);
        return look(from, at, 66);
      }
      case 'skyline': {
        const distance = Math.max(480, top * 2.4);
        const a = (35 * Math.PI) / 180;
        const from = new Vector3(ox + Math.sin(a) * distance, top * 0.72, oz + Math.cos(a) * distance);
        return look(from, new Vector3(ox, top * 0.46, oz), 40);
      }
      case 'trio': {
        // across the street, far enough back to hold the row of three lots
        const xs = [ox, ...this.neighbours.map((n) => n.x)];
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const tallest = Math.max(top, ...this.neighbours.map((n) => n.plan.bounds.y1));
        const distance = Math.max(300, tallest * 1.05);
        const from = new Vector3(cx + 30, 22, oz + distance);
        return look(from, new Vector3(cx, tallest * 0.38, oz), 52);
      }
      case 'roof': {
        // above the lower blade's plant deck, the crown beyond it
        const area = (r: { x0: number; x1: number; z0: number; z1: number }) => (r.x1 - r.x0) * (r.z1 - r.z0);
        const deck =
          plan.family === 'corporate'
            ? plan.decks.reduce(
                (a, b) =>
                  b.tier !== plan.tiers[0].id && b.y > a.y && plan.tiers[b.tier].stack === 2 ? b : a,
                plan.decks[0],
              )
            : // the largest roof above the street
              plan.decks
                .filter((d) => d.y > 12)
                .reduce((a, b) => (a.y <= 12 || area(b.rect) > area(a.rect) ? b : a), plan.decks[0]);
        const r = deck.rect;
        const cx = (r.x0 + r.x1) / 2;
        const cz = (r.z0 + r.z1) / 2;
        const side = cx > 0 ? 1 : -1;
        const from = new Vector3(ox + cx + side * 34, deck.y + 30, oz + r.z1 + 26);
        const at = new Vector3(ox + cx - side * 4, deck.y + 4, oz + cz);
        return look(from, at, 58);
      }
    }
  }

  // stats overlay line
  info(): string {
    const p = this.plan;
    const top = Math.round(p.bounds.y1);
    const floors = p.floors.length;
    return `lab: ${p.family} ${p.silhouette} ${floors} floors ${top} m, bay ${p.bayPitch.toFixed(2)} m, seed ${String(p.seed)}`;
  }

  dispose(): void {
    for (const mesh of [this.hero, ...this.context]) {
      if (!mesh) continue;
      this.lab.scene.remove(mesh);
      if (mesh.geometry !== this.lab.legacy?.geometry) mesh.geometry.dispose();
    }
    for (const light of this.lights) this.lab.scene.remove(light);
    for (const handle of this.handles) this.lab.instances.remove(handle);
    this.material.dispose();
  }
}
