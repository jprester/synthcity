import {
  AdaptiveQuality,
  cappedRatio,
  loadGraphics,
  profiles,
  saveGraphics,
  type Quality,
} from './graphics.ts';
import { RoadKit } from './classes/RoadKit.ts';
import { SkywayKit } from './classes/SkywayKit.ts';
import {
  Scene,
  Color,
  WebGLRenderer,
  ACESFilmicToneMapping,
  SRGBColorSpace,
  PerspectiveCamera,
  BufferGeometry,
  Mesh,
  Vector2,
  Fog,
  DirectionalLight,
  AmbientLight,
  PointLight,
  DepthTexture,
  UnsignedIntType,
  Vector3,
} from 'three';

import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { profileComposer } from './rendering/gpuProfile.ts';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/three-r159/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from './lib/three-r159/FXAAShader.js';

import { AssetManager } from './classes/AssetManager.ts';

import { Flyer } from './classes/Flyer.ts';
import { Controls } from './classes/Controls.ts';

import { Generator } from './classes/Generator.ts';
import { GeneratorItem_CityBlock } from './classes/GeneratorItem_CityBlock.ts';
import {
  GeneratorItem_CityLight,
  shareCityLights,
  type LightSpot,
} from './classes/GeneratorItem_CityLight.ts';
import { GeneratorItem_Traffic } from './classes/GeneratorItem_Traffic.ts';

import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { Collider } from './classes/Collider.ts';
import { InstancePool } from './classes/InstancePool.ts';
import { VehicleKit } from './classes/VehicleKit.ts';
import { PlannedKit, loadArchitectureTextures } from './classes/PlannedKit.ts';
import { StorefrontKit } from './classes/StorefrontKit.ts';
import { StreetFurnitureKit } from './classes/StreetFurnitureKit.ts';
import { cinematicGrade } from './rendering/cinematicGrade.ts';
import { applyLook, LOOKS, type Look } from './rendering/looks.ts';
import { SignLightMap, lampLightUniforms } from './rendering/signLight.ts';
import { HeightFogPass } from './rendering/HeightFogPass.ts';
import { PlumePass } from './rendering/plumes.ts';
import { SpectaclePass } from './rendering/spectacle.ts';
import { RainPass } from './rendering/rain.ts';
import { WetPass } from './rendering/wet.ts';
import { ease, frameScale, paceFrame } from './classes/frameRate.ts';

import { skywaysAt, type SkywayPiece } from './generation/skyways.ts';
import { CITY_BLOCK_SIZE, ROAD_WIDTH, CELL_SIZE, createDistrictNoise } from './generation/world.ts';
import { districtKindAt } from './generation/districts.ts';
import type { Perlin } from './lib/perlin.js';
import { launchAssets } from './assets/manifest.ts';
import { userSettings } from './settings.ts';
import type { Mode, StartView } from './settings.ts';
import type { Seed } from './hash.ts';
import type { CityLight, WorldContext } from './classes/WorldContext.ts';
import type { ArchitectureLab, LabTextures } from './classes/ArchitectureLab.ts';
import { hideOverlay, setBootStatus, setLoadProgress, showNote, showPaused } from './ui/boot.ts';
import { Soundscape, type SoundFrame, type Source } from './audio/Soundscape.ts';
import { AD_RANGE, type AdSource } from './audio/ads.ts';
import { AD_ATLASES } from './rendering/adArt.ts';
import { livelyAt } from './audio/mix.ts';
import { trainsOn } from './audio/trains.ts';
import { StatsOverlay } from './ui/stats.ts';

// resolved launch settings (userSettings with defaults), fixed at launch
export interface GameSettings {
  mode: Mode;
  worldSeed: Seed;
  renderScaling: number;
  rain: number; // 0 (dry) to 1
  stats: boolean;
  lab: boolean; // ?scene=architecture-lab: one generated tower instead of the city
}

// GPU cost grows with the pixels drawn: every post-processing pass (fog, FXAA,
// bloom) covers the whole screen. On a Retina display (pixel ratio 2) that is
// about 3x the work of 1080p for little visible gain under the bloom, so the
// ratio is capped. Above FXAA_MAX_PIXEL_RATIO the pixels are fine enough to
// skip anti-aliasing.
export const DEFAULT_MAX_PIXEL_RATIO = profiles.high.dpr;
export const FXAA_MAX_PIXEL_RATIO = 1.5;
// Frame rate cap: on a 120 Hz display the browser would otherwise render twice
// as often as the 60 Hz the motion was tuned for. 0: no cap.
export const DEFAULT_MAX_FPS = profiles.high.fps;

