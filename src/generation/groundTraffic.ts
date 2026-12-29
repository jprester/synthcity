// The vehicles on the roads: how common each is on the streets and on the
// expressways, and its size. The cars themselves are placed on the GPU
// (rendering/roads.ts); the models are in classes/GroundVehicleKit.ts. The
// order is the index of a kind in both.

export interface GroundKind {
  name: string;
  street: number; // share of the traffic
  express: number;
  length: number; // metres; see LONG
  width: number;
  height: number;
  // its outline from afar: the belt line's height, and where along its length
  // (1 nose to -1 tail) the cabin starts and ends, at the belt and at the roof
  belt: number;
  cabin: readonly [front: number, rear: number, roofFront: number, roofRear: number];
}

const kind = (
  name: string,
  [street, express]: [number, number],
  [length, width, height]: [number, number, number],
  belt: number,
  cabin: GroundKind['cabin'],
): GroundKind => ({ name, street, express, length, width, height, belt, cabin });

export const GROUND_KINDS: readonly GroundKind[] = [
  kind('sedan', [0.15, 0.11], [4.7, 1.9, 1.4], 0.88, [0.42, -0.74, 0.04, -0.42]),
  kind('cab', [0.16, 0.1], [4.5, 1.78, 1.58], 0.94, [0.42, -0.78, 0.18, -0.56]),
  kind('compact', [0.14, 0.07], [3.5, 1.66, 1.66], 0.94, [0.72, -0.94, 0.3, -0.84]),
  kind('coupe', [0.1, 0.14], [4.5, 1.98, 1.14], 0.74, [0.36, -0.9, -0.06, -0.4]),
  kind('crossover', [0.13, 0.13], [4.8, 1.98, 1.72], 1.04, [0.44, -0.96, 0.12, -0.8]),
  kind('van', [0.09, 0.09], [5, 1.92, 2.05], 1.12, [0.96, -0.98, 0.66, -0.94]),
  kind('pickup', [0.05, 0.06], [5.4, 2, 1.78], 1.04, [0.44, -0.2, 0.2, -0.12]),
  kind('courier', [0.06, 0.01], [2.9, 1.4, 1.8], 0.7, [0.9, -0.96, 0.78, -0.88]),
  kind('truck', [0.05, 0.09], [6.7, 2.2, 2.95], 1.2, [0.98, -0.98, 0.9, -0.98]),
  kind('bus', [0.05, 0.06], [8.1, 2.46, 3.05], 1.15, [0.99, -0.99, 0.96, -0.97]),
  kind('hauler', [0, 0.12], [9.5, 2.46, 3.3], 1.3, [0.98, -0.98, 0.9, -0.97]),
  kind('patrol', [0.02, 0.02], [4.8, 1.94, 1.46], 0.9, [0.42, -0.76, 0.06, -0.46]),
];
// Longer ones take only every other slot, a sedan standing in elsewhere, and
// hardly drift, so that no two can touch: the slots are 11 apart on the streets.
export const LONG = 7;
export const groundKind = (name: string) => GROUND_KINDS.findIndex((k) => k.name === name);
