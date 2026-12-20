import {
  AdaptiveQuality,
  cappedRatio,
  loadGraphics,
  profiles,
  saveGraphics,
  type Quality,
} from './graphics.ts';
import { ArchitectureKit } from './classes/ArchitectureKit.ts';
import { RoadKit } from './classes/RoadKit.ts';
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
  Audio,
  AudioLoader,
  AudioListener,
  DepthTexture,
  UnsignedIntType,
  Vector3,
} from 'three';
import type { MeshPhongMaterial } from 'three';

import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { profileComposer } from './rendering/gpuProfile.ts';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/three-r159/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from './lib/three-r159/FXAAShader.js';

import { AssetManager } from './classes/AssetManager.ts';

import { Player } from './classes/Player.ts';
import { PlayerCar } from './classes/PlayerCar.ts';
import { PlayerController } from './classes/PlayerController.ts';

import { Radio } from './classes/Radio.ts';

import { Generator } from './classes/Generator.ts';
import { GeneratorItem_CityBlock } from './classes/GeneratorItem_CityBlock.ts';
import { GeneratorItem_CityLight } from './classes/GeneratorItem_CityLight.ts';
import { GeneratorItem_Traffic } from './classes/GeneratorItem_Traffic.ts';

import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { Collider } from './classes/Collider.ts';
import { InstancePool } from './classes/InstancePool.ts';
import { RooftopKit } from './classes/RooftopKit.ts';
import { VehicleKit } from './classes/VehicleKit.ts';
import { PlannedKit, loadArchitectureTextures } from './classes/PlannedKit.ts';
import { StorefrontKit } from './classes/StorefrontKit.ts';
import { StreetFurnitureKit } from './classes/StreetFurnitureKit.ts';
import { installFacadeLighting } from './rendering/windowLighting.ts';
import { cinematicGrade } from './rendering/cinematicGrade.ts';
import { SignLightMap, lampLightUniforms } from './rendering/signLight.ts';
import { HeightFogPass } from './rendering/HeightFogPass.ts';
import { PlumePass } from './rendering/plumes.ts';
import { RainPass } from './rendering/rain.ts';
import { WetPass } from './rendering/wet.ts';
import { GlassMaskPass, WindshieldPass } from './rendering/windshield.ts';
import { ease, frameScale, paceFrame } from './classes/frameRate.ts';

import { CITY_BLOCK_SIZE, ROAD_WIDTH, CELL_SIZE, createDistrictNoise } from './generation/world.ts';
import { districtKindAt } from './generation/districts.ts';
import type { Perlin } from './lib/perlin.js';
import { launchAssets } from './assets/manifest.ts';
import { isModelCity, userSettings } from './settings.ts';
import type { EnvironmentName, Mode, StartView, WindshieldShader } from './settings.ts';
import type { Seed } from './hash.ts';
import type { CityLight, WorldContext } from './classes/WorldContext.ts';
import type { ArchitectureLab, LabTextures } from './classes/ArchitectureLab.ts';
import { hideOverlay, setBootStatus, setLoadProgress, showPaused } from './ui/boot.ts';
import { StatsOverlay } from './ui/stats.ts';
import { setCrashMessage } from './ui/hud.ts';

export interface Environment {
  name: EnvironmentName;
  sky: string; // texture key
  environmentMap: string;
  cityLights: boolean; // coloured district PointLights
  windowLights: boolean; // emissive building windows
  spotLights: boolean; // rooftop spotlights
  fog: { color: number; start: number; end: number };
  sun: { color: number; intensity: number; x: number; y: number; z: number };
  ambient: { color: number; intensity: number };
}

// resolved launch settings (userSettings with defaults), fixed at launch
export interface GameSettings {
  mode: Mode;
  worldSeed: Seed;
  music: boolean;
  soundFx: boolean;
  windshieldShader: WindshieldShader;
  renderScaling: number;
  cinematic: boolean;
  rain: number; // 0 (dry) to 1; Cinematic Night only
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
  environment: Environment;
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

