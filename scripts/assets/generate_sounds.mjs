// Generates the city's paid sound sources on fal.ai: crowds, vehicles and
// details with ElevenLabs Sound Effects v3, the spoken ads and whole street
// scenes with Seed Audio 1.5. The takes in use are kept in assets-src/sounds;
// build_audio.mjs turns them into the files the game plays.
//
//   node --env-file=.env scripts/assets/generate_sounds.mjs --out <folder> [--pay] [name-1 name-2 ...]
//
// It costs money: without --pay it only prints the list and the price. What is
// spent is noted in <folder>/spent.json, and MAX_SPEND holds for all runs into
// that folder. A take that exists is skipped, a failed request never repeated.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FAR = 'No music, no traffic, no car engines.';
const SFX = { model: 'elevenlabs/sound-effects/v3', price: 0.002, unit: 1 }; // dollars a second
const SEED = { model: 'bytedance/seed-audio-1.5/text-to-audio', price: 0.15, unit: 60 }; // dollars a minute

// name: [seconds, takes, prompt]
const LOOPS = {
  street: [30, 2, `Dense crowd on a neon shopping street in a futuristic Tokyo at night, many people walking and talking in Japanese, footsteps, overlapping faraway shop jingles and amplified announcements echoing between tall buildings, small electronic chirps, wide stereo field recording. ${FAR}`],
  market: [30, 2, `Busy night market of food stalls in a futuristic Asian city, sizzling grills, clattering dishes, vendors calling out in Japanese, chatter and laughter, steam, close and lively, wide stereo field recording. ${FAR}`],
  arcade: [30, 2, `Entrance of a big Japanese game arcade heard from the street at night, dozens of machines bleeping and chirping, pachinko balls clattering, coins, muffled voices, soft and slightly distant, wide stereo. ${FAR}`],
  machines: [30, 2, `Machinery of a futuristic city, slow servo motors, pneumatic hisses, ventilation turbines, relays clicking, robotic arms moving heavy parts in a vast hall, distant and reverberant, steady, no voices. ${FAR}`],
  far: [30, 2, `A vast futuristic megacity at night heard from a high balcony, murmur of thousands of people far below, loudspeaker voices echoing from far away, faint electronic tones, soft air, spacious wide stereo. ${FAR}`],
}; // prettier-ignore
const VEHICLES = {
  'hover-soft': [12, 1, 'Quiet electric hover car flying steadily, smooth soft anti-gravity hum with airy whoosh, constant pitch, no jet roar, no combustion engine', true],
  'hover-deep': [12, 1, 'Large futuristic flying shuttle, deep soft electric thrum with slowly pulsing magnetic field, constant pitch, no jet roar', true],
  'monorail-run': [12, 1, 'Futuristic maglev monorail running steadily overhead, smooth electric whine, rushing air, light rhythmic rail clicks, constant speed, no horn', true],
  'cargo-lifter': [12, 1, 'Heavy futuristic cargo aircraft hovering, low electric turbines, deep throbbing rotors, mechanical rattle, constant', true],
  'flyby-a': [12, 1, 'Futuristic electric hover car passing by once from left to right, soft synthetic whoosh with doppler, smooth electric whine fading into the distance, city reverb'],
  'flyby-b': [12, 1, 'Sleek futuristic spinner aircraft passing overhead once, rising airy electric whoosh, resonant tonal whine falling in pitch, long echo between skyscrapers'],
  'flyby-c': [12, 1, 'Swarm of small delivery drones flying past once, light high electric buzzing, whoosh, fading away'],
  'flyby-police': [12, 1, 'Futuristic police flying car passing in the distance, short synthetic two-tone siren with doppler, electric whoosh, long echo between skyscrapers'],
}; // prettier-ignore
const DETAILS = {
  vending: [10, 2, 'Futuristic Japanese vending machine on a street, cheerful electronic melody, button beeps, a can dropping, compressor hum'],
  shopdoor: [10, 2, 'Automatic shop door in Japan sliding open with a bright entrance chime melody, burst of store ambience and a greeting, then closing'],
  drone: [10, 2, 'Small delivery drone hovering down, electric rotors, scanner beeps, package latch clicking, then flying off'],
  siren: [10, 2, 'Futuristic emergency siren far away across a huge city at night, slow synthetic wail echoing between skyscrapers, long reverb'],
  crossing: [10, 2, 'Japanese pedestrian crossing signal for the blind, gentle electronic cuckoo chirps, echoing on a wide street'],
  station: [10, 2, 'Japanese train station departure melody, short gentle electronic chime tune over loudspeakers, echoing in a large elevated station, distant'],
  robot: [10, 2, 'Small street cleaning robot rolling past, soft servo motors, spinning brushes, friendly electronic beeps'],
  sparks: [10, 2, 'Neon sign flickering and buzzing, short electric crackles and sparks, relay clicks, quiet alley'],
}; // prettier-ignore

