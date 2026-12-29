// The city's sound: a soundtrack, beds of ambience that follow the camera
// (mix.ts), and the nearest crafts and monorail trains as they pass. Nothing
// is fetched until the first click or key: browsers allow no sound before.
//
// The files are built by scripts/assets/build_audio.mjs.

import { bedLevels, doppler, eventLevels, type Bed, type Event, type Surroundings } from './mix.ts';
import { loadSound, saveSound, type SoundPreferences } from './preferences.ts';

export const TRACKS = [
  { file: 'deep-drone', title: 'Undercity' },
  { file: 'neon-rain', title: 'Neon Rain' },
  { file: 'sublevel', title: 'Sublevel' },
  { file: 'night-shift', title: 'Night Shift' },
  { file: 'afterglow', title: 'Afterglow' },
  { file: 'black-canal', title: 'Black Canal' },
  { file: 'last-train', title: 'Last Train' },
  { file: 'high-haze', title: 'High Haze' },
] as const;

// Seconds that each loop takes to repeat. Its file starts over for a little
// longer than that, so the loop can be cut inside it, clear of the silence
// that encoders add at the ends.
const LOOPS = {
  ...{ city: 50, crowd: 50, vents: 50, wind: 50, rain: 50, hum: 30, industry: 50 },
  ...{ craft: 20, train: 20 },
} as const;
type Loop = keyof typeof LOOPS;
const LOOP_START = 0.5;

const BEDS: readonly Bed[] = ['city', 'crowd', 'vents', 'wind', 'rain', 'hum', 'industry'];
export const EVENTS: readonly Event[] = [
  ...(['siren-a', 'siren-b', 'chime-a', 'chime-b', 'clank-a', 'clank-b', 'horn'] as const),
];
const EVENT_GAP = [18, 55] as const; // seconds from one to the next
const PASSING = {
  craft: { voices: 4, range: 110, near: 9 },
  train: { voices: 2, range: 260, near: 14 },
} as const;
const PAUSE_BETWEEN_TRACKS = 8; // seconds

// Which event comes next, by how likely each is; r: 0 to 1. Not the same twice.
export function pickEvent(levels: Record<Event, number>, last: Event | null, r: number): Event | null {
  const open = EVENTS.filter((e) => e !== last && levels[e] > 0.05);
  let left = r * open.reduce((sum, e) => sum + levels[e], 0);
  for (const e of open) if ((left -= levels[e]) < 0) return e;
  return open.at(-1) ?? null;
}

export interface Source {
  id: unknown; // the same for as long as it is the same craft or train
  x: number;
  y: number;
  z: number;
}

export interface SoundFrame extends Surroundings {
  position: { x: number; y: number; z: number };
  forward: { x: number; y: number; z: number };
  up: { x: number; y: number; z: number };
  crafts: Iterable<Source>;
  trains: Iterable<Source>;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: PannerNode;
  id: unknown; // null: free
  level: number;
  distance: number;
  closing: number;
}

// Which sources get the voices: the nearest in range. One that has a voice
// keeps it until another is clearly nearer, so voices don't flicker.
export function pickSources(
  sources: Iterable<Source>,
  at: { x: number; y: number; z: number },
  range: number,
  count: number,
  held: ReadonlySet<unknown>,
): { source: Source; distance: number }[] {
  const near: { source: Source; distance: number; rank: number }[] = [];
  for (const source of sources) {
    const distance = Math.hypot(source.x - at.x, source.y - at.y, source.z - at.z);
    if (distance < range)
      near.push({ source, distance, rank: held.has(source.id) ? distance * 0.8 : distance });
  }
  return near.sort((a, b) => a.rank - b.rank).slice(0, count);
}

export class Soundscape {
  readonly prefs: SoundPreferences = loadSound();
  readonly trim: Record<Loop | 'events', number> = {
    city: 0.4,
    crowd: 0.3,
    vents: 0.07,
    wind: 0.35,
    rain: 0.6,
    hum: 0.05,
    industry: 0.2,
    craft: 0.22,
    train: 0.7,
    events: 0.3,
  };
  onTrack: (title: string) => void = () => {};
  onStart: () => void = () => {};
  private context: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private cityBus!: GainNode;
  private trackGain!: GainNode;
  private player!: HTMLAudioElement;
  private readonly beds = new Map<Bed, GainNode>();
  private readonly voices: Record<keyof typeof PASSING, Voice[]> = { craft: [], train: [] };
  private readonly events = new Map<Event, AudioBuffer>();
  private lastEvent: Event | null = null;
  private untilEvent = 12; // seconds
  private track = 0;
  private timer = 0;
  private failures = 0;

  constructor(private readonly path = 'assets/audio/') {}