  // fade in / volume
  canvasOpacity = 0;
  masterVolume = 0;
  userMasterVolume = 1;

  cityBlockSize = CITY_BLOCK_SIZE;
  roadWidth = ROAD_WIDTH;

  collider: Collider;
  assets!: AssetManager; // from load()

  // everything below exists after init()
  settings!: GameSettings;
  audioLoader!: AudioLoader;
  audioListener: AudioListener | null = null;
  audioInitialized = false;
  renderer!: WebGLRenderer;
  scene!: Scene;
  camera!: PerspectiveCamera; // for PointerLockControls; the player has its own
  controls!: PointerLockControls;
  playerController!: PlayerController;
  player!: PlayerCar | Player;
  radio: Radio | null = null;
  composer!: EffectComposer;
  fxaa!: ShaderPass;
  bloomPass!: UnrealBloomPass;
  grade: ShaderPass | null = null;
  signLights: SignLightMap | null = null; // the light signs spill (Cinematic)
  lampLights: SignLightMap | null = null; // and rooftop lamps
  heightFog: HeightFogPass | null = null;
  plumes: PlumePass | null = null; // rooftop steam and smoke (Cinematic)
  rain: RainPass | null = null;
  wet: WetPass | null = null;
  windshield: WindshieldPass | null = null;
  // camera velocity (units per second), for rain streaks and windshield drops
  readonly cameraVelocity = new Vector3();
  readonly lastCameraPosition = new Vector3();
  cameraTracked = false;
  sunLight!: DirectionalLight;
  ambientLight!: AmbientLight;
  cityLights: CityLight[] = [];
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
    this.environment = this.getEnvironment(userSettings.environment == 'day' ? 'day' : 'night');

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

    // the first click takes control (pointer lock and audio need a gesture)

    this.blocker.addEventListener('click', () => this.onCanvasClick(), false);
    this.canvas.addEventListener('click', () => this.onCanvasClick(), false);

    // collision

    BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
    BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
    Mesh.prototype.raycast = acceleratedRaycast;

