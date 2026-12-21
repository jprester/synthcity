// Shot list for visual regression. Frames are counted in fixed 1/60 s steps
// after launch. Shots show the city in the Cinematic look unless they say
// otherwise. Keep the list small: software rendering is slow.
export const VIEWPORT = { width: 960, height: 540 };

export const SHOTS = [
  { name: 'drive-9746', mode: 'drive', seed: 9746, frames: [1, 120, 360] },
  { name: 'drive-6362', mode: 'drive', seed: 6362, frames: [1, 240] },
  { name: 'freeroam-4217', mode: 'freeroam', seed: 4217, frames: [1, 120] },
  {
    name: 'aerial-9746',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '0,0', alt: '650', yaw: '20', pitch: '-32' },
    frames: [1],
  },
  {
    name: 'block-infill',
    mode: 'freeroam',
    seed: 4217,
    // a quiet neighbourhood where every block stays low
    view: { alt: 265, at: '-2976,-81', yaw: 0, pitch: -61, fov: 52, rain: 0 },
    frames: [2],
  },
  {
    name: 'skyline-9746',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '0,0', alt: '1400', yaw: '20', pitch: '-48' },
    frames: [1],
  },
  {
    name: 'day-9746',
    mode: 'freeroam',
    seed: 9746,
    view: { env: 'day', at: '0,0', alt: '650', yaw: '20', pitch: '-32' },
    frames: [1],
  },
  {
    name: 'drive-advanced-9746',
    mode: 'drive',
    seed: 9746,
    view: { windshield: 'advanced' },
    resize: { width: 800, height: 450 },
    frames: [120],
  },
];

// Matched lenses and poses isolate the treatment from changes in framing.
// Classic is the original's night treatment.
for (const look of ['classic', 'cinematic']) {
  SHOTS.push({
    name: look + '-downtown',
    mode: 'freeroam',
    seed: 9746,
    view: { look, at: '-12,456', alt: '780', yaw: '0', pitch: '-20', fov: '45' },
    frames: [1],
  });
  SHOTS.push({
    name: look + '-avenue',
    mode: 'freeroam',
    seed: 4217,
    view: { look, at: '-12,0', alt: '470', yaw: '0', pitch: '-15', fov: '45' },
    frames: [1],
  });
}
// The other Cinematic looks (src/rendering/looks.ts), on the avenue pose.
for (const look of ['midnight', 'noir', 'neon', 'amber', 'smog']) {
  SHOTS.push({
    name: 'look-' + look,
    mode: 'freeroam',
    seed: 4217,
    view: { look, at: '-12,0', alt: '470', yaw: '0', pitch: '-15', fov: '45' },
    frames: [1],
  });
}
SHOTS.push({
  name: 'cinematic-drive',
  mode: 'drive',
  seed: 9746,
  view: { look: 'cinematic' },
  frames: [120],
});
SHOTS.push(
  {
    name: 'cinematic-street',
    mode: 'freeroam',
    seed: 4217,
    view: { look: 'cinematic', at: '-12,-62', alt: '16', yaw: '0', pitch: '-14', fov: '62' },
    frames: [1, 180],
  },
  {
    name: 'cinematic-express',
    mode: 'freeroam',
    seed: 9746,
    view: { look: 'cinematic', at: '-12,-406', alt: '36', yaw: '0', pitch: '-21', fov: '58' },
    frames: [1],
  },
);
SHOTS.push({
  name: 'cinematic-overpass',
  mode: 'freeroam',
  seed: 9746,
  view: { look: 'cinematic', at: '-12,-384', alt: '99', yaw: '0', pitch: '-50', fov: '55' },
  frames: [1],
});
SHOTS.push({
  name: 'cinematic-windows',
  seed: 9746,
  mode: 'freeroam',
  view: { look: 'cinematic', at: '-12,200', alt: 95, yaw: -50, pitch: 4, fov: 53 },
  frames: [1],
});
// Rain (opt-in). The dry shots above must not change.
for (const [name, seed, at, alt, yaw, pitch, fov, frames] of [
  ['street', 4217, '-12,-62', 16, 0, -14, 62, [1, 180]],
  ['express', 9746, '-12,-406', 36, 0, -21, 58, [1]],
  ['downtown', 9746, '-12,456', 780, 0, -20, 45, [1]],
  ['windows', 9746, '-12,200', 95, -50, 4, 53, [1]],
  // street level under the crossing deck: puddles and wet reflections
  ['underpass', 9746, '-12,-420', 5, 180, 3, 70, [1, 240]],
]) {
  SHOTS.push({
    name: 'rain-' + name,
    seed,
    mode: 'freeroam',
    view: { look: 'cinematic', rain: '1', at, alt, yaw, pitch, fov },
    frames,
  });
}
SHOTS.push({
  name: 'rain-drive',
  mode: 'drive',
  seed: 9746,
  view: { look: 'cinematic', rain: '1' },
  frames: [120, 300],
});