export class Game {
  initialized = false;
  devPanel: boolean;
  uiOnUnfocus: boolean;
  timeScale = 1; // world speed multiplier (dev panel; 0 pauses)
  graphics = loadGraphics(new URLSearchParams(location.search));
  adaptive = new AdaptiveQuality(this.graphics.quality);
  private planned?: PlannedKit;
  private furniture?: StreetFurnitureKit;
  maxPixelRatio = userSettings.maxPixelRatio ?? profiles[this.adaptive.active].dpr;
  maxFps = userSettings.maxFps ?? profiles[this.adaptive.active].fps;
  frameClock: number | null = null; // paces frames for the cap (ms)

  blocker: HTMLElement;
  canvas: HTMLCanvasElement;

  canvasOpacity = 0; // fades in at launch

  cityBlockSize = CITY_BLOCK_SIZE;
  roadWidth = ROAD_WIDTH;

  collider: Collider;
  assets!: AssetManager; // from load()

  // everything below exists after init()
  settings!: GameSettings;
  renderer!: WebGLRenderer;
  scene!: Scene;
  camera!: PerspectiveCamera; // for PointerLockControls; the player has its own
  pointer!: PointerLockControls;
  readonly controls = new Controls();
  player!: Flyer;
  composer!: EffectComposer;
  fxaa!: ShaderPass;
  bloomPass!: UnrealBloomPass;
  grade!: ShaderPass;
  look: Look = LOOKS[userSettings.look ?? 'night'];
  readonly skyColor = new Color();
  signLights!: SignLightMap; // the light signs spill
  lampLights!: SignLightMap; // and rooftop lamps
  heightFog!: HeightFogPass;
  plumes!: PlumePass; // rooftop steam and smoke
  spectacle!: SpectaclePass; // holograms and searchlights
  rain: RainPass | null = null;
  wet: WetPass | null = null;
  // camera velocity (units per second), for rain streaks
  readonly cameraVelocity = new Vector3();
  readonly lastCameraPosition = new Vector3();
  cameraTracked = false;
  // the city's sound; none in captures (?hold=1), the lab or with ?sound=0
  sound: Soundscape | null = null;
  private viaducts: SkywayPiece[] = []; // near the camera, for their trains' sound
  private viaductsCell = '';
  private skywaysNear: ((x: number, z: number) => SkywayPiece[]) | null = null;
  sunLight!: DirectionalLight;
  ambientLight!: AmbientLight;
  cityLights: CityLight[] = [];
  private readonly lightSpots = new Set<LightSpot>();
  instances!: InstancePool;
  districtNoise!: Perlin;
  generatorCityBlock: Generator<WorldContext> | null = null;
  generatorCityLights: Generator<WorldContext> | null = null;
  generatorTraffic: Generator<WorldContext> | null = null;
  // architecture lab (?scene=architecture-lab); its module and textures load
  // only on that route
  lab: ArchitectureLab | null = null;
  labModule: typeof import('./classes/ArchitectureLab.ts') | null = null;
  labTextures: LabTextures | null = null;
  stats: StatsOverlay | null = null;
  lastFrameTime: number | null = null; // rAF timestamp of the previous frame (ms)
  fadeTime = 0; // seconds since launch, for the fade-in

  constructor() {
    // query params

    const urlParams = new URLSearchParams(window.location.search);

    // dev panel: on under `npm run dev`, ?gui=1 / ?gui=0 to force
    this.devPanel = urlParams.has('gui') ? urlParams.get('gui') == '1' : import.meta.env.DEV;

    // show the terminal again when the pointer is released (not while tweaking in the dev panel)
    this.uiOnUnfocus = !this.devPanel;
    if (urlParams.has('uiOnUnfocus')) this.uiOnUnfocus = urlParams.get('uiOnUnfocus') == '1';

    // elements

    this.blocker = document.getElementById('blocker')!;
    this.canvas = document.getElementById('canvas') as HTMLCanvasElement;

    // the first click takes control (pointer lock needs a gesture)

    this.blocker.addEventListener('click', () => this.onCanvasClick(), false);
    this.canvas.addEventListener('click', () => this.onCanvasClick(), false);

    // collision

    BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
    BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
    Mesh.prototype.raycast = acceleratedRaycast;

    this.collider = new Collider();
    this.collider.enabled = true;
  }