const ad = (voice, line, music) =>
  `A twelve-second Japanese street advertisement for a near-future city, played over the loudspeakers of a giant video screen, with the natural echo of tall buildings. ${music} ${voice} says in native Japanese: 「${line}」 The music rings out at the end. No other speech.`;
const ADS = {
  'ad-raijin': ad('A deep, explosive male announcer', '限界を、超えろ。エナジードリンク、雷神!シビれる一本。', 'It opens with a crack of thunder and a hard electronic hit.'),
  'ad-umami': ad('A warm, jovial middle-aged man', 'いらっしゃいませ!熱々のらーめん、うまみハウス。二十四時間、営業中!', 'A bouncy short shop jingle with sizzling sounds.'),
  'ad-hinode': ad('A hearty male announcer', '一日の終わりに、乾杯。日の出ビール。', 'Beer pours into a glass over a relaxed retro brass jingle.'),
  'ad-kitsu': ad('A gentle young adult woman', 'おかえりなさい。家庭用ロボット、キツ。うちの家族です。', 'Soft marimba and small robot chirps.'),
  'ad-sakura': ad('A calm, elegant adult woman', '春を、ひとくち。さくら茶。', 'Airy koto notes over a soft synth pad.'),
  'ad-mochi': ad('A very cheerful adult woman', 'もちもち!もちもち!モチポップ!新しい味、出ました!', 'A cute fast electronic pop jingle.'),
  'ad-tokaido': ad('A cool, precise female announcer', '東京、大阪、三十八分。トーカイドー・ゼロ。未来は、もう到着しています。', 'A sleek rising synth tone and a train rushing past.'),
  'ad-arcadia': ad('An excited male game announcer', 'ネオ・アルカディア、ナイン!本日発売!戦え、最後の一人まで!', 'Fast chiptune fanfare and laser sounds.'),
}; // prettier-ignore
const scene = (what) =>
  `Sixty seconds of continuous background atmosphere, a field recording without narrator, without lead speaker and without background score: ${what} Everything is at an even, moderate level from start to end, with natural reverberation and wide stereo.`;
const SCENES = {
  'scene-crossing': scene('a huge crowded crossing in a futuristic Tokyo at night. Hundreds of people walk and chat in Japanese, indistinct. Several giant video screens play Japanese advertisements at once in the distance, voices and jingles blurred by echo. Electronic crossing chirps, quiet hover vehicles gliding overhead. No car engines.'),
  'scene-alley': scene('a narrow neon-lit alley of tiny bars and food stalls in a futuristic Tokyo. Sizzling food, clinking glasses, low Japanese conversations and laughter, buzzing neon, dripping water, a faraway loudspeaker announcement, a small service robot beeping past. No car engines.'),
  'scene-plaza': scene('a high pedestrian deck between skyscrapers in a futuristic Asian megacity. Footsteps, passing Japanese voices, soft station chimes and an echoing public announcement in Japanese, a monorail gliding by, distant advertisements, humming machines, airy wind. No car engines.'),
}; // prettier-ignore