// The planned city at street height: a downtown avenue and an industrial edge.
for (const [name, yaw] of [
  ['avenue', '90'],
  ['industrial', '180'],
]) {
  SHOTS.push({
    name: 'city-' + name,
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-12,-600', alt: '30', yaw, pitch: '-5', fov: '60' },
    frames: [1],
  });
}

// Architecture lab (SynthCity 2.0): the generated corporate tower at its four
// framed poses.
for (const labView of ['detail', 'street', 'skyline', 'roof']) {
  SHOTS.push({
    name: 'lab-corporate-' + labView,
    mode: 'freeroam',
    seed: 9746,
    view: { scene: 'architecture-lab', family: 'corporate', labView, look: 'cinematic' },
    frames: [1],
  });
}

// Seed 1 has the sloping corporate wedge crown, which the default seed does
// not show. It is the regression view for the roof/frame material retune.
SHOTS.push({
  name: 'lab-corporate-wedge',
  mode: 'freeroam',
  seed: 1,
  view: { scene: 'architecture-lab', family: 'corporate', labView: 'skyline', look: 'cinematic' },
  frames: [1],
});

// The forced far-window LOD, to keep the far-mean suite variation covered.
SHOTS.push({
  name: 'lab-corporate-far',
  mode: 'freeroam',
  seed: 9746,
  view: {
    scene: 'architecture-lab',
    family: 'corporate',
    labView: 'skyline',
    look: 'cinematic',
    detail: '0',
  },
  frames: [1],
});

// The newer families from across the street: an office tower, a mid-rise
// cluster (docs/concepts/architecture-03), a walk-up perimeter block and a
// shopping arcade, a dense cluster and a tower among one (the low
// districts).
for (const family of ['office', 'midrise', 'walkup', 'arcade', 'cluster', 'anchored']) {
  SHOTS.push({
    name: 'lab-' + family + '-street',
    mode: 'freeroam',
    seed: 9746,
    view: { scene: 'architecture-lab', family, labView: 'street', look: 'cinematic' },
    frames: [1],
  });
}

// A roof-level pose on the galleria's plant deck, to keep the matte roof and
// metal equipment surfaces covered by the visual suite.
SHOTS.push({
  name: 'lab-galleria-roof',
  mode: 'freeroam',
  seed: 9746,
  view: { scene: 'architecture-lab', family: 'galleria', labView: 'roof', look: 'cinematic' },
  frames: [1],
});

// The megatower landmark (docs/concepts/architecture-04) from across the
// district, among office blocks: its furnace slot, spine screen and deck.
SHOTS.push({
  name: 'lab-megatower-skyline',
  mode: 'freeroam',
  seed: 2,
  view: {
    scene: 'architecture-lab',
    family: 'megatower',
    look: 'cinematic',
    at: '70,620',
    alt: '200',
    yaw: '180',
    pitch: '12',
    fov: '50',
  },
  frames: [1],
});