  load(): void {
    // The lab's module and textures load alongside the city assets, so the
    // launch button (and the first captured frame) waits for both.
    const lab = userSettings.scene === 'architecture-lab';
    let pending = 2;
    const done = () => {
      if (--pending === 0) this.onLoad();
    };
    const loadFailed = (what: string, e: unknown) => {
      console.error(what + ' failed to load', e);
      setBootStatus('loading failed - reload to try again');
    };
    this.assets = new AssetManager(done);
    this.assets.setPath('assets/');
    this.assets.load(launchAssets(userSettings));
    if (!lab) {
      loadArchitectureTextures('assets/')
        .then((textures) => {
          this.labTextures = textures;
          done();
        })
        .catch((e) => loadFailed('Architecture textures', e));
    }
    if (lab) {
      import('./classes/ArchitectureLab.ts')
        .then(async (module) => {
          this.labModule = module;
          this.labTextures = await module.loadLabTextures('assets/');
          done();
        })
        .catch((e) => loadFailed('Architecture lab', e));
    }
  }

  onLoad(): void {
    setLoadProgress(1, 1);
    // ?hold=1 (capture harness): wait to be launched, so the harness can
    // reseed Math.random first and every capture starts from the same state
    if (userSettings.hold) {
      const w = window as unknown as {
        __synthcityLaunch?: () => void;
        __synthcityReady?: boolean;
        __synthcityGame?: Game;
      };
      w.__synthcityLaunch = () => this.onEnterClick();
      // for motion tests: scripts can move the player between frames
      w.__synthcityGame = this;
      w.__synthcityReady = true;
      setBootStatus('ready');
      return;
    }
    this.launch();
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    console.log('Game: Initializing');

    /*----- user settings -----*/

    this.settings = {
      mode: userSettings.mode ?? 'cruise',
      worldSeed: userSettings.worldSeed ?? 9746,
      renderScaling: userSettings.renderScaling ?? 1.0,
      rain: userSettings.rain ?? 0,
      stats: userSettings.stats ?? false,
      lab: userSettings.scene === 'architecture-lab' && !!userSettings.lab,
    };

    console.log('Game: World seed: ' + this.settings.worldSeed);

    /*----- setup -----*/

    // renderer

    this.renderer = new WebGLRenderer({ canvas: this.canvas });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;
    document.body.appendChild(this.renderer.domElement);

    // scene

    this.scene = new Scene();

    // the flight

    this.pointer = new PointerLockControls(new PerspectiveCamera(), document.body);
    this.controls.listen(document);
    const { mode } = this.settings;
    const { view } = userSettings;
    this.player = new Flyer(
      this.controls,
      this.settings.worldSeed,
      window.innerWidth / window.innerHeight,
      {
        x: view?.x ?? 0,
        y: mode === 'cruise' ? 140 : 250,
        z: view?.z ?? 0,
        fov: Math.max(30, Math.min(90, userSettings.fov ?? (mode === 'cruise' ? 58 : 45))),
      },
      this.collider,
    );
    if (userSettings.street) {
      this.player.minHeight = 1.65;
      this.player.slow = 0.2;
      this.player.fast = 0.8;
      this.player.radius = 0.5;
      this.player.camera.near = 0.2;
      this.player.camera.updateProjectionMatrix();
    }
    if (view) this.applyStartView(view);
    // the generators are built round the camera, so it starts on its route
    if (mode === 'cruise') {
      this.player.startCruise(true);
      this.player.update(0);
      this.player.place();
    }

    /*----- post processing -----*/

    this.composer = new EffectComposer(this.renderer);
    this.districtNoise = createDistrictNoise(this.settings.worldSeed);

    // render pass
    this.composer.addPass(new RenderPass(this.scene, this.player.camera));
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      target.depthTexture = new DepthTexture(target.width, target.height, UnsignedIntType);
    }
    const { camera } = this.player;
    const { time } = this.assets;
    const { worldSeed, rain } = this.settings;
    this.skyColor.setHex(this.look.sky);
    if (rain > 0) {
      // Reflections first, so they show the city without the streaks.
      this.wet = new WetPass(camera, time, rain, this.skyColor);
      this.composer.addPass(this.wet);
      this.rain = new RainPass(camera, worldSeed, time, rain, 0.6, (x, z) =>
        districtKindAt(this.districtNoise, x, z),
      );
      this.composer.addPass(this.rain);
    }
    this.heightFog = new HeightFogPass(camera, worldSeed, this.districtNoise, this.rain, time);
    this.heightFog.divisor = this.adaptive.active === 'performance' ? 3 : 2;
    this.composer.addPass(this.heightFog);
    const { glow, composite } = this.heightFog;
    const depth = () => composite.uniforms.tDepth.value;
    glow.enabled = !this.settings.lab;
    this.plumes = new PlumePass(camera, worldSeed, time, glow.texture, depth);
    this.composer.addPass(this.plumes);
    this.spectacle = new SpectaclePass(camera, time, (key) => this.assets.getTexture(key), depth);
    this.composer.addPass(this.spectacle);
    this.grade = cinematicGrade();
    this.composer.addPass(this.grade);

