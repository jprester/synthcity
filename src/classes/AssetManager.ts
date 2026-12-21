import { sidewalkGeometry, sidewalkMaterial } from '../rendering/sidewalk.ts';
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
import type { BufferGeometry, Group, Material, Mesh, Texture } from 'three';
import type { Environment } from '../Game.ts';
import type { launchAssets } from '../assets/manifest.ts';
import { fadeTraffic } from '../rendering/vehicles.ts';
import { useInstanceArt } from '../rendering/adArt.ts';
import type { ModelEntry, TextureEntry } from '../assets/manifest.ts';

// the geometry of an OBJ file's first mesh
const firstGeometry = (obj: Group): BufferGeometry => (obj.children[0] as Mesh).geometry;

// Loads the selected textures and models and creates the materials, keyed by name.
class AssetManager {
  streetSeed!: number;
  path = '';
  environment: Environment;
  onLoad: () => void;

  textureAnisotropy = 8;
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
    this.models['ground'] = sidewalkGeometry(standaloneRoads);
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
    // Settle once: a second itemEnd would report the assets as loaded one
    // item too early.
    let settled = false;
    const settle = (failed: boolean) => {
      if (settled) return;
      settled = true;
      if (failed) this.loadingManager.itemError(url);
      else texture.needsUpdate = true; // the first frame, also while paused
      this.loadingManager.itemEnd(url);
    };
    video.addEventListener('loadeddata', () => settle(false));
    // A source that can't be used fails on its own element, and the browser
    // tries the next: only the last one's failure is final.
    video.lastElementChild!.addEventListener('error', () => settle(true));
    video.addEventListener('error', () => settle(true));
    video.load();
    this.videos.push(video);
    return texture;
  }

  // Starts the video ads (muted, so browsers allow it without a user gesture).
  playVideos(): void {
    for (const video of this.videos) video.play().catch(() => {});
  }

  loadModel({ key, file, rotateY }: ModelEntry): void {
    this.objLoader.load(this.path + file, (obj) => {
      const geometry = (this.models[key] = firstGeometry(obj));
      if (rotateY) geometry.rotateY(rotateY);
    });
  }

  // Materials are created in a fixed order: material ids break ties in
  // three.js render sorting, so reordering them can change the image.
  createMaterials(standaloneRoads: boolean): void {
    this.materials.ground = sidewalkMaterial(
      this.streetSeed,
      this.environment.name === 'day',
      standaloneRoads,
    );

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
}

export { AssetManager };
