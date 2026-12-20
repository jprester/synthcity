// Launch settings, preset from the URL (the game launches as soon as it has
// loaded; the dev panel can relaunch with other values).
//
// Query params (all optional):
//   seed=<int>              world seed
//   mode=drive|freeroam
//   street=1                inspect the city at walking height in freeroam
//   music=0|1  sfx=0|1
//   scale=<float>           render scaling
//   dpr=<float>             highest device pixel ratio rendered (default 1.25; Retina is 2)
//   fps=<int>               frame rate cap (default 60; 0: as fast as the display allows)
//   windshield=simple|advanced
//   stats=1                 performance overlay
//   hold=1                  load, then wait for window.__synthcityLaunch() (capture harness)
//   gui=0|1                 dev tweak panel (default: on under `npm run dev`)
//   look=cinematic|classic   night treatment (default cinematic)
//   architecture=next|hybrid|v1.5|legacy   which city: procedural SynthCity 2.0 buildings (default),
//                           2.0 streets with the older models' towers, the original models with the
//                           towers, districts' mixes and structures added to them, or the originals alone
//   rain=0|1|<0..1>         rain intensity (Cinematic Night only; default 0, dry)
//   fov=<degrees>           vertical field of view (30–70 drive, 30–90 freeroam)
//   env=night|day           environment (day is the original's unused alternative)
//   at=<x>,<z>              start position (world units); freeroam also takes
//   alt=<y> yaw=<deg> pitch=<deg>   height and view direction (yaw 0 looks along -z)
//   videos=0                video ads hold their first frame (deterministic captures)
//
// Architecture lab (SynthCity 2.0 procedural buildings, see docs/ARCHITECTURE_LAB.md):
//   scene=architecture-lab  one generated tower on a test lot instead of the city
//   family=corporate|industrial|residential
//   labView=detail|street|skyline|roof   camera pose framed on the tower (at/alt/yaw/pitch win)
//   labView=trio                         the three families side by side (industrial, corporate, residential)
//   floors=<int> bay=<metres> recess=<metres> shape=narrow|broad   plan overrides
//   context=0|1             seeded surrounding towers (default 1)
//   traffic=0|1             flying traffic in the lab (default 1)
//   debug=role|aperture|emission|room|occupancy   facade debug view
//   detail=0|1|2            force the window detail level (0 far, 1 mid, 2 near)
//   occupancy=<0..2> interior=<metres> gain=<float>   facade shading
//   reference=legacy        an existing city tower at the same spot, for A/B

import type { Seed } from './hash.ts';
import { FAMILY_NAMES, type FamilyName } from './generation/buildingFamilies.ts';

export type Mode = 'drive' | 'freeroam';
export type WindshieldShader = 'simple' | 'advanced';
export type EnvironmentName = 'night' | 'day';
export const ARCHITECTURES = ['next', 'hybrid', 'v1.5', 'legacy'] as const;
export type ArchitectureName = (typeof ARCHITECTURES)[number];
// built from OBJ models alone, without planned buildings or their streets
export const isModelCity = (a: ArchitectureName | undefined) => a === 'legacy' || a === 'v1.5';

// a start view from ?at=&alt=&yaw=&pitch=
export interface StartView {
  x: number;
  z: number;
  alt?: number;
  yaw?: number; // degrees
  pitch?: number; // degrees, negative looks down
}

export type SceneName = 'city' | 'architecture-lab';
export type LabView = 'detail' | 'street' | 'skyline' | 'roof' | 'trio';
export const LAB_VIEWS: readonly LabView[] = ['detail', 'street', 'skyline', 'roof', 'trio'];
export const LAB_DEBUG_VIEWS = ['role', 'aperture', 'emission', 'room', 'occupancy'] as const;
export type LabDebugView = (typeof LAB_DEBUG_VIEWS)[number];

export interface LabSettings {
  family: FamilyName;
  view: LabView;
  floors?: number;
  bayPitch?: number;
  recess?: number;
  silhouette?: 'narrow' | 'broad';
  context: boolean;
  traffic: boolean;
  debug?: LabDebugView;
  detail?: number;
  occupancy?: number;
  interiorDepth?: number;
  windowGain?: number;
  reference?: 'legacy';
}

export interface UserSettings {
  worldSeed: Seed;
  mode?: Mode;
  street?: boolean;
  music?: boolean;
  soundFx?: boolean;
  renderScaling?: number;
  maxPixelRatio?: number;
  maxFps?: number;
  windshieldShader?: WindshieldShader;
  stats?: boolean;
  hold?: boolean;
  cinematic?: boolean;
  architecture?: ArchitectureName;
  rain?: number;
  fov?: number;
  environment?: EnvironmentName;
  view?: StartView;
  stillVideos?: boolean;
  scene?: SceneName;
  lab?: LabSettings;
}

