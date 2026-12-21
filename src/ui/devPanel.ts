import { choices, type Quality } from '../graphics.ts';
// Dev tweak panel (lil-gui) for checking effects and environment setups by
// hand. Loaded lazily by Game when enabled: on under `npm run dev`, forced with
// ?gui=1 or ?gui=0.
//
// Changes are live and temporary except for saved graphics preferences. Every control starts from the value the game
// set, so "reset" returns to the art direction; "copy values" puts the current
// values on the clipboard (and the console) to carry over into the code.

import GUI from 'lil-gui';
import { FAMILY_NAMES } from '../generation/buildingFamilies.ts';
import {
  ACESFilmicToneMapping,
  CineonToneMapping,
  LinearToneMapping,
  NoToneMapping,
  ReinhardToneMapping,
} from 'three';
import type { Fog, Material, MeshPhongMaterial, PointLight } from 'three';
import type { AssetManager } from '../classes/AssetManager.ts';
import type { Game } from '../Game.ts';
import { applyLook, LOOK_NAMES, LOOKS, type LookName } from '../rendering/looks.ts';
import { LAB_DEBUG_VIEWS, userSettings, type LabDebugView, type LabView } from '../settings.ts';

const materialsMatching = <M extends Material = MeshPhongMaterial>(
  assets: AssetManager,
  pattern: RegExp,
): M[] =>
  Object.entries(assets.materials)
    .filter(([key]) => pattern.test(key))
    .map(([, material]) => material as M);

// a number property applied to a group of objects, read from the first
function groupProxy<T>(objects: T[], get: (o: T) => number, set: (o: T, v: number) => void) {
  const proxy = { value: objects.length ? get(objects[0]) : 0 };
  return {
    proxy,
    apply: (v: number) => objects.forEach((o) => set(o, v)),
  };
}

