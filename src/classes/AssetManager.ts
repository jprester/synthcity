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
  NormalBlending,
} from 'three';

import { setLoadProgress } from '../ui/boot.ts';
import type { BufferGeometry, Material, Texture } from 'three';
import type { launchAssets } from '../assets/manifest.ts';
import { FILM_ATLASES, filmKey, useInstanceArt } from '../rendering/adArt.ts';
import type { TextureEntry } from '../assets/manifest.ts';

// Loads the selected textures and creates the shared geometry and materials, keyed by name.
const FILM_LIGHT = 0.8; // a film's brightness, next to a screen's

class AssetManager {
  streetSeed!: number;
  path = '';
  onLoad: () => void;

  textureAnisotropy = 8;
  signsEmissiveIntensity = 0.34; // wall signs (dark-background art, emission only)
  time = { value: 0 }; // world time in seconds, the animated materials' clock (Game advances it)
  videos: HTMLVideoElement[] = []; // video textures; they play once the world starts (playVideos)

  textures: Record<string, Texture> = {};
  models: Record<string, BufferGeometry> = {};
  materials: Record<string, Material> = {};

  loadingManager!: LoadingManager;
  textureLoader!: TextureLoader;

  // onLoad: called when everything has loaded
  constructor(onLoad: () => void) {
    this.onLoad = onLoad;
  }

  setPath(path: string): void {
    this.path = path;
  }

  load({ textures, streetSeed }: ReturnType<typeof launchAssets>): void {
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

    for (const entry of textures) this.loadTexture(entry);

    // generated geometry
    this.streetSeed = streetSeed;
    this.models['ground'] = sidewalkGeometry();
    // unit quads for wall signs, one per atlas (see SIGN_MODELS)
    this.models['sign_neon'] = new PlaneGeometry(1, 1);
    this.models['sign_posters'] = new PlaneGeometry(1, 1);
    this.models['sign_screens'] = new PlaneGeometry(1, 1);
    this.models['sign_videos'] = new PlaneGeometry(1, 1);
    this.models['sign_billboards'] = new PlaneGeometry(1, 1);
    for (const atlas of FILM_ATLASES) this.models[filmKey(atlas)] = new PlaneGeometry(1, 1);

    this.createMaterials();
  }

  loadTexture({ key, file, srgb, equirect, tiled, anisotropic, video }: TextureEntry): void {
    const texture = (this.textures[key] = video
      ? this.loadVideo(file, video)
      : this.textureLoader.load(this.path + file));
    if (srgb) texture.colorSpace = SRGBColorSpace;
    if (equirect) {
      texture.mapping = EquirectangularReflectionMapping;
      texture.magFilter = LinearFilter;
    }
    if (tiled) {
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
    }
    if (tiled || anisotropic) texture.anisotropy = this.textureAnisotropy;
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

  // Materials are created in a fixed order: material ids break ties in
  // three.js render sorting, so reordering them can change the image.
  createMaterials(): void {
    this.materials.ground = sidewalkMaterial(this.streetSeed);

    if (this.textures.ads_neon) {
      // wall signs: one material per art atlas; each sign instance samples its
      // own art rectangle (src/rendering/adArt.ts). Emission only: a black diffuse colour keeps the
      // district lights from washing every panel in their colour. Every sign
      // is an opaque board, neon too: drawn additively, a neon sign let the
      // wall, its windows or the skyline behind show through its dark ground,
      // which read as a reflection. A depth
      // bias keeps every sign in front of its wall at any distance (the wall is
      // within the depth buffer's error far away, and the two flickered).
      for (const key of ['ads_neon', 'ads_posters', 'ads_screens', 'ads_billboards']) {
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

    // films: light added over a tower's glass, which stays visible through them
    for (const atlas of FILM_ATLASES) {
      const texture = this.textures['ads_' + atlas];
      if (!texture) continue;
      const film = (this.materials[filmKey(atlas)] = new MeshPhongMaterial({
        color: 0x000000,
        specular: 0x000000,
        emissive: 0xffffff,
        emissiveMap: texture,
        emissiveIntensity: this.signsEmissiveIntensity * FILM_LIGHT,
        blending: NormalBlending,
        premultipliedAlpha: true, // light added, over a wall dimmed by alpha
        transparent: true,
        depthWrite: false,
        fog: true,
      }));
      useInstanceArt(film, this.time, true);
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
