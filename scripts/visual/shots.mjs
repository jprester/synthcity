// Shot list for visual regression. Frames are counted in fixed 1/60 s steps
// after launch. Shots show the city in the night look unless they say
// otherwise. Keep the list small: software rendering is slow.
export const VIEWPORT = { width: 960, height: 540 };

export const SHOTS = [
  // the cruise the city opens with
  { name: 'cruise-9746', mode: 'cruise', seed: 9746, frames: [1, 120, 360] },
  { name: 'cruise-6362', mode: 'cruise', seed: 6362, frames: [1, 240], resize: { width: 800, height: 450 } },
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
];

// Matched lenses and poses isolate the treatment from changes in framing.
SHOTS.push(
  {
    name: 'cinematic-downtown',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-12,456', alt: '780', yaw: '0', pitch: '-20', fov: '45' },
    frames: [1],
  },
  {
    name: 'cinematic-avenue',
    mode: 'freeroam',
    seed: 4217,
    view: { at: '-12,0', alt: '470', yaw: '0', pitch: '-15', fov: '45' },
    frames: [1],
  },
);
// The other looks (src/rendering/looks.ts), on the avenue pose.
for (const look of ['midnight', 'noir', 'neon', 'amber', 'smog']) {
  SHOTS.push({
    name: 'look-' + look,
    mode: 'freeroam',
    seed: 4217,
    view: { look, at: '-12,0', alt: '470', yaw: '0', pitch: '-15', fov: '45' },
    frames: [1],
  });
}
SHOTS.push(
  {
    name: 'cinematic-street',
    mode: 'freeroam',
    seed: 4217,
    view: { at: '-12,-62', alt: '16', yaw: '0', pitch: '-14', fov: '62' },
    frames: [1, 180],
  },
  {
    name: 'cinematic-express',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-12,-406', alt: '36', yaw: '0', pitch: '-21', fov: '58' },
    frames: [1],
  },
);
SHOTS.push({
  name: 'cinematic-overpass',
  mode: 'freeroam',
  seed: 9746,
  view: { at: '-12,-384', alt: '99', yaw: '0', pitch: '-50', fov: '55' },
  frames: [1],
});
SHOTS.push({
  name: 'cinematic-windows',
  seed: 9746,
  mode: 'freeroam',
  view: { at: '-12,-300', alt: 130, yaw: 20, pitch: 0, fov: 60 },
  frames: [1],
});
// Rain (opt-in). The dry shots above must not change.
for (const [name, seed, at, alt, yaw, pitch, fov, frames] of [
  ['street', 4217, '-12,-62', 16, 0, -14, 62, [1, 180]],
  ['express', 9746, '-12,-406', 36, 0, -21, 58, [1]],
  ['downtown', 9746, '-12,456', 780, 0, -20, 45, [1]],
  ['windows', 9746, '-12,-300', 130, 20, 0, 60, [1]],
  // street level under the crossing deck: puddles and wet reflections
  ['underpass', 9746, '-12,-420', 5, 180, 3, 70, [1, 240]],
]) {
  SHOTS.push({
    name: 'rain-' + name,
    seed,
    mode: 'freeroam',
    view: { rain: '1', at, alt, yaw, pitch, fov },
    frames,
  });
}
SHOTS.push({
  name: 'rain-cruise',
  mode: 'cruise',
  seed: 9746,
  view: { rain: '1' },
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
    view: { scene: 'architecture-lab', family: 'corporate', labView },
    frames: [1],
  });
}

// Seed 1 has the sloping corporate wedge crown, which the default seed does
// not show. It is the regression view for the roof/frame material retune.
SHOTS.push({
  name: 'lab-corporate-wedge',
  mode: 'freeroam',
  seed: 1,
  view: { scene: 'architecture-lab', family: 'corporate', labView: 'skyline' },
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
    view: { scene: 'architecture-lab', family, labView: 'street' },
    frames: [1],
  });
}

// A roof-level pose on the galleria's plant deck, to keep the matte roof and
// metal equipment surfaces covered by the visual suite.
SHOTS.push({
  name: 'lab-galleria-roof',
  mode: 'freeroam',
  seed: 9746,
  view: { scene: 'architecture-lab', family: 'galleria', labView: 'roof' },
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

// Vehicles of the flying traffic, close by where they spawn.
for (const [kind, at, alt, yaw] of [
  ['police', '603,-79.2', '242.44', '-35'],
  ['lifter', '102.2,-307', '224.57', '-113.2'],
  ['shuttle', '282.2,-611', '224.57', '-113.2'],
  ['glider', '-461,-99.2', '242.44', '-35'],
  ['wedge', '403.2,755', '222.44', '-125'],
  ['catamaran', '68.8,-171', '262.44', '55'],
]) {
  SHOTS.push({
    name: 'vehicle-' + kind,
    mode: 'freeroam',
    seed: 9746,
    view: { at, alt, yaw, pitch: '-10', fov: '60' },
    frames: [1],
  });
}

// The road vehicles: on an expressway from close by, and along a street.
for (const [name, at, alt, yaw, pitch, fov] of [
  ['express', '-12,50', '15', '20', '-22', '35'],
  ['street', '146,-20', '5', '200', '-22', '40'],
]) {
  SHOTS.push({
    name: 'road-vehicles-' + name,
    mode: 'freeroam',
    seed: 9746,
    view: { at, alt, yaw, pitch, fov },
    frames: [1, 90],
  });
}

SHOTS.push({
  name: 'sidewalk',
  mode: 'freeroam',
  seed: 4217,
  view: { street: '1' },
  frames: [2],
});
// Ads: a commercial crossing, light shows on the towers, and the towers' big ads:
// a media wall round a corner and a floating hologram.
SHOTS.push(
  {
    name: 'ads-crossing',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-316,-420', alt: 70, yaw: 0, pitch: 12, fov: 70 },
    frames: [1],
  },
  {
    name: 'ads-lightshow',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-772,-1250', alt: 250, yaw: 6, pitch: 6, fov: 55 },
    frames: [1],
  },
  {
    name: 'ads-towers',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-12,67', alt: 65, yaw: 0, pitch: 6, fov: 65 },
    frames: [1],
  },
);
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
// Bridges between towers, a viaduct with a ramp off it, a garden bridge and the monorail.
SHOTS.push(
  {
    name: 'skyways-canyon',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '292,-70', alt: '125', yaw: '0', pitch: '-3', fov: '58' },
    frames: [1],
  },
  {
    name: 'skyways-viaduct',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '147,640', alt: '66', yaw: '-14', pitch: '-28', fov: '58' },
    frames: [1],
  },
  {
    name: 'skyways-garden',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '-12,494', alt: '160.5', yaw: '50', pitch: '-3', fov: '58' },
    frames: [1],
  },
  {
    // Centred under the viaduct. The foreground should be clear of streaks.
    name: 'under-rail',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '140,550', alt: 45, yaw: 0, pitch: 4, fov: 66, rain: 1 },
    frames: [1],
  },
  {
    name: 'skyways-monorail',
    mode: 'freeroam',
    seed: 9746,
    view: { at: '131,550', alt: '46', yaw: '20', pitch: '1', fov: '58' },
    frames: [1, 60],
  },
);