    // anti aliasing (not needed at high pixel ratios)
    this.fxaa = new ShaderPass(FXAAShader);
    this.fxaa.enabled = this.renderer.getPixelRatio() < FXAA_MAX_PIXEL_RATIO;
    this.updateFxaaResolution();
    this.composer.addPass(this.fxaa);

    // bloom
    const bloomPass = (this.bloomPass = new UnrealBloomPass(
      new Vector2(window.innerWidth, window.innerHeight),
      0,
      0,
      0,
    ));
    const sizeBloom = bloomPass.setSize.bind(bloomPass);
    bloomPass.setSize = (w, h) => {
      const scale = profiles[this.adaptive.active].bloom;
      sizeBloom(Math.max(32, w * scale), Math.max(32, h * scale));
    };
    this.composer.addPass(bloomPass);
    if (new URLSearchParams(location.search).get('gpuProfile') === '1') {
      profileComposer(
        this.composer,
        this.composer.passes.map((pass) => {
          if (pass instanceof RenderPass) return 'scene';
          if (pass === this.wet) return 'wet';
          if (pass === this.rain) return 'rain';
          if (pass === this.heightFog) return 'fog';
          if (pass === this.plumes) return 'plumes';
          if (pass === this.spectacle) return 'spectacle';
          if (pass === this.grade) return 'grade';
          if (pass === this.fxaa) return 'fxaa';
          return 'bloom';
        }),
      );
    }

    /*----- environment -----*/

    // One colour for the fog, the sky at the horizon and the wet reflections of
    // it. HeightFogPass darkens it towards the zenith.
    const fog = (this.scene.fog = new Fog(this.look.sky, 0, this.look.fogEnd));
    fog.color = this.skyColor;
    this.scene.background = this.skyColor;
    this.heightFog.fog = fog;

    // lights

    this.sunLight = new DirectionalLight();
    this.sunLight.position.set(1, 0.5, 0.25);
    this.scene.add(this.sunLight, this.sunLight.target);
    this.ambientLight = new AmbientLight();
    this.scene.add(this.ambientLight);
    applyLook(this, this.look);

    /*----- generators -----*/

    this.cityLights = [];

    this.instances = new InstancePool(this.scene);

    // what generator items need from the game
    const world: WorldContext = {
      seed: this.settings.worldSeed,
      noise: this.districtNoise,
      assets: this.assets,
      scene: this.scene,
      collider: this.collider,
      player: this.player,
      lightSpots: this.lightSpots,
      instances: this.instances,
      planned:
        this.labTextures && !this.settings.lab
          ? new PlannedKit(
              this.settings.worldSeed,
              this.labTextures,
              this.assets.getTexture('env_night'),
              this.assets.time,
            )
          : undefined,
      skyways: new SkywayKit(this.instances, this.assets.time, this.assets.getTexture('env_night')),
      roads: new RoadKit(
        this.settings.worldSeed,
        this.instances,
        this.assets.time,
        this.assets.streetSeed,
        this.assets.getTexture('env_night'),
      ),
      furniture:
        this.labTextures && !this.settings.lab
          ? new StreetFurnitureKit(
              this.assets.time,
              this.assets.streetSeed,
              new StorefrontKit(
                this.assets.getTexture('shop_rooms'),
                this.assets.getTexture('ads_neon'),
                this.assets.getTexture('env_night'),
              ),
            )
          : undefined,
      vehicles: new VehicleKit(this.assets.time, this.assets.getTexture('env_night')),
      signLights: (this.signLights = new SignLightMap()),
      lampLights: (this.lampLights = new SignLightMap(
        lampLightUniforms.uLampLight,
        lampLightUniforms.uLampLightRect,
      )),
      plumes: this.plumes,
      spectacle: this.spectacle,
      time: this.assets.time,
    };

