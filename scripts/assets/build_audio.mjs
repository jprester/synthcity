// Builds the city's sound (public/assets/audio) from sources generated on this
// machine with Stable Audio 3 (`sa3`, free and offline).
//
//   node scripts/assets/build_audio.mjs --src <folder>
//
// The folder holds the sources (<name>.wav); those missing are generated first.
// Every prompt and seed is below, so the sources (400 MB) need not be kept.
// Needs ffmpeg, and sa3 for missing sources. MP3, because open-source builds of
// Chromium cannot decode AAC.
//
// Leave out --cfg and --negative-prompt: at --cfg 3 the output clips.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const OUT = 'public/assets/audio';

const MUSIC = {
  'neon-rain': [
    11,
    'slow cinematic synthwave ambient, warm analog brass synth pads swelling, deep sub bass, long reverb, melancholic night city mood, sparse electric piano notes, no drums, instrumental, 60 bpm',
  ],
  'deep-drone': [
    21,
    'dark ambient drone, very slow evolving low synth textures, distant metallic resonances, deep sub bass, vast space, calm, no melody, no drums, instrumental',
  ],
  sublevel: [
    51,
    'dark ambient drone, very slow evolving deep analog synth textures, faint distant metallic echoes, warm sub bass swells, vast underground space, calm, no melody, no drums, instrumental',
  ],
  'night-shift': [
    52,
    'dark ambient, slow breathing low synth drone, soft distant machinery resonances, long dark reverb, deep sub bass, hypnotic, calm, lonely, no melody, no drums, instrumental',
  ],
  'black-canal': [
    53,
    'deep dark ambient soundscape, bowed low strings blurred into synth drone, slow swells, distant hollow resonances, deep sub bass, vast wet space, calm, no melody, no drums, instrumental',
  ],
  'high-haze': [
    54,
    'dark ambient drone, slow evolving low pads with a faint high airy shimmer, distant metallic resonances, deep sub bass, immense open space above a sleeping city, calm, no melody, no drums, instrumental',
  ],
  afterglow: [
    55,
    'slow cinematic synthwave ambient, warm analog brass synth pads swelling over a dark low drone, deep sub bass, long reverb, melancholic night city mood, no drums, instrumental, 60 bpm',
  ],
  'last-train': [
    56,
    'slow melancholic ambient, soft analog synth pads, very sparse electric piano notes far away in long reverb, deep sub bass drone, empty night city mood, no drums, instrumental, 56 bpm',
  ],
};
const MUSIC_SECONDS = 240;

// seconds: of the source; loop: of the result (LOOPS in src/audio/Soundscape.ts)
const LOOPS = {
  city: {
    seed: 501,
    seconds: 60,
    loop: 50,
    filter: 'highpass=f=140', // no rumble, or it sounds like a road
    prompt:
      'distant murmur of a huge crowded city at night heard from a rooftop, countless faraway voices blending together, faint echoes, airy, soft, spacious, no traffic, no engines',
  },
  crowd: {
    seed: 313,
    seconds: 60,
    loop: 50,
    filter: 'highpass=f=120',
    prompt:
      'busy night market street, many people walking and chatting, indistinct voices, footsteps, dishes clinking, occasional distant laughter, continuous, no music, no traffic',
  },
  vents: {
    seed: 331,
    seconds: 60,
    loop: 50,
    filter: 'highpass=f=100',
    prompt:
      'outdoor air conditioning units on building walls, soft fan drone, faint rattle and dripping water, steady continuous, no traffic',
  },
  wind: {
    seed: 102,
    seconds: 60,
    loop: 50,
    prompt: 'steady high altitude wind between skyscrapers, soft low airy whoosh, continuous, wide stereo',
  },
  rain: {
    seed: 103,
    seconds: 60,
    loop: 50,
    prompt:
      'steady rain falling on city streets and concrete, soft detailed continuous rainfall ambience, no thunder',
  },
  hum: {
    seed: 104,
    seconds: 40,
    loop: 30,
    mono: true,
    filter: 'lowpass=f=500',
    prompt: 'low electrical hum of neon signs and transformers, soft steady buzz, continuous',
  },
  industry: {
    seed: 105,
    seconds: 60,
    loop: 50,
    prompt: 'distant factory machinery hum, low ventilation fans, steady industrial room tone, continuous',
  },
  craft: {
    seed: 352,
    seconds: 30,
    loop: 20,
    mono: true,
    prompt:
      'quiet electric hovering vehicle, soft airy whoosh with a faint smooth electric motor tone, steady, continuous, no jet roar, no combustion engine',
  },
  train: {
    seed: 107,
    seconds: 30,
    loop: 20,
    mono: true,
    prompt:
      'electric monorail train running at constant speed, smooth electric motor whine and rolling rumble, continuous',
  },
};
// far off, now and then: seconds of the source, seed, prompt (EVENTS in Soundscape.ts)
const SIREN =
  'distant emergency siren wailing far away across a big city at night, echoing between buildings, rising and falling';
