// Launch settings chosen in the terminal UI, optionally preset from the URL.
//
// Query params (all optional):
//   seed=<int>              world seed
//   mode=drive|freeroam
//   music=0|1  sfx=0|1
//   scale=<float>           render scaling
//   dpr=<float>             highest device pixel ratio rendered (default 1.25; Retina is 2)
//   fps=<int>               frame rate cap (default 60; 0: as fast as the display allows)
//   windshield=simple|advanced
//   stats=1                 performance overlay
//   skip=1                  skip the boot terminal and launch as soon as assets load
//   gui=0|1                 dev tweak panel (default: on under `npm run dev`)
//   look=classic|cinematic   night treatment
//   rain=0|1|<0..1>         rain intensity (Cinematic Night only; default 0, dry)
//   fov=<degrees>           vertical field of view (30–70 drive, 30–90 freeroam)
//   env=night|day           environment (day is the original's unused alternative)
//   at=<x>,<z>              start position (world units); freeroam also takes
//   alt=<y> yaw=<deg> pitch=<deg>   height and view direction (yaw 0 looks along -z)
//   videos=0                video ads hold their first frame (deterministic captures)

import type { Seed } from './hash.ts';

export type Mode = 'drive' | 'freeroam';
export type WindshieldShader = 'simple' | 'advanced';
export type EnvironmentName = 'night' | 'day';

// a start view from ?at=&alt=&yaw=&pitch=
export interface StartView {
  x: number;
  z: number;
  alt?: number;
  yaw?: number; // degrees
  pitch?: number; // degrees, negative looks down
}

export interface UserSettings {
  worldSeed: Seed;
  mode?: Mode;
  music?: boolean;
  soundFx?: boolean;
  renderScaling?: number;
  maxPixelRatio?: number;
  maxFps?: number;
  windshieldShader?: WindshieldShader;
  stats?: boolean;
  skip?: boolean;
  cinematic?: boolean;
  rain?: number;
  fov?: number;
  environment?: EnvironmentName;
  view?: StartView;
  stillVideos?: boolean;
}

export const curatedWorldSeeds = [9746, 6362, 4217, 5794];

export const userSettings: UserSettings = {
  worldSeed: curatedWorldSeeds[Math.floor(Math.random() * curatedWorldSeeds.length)],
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
  if (q.has('skip')) userSettings.skip = q.get('skip') == '1';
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
  return userSettings;
}