  get started(): boolean {
    return this.context !== null;
  }

  // start on the first click or key
  listen(target: Document): void {
    const start = () => {
      target.removeEventListener('pointerdown', start, true);
      target.removeEventListener('keydown', start, true);
      this.start();
    };
    target.addEventListener('pointerdown', start, true);
    target.addEventListener('keydown', start, true);
    target.addEventListener('visibilitychange', () => this.apply());
  }

  start(): void {
    if (this.context) return;
    const context = (this.context = new AudioContext());
    // a gentle limiter: many sources can come together
    const limiter = new DynamicsCompressorNode(context, { threshold: -8, ratio: 12, attack: 0.004 });
    limiter.connect(context.destination);
    this.master = new GainNode(context, { gain: 0 });
    this.master.connect(limiter);
    this.musicBus = new GainNode(context, { gain: this.prefs.music ** 2 });
    this.cityBus = new GainNode(context, { gain: this.prefs.city ** 2 });
    this.musicBus.connect(this.master);
    this.cityBus.connect(this.master);

    this.player = new Audio();
    this.player.preload = 'auto';
    this.trackGain = new GainNode(context);
    context.createMediaElementSource(this.player).connect(this.trackGain).connect(this.musicBus);
    this.player.addEventListener('playing', () => (this.failures = 0));
    this.player.addEventListener('ended', () => this.queue(PAUSE_BETWEEN_TRACKS));
    this.player.addEventListener('error', () => {
      // skip a track that doesn't load, but don't go round for ever
      if (++this.failures < TRACKS.length) this.queue(1);
    });

    for (const loop of Object.keys(LOOPS) as Loop[])
      this.load(loop).catch((e) => console.warn(`Sound "${loop}" failed to load`, e));
    for (const event of EVENTS)
      this.fetch(event)
        .then((buffer) => this.events.set(event, buffer))
        .catch((e) => console.warn(`Sound "${event}" failed to load`, e));
    this.play(this.track);
    this.apply();
    this.onStart();
  }