// The armoured landmarks (docs/concepts/architecture-06).
for (const family of ['monolith', 'machine']) {
  SHOTS.push({
    name: `lab-${family}-street`,
    mode: 'freeroam',
    seed: 9746,
    view: {
      scene: 'architecture-lab',
      family,
      look: 'cinematic',
      at: '150,190',
      alt: '12',
      yaw: '213',
      pitch: '28',
      fov: '65',
    },
    frames: [1],
  });
}

// The three families side by side (industrial, corporate, residential), dry
// and in rain.
for (const [name, rain] of [
  ['trio', {}],
  ['trio-rain', { rain: '1' }],
]) {
  SHOTS.push({
    name: 'lab-' + name,
    mode: 'freeroam',
    seed: 9746,
    view: { scene: 'architecture-lab', labView: 'trio', ...rain },
    frames: [1],
  });
}

for (const family of ['drum', 'galleria']) {
  SHOTS.push({
    name: 'lab-' + family + '-skyline',
    mode: 'freeroam',
    seed: 9746,
    view: {
      scene: 'architecture-lab',
      family,
      labView: 'skyline',
      look: 'cinematic',
      context: '0',
      floors: family === 'drum' ? '65' : '12',
      at: family === 'drum' ? '220,560' : '155,225',
      alt: family === 'drum' ? '202' : '90',
      yaw: family === 'drum' ? '197.5' : '209.5',
      pitch: family === 'drum' ? '-6' : '-13',
      fov: '47',
    },
    frames: [1],
  });
}

// The service vehicles of the flying traffic, close by where they spawn.
for (const [kind, at, alt, yaw] of [
  ['police', '-27.70,-16.88', '261.82', '53.1'],
  ['hauler', '-154.25,-198.20', '243.64', '-36.9'],
  ['bus', '149.75,-38.20', '243.64', '-36.9'],
]) {
  SHOTS.push({
    name: 'vehicle-' + kind,
    mode: 'freeroam',
    seed: 9746,
    view: { look: 'cinematic', at, alt, yaw, pitch: '-10', fov: '60' },
    frames: [1],
  });
}

SHOTS.push({
  name: 'sidewalk',
  mode: 'freeroam',
  seed: 4217,
  view: { street: '1' },
  frames: [2],
});
// A row of shops under a mid-rise: from the front, and along it in the rain.
SHOTS.push(
  {
    name: 'retail-ramen',
    mode: 'freeroam',
    seed: 4217,
    view: { street: 1, at: '-3024,-1701', yaw: 180, pitch: 5, fov: 62, rain: 0 },
    frames: [2],
  },
  {
    name: 'retail-rain',
    mode: 'freeroam',
    seed: 4217,
    view: { street: 1, at: '-2930,-1699', yaw: -119, pitch: 3, fov: 68, rain: 1 },
    frames: [2],
  },
);

// Street furniture close up: a transit stop, and vending machines in the rain.
for (const [name, at, yaw, rain] of [
  ['stop', '-0.8,34.2', 30, undefined],
  ['vending', '-0.8,-1264.3', 30, '1'],
]) {
  SHOTS.push({
    name: 'furniture-' + name,
    mode: 'freeroam',
    seed: 4217,
    view: { street: '1', at, yaw, pitch: -3, fov: 60, ...(rain ? { rain } : {}) },
    frames: [2],
  });
}

// The tall city: a canyon, and towers meeting the low buildings.
for (const [name, seed, at, alt, yaw, pitch] of [
  ['canyon', 9746, '-12,200', 95, 0, 12],
  ['blocks', 4217, '-12,-1420', 75, 35, -12],
]) {
  SHOTS.push({
    name: 'city-' + name,
    mode: 'freeroam',
    seed,
    view: { at, alt, yaw, pitch, fov: 65 },
    frames: [1],
  });
}

// Rare colossi in their real blocks, including the surrounding skyline.
for (const [name, at, yaw, alt] of [
  ['bastion', '-1249,-398', 32, 343],
  ['exchange', '1223,376', -33, 330],
]) {
  SHOTS.push({
    name: 'city-' + name,
    mode: 'freeroam',
    seed: 9746,
    view: { at, alt, yaw, pitch: -11, fov: 78 },
    frames: [1],
  });
}
