import { sidewalkGeometry, sidewalkMaterial } from '../rendering/sidewalk.ts';
import { SIGN_LIGHT_GLSL, signLightUniforms } from '../rendering/signLight.ts';
import { markRoofFaces } from '../rendering/windowLighting.ts';
import {
  LoadingManager,
  TextureLoader,
  EquirectangularReflectionMapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  VideoTexture,
  RepeatWrapping,
  PlaneGeometry,
  MeshPhongMaterial,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  AdditiveBlending,
  NormalBlending,
  DoubleSide,
} from 'three';

import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

import { setLoadProgress } from '../ui/boot.ts';
import { hashFloat } from '../hash.ts';
import type { Seed } from '../hash.ts';
import type { BufferGeometry, Group, Material, Mesh, Texture } from 'three';
import type { Environment } from '../Game.ts';
import { CELL_SIZE } from '../generation/world.ts';
import type { launchAssets } from '../assets/manifest.ts';
import { fadeTraffic } from '../rendering/vehicles.ts';
import { useInstanceArt } from '../rendering/adArt.ts';
import { beamMaterial, hologramMaterial, useHologramShading } from '../rendering/hologram.ts';
import type { ModelEntry, TextureEntry } from '../assets/manifest.ts';

// building texture sets of the commercial buildings, beyond the original ten
const NEW_BUILDING_IDS = ['11', '12', '13'];

// the geometry of an OBJ file's first mesh
const firstGeometry = (obj: Group): BufferGeometry => (obj.children[0] as Mesh).geometry;

// Loads the selected textures and models and creates the materials, keyed by name.
class AssetManager {
  streetSeed?: number;
  path = '';
  environment: Environment;
  onLoad: () => void;

  textureAnisotropy = 8;
  buildingWindowsEmissiveIntensity: number;
  storefrontsEmissiveIntensity: number; // a little under the windows: the shop art is bright
  adsEmissiveIntensity = 0.1; // rooftop holograms
  signsEmissiveIntensity = 0.3; // wall signs (dark-background art, emission only)
  time = { value: 0 }; // world time in seconds, the animated materials' clock (Game advances it)
  videos: HTMLVideoElement[] = []; // video textures; they play once the world starts (playVideos)

  textures: Record<string, Texture> = {};
  models: Record<string, BufferGeometry> = {};
  materials: Record<string, Material> = {};

  loadingManager!: LoadingManager;
  textureLoader!: TextureLoader;
  objLoader!: OBJLoader;

  // onLoad: called when everything has loaded
  constructor({ environment, onLoad }: { environment: Environment; onLoad: () => void }) {
    this.environment = environment;
    this.onLoad = onLoad;
    this.buildingWindowsEmissiveIntensity = environment.windowLights ? 1.5 : 0;
    this.storefrontsEmissiveIntensity = this.buildingWindowsEmissiveIntensity * 0.6;
  }

  setPath(path: string): void {
    this.path = path;
  }

  load({ textures, models, streetSeed, standaloneRoads }: ReturnType<typeof launchAssets>): void {
    console.log('AssetManager: Loading assets');

    /*----- loaders -----*/

    this.loadingManager = new LoadingManager();
    this.loadingManager.onProgress = (_url, itemsLoaded, itemsTotal) => {
      setLoadProgress(itemsLoaded, itemsTotal);
    };
    this.loadingManager.onLoad = () => {
      console.log('AssetManager: Assets loaded');
      this.onLoad();
    };
    this.loadingManager.onError = (url) => {
      console.error('AssetManager: Failed to load ' + url);
    };

    this.textureLoader = new TextureLoader(this.loadingManager);
    this.objLoader = new OBJLoader(this.loadingManager);

    for (const entry of textures) this.loadTexture(entry);
    for (const entry of models) this.loadModel(entry);

    // generated geometry
    this.streetSeed = streetSeed;
    this.models['ground'] =
      streetSeed === undefined ? new PlaneGeometry(CELL_SIZE, CELL_SIZE) : sidewalkGeometry(standaloneRoads);
    this.models['smoke'] = new PlaneGeometry(64, 64);
    // unit quads for wall signs, one per atlas (see SIGN_MODELS)
    this.models['sign_neon'] = new PlaneGeometry(1, 1);
    this.models['sign_posters'] = new PlaneGeometry(1, 1);
    this.models['sign_screens'] = new PlaneGeometry(1, 1);
    this.models['sign_videos'] = new PlaneGeometry(1, 1);

    this.createMaterials(standaloneRoads);
  }