  private async fetch(name: Loop | Event): Promise<AudioBuffer> {
    const response = await fetch(`${this.path}${name}.mp3`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return this.context!.decodeAudioData(await response.arrayBuffer());
  }

  private async load(loop: Loop): Promise<void> {
    const context = this.context!;
    const buffer = await this.fetch(loop);
    if (loop === 'craft' || loop === 'train') {
      for (let i = 0; i < PASSING[loop].voices; i++) this.voices[loop].push(this.voice(loop, buffer));
    } else {
      const gain = new GainNode(context, { gain: 0 });
      this.loop(loop, buffer, 0).connect(gain).connect(this.cityBus);
      this.beds.set(loop, gain);
    }
  }

  private loop(loop: Loop, buffer: AudioBuffer, offset: number): AudioBufferSourceNode {
    const loopEnd = LOOP_START + LOOPS[loop];
    const source = new AudioBufferSourceNode(this.context!, {
      buffer,
      loop: true,
      loopStart: LOOP_START,
      loopEnd,
    });
    source.start(0, LOOP_START + offset);
    return source;
  }

  private voice(kind: keyof typeof PASSING, buffer: AudioBuffer): Voice {
    const context = this.context!;
    const { near, range } = PASSING[kind];
    const gain = new GainNode(context, { gain: 0 });
    const panner = new PannerNode(context, {
      panningModel: 'equalpower',
      distanceModel: 'inverse',
      refDistance: near,
      maxDistance: range,
      rolloffFactor: 1.2,
    });
    // each from another place in the loop, or two together would sound as one
    const source = this.loop(kind, buffer, this.voices[kind].length * 4.7);
    source.connect(gain).connect(panner).connect(this.cityBus);
    return { source, gain, panner, id: null, level: 0, distance: 0, closing: 0 };
  }

  /*----- the soundtrack -----*/

  private play(track: number): void {
    this.track = track;
    const { file, title } = TRACKS[track];
    this.player.src = `${this.path}music/${file}.mp3`;
    this.trackGain.gain.cancelScheduledValues(0);
    this.trackGain.gain.value = 1;
    this.resume();
    if (this.audible) this.onTrack(title);
  }

  private queue(seconds: number): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.play((this.track + 1) % TRACKS.length), seconds * 1000);
  }

  next(): void {
    if (!this.context) return;
    this.trackGain.gain.setTargetAtTime(0, this.context.currentTime, 0.25);
    this.queue(1);
  }

  private get audible(): boolean {
    return !this.prefs.muted && !document.hidden;
  }

  private resume(): void {
    // refused or interrupted by the next track: nothing to do about either
    if (this.audible) this.player.play().catch(() => {});
  }

  /*----- volumes -----*/

  set(change: Partial<SoundPreferences>): void {
    Object.assign(this.prefs, change);
    saveSound(this.prefs);
    this.apply();
  }

  private apply(): void {
    const { context } = this;
    if (!context) return;
    const now = context.currentTime;
    this.musicBus.gain.setTargetAtTime(this.prefs.music ** 2, now, 0.05);
    this.cityBus.gain.setTargetAtTime(this.prefs.city ** 2, now, 0.05);
    if (this.audible) {
      this.master.gain.setTargetAtTime(1, now, 0.6);
      void context.resume();
      if (!this.player.ended) this.resume();
    } else {
      this.master.gain.cancelScheduledValues(0);
      this.master.gain.value = 0;
      this.player.pause();
      void context.suspend();
    }
  }

  /*----- every frame -----*/

  // dt: seconds since the last frame
  update(dt: number, frame: () => SoundFrame): void {
    const { context } = this;
    if (!context || !this.audible || dt <= 0) return;
    const f = frame();
    const now = context.currentTime;
    const { listener } = context;
    const { position: p, forward, up } = f;
    if (listener.positionX) {
      listener.positionX.value = p.x;
      listener.positionY.value = p.y;
      listener.positionZ.value = p.z;
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = up.x;
      listener.upY.value = up.y;
      listener.upZ.value = up.z;
    } else {
      // Firefox
      listener.setPosition(p.x, p.y, p.z);
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }

    const levels = bedLevels(f);
    for (const bed of BEDS) this.beds.get(bed)?.gain.setTargetAtTime(levels[bed] * this.trim[bed], now, 1.2);
    if ((this.untilEvent -= dt) < 0) {
      this.untilEvent = EVENT_GAP[0] + Math.random() * (EVENT_GAP[1] - EVENT_GAP[0]);
      this.occur(f);
    }
    this.pass('craft', f.crafts, p, dt);
    this.pass('train', f.trains, p, dt);
  }

  // Something out in the city, in any direction. It is sound only and nothing
  // depends on it, so it need not follow the seed.
  private occur(f: SoundFrame): void {
    const levels = eventLevels(f);
    const event = pickEvent(levels, this.lastEvent, Math.random());
    const buffer = event && this.events.get(event);
    if (!event || !buffer) return;
    this.lastEvent = event;
    const context = this.context!;
    const angle = Math.random() * Math.PI * 2;
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: 0.93 + Math.random() * 0.12 });
    const gain = new GainNode(context, {
      gain: levels[event] * this.trim.events * (0.6 + 0.4 * Math.random()),
    });
    // so far off that only its direction counts
    const panner = new PannerNode(context, {
      panningModel: 'equalpower',
      rolloffFactor: 0,
      positionX: f.position.x + Math.cos(angle) * 2000,
      positionY: f.position.y,
      positionZ: f.position.z + Math.sin(angle) * 2000,
    });
    source.connect(gain).connect(panner).connect(this.cityBus);
    source.onended = () => panner.disconnect();
    source.start();
  }

  private pass(
    kind: keyof typeof PASSING,
    sources: Iterable<Source>,
    at: SoundFrame['position'],
    dt: number,
  ) {
    const voices = this.voices[kind];
    if (!voices.length) return;
    const { range } = PASSING[kind];
    const now = this.context!.currentTime;
    const held = new Set(voices.map((v) => v.id));
    const chosen = pickSources(sources, at, range, voices.length, held);
    const waiting = chosen.filter((c) => !voices.some((v) => v.id === c.source.id));
    for (const voice of voices) {
      let on = chosen.find((c) => c.source.id === voice.id);
      // a voice fades out where it was before it moves to another source
      if (!on && voice.level < 0.01 && (on = waiting.shift())) {
        voice.id = on.source.id;
        voice.distance = on.distance;
        voice.closing = 0;
      }
      const target = on ? Math.min(1, 2 * (1 - on.distance / range)) : 0;
      voice.level += (target - voice.level) * (1 - Math.exp(-dt / 0.25));
      voice.gain.gain.setTargetAtTime(voice.level * this.trim[kind], now, 0.03);
      if (!on) continue;
      const { x, y, z } = on.source;
      voice.panner.positionX.setTargetAtTime(x, now, 0.02);
      voice.panner.positionY.setTargetAtTime(y, now, 0.02);
      voice.panner.positionZ.setTargetAtTime(z, now, 0.02);
      voice.closing += ((voice.distance - on.distance) / dt - voice.closing) * (1 - Math.exp(-dt / 0.15));
      voice.distance = on.distance;
      voice.source.playbackRate.setTargetAtTime(doppler(voice.closing), now, 0.05);
    }
  }
}
