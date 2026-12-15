// Shot list for visual regression. Frames are counted in fixed 1/60 s steps
// after pressing Launch. Keep the list small: software rendering is slow.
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
for (const [name, seed, at, alt, yaw, pitch, fov] of [
  ['spire', 9746, '292,-245', 818, -15, 2, 86],
  ['gateway', 9746, '-12,550', 676, -28, 4, 73],
  ['refinery', 6362, '276,249', 370, 56, -29, 68],
  ['windows', 9746, '278,33', 183, -51, 14, 53],
  ['trim', 9746, '292,36', 149, 0, 3, 54],
  ['skybridge', 9746, '292,-22', 173, 0, -6, 66],
]) {
  SHOTS.push({
    name: 'cinematic-' + name,
    seed,
    mode: 'freeroam',
    view: { look: 'cinematic', at, alt, yaw, pitch, fov },
    frames: [1],
  });
}
// Rain (opt-in). The dry shots above must not change.
for (const [name, seed, at, alt, yaw, pitch, fov, frames] of [
  ['street', 4217, '-12,-62', 16, 0, -14, 62, [1, 180]],
  ['express', 9746, '-12,-406', 36, 0, -21, 58, [1]],
  ['downtown', 9746, '-12,456', 780, 0, -20, 45, [1]],
  ['windows', 9746, '278,33', 183, -51, 14, 53, [1]],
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

// Close views of building_01 and the rarer building_09 above the sign band.
for (const [name, at, alt, yaw] of [
  ['office', '25,-32', '603', '151'],
  ['lab', '-567,762', '445', '22'],
]) {
  SHOTS.push({
    name: 'material-' + name,
    mode: 'freeroam',
    seed: 9746,
    view: { look: 'cinematic', at, alt, yaw, pitch: '9', fov: '51' },
    frames: [1],
  });
}

// Inspect the new apartment grid and the model-space projection on mega_01.
for (const [name, at, alt, yaw, pitch] of [
  ['housing', '-279,120', '600', '151', '9'],
  ['foundry', '2010,-187', '490', '-24', '6'],
]) {
  SHOTS.push({
    name: 'material-' + name,
    mode: 'freeroam',
    seed: 9746,
    view: { look: 'cinematic', at, alt, yaw, pitch, fov: '54' },
    frames: [1],
  });
}

// Architecture lab (SynthCity 2.0): the generated corporate tower at its four
// framed poses. No skip=1 here: the capture waits for the launch button.
for (const labView of ['detail', 'street', 'skyline', 'roof']) {
  SHOTS.push({
    name: 'lab-corporate-' + labView,
    mode: 'freeroam',
    seed: 9746,
    view: { scene: 'architecture-lab', family: 'corporate', labView, look: 'cinematic' },
    frames: [1],
  });
}
