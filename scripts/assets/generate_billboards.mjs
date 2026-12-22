// Generates the billboard ads with Nano Banana 3 on fal.ai (about $0.05 each)
// into assets-src/billboards/; then build_ad_atlases.py --billboards packs them.
// Ads that are there already are skipped: delete one to have it made again.
// Needs FAL_KEY, e.g. in .env (git ignores it):
//   node --env-file=.env scripts/assets/generate_billboards.mjs [name ...] [--pay]
// Without --pay it only says what it would make and what that costs.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const OUT = 'assets-src/billboards/';
const AD =
  'The image is the finished advertisement artwork itself, edge to edge: no billboard, frame, wall or street around it. ' +
  'An invented brand: no real logos or trade dress. The only writing is the text given, spelled exactly. ' +
  'Art direction of a premium campaign in a near-future Tokyo, bold and readable from far away, high contrast.';
const FILM =
  'One subject made of light, as a hologram, on a pure solid black background (#000000) that reaches every edge. ' +
  'The whole subject is in the frame with black space around it. No text, no floor, no glow at the edges.';

// name: [aspect ratio, subject]
const wide = '21:9', land = '3:2', port = '9:16', square = '1:1', film = '1:4'; // prettier-ignore
const ADS = {
  'wide-kaze': [wide, 'A sleek black electric motorcycle in profile, red rim light, wet black studio floor. Text: "KAZE MOTORS" and small "風になれ"'],
  'wide-mochi': [wide, 'Pastel mochi ice cream balls bouncing on mint and pink. Text in fat rounded letters: "MOCHI POP" and "もちもち!"'],
  'wide-lumen': [wide, 'Deep emerald, one golden line of light drawing a mountain range. Text in fine gold: "LUMEN BANK"'],
  'wide-orbital': [wide, 'A luxury ring-shaped space hotel over the glowing horizon of Earth. Text in thin white: "ORBITAL LIVING" and "空の上の我が家"'],
  'wide-tokaido': [wide, 'A white maglev train at full speed, streaks of blue light. Text: "TOKAIDO ZERO" and "東京–大阪 38分"'],
  'wide-hinode': [wide, 'Ice-cold golden beer splashing against a rising red sun, bold retro Japanese graphic style. Text: "HINODE BEER" and "日の出ビール"'],
  'land-sorami': [land, 'A passenger airship above sunset clouds, orange and teal. Text in thin white: "SORAMI AIRLINES"'],
  'land-nexa': [land, 'Portrait of an adult woman wearing a thin transparent smart visor with cyan reflections, dark blue ground. Text: "NEXA VISION"'],
  'land-umami': [land, 'A steaming bowl of ramen with egg and red chili oil, dark red ground. Text in bold cream: "UMAMI HOUSE" and "らーめん"'],
  'land-vanta': [land, 'Matte black headphones, violet ground, sound waves of light. Text: "VANTA AUDIO"'],
  'land-kitsu': [land, 'A friendly small white household robot fox on a yellow ground. Text: "KITSU" and "うちの家族です。"'],
  'land-arcadia': [land, 'Explosive pixel-art fighting game key art, two armoured fighters, electric blue and magenta. Text: "NEO ARCADIA 9"'],
  'port-hana': [port, 'A glass perfume bottle with a glowing pink orchid inside, crimson ground, soft smoke. Text in elegant serif: "HANA"'],
  'port-raijin': [port, 'A plain yellow drink can struck by lightning, black ground. Text in massive yellow letters: "RAIJIN" and "雷神"'],
  'port-atlas': [port, 'A smooth all-chrome futuristic sneaker with no markings, floating on bright orange, hard shadow. Text in huge black letters: "ATLAS RUN"'],
  'port-sakura': [port, 'A pink bottle of iced tea in a splash of water and cherry blossoms, pale ground. Text: "SAKURA TEA" and "さくら茶"'],
  'port-mirage': [port, 'An adult fashion model in a sculptural iridescent raincoat, neon rain, teal ground. Text: "MIRAGE"'],
  'port-tsuki': [port, 'A luxury wristwatch whose face is a glowing full moon, midnight blue. Its brand name in large fine silver letters across the top of the ad: "TSUKI"'],
  'square-boba': [square, 'A giant cup of purple bubble tea, flat vivid graphic pop-art style, lilac ground. Text: "BOBA BOBA"'],
  'square-synapse': [square, 'A chrome human head in profile opening into flowers of light, white ground. Text: "SYNAPSE CLINIC"'],
  // for the media walls: one bold figure or object that fills a tower's face
  'tower-oni': [port, 'A lacquered red oni mask with glowing white eyes, half in shadow, smoke curling round it, black ground. Text down the side: "ONI" and "鬼"'],
  'tower-astra': [port, 'Close portrait of an adult woman astronaut, her gold helmet visor reflecting a violet nebula, deep blue ground. Text in thin white capitals: "ASTRA COLONIES"'],
  'tower-crane': [port, 'A white crane with spread wings before a huge red sun, dark indigo ground, modern ukiyo-e. Text: "TSURU SAKE" and "鶴"'],
  'tower-pulse': [port, 'An adult DJ in silhouette, arms raised, concentric rings of magenta and cyan light bursting from behind. Text in massive letters: "PULSE"'],
  'tower-hydra': [film, 'A tall slim glass bottle of glowing turquoise water with a tiny ocean and a whale inside, black ground. Text below in white: "HYDRA"'],
  'tower-ronin': [film, 'Full-length adult samurai in black and chrome armour standing in the rain, one burning orange blade held downwards, dark teal ground. No text'],
  'tower-seraph': [film, 'Full-length adult android woman in a flowing white and gold high-fashion gown, halo of thin light, deep crimson ground. Text at the foot in fine gold: "SERAPH"'],
  'tower-phoenix': [film, 'A phoenix rising straight upwards, feathers of orange, gold and magenta fire, long tail reaching down, black ground. No text'],
  'film-dancer': [film, `A full-length dancer in long flowing translucent fabric, cyan and magenta. ${FILM}`],
  'film-koi': [film, `Three koi swimming upwards one over another, orange and white. ${FILM}`],
  'film-lotus': [film, `Tall stems of giant lotus flowers opening, pink and violet. ${FILM}`],
  'film-tiger': [film, `A tiger climbing straight upwards, electric blue lines. ${FILM}`],
  'film-dragon': [film, `A long Japanese dragon coiling upwards, jade green and gold. ${FILM}`],
  'film-jelly': [film, `Jellyfish drifting upwards with long tentacles, turquoise and pink. ${FILM}`],
}; // prettier-ignore