const CHIME =
  'soft public address chime of a futuristic train station, three gentle notes, far away, echoing between tall buildings, long reverb, no speech';
const CLANK =
  'distant heavy metal clank and rumble from a construction site at night, echoing between tall buildings, long reverb tail';
const EVENTS = {
  'siren-a': [14, 362, SIREN],
  'siren-b': [14, 363, SIREN],
  'chime-a': [10, 371, CHIME],
  'chime-b': [10, 373, CHIME],
  'clank-a': [9, 391, CLANK],
  'clank-b': [9, 393, CLANK],
  horn: [
    12,
    401,
    'very distant deep airship horn, one long low soft note echoing over a huge city, long reverb',
  ],
};

const SKIP = 2.5; // of a source's start, which may fade in
const CROSS = 4; // crossfade that closes a loop
const EXTRA = 2; // the loop's start again after its end, to cut inside

const LOUDNESS = -20; // LUFS, of everything; the mix is in Soundscape.ts
const PEAK = -1.5; // dBTP

const at = process.argv.indexOf('--src');
const src = at > 0 ? process.argv[at + 1] : null;
if (!src) {
  console.error('usage: build_audio.mjs --src <folder of sources>');
  process.exit(2);
}
mkdirSync(join(OUT, 'music'), { recursive: true });
mkdirSync(src, { recursive: true });
const source = (name) => join(src, `${name}.wav`);

async function generate(name, prompt, seconds, model, seed) {
  if (existsSync(source(name))) return;
  console.log(`generating ${name}`);
  await run('sa3', [prompt, String(seconds), model, '--seed', String(seed), '--out', source(name)]);
}
// one at a time: each takes the whole GPU
for (const [name, [seed, prompt]] of Object.entries(MUSIC))
  await generate(name, prompt, MUSIC_SECONDS, 'medium', seed);
for (const [name, l] of Object.entries(LOOPS)) await generate(name, l.prompt, l.seconds, 'sm-sfx', l.seed);
for (const [name, [seconds, seed, prompt]] of Object.entries(EVENTS))
  await generate(name, prompt, seconds, 'sm-sfx', seed);

// a plain change of volume, so that nothing pumps: to LOUDNESS, or as near as PEAK allows
async function encode(name, filter, out, args) {
  const graph = (tail) => [
    '-hide_banner',
    '-nostats',
    '-y',
    '-i',
    source(name),
    '-filter_complex',
    filter + tail,
  ];
  const { stderr } = await run('ffmpeg', [
    ...graph(',ebur128=peak=true[o]'),
    '-map',
    '[o]',
    '-f',
    'null',
    '-',
  ]);
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  const loudness = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)[1]);
  const gain = Math.min(LOUDNESS - loudness, PEAK - peak);
  await run('ffmpeg', [
    ...graph(`,volume=${gain.toFixed(2)}dB[o]`),
    ...['-map', '[o]', '-c:a', 'libmp3lame', '-ar', '44100', ...args, out],
  ]);
  console.log(`${out}: ${loudness} LUFS, peak ${peak} dB, gain ${gain.toFixed(1)} dB`);
}

const jobs = [
  ...Object.keys(MUSIC).map((name) => () => {
    const fades = `[0:a]afade=t=in:d=3,afade=t=out:st=${MUSIC_SECONDS - 8}:d=8`;
    return encode(name, fades, join(OUT, 'music', `${name}.mp3`), ['-b:a', '128k']);
  }),
  ...Object.entries(LOOPS).map(([name, { loop, mono, filter: tone }]) => () => {
    // What follows the loop fades out over its own start. The end then runs
    // on into the start as it did in the source.
    const cut = (from, to) => `atrim=${from}:${to},asetpts=PTS-STARTPTS`;
    const filter =
      `[0:a]${mono ? 'pan=mono|c0=.5*c0+.5*c1,' : ''}${tone ? `${tone},` : ''}asplit=2[a][b];` +
      `[a]${cut(SKIP + loop, SKIP + loop + CROSS)}[tail];[b]${cut(SKIP, SKIP + loop)}[body];` +
      `[tail][body]acrossfade=d=${CROSS}:c1=qsin:c2=qsin,asplit=2[c][d];` +
      `[d]${cut(0, EXTRA)}[again];[c][again]concat=n=2:v=0:a=1`;
    return encode(name, filter, join(OUT, `${name}.mp3`), ['-b:a', mono ? '80k' : '112k']);
  }),
  ...Object.entries(EVENTS).map(([name, [seconds]]) => () => {
    // the high and low ends of a sound are lost on the way from far off
    const filter =
      '[0:a]pan=mono|c0=.5*c0+.5*c1,highpass=f=70,lowpass=f=2500,' +
      `afade=t=in:d=0.4,afade=t=out:st=${seconds - 3.5}:d=3.4`;
    return encode(name, filter, join(OUT, `${name}.mp3`), ['-b:a', '80k']);
  }),
];
// a few at a time
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let job; (job = jobs.shift());) await job();
  }),
);