export function createDevPanel(game: Game): GUI {
  const gui = new GUI({ title: 'SynthCity dev' });
  const { renderer, scene, assets } = game;

  /*----- launch (reloads the page) -----*/

  const params = new URLSearchParams(window.location.search);
  const launch = {
    seed: String(game.settings.worldSeed),
    mode: userSettings.street ? 'street' : game.settings.mode,
    env: game.environment.name,
    look: game.settings.cinematic ? (userSettings.look ?? 'cinematic') : 'classic',
    rain: game.settings.rain,
    reload() {
      const q = new URLSearchParams(window.location.search);
      q.set('seed', launch.seed);
      q.set('mode', launch.mode === 'street' ? 'freeroam' : launch.mode);
      if (launch.mode === 'street') q.set('street', '1');
      else q.delete('street');
      q.set('env', launch.env);
      q.set('look', launch.look);
      q.set('rain', String(launch.rain));
      q.delete('skip');
      window.location.search = q.toString();
    },
  };
  const launchFolder = gui.addFolder('Launch (reloads)');
  launchFolder.add(launch, 'seed');
  launchFolder.add(
    launch,
    'mode',
    game.settings.lab ? ['drive', 'freeroam'] : ['drive', 'freeroam', 'street'],
  );
  launchFolder.add(launch, 'env', ['night', 'day']);
  launchFolder.add(launch, 'look', ['classic', 'cinematic', ...LOOK_NAMES]).name('night look');
  launchFolder.add(launch, 'rain', 0, 1, 0.05).name('rain (cinematic)');
  launchFolder.add(launch, 'reload').name('reload with these');
  if (params.has('seed')) launchFolder.close();

  /*----- architecture lab -----*/

  const labFolder = game.lab ? createLabFolder(gui, game) : null;

  /*----- simulation -----*/

  const sim = gui.addFolder('Simulation');
  sim.add(game, 'timeScale', 0, 4, 0.05).name('time scale (0 pauses)');
  sim
    .add(game.player, 'camera_fov_to', 30, game.settings.mode === 'drive' ? 70 : 90, 1)
    .name('vertical FOV')
    .listen()
    .onChange((fov: number) => {
      game.player.camera.fov = fov;
      game.player.camera.updateProjectionMatrix();
    });
  if (game.grade) {
    const grade = gui.addFolder('Cinematic Night');
    // switch looks live: every control shows the new look's values
    const looks = { look: userSettings.look ?? 'night' };
    grade
      .add(looks, 'look', LOOK_NAMES)
      .name('look')
      .onChange((name: LookName) => {
        applyLook(game, LOOKS[name]);
        for (const c of gui.controllersRecursive()) c.updateDisplay();
        const q = new URLSearchParams(window.location.search);
        q.set('look', name);
        history.replaceState(null, '', '?' + q.toString());
      });
    for (const key of ['contrast', 'saturation', 'highlights'])
      grade.add(game.grade.uniforms[key], 'value', 0, 2, 0.01).name(key);
    grade.add(game.grade, 'enabled').name('colour grade');
  }
  if (game.rain) {
    const rain = game.rain;
    const weather = gui.addFolder('Weather');
    weather.add(rain, 'amount', 0, 1, 0.01).name('rain');
    weather.add(rain, 'front', 0, 1).name('local front').listen().disable();
    const uniform = (name: string, max: number, step: number, label: string) => {
      const proxy = { value: rain.getUniform(name) };
      weather
        .add(proxy, 'value', 0, max, step)
        .name(label)
        .onChange((v: number) => rain.setUniform(name, v));
    };
    uniform('gain', 6, 0.05, 'streak light');
    uniform('exposure', 0.2, 0.005, 'streak exposure (s)');
    uniform('maxLength', 8, 0.1, 'max streak length');
    uniform('dropWidth', 0.08, 0.001, 'drop width');
    uniform('fallSpeed', 30, 0.5, 'fall speed');
    if (game.wet) {
      const wet = game.wet;
      weather.add(wet, 'wetness', 0, 1, 0.01).name('wet surfaces');
      weather.add(wet.trace.uniforms.strength, 'value', 0, 4, 0.05).name('reflection strength');
      weather.add(wet.smear.uniforms.reach, 'value', 0, 6, 0.1).name('reflection smear');
      weather.add(wet, 'enabled').name('reflections');
    }
  }
  const debug = { stats: !!game.stats };
  sim
    .add(debug, 'stats')
    .name('stats overlay')
    .onChange((on: boolean) => game.setStats(on));

  /*----- performance -----*/

  const perf = gui.addFolder('Performance');
  perf
    .add(game.graphics, 'quality', choices)
    .name('quality')
    .listen()
    .onChange((value: Quality) => game.chooseQuality(value));
  perf
    .add(game.graphics, 'dynamic')
    .name('dynamic resolution')
    .listen()
    .onChange((on: boolean) => game.chooseDynamic(on));
  perf
    .add(game, 'maxPixelRatio', 0.5, 3, 0.05)
    .name('max pixel ratio')
    .listen()
    .onChange((v: number) => game.setMaxPixelRatio(v));
  perf.add(game, 'maxFps', { '30': 30, '60': 60, '120': 120, unlimited: 0 }).name('max fps').listen();

  /*----- post-processing -----*/

  const post = gui.addFolder('Post-processing');
  post.add(game.bloomPass, 'strength', 0, 15, 0.05).name('bloom strength');
  post.add(game.bloomPass, 'threshold', 0, 1, 0.01).name('bloom threshold');
  post.add(game.bloomPass, 'radius', 0, 2, 0.01).name('bloom radius');
  post.add(game.bloomPass, 'enabled').name('bloom');
  post.add(game.fxaa, 'enabled').name('FXAA');
  // Tone mapping and exposure apply to the scene image only: the bloom pass
  // draws it to the screen with a MeshBasicMaterial (tone mapped, sRGB), then
  // adds the bloom on top untouched. Materials need recompiling on a change.
  post.add(renderer, 'toneMappingExposure', 0, 3, 0.01).name('exposure');
  post
    .add(renderer, 'toneMapping', {
      ACESFilmic: ACESFilmicToneMapping,
      Reinhard: ReinhardToneMapping,
      Cineon: CineonToneMapping,
      Linear: LinearToneMapping,
      None: NoToneMapping,
    })
    .name('tone mapping')
    .onChange(() =>
      scene.traverse((o) => {
        const material = (o as { material?: Material | Material[] }).material;
        for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true;
      }),
    );

  /*----- sky and fog -----*/

  const skyFolder = gui.addFolder('Sky and fog');
  const sky = { background: true };
  const skyTexture = scene.background;
  skyFolder
    .add(sky, 'background')
    .name('sky texture')
    .onChange((on: boolean) => (scene.background = on ? skyTexture : null));
  const fog = scene.fog as Fog;
  skyFolder.addColor(fog, 'color').name('fog colour');
  skyFolder.add(fog, 'near', -1000, 3000, 10).name('fog start');
  skyFolder.add(fog, 'far', 100, 6000, 10).name('fog end');
  if (game.heightFog) {
    skyFolder.add(game.heightFog, 'enabled').name('layered haze');
    skyFolder.add(game.heightFog, 'density', 0, 3, 0.05).name('haze density');
    if (game.heightFog.cinematic)
      skyFolder.add(game.heightFog.composite.uniforms.skyTop, 'value', 0, 1, 0.01).name('sky overhead');
    const glow = game.heightFog.signHaze?.uniforms.glowStrength;
    if (glow) skyFolder.add(glow, 'value', 0, 0.005, 0.0001).name('district glow');
    if (game.plumes)
      skyFolder.add(game.plumes.material.uniforms.density, 'value', 0, 2, 0.05).name('rooftop steam');
    if (game.heightFog.mist) skyFolder.add(game.heightFog, 'mistDensity', 0, 4, 0.05).name('ground mist');
  }

  /*----- lights -----*/

  const lights = gui.addFolder('Lights');
  lights.addColor(game.sunLight, 'color').name('sun colour');
  lights.add(game.sunLight, 'intensity', 0, 5, 0.01).name('sun intensity');
  lights.addColor(game.ambientLight, 'color').name('ambient colour');
  lights.add(game.ambientLight, 'intensity', 0, 3, 0.01).name('ambient intensity');
  if (game.cityLights.length) {
    const pooled: PointLight[] = game.cityLights.map((l) => l.light);
    const intensity = groupProxy(
      pooled,
      (l) => l.intensity,
      (l, v) => void (l.intensity = v),
    );
    lights.add(intensity.proxy, 'value', 0, 500, 1).name('city lights').onChange(intensity.apply);
    const distance = groupProxy(
      pooled,
      (l) => l.distance,
      (l, v) => void (l.distance = v),
    );
    lights.add(distance.proxy, 'value', 100, 6000, 10).name('city light reach').onChange(distance.apply);
  }

  /*----- emissive materials -----*/

  const glow = gui.addFolder('Glow');
  const emissive = (label: string, pattern: RegExp, max: number) => {
    const materials = materialsMatching(assets, pattern);
    if (!materials.length) return;
    const group = groupProxy(
      materials,
      (m) => m.emissiveIntensity,
      (m, v) => void (m.emissiveIntensity = v),
    );
    glow.add(group.proxy, 'value', 0, max, 0.01).name(label).onChange(group.apply);
  };
  emissive('ads', /^ads_(neon|posters|screens|videos)$/, 1);
  emissive('ground', /^ground$/, 2);
  emissive('traffic', /^cars$/, 3);
  const brightness = (label: string, pattern: RegExp) => {
    const materials = materialsMatching(assets, pattern);
    if (!materials.length) return;
    const group = groupProxy(
      materials,
      (m) => m.color.r,
      (m, v) => void m.color.setScalar(v),
    );
    glow.add(group.proxy, 'value', 0, 3, 0.01).name(label).onChange(group.apply);
  };
  brightness('smoke', /^smoke_\d+$/);
  brightness('spotlights', /^spotlight_\d+$/);

  /*----- actions -----*/

  gui.add({ reset: () => gui.reset() }, 'reset').name('reset to defaults');
  gui
    .add(
      {
        copy() {
          const values = JSON.stringify(gui.save(), null, 2);
          console.log('SynthCity dev panel values:\n' + values);
          navigator.clipboard?.writeText(values).catch(() => {});
        },
      },
      'copy',
    )
    .name('copy values (JSON)');

  // start collapsed except the most used folders
  for (const folder of [launchFolder, skyFolder, lights, glow]) folder.close();
  if (labFolder) for (const folder of [post, perf, sim]) folder.close();

  return gui;
}