  loadTexture({ key, file, srgb, equirect, tiled, repeat, anisotropic, video }: TextureEntry): void {
    const texture = (this.textures[key] = video
      ? this.loadVideo(file, video)
      : this.textureLoader.load(this.path + file));
    if (srgb) texture.colorSpace = SRGBColorSpace;
    if (equirect) {
      texture.mapping = EquirectangularReflectionMapping;
      texture.magFilter = LinearFilter;
    }
    if (tiled || repeat) {
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
    }
    if (tiled || anisotropic) texture.anisotropy = this.textureAnisotropy;
    if (repeat) texture.repeat.set(repeat, repeat);
  }

  // A muted, looping video texture. It counts as loaded once its first frame
  // is ready, and holds that frame until playVideos().
  loadVideo(file: string, fallback: string): VideoTexture {
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    for (const src of [file, fallback]) {
      const source = document.createElement('source');
      source.src = this.path + src;
      source.type = src.endsWith('.webm') ? 'video/webm' : 'video/mp4';
      video.appendChild(source);
    }
    const texture = new VideoTexture(video);
    // mipmaps, so distant screens don't shimmer (regenerated with every frame)
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    const url = this.path + file;
    this.loadingManager.itemStart(url);
    video.addEventListener(
      'loadeddata',
      () => {
        texture.needsUpdate = true; // the first frame, also while paused
        this.loadingManager.itemEnd(url);
      },
      { once: true },
    );
    video.addEventListener(
      'error',
      () => {
        this.loadingManager.itemError(url);
        this.loadingManager.itemEnd(url);
      },
      { once: true, capture: true }, // errors fire on the <source> elements
    );
    video.load();
    this.videos.push(video);
    return texture;
  }

  // Starts the video ads (muted, so browsers allow it without a user gesture).
  playVideos(): void {
    for (const video of this.videos) video.play().catch(() => {});
  }

  loadModel({ key, file, collides, rotateY }: ModelEntry): void {
    this.objLoader.load(this.path + file, (obj) => {
      const geometry = (this.models[key] = firstGeometry(obj));
      if (rotateY) geometry.rotateY(rotateY);
      if (collides) {
        markRoofFaces(geometry);
        geometry.computeBoundsTree();
      }
    });
  }

  // Materials are created in a fixed order: material ids break ties in
  // three.js render sorting, so reordering them can change the image.
  createMaterials(standaloneRoads: boolean): void {
    if (this.streetSeed !== undefined)
      this.materials.ground = sidewalkMaterial(
        this.streetSeed,
        this.environment.name === 'day',
        standaloneRoads,
      );
    else {
      this.materials['ground'] = new MeshPhongMaterial({
        map: this.getTexture('ground'),
        emissive: 0x0090ff,
        emissiveMap: this.getTexture('ground_em'),
        emissiveIntensity: this.environment.name == 'night' ? 0.2 : 0,
        shininess: 0,
      });
      // the signs' coloured light on the pavements round them (black without the map)
      this.materials['ground'].onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, signLightUniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSignP;')
          .replace(
            '#include <worldpos_vertex>',
            '#include <worldpos_vertex>\n#ifdef USE_INSTANCING\nvSignP = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;\n#else\nvSignP = (modelMatrix * vec4(transformed, 1.)).xyz;\n#endif',
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSignP;\n' + SIGN_LIGHT_GLSL)
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * signLight(vSignP, vec3(0., 1., 0.), 0.) * 2.;',
          );
      };
      this.materials['ground'].customProgramCacheKey = () => 'ground-signs';
    }