const CLIPS = {};
for (const [set, looped] of [
  [LOOPS, true],
  [VEHICLES, false],
  [DETAILS, false],
])
  // prettier-ignore
  for (const [name, [seconds, takes, text, loops = looped]] of Object.entries(set))
    for (let take = 1; take <= takes; take++)
      CLIPS[takes > 1 ? `${name}-${take}` : name] = {
        ...SFX,
        seconds,
        body: { text, duration_seconds: seconds, loop: loops, output_format: 'mp3_44100_192' },
      };
for (const [name, prompt] of Object.entries(ADS))
  for (const take of [1, 2]) CLIPS[`${name}-${take}`] = { ...SEED, seconds: 15, body: { prompt } };
for (const [name, prompt] of Object.entries(SCENES)) CLIPS[name] = { ...SEED, seconds: 60, body: { prompt } };

const MAX_SPEND = 2.5; // dollars
const args = process.argv.slice(2);
const pay = args.includes('--pay');
const at = args.indexOf('--out');
const out = at >= 0 ? args[at + 1] : null;
if (!out) throw new Error('usage: generate_sounds.mjs --out <folder> [--pay] [names]');
const only = args.filter((a, i) => a !== '--pay' && i !== at && i !== at + 1);
const unknown = only.filter((n) => !CLIPS[n]);
if (unknown.length) throw new Error('No such clip: ' + unknown.join(', '));
for (const [n, c] of Object.entries(CLIPS))
  if (c.body.text?.length > 450) throw new Error(`${n}: prompt too long`);

const file = (name) => join(out, `${name}.mp3`);
const price = ({ seconds, price, unit }) => (seconds / unit) * price;
const queue = (only.length ? only : Object.keys(CLIPS)).filter((n) => !existsSync(file(n)));
const total = queue.reduce((sum, n) => sum + price(CLIPS[n]), 0);
console.log(`${queue.length} clips, about $${total.toFixed(2)}: ${queue.join(', ')}`);
if (!pay) {
  console.log('Nothing was generated. Add --pay to buy them.');
  process.exit();
}
const key = process.env.FAL_KEY;
if (!key) throw new Error('FAL_KEY is not set');
mkdirSync(out, { recursive: true });
const ledger = join(out, 'spent.json');
const spent = existsSync(ledger) ? JSON.parse(readFileSync(ledger, 'utf8')) : [];
const sum = () => spent.reduce((s, e) => s + e.cost, 0);

let stop = '';
let pending = 0; // dollars, of requests under way
async function make(name) {
  const clip = CLIPS[name];
  const estimate = price(clip);
  pending += estimate;
  const note = (cost, more) => {
    spent.push({ name, cost, ...more });
    writeFileSync(ledger, JSON.stringify(spent, null, 1));
  };
  try {
    const res = await fetch('https://fal.run/' + clip.model, {
      method: 'POST',
      headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(clip.body),
    });
    if (!res.ok) {
      note(estimate, { failed: res.status }); // it may have been charged
      throw new Error(`${name}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    }
    const units = Number(res.headers.get('x-fal-billable-units'));
    const cost = units > 0 ? units * clip.price : estimate;
    note(cost, { units, estimate });
    if (!(units > 0)) stop = `${name}: fal reported no billed amount`;
    else if (cost > estimate * 1.5) stop = `${name} cost $${cost.toFixed(4)}, not $${estimate.toFixed(4)}`;
    const { audio } = await res.json();
    const sound = await fetch(audio.url);
    if (!sound.ok) throw new Error(`${name}: download ${sound.status} ${audio.url}`);
    writeFileSync(file(name), Buffer.from(await sound.arrayBuffer()));
    console.log(`${name}: $${cost.toFixed(4)} (${units} units)`);
  } finally {
    pending -= estimate;
  }
}
const buy = async () => {
  while (queue.length && !stop) {
    if (sum() + pending + price(CLIPS[queue[0]]) > MAX_SPEND) stop = `the limit of $${MAX_SPEND}`;
    else await make(queue.shift()).catch((e) => (console.error(e.message), (stop ||= 'a request failed')));
  }
};
await Promise.all([buy(), buy(), buy()]);
console.log(`$${sum().toFixed(3)} spent in all${stop ? `; stopped: ${stop}` : ''}`);
process.exitCode = stop ? 1 : 0;
