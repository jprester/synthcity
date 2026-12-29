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
// The sources in assets-src/sounds were bought (generate_sounds.mjs has their
// prompts); this script never spends anything.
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
  city: { bought: 'far-1', loop: 25, filter: 'highpass=f=120' },
  street: { bought: 'street-1', loop: 25, filter: 'highpass=f=100' },
  market: { bought: 'market-2', loop: 25, filter: 'highpass=f=100' },
  arcade: { bought: 'arcade-2', loop: 25, filter: 'highpass=f=100' },
  machines: { bought: 'machines-2', loop: 25 },
  crossing: { bought: 'scene-crossing', loop: 53, filter: 'highpass=f=100' },
  alley: { bought: 'scene-alley', loop: 53, filter: 'highpass=f=100' },
  plaza: { bought: 'scene-plaza', loop: 53, filter: 'highpass=f=100' },
  traffic: {
    seed: 206,
    seconds: 60,
    loop: 50,
    filter: 'highpass=f=90', // the rush of it, not the rumble
    prompt:
      'distant busy city street at night heard from above, continuous soft traffic rumble, steady, wide stereo ambience',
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
  craft: {
    seed: 611,
    seconds: 30,
    skip: 4.7, // it clicks before this, and again after 23.4 s
    loop: 14,
    mono: true,
    filter: 'highpass=f=220,highpass=f=220', // the rush of air, no hum
    prompt:
      'electric car driving at constant speed heard from the roadside, soft tyre and air noise with a light electric motor whine, continuous, steady',
  },
  train: { bought: 'monorail-run', loop: 9, cross: 2, mono: true },
};
const BOUGHT = 'assets-src/sounds';
// Played once. far: what is lost on the way from far off; near; ad: a billboard's
// loudspeaker. From the bought sources, or seconds, seed and prompt for sa3.
const CLANK =
  'distant heavy metal clank and rumble from a construction site at night, echoing between tall buildings, long reverb tail';
const ONCE = {
  'siren-a': { far: true, bought: 'siren-1' },
  'siren-b': { far: true, bought: 'siren-2' },
  'station-a': { far: true, bought: 'station-1' },
  'station-b': { far: true, bought: 'station-2' },
  'flyby-a': { far: true, bought: 'flyby-a' },
  'flyby-b': { far: true, bought: 'flyby-b' },
  'flyby-police': { far: true, bought: 'flyby-police' },
  'clank-a': { far: true, make: [9, 391, CLANK] },
  'clank-b': { far: true, make: [9, 393, CLANK] },
  horn: {
    far: true,
    make: [
      12,
      401,
      'very distant deep airship horn, one long low soft note echoing over a huge city, long reverb',
    ],
  },
  vending: { bought: 'vending-2' },
  shopdoor: { bought: 'shopdoor-1' },
  signal: { bought: 'crossing-1' },
  drone: { bought: 'drone-1' },
  sparks: { bought: 'sparks-1' },
  'ad-raijin': { bought: 'ad-raijin-1' },
  'ad-umami': { bought: 'ad-umami-2' },
  'ad-hinode': { bought: 'ad-hinode-1' },
  'ad-kitsu': { bought: 'ad-kitsu-1' },
  'ad-sakura': { bought: 'ad-sakura-2' },
  'ad-mochi': { bought: 'ad-mochi-2' },
  'ad-tokaido': { bought: 'ad-tokaido-1' },
  'ad-arcadia': { bought: 'ad-arcadia-1' },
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
const source = (name) => {
  const bought = (LOOPS[name] ?? ONCE[name])?.bought;
  return bought ? join(BOUGHT, `${bought}.mp3`) : join(src, `${name}.wav`);
};

async function generate(name, prompt, seconds, model, seed) {
  if (existsSync(source(name))) return;
  console.log(`generating ${name}`);
  await run('sa3', [prompt, String(seconds), model, '--seed', String(seed), '--out', source(name)]);
}
// one at a time: each takes the whole GPU
for (const [name, [seed, prompt]] of Object.entries(MUSIC))
  await generate(name, prompt, MUSIC_SECONDS, 'medium', seed);
for (const [name, l] of Object.entries(LOOPS))
  if (!l.bought) await generate(name, l.prompt, l.seconds, 'sm-sfx', l.seed);
for (const [name, { make }] of Object.entries(ONCE))
  if (make) await generate(name, make[2], make[0], 'sm-sfx', make[1]);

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
  ...Object.entries(LOOPS).map(
    ([name, { bought, skip = bought ? 0.6 : SKIP, loop, mono, filter: tone, cross = CROSS }]) =>
      () => {
        // What follows the loop fades out over its own start. The end then runs
        // on into the start as it did in the source.
        const cut = (from, to) => `atrim=${from}:${to},asetpts=PTS-STARTPTS`;
        const filter =
          `[0:a]${mono ? 'pan=mono|c0=.5*c0+.5*c1,' : ''}${tone ? `${tone},` : ''}asplit=2[a][b];` +
          `[a]${cut(skip + loop, skip + loop + cross)}[tail];[b]${cut(skip, skip + loop)}[body];` +
          `[tail][body]acrossfade=d=${cross}:c1=qsin:c2=qsin,asplit=2[c][d];` +
          `[d]${cut(0, EXTRA)}[again];[c][again]concat=n=2:v=0:a=1`;
        return encode(name, filter, join(OUT, `${name}.mp3`), ['-b:a', mono ? '80k' : '112k']);
      },
  ),
  ...Object.entries(ONCE).map(([name, { far }]) => () => {
    // from its first sound, and faded out
    const filter =
      `[0:a]pan=mono|c0=.5*c0+.5*c1,highpass=f=${far ? 70 : 110},lowpass=f=${far ? 3500 : 9000},` +
      `silenceremove=start_periods=1:start_threshold=-55dB,afade=t=in:d=${far ? 0.4 : 0.03},` +
      `areverse,afade=t=in:d=${far ? 3 : 0.6},areverse`;
    return encode(name, filter, join(OUT, `${name}.mp3`), ['-b:a', '96k']);
  }),
];
// a few at a time
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let job; (job = jobs.shift());) await job();
  }),
);