    this.planned = world.planned;
    const plans = world.planned;
    if (plans) {
      this.skywaysNear = (x, z) => skywaysAt(world.seed, world.noise, x, z, (e) => plans.plan(e));
      if (this.rain) this.rain.piecesAt = this.skywaysNear;
    }
    this.furniture = world.furniture;
    this.furniture?.prepare();
    this.updateDetail();
    this.bindGraphics();
    if (!userSettings.hold && !userSettings.silent && !this.settings.lab) this.startSound();
    // Only the local isolation benchmark can pause the world and alter passes.
    if (import.meta.env.MODE === 'isolate') {
      this.timeScale = 0;
      Object.assign(window, { synthProbe: { game: this, detail: world.planned?.material.facade.detail } });
    }
    if (this.settings.lab) this.createLab(world);
    else
      this.generatorCityBlock = new Generator({
        camera: this.player.camera,
        cell_size: CELL_SIZE,
        cell_count: 40,
        // A step spawns a row of up to 40 blocks; spread it over frames, nearest
        // first. A block is cheap (about 0.2 ms) unless it is the first to use
        // its building, which is then planned and built (up to 10 ms). The row
        // is far out in the haze.
        spawn_budget: 2,
        yieldAfterSpawn: () => this.planned?.switchBudget === 0,
        spawn_obj: GeneratorItem_CityBlock,
        context: world,
      });

    this.generatorCityLights = null;
    if (!this.settings.lab) {
      // create lights
      for (let i = 0; i < 10; i++) {
        const light = new PointLight(0x000000, 100, 2000);
        light.decay = 1;
        const l = { light, power: 100 };
        this.scene.add(l.light);
        this.cityLights.push(l);
      }
      // create generator
      this.generatorCityLights = new Generator({
        camera: this.player.camera,
        cell_size: CELL_SIZE * 4,
        cell_count: 8,
        spawn_obj: GeneratorItem_CityLight,
        context: world,
      });
    }

    if (!this.settings.lab || userSettings.lab?.traffic) {
      this.generatorTraffic = new Generator({
        camera: this.player.camera,
        cell_size: CELL_SIZE,
        cell_count: 12,
        debug: false,
        spawn_obj: GeneratorItem_Traffic,
        context: world,
      });
    }

    /*----- animate -----*/

    // performance overlay

    this.stats = this.settings.stats
      ? new StatsOverlay(this.renderer, this.scene, () => this.whereInfo())
      : null;

    // time

    this.lastFrameTime = null; // rAF timestamp of the previous frame (ms)
    this.fadeTime = 0; // seconds since launch, for the fade-in

    // animate

    this.animate();

    // dev panel (a lazy chunk, only fetched when enabled)
    if (this.devPanel) import('./ui/devPanel.ts').then(({ createDevPanel }) => createDevPanel(this));

    // video ads (?videos=0 holds them on their first frame, for captures)
    if (!userSettings.stillVideos) this.assets.playVideos();

    /*----- event listeners -----*/

    window.addEventListener('resize', () => this.onWindowResize(), false);