    if (this.textures.spinner_interior) {
      this.materials['spinner_interior'] = new MeshStandardMaterial({
        map: this.getTexture('spinner_interior'),
        normalMap: this.getTexture('spinner_interior_norm'),
        aoMap: this.getTexture('spinner_interior_ao'),
        aoMapIntensity: 1,
        roughness: 0.6,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: this.getTexture('spinner_interior_em'),
        emissiveIntensity: 0.1,
      });
      this.materials['spinner_exterior'] = new MeshPhongMaterial({
        map: this.getTexture('spinner_exterior'),
        shininess: 0,
      });
    }

    if (this.textures.spinner_windows_rough) {
      this.materials['spinner_windows_advanced'] = new MeshPhysicalMaterial({
        color: 0xffffff,
        transparent: false,
        opacity: 1,
        roughness: 0.5,
        roughnessMap: this.getTexture('spinner_windows_rough'),
        metalness: 0,
        reflectivity: 1, //0.5
        transmission: 1,
        transmissionMap: this.getTexture('spinner_windows_trans'),
        thickness: 0.01,
        normalMap: this.getTexture('spinner_windows_norm'),
      });
    }

    if (this.textures.env_night_windshield) {
      this.materials['spinner_windows_simple'] = new MeshStandardMaterial({
        color: 0x808080,
        transparent: true,
        opacity: 0.1,
        envMap: this.getTexture('env_night_windshield'),
        roughness: 0,
        metalness: 1,
        normalMap: this.getTexture('spinner_windows_norm'),
        blending: AdditiveBlending,
      });
    }

    if (this.textures.cars) {
      this.materials['cars'] = new MeshPhongMaterial({
        map: this.getTexture('cars'),
        emissive: 0xffffff,
        emissiveMap: this.getTexture('cars_em'),
        emissiveIntensity: 1.0,
        side: DoubleSide,
      });
      this.materials['cars'].onBeforeCompile = fadeTraffic;
    }

    if (this.textures.storefronts) {
      this.materials['storefronts'] = new MeshPhongMaterial({
        map: this.getTexture('storefronts'),
        emissive: 0xffffff,
        emissiveMap: this.getTexture('storefronts_em'),
        emissiveIntensity: this.storefrontsEmissiveIntensity,
        shininess: 0,
      });
    }

    // Match floor density across tiles with different numbers of source rows.
    // Only V repeats, so the two atlas halves stay separate.
    const facade = (key: string, repeats: number) => {
      if (!this.textures[key]) return;
      for (const suffix of ['', '_em', '_surface']) {
        this.getTexture(key + suffix).repeat.y = repeats;
      }
      this.materials[key] = new MeshPhongMaterial({
        map: this.getTexture(key),
        normalMap: this.getTexture(key + '_surface'),
        specular: 0xffffff,
        envMap: this.getTexture('env_night'),
        emissive: 0xffffff,
        emissiveMap: this.getTexture(key + '_em'),
        emissiveIntensity: this.buildingWindowsEmissiveIntensity,
      });
    };
    const repeats = [4, 1.6, 4, 3, 3.2, 1.7, 3.2, 4, 4, 4];
    repeats.forEach((v, i) => facade('building_' + this.padNumber(i + 1), v));
    facade('mega_building_01', 1);

    if (this.textures.ads_neon) {
      // wall signs: one material per art atlas; each sign instance samples its
      // own art rectangle (src/rendering/adArt.ts). Emission only: a black diffuse colour keeps the
      // district lights from washing every panel in their colour. Every sign
      // is an opaque board, neon too: drawn additively, a neon sign let the
      // wall, its windows or the skyline behind show through its dark ground,
      // which read as a reflection. A depth
      // bias keeps every sign in front of its wall at any distance (the wall is
      // within the depth buffer's error far away, and the two flickered).
      for (const key of ['ads_neon', 'ads_posters', 'ads_screens']) {
        const material = (this.materials[key] = new MeshPhongMaterial({
          color: 0x000000,
          specular: 0x000000,
          emissive: 0xffffff,
          emissiveMap: this.getTexture(key),
          emissiveIntensity: this.signsEmissiveIntensity,
          blending: NormalBlending,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -4,
          // an opaque panel takes the haze like the wall it hangs on
          fog: true,
        }));
        useInstanceArt(material, this.time);
      }
    }