// Lab controls: structural changes rebuild the tower when the slider is
// released; shading changes are uniforms. "copy URL" reproduces the current
// adjustments and camera.
function createLabFolder(gui: GUI, game: Game): GUI {
  const lab = game.lab!;
  const settings = userSettings.lab!;
  const facade = lab.material.facade;
  const plan = lab.plan;
  const folder = gui.addFolder('Architecture lab');
  const state = {
    family: settings.prototype ?? settings.family,
    seed: String(game.settings.worldSeed),
    pose: settings.view,
    floors: settings.prototype
      ? plan.floors.length
      : plan.tiers.filter((t) => t.kind === 'section' && t.stack === 1).reduce((n, t) => n + t.floors, 0),
    bay: plan.bayPitch,
    recess: plan.recess,
    shape: plan.silhouette,
    debug: settings.debug ?? 'off',
    detail: settings.detail ?? -1,
    relaunch() {
      const q = new URLSearchParams(window.location.search);
      if (state.family === 'bastion' || state.family === 'exchange') q.set('prototype', state.family);
      else {
        q.delete('prototype');
        q.set('family', state.family);
      }
      q.set('seed', state.seed);
      for (const key of ['floors', 'bay', 'recess', 'shape', 'at', 'alt', 'yaw', 'pitch']) q.delete(key);
      window.location.search = q.toString();
    },
    copyUrl() {
      const q = new URLSearchParams(window.location.search);
      const c = game.player.camera;
      const dir = c.getWorldDirection(c.position.clone());
      q.set('floors', String(state.floors));
      q.set('bay', state.bay.toFixed(2));
      q.set('recess', state.recess.toFixed(2));
      q.set('shape', state.shape);
      q.set('occupancy', facade.occupancy.value.toFixed(2));
      q.set('interior', facade.interiorDepth.value.toFixed(1));
      q.set('gain', facade.windowGain.value.toFixed(2));
      if (state.debug !== 'off') q.set('debug', state.debug);
      else q.delete('debug');
      if (state.detail >= 0) q.set('detail', String(state.detail));
      else q.delete('detail');
      q.set('at', `${c.position.x.toFixed(1)},${c.position.z.toFixed(1)}`);
      q.set('alt', c.position.y.toFixed(1));
      q.set('yaw', ((Math.atan2(dir.x, dir.z) * 180) / Math.PI).toFixed(1));
      q.set('pitch', ((Math.asin(dir.y) * 180) / Math.PI).toFixed(1));
      q.set('fov', String(Math.round(c.fov)));
      const url = `${window.location.origin}${window.location.pathname}?${q}`;
      console.log('Architecture lab view:\n' + url);
      navigator.clipboard?.writeText(url).catch(() => {});
    },
  };
  const rebuild = () =>
    lab.rebuild({ floors: state.floors, bayPitch: state.bay, recess: state.recess, silhouette: state.shape });
  folder.add(state, 'family', [...FAMILY_NAMES, 'bastion', 'exchange']).name('family (relaunch)');
  folder.add(state, 'seed').name('seed (relaunch)');
  folder.add(state, 'relaunch').name('relaunch with family + seed');
  folder
    .add(state, 'pose', ['detail', 'street', 'skyline', 'roof'])
    .name('camera pose')
    .onChange((view: LabView) => game.applyLabPose(view));
  folder
    .add(state, 'floors', settings.prototype ? 32 : 6, settings.prototype ? 120 : 90, 1)
    .name(settings.prototype ? 'floors' : 'floors above podium')
    .onFinishChange(rebuild);
  folder.add(state, 'bay', 1.8, 6, 0.05).name('bay pitch (m)').onFinishChange(rebuild);
  folder.add(state, 'recess', 0, 0.8, 0.01).name('window recess (m)').onFinishChange(rebuild);
  folder.add(state, 'shape', ['narrow', 'broad']).name('silhouette').onFinishChange(rebuild);
  folder.add(facade.glassRoughness, 'value', 0, 0.6, 0.01).name('glass roughness');
  folder.add(facade.occupancy, 'value', 0, 2, 0.01).name('occupancy');
  folder.add(facade.interiorDepth, 'value', 2, 14, 0.1).name('interior depth (m)');
  folder.add(facade.windowGain, 'value', 0, 4, 0.01).name('window light');
  folder
    .add(state, 'detail', { auto: -1, far: 0, mid: 1, near: 2 })
    .name('window detail')
    .onChange((v: number) => (facade.detail.value = v));
  folder
    .add(state, 'debug', ['off', ...LAB_DEBUG_VIEWS])
    .name('debug view')
    .onChange((v: string) => {
      facade.debug.value = ['off', ...LAB_DEBUG_VIEWS].indexOf(v as LabDebugView);
    });
  folder.add(state, 'copyUrl').name('copy URL of this view');
  return folder;
}