export const curatedWorldSeeds = [9746, 6362, 4217, 5794];

export const userSettings: UserSettings = {
  worldSeed: curatedWorldSeeds[Math.floor(Math.random() * curatedWorldSeeds.length)],
  cinematic: true,
  architecture: 'next',
};

// the value if it is one of the allowed ones
const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined =>
  allowed.find((a) => a === value);

export function applyQueryParams(search = window.location.search): UserSettings {
  const q = new URLSearchParams(search);
  if (q.has('seed') && q.get('seed') !== '') userSettings.worldSeed = Number(q.get('seed'));
  const mode = oneOf(q.get('mode'), ['drive', 'freeroam'] as const);
  if (mode) userSettings.mode = mode;
  if (q.has('music')) userSettings.music = q.get('music') == '1';
  if (q.has('sfx')) userSettings.soundFx = q.get('sfx') == '1';
  if (q.has('scale')) userSettings.renderScaling = Number(q.get('scale'));
  if (q.has('dpr') && Number(q.get('dpr')) > 0) userSettings.maxPixelRatio = Number(q.get('dpr'));
  if (q.has('fps') && Number(q.get('fps')) >= 0) userSettings.maxFps = Number(q.get('fps'));
  const windshield = oneOf(q.get('windshield'), ['simple', 'advanced'] as const);
  if (windshield) userSettings.windshieldShader = windshield;
  if (q.has('stats')) userSettings.stats = q.get('stats') == '1';
  if (q.has('hold')) userSettings.hold = q.get('hold') == '1';
  const architecture = oneOf(q.get('architecture'), ARCHITECTURES);
  if (architecture) userSettings.architecture = architecture;
  const look = oneOf(q.get('look'), ['classic', 'cinematic'] as const);
  if (look) userSettings.cinematic = look === 'cinematic';
  const rain = Number(q.get('rain'));
  if (q.has('rain') && Number.isFinite(rain)) userSettings.rain = Math.max(0, Math.min(1, rain));
  const fov = Number(q.get('fov'));
  if (Number.isFinite(fov) && fov > 0) userSettings.fov = fov;
  const environment = oneOf(q.get('env'), ['night', 'day'] as const);
  if (environment) userSettings.environment = environment;
  if (q.has('videos')) userSettings.stillVideos = q.get('videos') == '0';
  const at = q.get('at')?.split(',').map(Number);
  if (at && at.length == 2 && at.every(Number.isFinite)) {
    const num = (key: string) =>
      q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : undefined;
    userSettings.view = { x: at[0], z: at[1], alt: num('alt'), yaw: num('yaw'), pitch: num('pitch') };
  }
  if (q.get('scene') === 'architecture-lab') {
    userSettings.scene = 'architecture-lab';
    userSettings.lab = labSettings(q);
    // the lab is inspected on foot by default
    userSettings.mode ??= 'freeroam';
  } else if (q.get('street') === '1' && mode !== 'drive') {
    userSettings.mode = 'freeroam';
    userSettings.street = true;
    userSettings.fov ??= 68;
    const view = userSettings.view ?? { x: 1, z: -64, yaw: -14, pitch: -6 };
    userSettings.view = { ...view, alt: view.alt ?? 1.85 };
  }
  return userSettings;
}

// a finite number within [min, max], or undefined
function bounded(q: URLSearchParams, key: string, min: number, max: number): number | undefined {
  if (!q.has(key) || q.get(key) === '') return undefined;
  const v = Number(q.get(key));
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined;
}

export function labSettings(q: URLSearchParams): LabSettings {
  const detail = bounded(q, 'detail', 0, 2);
  const floors = bounded(q, 'floors', 6, 120);
  return {
    family: oneOf(q.get('family'), FAMILY_NAMES) ?? 'corporate',
    view: oneOf(q.get('labView'), LAB_VIEWS) ?? 'street',
    floors: floors === undefined ? undefined : Math.round(floors),
    bayPitch: bounded(q, 'bay', 1.8, 6),
    recess: bounded(q, 'recess', 0, 0.8),
    silhouette: oneOf(q.get('shape'), ['narrow', 'broad'] as const),
    context: q.get('context') !== '0',
    traffic: q.get('traffic') !== '0',
    debug: oneOf(q.get('debug'), LAB_DEBUG_VIEWS),
    detail: detail === undefined ? undefined : Math.round(detail),
    occupancy: bounded(q, 'occupancy', 0, 2),
    interiorDepth: bounded(q, 'interior', 2, 14),
    windowGain: bounded(q, 'gain', 0, 4),
    reference: q.get('reference') === 'legacy' ? 'legacy' : undefined,
  };
}