    if (this.textures.ads_large_01) {
      // ads large
      for (let i = 0; i < 5; i++) {
        const id = this.padNumber(i + 1);
        this.materials['ads_large_' + id] = new MeshPhongMaterial({
          // map: this.getTexture('ads_large_'+id),
          emissive: 0xffffff,
          emissiveMap: this.getTexture('ads_large_' + id),
          emissiveIntensity: this.adsEmissiveIntensity,
          blending: AdditiveBlending,
          fog: false,
          side: DoubleSide,
        });
      }

      // smoke
      for (let i = 0; i < 3; i++) {
        const id = this.padNumber(i + 1);
        this.materials['smoke_' + id] = new MeshPhongMaterial({
          alphaMap: this.getTexture('smoke_' + id),
          color: 0xffffff,
          shininess: 0,
          specular: 0x000000,
          blending: AdditiveBlending,
          depthWrite: false,
          transparent: false,
        });
      }

      // spotlights
      for (let i = 0; i < 4; i++) {
        const id = this.padNumber(i + 1);
        this.materials['spotlight_' + id] = new MeshPhongMaterial({
          alphaMap: this.getTexture('spotlight_' + id),
          color: 0xffffff,
          shininess: 0,
          specular: 0x000000,
          blending: AdditiveBlending,
          depthWrite: false,
          transparent: false,
        });
      }

      // rooftop toppers: the large ad materials with hologram shading
      for (let i = 0; i < 5; i++) {
        const id = this.padNumber(i + 1);
        const material = (this.materials['hologram_large_' + id] = this.materials['ads_large_' + id].clone());
        useHologramShading(material, this.time);
      }

      // hologram projections (src/rendering/hologram.ts), from the picture atlases
      for (const atlas of ['posters', 'screens']) {
        this.materials['hologram_' + atlas] = hologramMaterial(this.getTexture('ads_' + atlas), this.time);
      }
      this.materials.hologram_beam = beamMaterial(this.time);
    }

    if (this.textures.ads_videos) {
      // video ads: like the other wall signs (created last, to keep material ids)
      const videos = (this.materials['ads_videos'] = new MeshPhongMaterial({
        color: 0x000000,
        specular: 0x000000,
        emissive: 0xffffff,
        emissiveMap: this.getTexture('ads_videos'),
        emissiveIntensity: this.signsEmissiveIntensity,
        blending: NormalBlending,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -4,
        fog: true,
      }));
      useInstanceArt(videos, this.time);
    }

    // commercial towers (after the videos, to keep material ids), and red beacons
    NEW_BUILDING_IDS.forEach((id, i) => facade('building_' + id, [2.1, 1.8, 1.9][i]));
    this.materials['beacon_red'] = new MeshPhongMaterial({
      color: 0x000000,
      emissive: 0xff0018,
      emissiveIntensity: this.environment.windowLights ? 0.6 : 0.2, // subtle: the bloom spreads them
      side: DoubleSide,
    });
  }

  // Pale emissive window tint per building material, derived from the world
  // seed. Materials are created before the seed is final (it can still change
  // in the settings form), so this runs at launch.
  setBuildingHues(seed: Seed): void {
    for (let i = 0; i < 10 + NEW_BUILDING_IDS.length; i++) {
      const id = this.padNumber(i + 1);
      if (!this.materials['building_' + id]) continue;
      // Window light per material: mostly warm white, some cool white.
      const h = hashFloat(seed, i, 'building-hue');
      const hue = h < 0.75 ? 0.06 + 0.07 * (h / 0.75) : 0.55 + 0.08 * ((h - 0.75) / 0.25);
      (this.materials['building_' + id] as MeshPhongMaterial).emissive.setHSL(hue, 0.7, 0.9, SRGBColorSpace);
    }
  }

  getTexture(id: string): Texture {
    return this.textures[id];
  }

  getModel(id: string): BufferGeometry {
    return this.models[id];
  }

  getMaterial(id: string): Material {
    return this.materials[id];
  }

  // utils

  padNumber(num: number): string {
    const i = num.toString();
    return i.padStart(2, '0');
  }
}

export { AssetManager };
