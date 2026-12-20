// Not placed anywhere yet: the old city projected these over its roofs, and
// the planned city's towers are to get them next (docs/HANDOFF.md). Placing
// one needs hologramMaterial and beamMaterial (src/rendering/hologram.ts)
// registered in AssetManager as hologram_posters, hologram_screens, hologram_beam.

import { Mesh } from 'three';
import type { HologramObject } from '../generation/holograms.ts';
import { AD_ATLASES } from '../rendering/adArt.ts';
import { beamGeometry, figureGeometry } from '../rendering/hologram.ts';
import type { WorldContext } from './WorldContext.ts';

// A hologram projection: the figure turns about its upright axis to face the
// camera (it is flat); the beam is round, so it stays put.
export class Hologram {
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