    this.collider = new Collider();
  }

  load(): void {
    // The lab's module and textures load alongside the city assets, so the
    // launch button (and the first captured frame) waits for both.
    const lab = userSettings.scene === 'architecture-lab';
    const planned = !lab && !isModelCity(userSettings.architecture);
    let pending = lab || planned ? 2 : 1;
    const done = () => {
      if (--pending === 0) this.onLoad();
    };
    this.assets = new AssetManager({ environment: this.environment, onLoad: done });
    this.assets.setPath('assets/');
    this.assets.load(launchAssets(userSettings));
    if (planned) {
      loadArchitectureTextures('assets/')
        .then((textures) => {
          this.labTextures = textures;
          done();
        })
        .catch((e) => console.error('Architecture textures failed to load', e));
    }
    if (lab) {
      import('./classes/ArchitectureLab.ts')
        .then(async (module) => {
          this.labModule = module;
          this.labTextures = await module.loadLabTextures('assets/');
          done();
        })
        .catch((e) => console.error('Architecture lab failed to load', e));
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
      mode: userSettings.mode ?? 'drive',
      worldSeed: userSettings.worldSeed ?? 9746,
      music: userSettings.music ?? true,
      soundFx: userSettings.soundFx ?? true,
      windshieldShader: userSettings.windshieldShader ?? 'simple',
      renderScaling: userSettings.renderScaling ?? 1.0,
      cinematic: this.environment.name === 'night' && !!userSettings.cinematic,
      rain: 0,
      stats: userSettings.stats ?? false,
      lab: userSettings.scene === 'architecture-lab' && !!userSettings.lab,
    };

    const { cinematic, mode } = this.settings;
    if (cinematic) this.settings.rain = userSettings.rain ?? 0;
    if (cinematic) {
      this.environment.fog.color = 0x10232d;
      this.environment.sun.color = 0x89b6cf;
      this.environment.ambient.color = 0x18323e;
    }
    console.log('Game: World seed: ' + this.settings.worldSeed);

    /*----- setup -----*/

    // audio loader

    this.audioLoader = new AudioLoader();
    this.audioListener = null;
    this.audioInitialized = false;

    // renderer

    this.renderer = new WebGLRenderer({ canvas: this.canvas });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.7;
    this.renderer.outputColorSpace = SRGBColorSpace;
    document.body.appendChild(this.renderer.domElement);

    // scene

    this.scene = new Scene();

    // camera (for pointer lock controls, player creates own camera)

    this.camera = new PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 1000);

    // controls

    this.controls = new PointerLockControls(this.camera, document.body);
    this.playerController = new PlayerController();

    // create player

    if (this.settings.mode == 'drive') {
      this.player = new PlayerCar({
        scene: this.scene,
        assets: this.assets,
        collider: this.collider,
        windshieldShader: this.settings.windshieldShader,
        respawnX: -this.roadWidth / 2,
        onCrash: setCrashMessage,
        controller: this.playerController,
        x: userSettings.view?.x ?? -this.roadWidth / 2,
        z: userSettings.view?.z ?? 0,
      });
    } else {
      this.player = new Player({
        scene: this.scene,
        controller: this.playerController,
        x: userSettings.view?.x ?? 0,
        z: userSettings.view?.z ?? 0,
      });
    }
    if (userSettings.street && this.player instanceof Player) {
      this.player.min_height = 1.65;
      this.player.walk_speed = 0.2;
      this.player.run_speed = 0.8;
      this.player.camera.near = 0.2;
    }
    const lens = userSettings.fov ?? (cinematic && mode === 'freeroam' ? 45 : this.player.camera.fov);
    this.player.camera.fov = this.player.camera_fov_to = Math.max(
      30,
      Math.min(mode === 'drive' ? 70 : 90, lens),
    );
    this.player.camera.updateProjectionMatrix();
    if (userSettings.view) this.applyStartView(userSettings.view);

    // radio

    this.radio = null;

    /*----- post processing -----*/

    this.composer = new EffectComposer(this.renderer);
    this.districtNoise = createDistrictNoise(this.settings.worldSeed);

    // render pass
    this.composer.addPass(new RenderPass(this.scene, this.player.camera));
    if (this.environment.name === 'night') {
      for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
        target.depthTexture = new DepthTexture(target.width, target.height, UnsignedIntType);
      }
      // Glass must not replace the city's depth with the windshield's depth.
      // It still tests against the cockpit and keeps its existing shading.
      if (mode === 'drive') {
        this.assets.getMaterial('spinner_windows_' + this.settings.windshieldShader).depthWrite = false;
      }
      if (this.settings.rain > 0) {
        // Reflections first, so they show the city without the streaks.
        this.wet = new WetPass(
          this.player.camera,
          this.assets.time,
          this.settings.rain,
          new Color(this.environment.fog.color),
          this.assets.streetSeed !== undefined,
        );
        this.composer.addPass(this.wet);
        // The cockpit holds the drive camera; keep rain outside its glass.
        this.rain = new RainPass(
          this.player.camera,
          this.settings.worldSeed,
          this.assets.time,
          this.settings.rain,
          mode === 'drive' ? 2.6 : 0.6,
          (x, z) => districtKindAt(this.districtNoise, x, z),
        );
        this.composer.addPass(this.rain);
      }
      const player = this.player;
      const glass =
        this.rain && player instanceof PlayerCar
          ? new GlassMaskPass(player.camera, player.car, player.car_windows)
          : null;
      if (glass) this.composer.addPass(glass);
      this.heightFog = new HeightFogPass(
        this.player.camera,
        this.settings.worldSeed,
        this.districtNoise,
        cinematic,
        this.rain,
        this.assets.time,
      );
      this.composer.addPass(this.heightFog);
      const { glow, composite } = this.heightFog;
      if (glow) {
        glow.enabled = !this.settings.lab;
        this.plumes = new PlumePass(
          this.player.camera,
          this.settings.worldSeed,
          this.assets.time,
          glow.texture,
          () => composite.uniforms.tDepth.value,
        );
        this.composer.addPass(this.plumes);
      }
      if (cinematic) {
        this.grade = cinematicGrade();
        this.composer.addPass(this.grade);
      }
      // Drops on the glass sit in front of the haze; before FXAA and bloom
      // so their highlights bloom like any other light.
      const rain = this.rain;
      if (glass && rain && player instanceof PlayerCar) {
        this.windshield = new WindshieldPass(
          player.camera,
          player.car,
          glass,
          this.assets.time,
          this.settings.rain,
          () => player.velocity.length() * 60,
          () => rain.front,
        );
        this.composer.addPass(this.windshield);
      }
    }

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
    if (this.environment.name == 'night') {
      bloomPass.threshold = 0.0;
      bloomPass.strength = 1.5;
      bloomPass.radius = 1.0;
    } else if (this.environment.name == 'day') {
      bloomPass.threshold = 0;
      bloomPass.strength = 0.35;
      bloomPass.radius = 1;
    }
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
          if (pass instanceof GlassMaskPass) return 'glass';
          if (pass === this.wet) return 'wet';
          if (pass === this.rain) return 'rain';
          if (pass === this.heightFog) return 'fog';
          if (pass === this.plumes) return 'plumes';
          if (pass === this.grade) return 'grade';
          if (pass === this.windshield) return 'windshield';
          if (pass === this.fxaa) return 'fxaa';
          return 'bloom';
        }),
      );
    }

    /*----- environment -----*/

    // sky and fog

    // Match the far silhouettes to the sky. The height pass supplies the gradient.
    this.scene.background = cinematic
      ? new Color(this.environment.fog.color)
      : this.assets.getTexture(this.environment.sky);

    // this.scene.environment = this.assets.getTexture(this.environment.environmentMap);

    this.scene.fog = new Fog(
      this.environment.fog.color,
      this.environment.fog.start,
      this.environment.fog.end,
    );

    // lights

    const light_sun = (this.sunLight = new DirectionalLight(
      this.environment.sun.color,
      this.environment.sun.intensity,
    ));
    light_sun.castShadow = false;
    light_sun.position.x = this.environment.sun.x;
    light_sun.position.y = this.environment.sun.y;
    light_sun.position.z = this.environment.sun.z;
    this.scene.add(light_sun);
    this.scene.add(light_sun.target);

    const light_ambient = (this.ambientLight = new AmbientLight(
      this.environment.ambient.color,
      this.environment.ambient.intensity,
    ));
    this.scene.add(light_ambient);

    if (cinematic) (this.assets.getMaterial('beacon_red') as MeshPhongMaterial).emissiveIntensity = 2.4;
    this.assets.setBuildingHues(this.settings.worldSeed);
    for (const [key, material] of Object.entries(this.assets.materials)) {
      if (key === 'storefronts' || /^(mega_)?building_\d+$/.test(key)) {
        installFacadeLighting(
          material as MeshPhongMaterial,
          this.settings.worldSeed,
          this.assets.getTexture('roof_panels'),
          key === 'storefronts' ? 'storefront' : key === 'mega_building_01' ? 'mega' : 'tower',
        );
      }
    }

    /*----- generators -----*/

    this.cityLights = [];

    this.instances = new InstancePool(this.scene);

    // what generator items need from the game
    const world: WorldContext = {
      seed: this.settings.worldSeed,
      noise: this.districtNoise,
      spotLights: this.environment.spotLights,
      assets: this.assets,
      scene: this.scene,
      collider: this.collider,
      player: this.player,
      cityLights: this.cityLights,
      instances: this.instances,
      planned:
        this.labTextures && !this.settings.lab
          ? new PlannedKit(
              this.settings.worldSeed,
              this.labTextures,
              this.assets.getTexture('env_night'),
              this.assets.time,
              this.environment.name === 'night',
            )
          : undefined,
      architecture:
        cinematic && !this.labTextures && userSettings.architecture !== 'legacy'
          ? new ArchitectureKit(
              this.assets.time,
              (id) => this.assets.getMaterial('building_' + id) as MeshPhongMaterial,
              this.assets.getTexture('env_night'),
            )
          : undefined,
      roads: cinematic
        ? new RoadKit(this.settings.worldSeed, this.instances, this.assets.time, this.assets.streetSeed)
        : undefined,
      furniture:
        this.labTextures && !this.settings.lab
          ? new StreetFurnitureKit(
              this.assets.time,
              this.environment.name === 'night',
              cinematic,
              this.assets.streetSeed,
              new StorefrontKit(
                this.assets.getTexture('shop_rooms'),
                this.assets.getTexture('ads_neon'),
                this.assets.getTexture('env_night'),
                this.environment.name === 'night',
              ),
            )
          : undefined,
      vehicles:
        !isModelCity(userSettings.architecture) && cinematic ? new VehicleKit(this.assets.time) : undefined,
      signLights: (this.signLights = cinematic ? new SignLightMap() : null) ?? undefined,
      lampLights:
        (this.lampLights = cinematic
          ? new SignLightMap(lampLightUniforms.uLampLight, lampLightUniforms.uLampLightRect)
          : null) ?? undefined,
      plumes: this.plumes ?? undefined,
      rooftops:
        userSettings.architecture !== 'legacy'
          ? new RooftopKit(
              this.settings.worldSeed,
              this.environment.name === 'night',
              cinematic ? this.assets.time : undefined,
            )
          : undefined,
      hybrid: userSettings.architecture === 'hybrid',
      original: userSettings.architecture === 'legacy',
      time: this.assets.time,
    };

    this.planned = world.planned;
    this.furniture = world.furniture;
    this.furniture?.prepare();
    this.updateDetail();
    this.bindGraphics();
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
    if (this.environment.cityLights && !this.settings.lab) {
      // create lights
      for (let i = 0; i < 10; i++) {
        const light = new PointLight(0x000000, 100, 2000);
        light.decay = 1;
        const l = {
          light: light,
          free: true,
        };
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

    this.controls.addEventListener('lock', () => this.onControlsLock());
    this.controls.addEventListener('unlock', () => this.onControlsUnlock());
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
      night: this.environment.name === 'night',
      instances: this.instances,
      ground: { geometry: this.assets.getModel('ground'), material: this.assets.getMaterial('ground') },
      roads: world.roads,
      legacy:
        settings.reference === 'legacy'
          ? {
              geometry: this.assets.getModel('skyscraper_01'),
              material: this.assets.getMaterial('building_01'),
            }
          : undefined,
    });
    if (this.player instanceof Player) this.player.min_height = 1.5;
    if (!userSettings.view) this.applyLabPose(settings.view);
    console.log('Game: ' + this.lab.info());
  }

  // moves the camera to one of the lab's framed poses
  applyLabPose(view: import('./settings.ts').LabView): void {
    if (!this.lab) return;
    const pose = this.lab.pose(view);
    if (this.player instanceof Player) this.player.body.position.set(pose.x, pose.alt, pose.z);
    this.applyStartView(pose);
    if (userSettings.fov === undefined) {
      this.player.camera.fov = this.player.camera_fov_to = pose.fov;
      this.player.camera.updateProjectionMatrix();
    }
    if (this.player instanceof Player) this.player.camera.position.copy(this.player.body.position);
    const f = (v: number) => String(Math.round(v * 100) / 100);
    console.log(
      `Game: lab pose ${view}: seed=${String(this.settings.worldSeed)}&at=${f(pose.x)},${f(pose.z)}` +
        `&alt=${f(pose.alt)}&yaw=${f(pose.yaw)}&pitch=${f(pose.pitch)}&fov=${f(pose.fov)}`,
    );
  }

  // ?at=&alt=&yaw=&pitch=: start somewhere else (manual testing, shared views)
  applyStartView(view: StartView): void {
    const player = this.player;
    // generators are built around the camera, so move it before they are created
    player.camera.position.set(view.x, player.camera.position.y, view.z);
    if (player instanceof Player) {
      if (view.alt !== undefined) player.body.position.y = view.alt;
      const target = player.camera_target;
      if (view.yaw !== undefined) target.rotation.y = Math.PI + (view.yaw * Math.PI) / 180;
      if (view.pitch !== undefined) target.rotation.x = (view.pitch * Math.PI) / 180;
      player.camera.rotation.copy(target.rotation);
    }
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

  initAudio(): void {
    if (!this.audioInitialized) {
      const player = this.player;
      this.audioListener = new AudioListener();
      this.player.camera.add(this.audioListener);

      // music
      if (this.settings.music) {
        this.radio = new Radio({
          audioListener: this.audioListener,
          controller: this.playerController,
        });
      }
      // sound effects
      if (this.settings.soundFx) {
        // traffic ambient
        const soundTrafficAmbient = new Audio(this.audioListener);
        this.audioLoader.load('assets/sounds/traffic_ambient.wav', function (buffer) {
          soundTrafficAmbient.setBuffer(buffer);
          soundTrafficAmbient.setLoop(true);
          soundTrafficAmbient.setVolume(1);
          soundTrafficAmbient.play();
        });
        // car sounds
        if (player instanceof PlayerCar) {
          const soundCarAmbient = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/car_ambient.wav', function (buffer) {
            soundCarAmbient.setBuffer(buffer);
            soundCarAmbient.setLoop(true);
            soundCarAmbient.setVolume(1);
            soundCarAmbient.play();
          });
          const soundCarWind = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/car_wind.wav', function (buffer) {
            soundCarWind.setBuffer(buffer);
            soundCarWind.setLoop(true);
            soundCarWind.setVolume(0);
            soundCarWind.play();
            player.soundWind = soundCarWind;
          });
          const soundCarStress = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/car_stress.wav', function (buffer) {
            soundCarStress.setBuffer(buffer);
            soundCarStress.setLoop(true);
            soundCarStress.setVolume(0);
            soundCarStress.play();
            player.soundStress = soundCarStress;
          });
          const soundCarChimeUp = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/chime_up.wav', function (buffer) {
            soundCarChimeUp.setBuffer(buffer);
            soundCarChimeUp.setLoop(false);
            soundCarChimeUp.setVolume(1);
            player.soundChimeUp = soundCarChimeUp;
          });
          const soundCarChimeDown = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/chime_down.wav', function (buffer) {
            soundCarChimeDown.setBuffer(buffer);
            soundCarChimeDown.setLoop(false);
            soundCarChimeDown.setVolume(1);
            player.soundChimeDown = soundCarChimeDown;
          });
          const soundCarCrash = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/crash.wav', function (buffer) {
            soundCarCrash.setBuffer(buffer);
            soundCarCrash.setLoop(false);
            soundCarCrash.setVolume(1);
            player.soundCrash = soundCarCrash;
          });
        }
        // city sounds
        else {
          const soundCityAmbient = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/city_ambient.wav', function (buffer) {
            soundCityAmbient.setBuffer(buffer);
            soundCityAmbient.setLoop(true);
            soundCityAmbient.setVolume(0);
            soundCityAmbient.play();
            player.soundCityAmbient = soundCityAmbient;
          });
          const soundWind = new Audio(this.audioListener);
          this.audioLoader.load('assets/sounds/car_wind.wav', function (buffer) {
            soundWind.setBuffer(buffer);
            soundWind.setLoop(true);
            soundWind.setVolume(0);
            soundWind.play();
            player.soundWind = soundWind;
          });
        }
      }

      this.audioInitialized = true;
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
    const k = frameScale(delta);
    delta = k / 60;
    const worldK = k * this.timeScale;

    // fade in (~2.6 s, easing in like the original did at 60 Hz)

    if (this.canvasOpacity < 1) {
      this.fadeTime += delta;
      this.canvasOpacity = Math.min(0.15 * this.fadeTime * this.fadeTime, 1);
      this.canvas.style.opacity = String(this.canvasOpacity);
      this.masterVolume = this.canvasOpacity;
    }

    // master volume

    if (this.playerController.key_plus) {
      this.userMasterVolume = Math.min(this.userMasterVolume + 0.02 * k, 1);
    }
    if (this.playerController.key_minus) {
      this.userMasterVolume = Math.max(this.userMasterVolume - 0.02 * k, 0);
    }

    if (this.audioListener) {
      this.audioListener.setMasterVolume(this.masterVolume * this.userMasterVolume);
    }

    // update

    if (this.stats) this.stats.beginUpdate();
    this.player.update(worldK);
    if (this.radio) this.radio.update();
    this.playerController.update();

    this.assets.time.value += worldK / 60;
    this.trackCameraVelocity(worldK);
    if (this.planned) this.planned.switchBudget = 1;
    if (this.generatorCityBlock !== null) this.generatorCityBlock.update(worldK);
    if (this.generatorCityLights !== null) this.generatorCityLights.update(worldK);
    if (this.generatorTraffic !== null) this.generatorTraffic.update(worldK);

    // render

    this.planned?.trim(this.instances, profiles[this.adaptive.active].cacheMiB * 1048576);
    this.instances.cull(this.player.camera);
    this.signLights?.update(this.renderer, this.player.camera.position);
    this.lampLights?.update(this.renderer, this.player.camera.position);

    if (this.stats) this.stats.begin();
    this.composer.render();
    if (this.stats) this.stats.end(delta);
    // this.renderer.render(this.scene, this.player.camera);

    // start collision checking
    if (!this.collider.enabled) this.collider.enabled = true;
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

  getEnvironment(id: EnvironmentName): Environment {
    const environments: Record<EnvironmentName, Environment> = {
      night: {
        name: 'night',
        sky: 'sky_night',
        environmentMap: 'env_night',
        cityLights: true,
        windowLights: true,
        spotLights: true,
        fog: {
          color: 0x12122a,
          start: 0,
          end: 2700,
        },
        sun: {
          color: 0x8b79ff,
          intensity: 0.4,
          x: 1,
          y: 0.5,
          z: 0.25,
        },
        ambient: {
          color: 0x1b2c80,
          intensity: 0.25,
        },
      },
      day: {
        name: 'day',
        sky: 'sky_day',
        environmentMap: 'env_day',
        cityLights: false,
        windowLights: false,
        spotLights: false,
        fog: {
          color: 0xaf6a3b,
          start: -500,
          end: 2700,
        },
        sun: {
          color: 0xffa25e,
          intensity: 2,
          x: 1,
          y: 0.2,
          z: 0.65,
        },
        ambient: {
          color: 0x825233,
          intensity: 0.65,
        },
      },
    };

    return environments[id];
  }

  private updateDetail() {
    if (!this.planned) return;
    const detail = profiles[this.adaptive.active].detail;
    this.planned.detailScale = detail;
    this.furniture?.setDetailScale(detail);
    this.planned.material.facade.detailScale.value = detail;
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
      if (this.controls.isLocked) this.controls.unlock();
      this.showGraphics();
      showPaused(this.settings.mode);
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

    this.player.onWindowResize();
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
    this.initAudio();
    this.controls.lock();
  }

  // start the world (no user gesture needed); the canvas and the volume fade in
  launch(): void {
    this.init();
    hideOverlay();
  }

  // a click while not in control: take it
  onCanvasClick(): void {
    if (this.initialized && !this.controls.isLocked) this.onEnterClick();
  }
  onControlsLock(): void {
    this.playerController.enabled = true;
  }
  onControlsUnlock(): void {
    this.playerController.enabled = false;
    if (this.uiOnUnfocus) {
      this.showGraphics();
      showPaused(this.settings.mode);
    }
  }
}