    this.pointer.addEventListener('lock', () => this.onControlsLock());
    this.pointer.addEventListener('unlock', () => this.onControlsUnlock());
  }

  // The architecture lab replaces the city block and district light
  // generators. Its camera pose frames the generated tower unless the URL
  // gives a start view.
  createLab(world: WorldContext): void {
    const module = this.labModule!;
    const settings = userSettings.lab!;
    this.lab = new module.ArchitectureLab({
      scene: this.scene,
      seed: this.settings.worldSeed,
      settings,
      textures: this.labTextures!,
      environment: this.assets.getTexture('env_night'),
      time: this.assets.time,
      instances: this.instances,
      ground: { geometry: this.assets.getModel('ground'), material: this.assets.getMaterial('ground') },
      roads: world.roads,
    });
    this.player.minHeight = 1.5;
    if (!userSettings.view) this.applyLabPose(settings.view);
    console.log('Game: ' + this.lab.info());
  }

  // moves the camera to one of the lab's framed poses
  applyLabPose(view: import('./settings.ts').LabView): void {
    if (!this.lab) return;
    const pose = this.lab.pose(view);
    this.applyStartView(pose);
    if (userSettings.fov === undefined) {
      this.player.camera.fov = this.player.fovTo = pose.fov;
      this.player.camera.updateProjectionMatrix();
    }
    const f = (v: number) => String(Math.round(v * 100) / 100);
    console.log(
      `Game: lab pose ${view}: seed=${String(this.settings.worldSeed)}&at=${f(pose.x)},${f(pose.z)}` +
        `&alt=${f(pose.alt)}&yaw=${f(pose.yaw)}&pitch=${f(pose.pitch)}&fov=${f(pose.fov)}`,
    );
  }

  // ?at=&alt=&yaw=&pitch=: start somewhere else (manual testing, shared views)
  applyStartView(view: StartView): void {
    const { player } = this;
    player.route = null;
    player.velocity.set(0, 0, 0);
    player.body.position.set(view.x, view.alt ?? player.body.position.y, view.z);
    if (view.yaw !== undefined) player.yaw = (view.yaw * Math.PI) / 180;
    if (view.pitch !== undefined) player.pitch = (view.pitch * Math.PI) / 180;
    player.place();
  }

  // camera position and district kind, for the stats overlay
  whereInfo(): string {
    const p = this.player.camera.position;
    if (this.lab) return `at ${Math.round(p.x)},${Math.round(p.z)} alt ${p.y.toFixed(1)}  ${this.lab.info()}`;
    const kind = districtKindAt(this.districtNoise, p.x, p.z);
    const kit = this.planned;
    const cache = kit
      ? `\nmesh cache ${Math.round(kit.geometryBytes / 1048576)}/${profiles[this.adaptive.active].cacheMiB} MiB  builds ${kit.builds}  evictions ${kit.evictions}`
      : '';
    return `at ${Math.round(p.x)},${Math.round(p.z)} alt ${Math.round(p.y)}  district: ${kind}${cache}`;
  }

  setStats(on: boolean): void {
    if (on && !this.stats) this.stats = new StatsOverlay(this.renderer, this.scene, () => this.whereInfo());
    if (!on && this.stats) {
      this.stats.dispose();
      this.stats = null;
    }
  }

  // now: rAF timestamp in ms (undefined for the first, direct call)
  animate(now?: number): void {
    requestAnimationFrame((t) => this.animate(t));

    // frame time; the first frame counts as one nominal frame
    // frame rate cap: skip display frames until the next one is due
    if (now !== undefined) {
      const pace = paceFrame(now, this.frameClock, this.maxFps);
      this.frameClock = pace.clock;
      if (!pace.render) return;
    }

    let delta = null;
    if (now !== undefined && this.lastFrameTime !== null) delta = (now - this.lastFrameTime) / 1000;
    if (now !== undefined) this.lastFrameTime = now;
    const previousProfile = this.adaptive.active;
    if (
      delta !== null &&
      this.adaptive.sample(document.hidden ? 0 : delta, this.maxFps, this.graphics.dynamic)
    ) {
      if (previousProfile !== this.adaptive.active) this.applyProfile();
      else {
        this.setMaxPixelRatio(this.maxPixelRatio);
        this.showGraphics();
      }
    }
    const interval = delta; // as measured; the simulation's step below is capped
    const k = frameScale(delta);
    delta = k / 60;
    const worldK = k * this.timeScale;

    // fade in (~2.6 s, easing in like the original did at 60 Hz)

    if (this.canvasOpacity < 1) {
      this.fadeTime += delta;
      this.canvasOpacity = Math.min(0.15 * this.fadeTime * this.fadeTime, 1);
      this.canvas.style.opacity = String(this.canvasOpacity);
    }

    // update

    if (this.stats) this.stats.beginUpdate();
    this.player.update(worldK);
    this.controls.endFrame();

    this.assets.time.value += worldK / 60;
    this.trackCameraVelocity(worldK);
    if (this.planned) this.planned.switchBudget = 1;
    if (this.generatorCityBlock !== null) this.generatorCityBlock.update(worldK);
    if (this.generatorCityLights !== null) {
      this.generatorCityLights.update(worldK);
      shareCityLights(this.lightSpots, this.cityLights, this.player.camera.position);
    }
    this.easeDetail(k);
    if (this.generatorTraffic !== null) this.generatorTraffic.update(worldK);

    this.sound?.update(delta, () => this.soundFrame());

    // render

    this.planned?.trim(this.instances, profiles[this.adaptive.active].cacheMiB * 1048576);
    this.instances.cull(this.player.camera);
    this.signLights.update(this.renderer, this.player.camera.position);
    this.lampLights.update(this.renderer, this.player.camera.position);

    if (this.stats) this.stats.begin();
    this.composer.render();
    if (this.stats) this.stats.end(interval ?? delta);
  }

  private startSound(): void {
    const sound = (this.sound = new Soundscape());
    const music = document.querySelector<HTMLInputElement>('#musicVolume')!;
    const city = document.querySelector<HTMLInputElement>('#cityVolume')!;
    const muted = document.querySelector<HTMLInputElement>('#muted')!;
    music.valueAsNumber = sound.prefs.music;
    city.valueAsNumber = sound.prefs.city;
    muted.checked = sound.prefs.muted;
    music.oninput = () => sound.set({ music: music.valueAsNumber });
    city.oninput = () => sound.set({ city: city.valueAsNumber });
    muted.onchange = () => sound.set({ muted: muted.checked });
    document.addEventListener('keydown', (event) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && event.target.closest('.lil-gui')) return;
      if (event.code === 'KeyN') sound.next();
      if (event.code === 'KeyM') {
        muted.checked = !muted.checked;
        sound.set({ muted: muted.checked });
        showNote(muted.checked ? 'sound off' : 'sound on', 2);
      }
    });
    sound.onTrack = (title) => showNote(`♪ ${title}`, 5);
    if (!sound.prefs.muted) showNote('click for sound', 0);
    sound.listen(document);
  }

  // what the sound needs to know about this frame
  private soundFrame(): SoundFrame {
    const { camera } = this.player;
    const { position } = camera;
    const [i, j] = [Math.floor(position.x / CELL_SIZE), Math.floor(position.z / CELL_SIZE)];
    if (this.viaductsCell !== `${i},${j}`) {
      this.viaductsCell = `${i},${j}`;
      this.viaducts = [];
      // a block builds the skyways on its west and north side, so one more
      // to the east and south
      for (let a = i - 1; a <= i + 2; a++)
        for (let b = j - 1; b <= j + 2; b++)
          for (const p of this.skywaysNear?.(a * CELL_SIZE, b * CELL_SIZE) ?? [])
            if (p.style === 'viaduct') this.viaducts.push(p);
    }
    const time = this.assets.time.value;
    return {
      altitude: position.y,
      speed: this.cameraVelocity.length(),
      rain: this.rain ? this.rain.amount * this.rain.front : 0,
      sheltered: this.rain?.covers(position) ?? false,
      district: districtKindAt(this.districtNoise, position.x, position.z),
      lively: livelyAt(this.settings.worldSeed, position.x, position.z),
      position,
      forward: camera.getWorldDirection(this.soundForward),
      up: this.soundUp.set(0, 1, 0).applyQuaternion(camera.quaternion),
      crafts: this.crafts(),
      ads: this.billboards(position),
      trains: this.viaducts.flatMap((p) => trainsOn(p, time)),
    };
  }
  private readonly soundForward = new Vector3();
  private readonly soundUp = new Vector3();

  // on the blocks around the camera
  private *billboards({ x, z }: Vector3): Iterable<AdSource> {
    for (const row of this.generatorCityBlock?.grid ?? [])
      for (const block of row)
        if (
          block instanceof GeneratorItem_CityBlock &&
          Math.max(Math.abs(block.x - x), Math.abs(block.z - z)) < CELL_SIZE + AD_RANGE
        )
          for (const { sign, yaw, switcher } of block.billboards)
            yield {
              ...{ x: sign.x, y: sign.y, z: sign.z, yaw },
              art: AD_ATLASES.billboards.entries[switcher?.current ?? sign.art].id,
            };
  }

  private crafts(): Source[] {
    const crafts: Source[] = [];
    for (const row of this.generatorTraffic?.grid ?? [])
      for (const cell of row)
        if (cell instanceof GeneratorItem_Traffic)
          for (const car of cell.cars) {
            const { x, y, z } = car.mesh.position;
            crafts.push({ id: car, x, y, z });
          }
    return crafts;
  }

  // Smoothed camera velocity in world units per second. Jumps (respawns,
  // teleports) and paused frames do not count as motion.
  trackCameraVelocity(worldK: number): void {
    const position = this.player.camera.position;
    const velocity = this.cameraVelocity;
    if (worldK > 0 && this.cameraTracked) {
      const dt = worldK / 60;
      const vx = (position.x - this.lastCameraPosition.x) / dt;
      const vy = (position.y - this.lastCameraPosition.y) / dt;
      const vz = (position.z - this.lastCameraPosition.z) / dt;
      const a = ease(0.35, worldK);
      if (vx * vx + vy * vy + vz * vz < 400 * 400) {
        velocity.x += (vx - velocity.x) * a;
        velocity.y += (vy - velocity.y) * a;
        velocity.z += (vz - velocity.z) * a;
      }
    }
    this.lastCameraPosition.copy(position);
    this.cameraTracked = true;
    if (this.rain) this.rain.cameraVelocity.copy(velocity);
  }

  private updateDetail() {
    if (!this.planned) return;
    if (this.detailScale === null) this.setDetail(profiles[this.adaptive.active].detail);
  }
  private detailScale: number | null = null;
  private setDetail(scale: number) {
    this.detailScale = scale;
    if (this.planned) {
      this.planned.detailScale = scale;
      this.planned.material.facade.detailScale.value = scale;
    }
    this.furniture?.setDetailScale(scale);
  }
  // A new quality preset moves the distances at which detail fades: let them
  // slide there over a second or two, or everything would change at once.
  private easeDetail(k: number) {
    const to = profiles[this.adaptive.active].detail;
    const now = this.detailScale;
    if (now === null || now === to) return;
    this.setDetail(Math.abs(to - now) < 0.004 ? to : now + (to - now) * ease(0.04, k));
  }

  private bindGraphics() {
    const controls = document.getElementById('graphics')!;
    controls.addEventListener('click', (event) => event.stopPropagation());
    controls.addEventListener('wheel', (event) => event.stopPropagation());
    document.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyG' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && event.target.closest('.lil-gui')) return;
      if (!this.blocker.classList.contains('hide')) {
        hideOverlay();
        return;
      }
      if (this.pointer.isLocked) this.pointer.unlock();
      this.showGraphics();
      showPaused();
    });
    const select = document.querySelector<HTMLSelectElement>('#quality')!;
    const dynamic = document.querySelector<HTMLInputElement>('#dynamic')!;

    select.onchange = () => this.chooseQuality(select.value as Quality);
    dynamic.onchange = () => this.chooseDynamic(dynamic.checked);
    this.showGraphics();
  }

  private showGraphics() {
    document.querySelector<HTMLSelectElement>('#quality')!.value = this.graphics.quality;
    document.querySelector<HTMLInputElement>('#dynamic')!.checked = this.graphics.dynamic;
    document.getElementById('graphicsInfo')!.textContent =
      this.adaptive.active +
      ' · ' +
      this.canvas.width +
      ' × ' +
      this.canvas.height +
      ' · ' +
      (this.maxFps ? this.maxFps + ' FPS cap' : 'uncapped');
  }

  chooseQuality(quality: Quality) {
    this.graphics.quality = quality;
    this.adaptive = new AdaptiveQuality(quality);
    saveGraphics(this.graphics);
    this.applyProfile();
  }

  chooseDynamic(enabled: boolean) {
    this.graphics.dynamic = enabled;
    saveGraphics(this.graphics);
    if (!enabled) {
      this.adaptive.resetResolution();
      this.setMaxPixelRatio(this.maxPixelRatio);
    }
    this.showGraphics();
  }

  private applyProfile() {
    const profile = profiles[this.adaptive.active];
    this.updateDetail();
    this.heightFog.divisor = this.adaptive.active === 'performance' ? 3 : 2;
    this.maxFps = userSettings.maxFps ?? profile.fps;
    this.setMaxPixelRatio(userSettings.maxPixelRatio ?? profile.dpr);
    this.showGraphics();
  }

  // event listener callbacks

  onWindowResize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;

    if (this.pixelRatio() !== this.renderer.getPixelRatio()) this.setMaxPixelRatio(this.maxPixelRatio);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.updateFxaaResolution();

    this.player.resize(width / height);
    this.showGraphics();
  }

  // the device pixel ratio rendered: capped (maxPixelRatio), then scaled
  pixelRatio(): number {
    const ratio = Math.min(window.devicePixelRatio, this.maxPixelRatio) * this.settings.renderScaling;
    const manual = userSettings.maxPixelRatio !== undefined || userSettings.renderScaling !== undefined;
    return (
      (manual
        ? ratio
        : cappedRatio(
            this.adaptive.active,
            window.innerWidth,
            window.innerHeight,
            ratio,
            this.graphics.quality === 'auto',
          )) * this.adaptive.scale
    );
  }

  // dev panel: change the pixel ratio cap while running
  setMaxPixelRatio(max: number): void {
    this.maxPixelRatio = max;
    const ratio = this.pixelRatio();
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.fxaa.enabled = ratio < FXAA_MAX_PIXEL_RATIO;
    this.updateFxaaResolution();
  }

  updateFxaaResolution(): void {
    const pixelRatio = this.renderer.getPixelRatio();
    this.fxaa.material.uniforms['resolution'].value.x = 1 / (window.innerWidth * pixelRatio);
    this.fxaa.material.uniforms['resolution'].value.y = 1 / (window.innerHeight * pixelRatio);
  }

  onEnterClick(): void {
    this.launch();
    this.pointer.lock();
  }

  // start the world (no user gesture needed); the canvas fades in
  launch(): void {
    this.init();
    hideOverlay();
  }

  // a click while not in control: take it
  onCanvasClick(): void {
    if (this.initialized && !this.pointer.isLocked) this.onEnterClick();
  }
  onControlsLock(): void {
    this.controls.enabled = true;
  }
  onControlsUnlock(): void {
    this.controls.enabled = false;
    this.controls.release();
    if (this.uiOnUnfocus) {
      this.showGraphics();
      showPaused();
    }
  }
}