const PRICE = 0.055; // dollars an image, rounded up
const MAX_SPEND = 2; // dollars: a run stops here
const pay = process.argv.includes('--pay');
const only = process.argv.slice(2).filter((a) => a !== '--pay');
const unknown = only.filter((n) => !ADS[n]);
if (unknown.length) throw new Error('No such ad: ' + unknown.join(', '));

let cost = 0;
let stop = ''; // why no more are bought
async function make(name) {
  const [aspect_ratio, subject] = ADS[name];
  const res = await fetch('https://fal.run/google/nano-banana-3', {
    method: 'POST',
    headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: name.startsWith('film-') ? subject : `${subject}. ${AD}`,
      aspect_ratio,
      resolution: '1K',
      output_format: 'webp',
    }),
  });
  if (!res.ok) throw new Error(`${name}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const { images, usage } = await res.json();
  // without a known cost nothing more may be bought
  if (!(usage?.cost > 0)) stop = 'fal reported no cost';
  else if (usage.cost > PRICE * 1.5) stop = `an image cost $${usage.cost.toFixed(3)}, not $${PRICE}`;
  cost += usage?.cost ?? PRICE;
  const image = await fetch(images[0].url);
  if (!image.ok) throw new Error(`${name}: download ${image.status}`);
  writeFileSync(`${OUT}${name}.webp`, Buffer.from(await image.arrayBuffer()));
  console.log(name);
}

const queue = (only.length ? only : Object.keys(ADS)).filter((n) => !existsSync(`${OUT}${n}.webp`));
console.log(`${queue.length} images, about $${(queue.length * PRICE).toFixed(2)}: ${queue.join(', ')}`);
if (!pay) {
  console.log('Nothing was generated. Add --pay to buy them.');
  process.exit();
}
if (queue.length * PRICE > MAX_SPEND) throw new Error(`That is over the limit of $${MAX_SPEND}`);
const key = process.env.FAL_KEY;
if (!key) throw new Error('FAL_KEY is not set (see the top of this file)');
mkdirSync(OUT, { recursive: true });
const quoted = queue.length * PRICE; // never more than was announced
let failed = 0;
const buy = async () => {
  while (queue.length && !stop) {
    if (cost + PRICE > quoted + 1e-9) stop = 'the announced total is reached';
    else
      await make(queue.shift()).catch(
        (e) => (failed++, (stop = 'a request failed'), console.error(e.message)),
      );
  }
};
// One at a time, so a wrong price is noticed after the first.
// A failed request is never repeated: it may have been charged.
await buy();
console.log(`$${cost.toFixed(3)} spent, ${failed} failed${stop ? `; stopped: ${stop}` : ''}`);
process.exitCode = failed || stop ? 1 : 0;
