// The camera's flight through the city. Cruising, it drifts along the streets
// by itself (src/generation/cruise.ts) and the mouse only looks around; any
// movement key takes over, and Space hands back.

import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { CruiseRoute } from '../generation/cruise.ts';
import type { Seed } from '../hash.ts';
import type { Controls } from './Controls.ts';
import { decay, ease } from './frameRate.ts';

// the walls (Collider)
export interface Solid {
  intersectsSphere(position: Vector3, radius: number): boolean;
  raycast(origin: Vector3, direction: Vector3): { distance: number }[];
}

const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const UP = ['KeyR', 'KeyE'];
const DOWN = ['KeyF', 'KeyQ'];
const MOVE = [FORWARD, BACK, LEFT, RIGHT, UP, DOWN].flat();
const FAST = ['ShiftLeft', 'ShiftRight'];

const MOUSE = 0.0009; // radians per pixel
const MAX_PITCH = Math.PI / 2 - 0.01;
const GLIDE = 0.08; // how quickly the flight picks up and loses speed, per frame
const CLIMB = 0.012; // of the height, per frame
const FULL_SPEED = 400; // the height above which speeds no longer grow
const CRUISE_SPEED = 0.5; // units per frame (30 a second)
const CORNER_SPEED = 0.2;
const LOOK_AHEAD = 85; // the cruise looks at the route this far ahead
const LOOK_REST = 180; // frames after which a glance aside turns back

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

const _euler = new Euler(0, 0, 0, 'YXZ');
const _target = new Quaternion();
const _step = new Vector3();
const _try = new Vector3();

export class Flyer {
  readonly camera: PerspectiveCamera;
  readonly body = { position: new Vector3() }; // where the camera is
  readonly velocity = new Vector3(); // units per frame
  // where it looks, radians: yaw 0 along +z, turning towards +x; pitch up
  yaw = 0;
  pitch = 0;
  fovTo: number;

  minHeight = 15;
  maxHeight = 1800; // clear of the tallest roofs
  // speeds, in hundredths of the height per frame
  slow = 0.65;
  fast = 4;
  radius = 2.5; // kept from walls: covers the corners of the near plane
  solid = true; // walls stop the flight

  route: CruiseRoute | null = null;
  private travelled = 0;
  private time = 0;
  // joining the route: where from (relative to it), and how far along, 0 to 1
  private readonly offset = new Vector3();
  private joined = 1;
  private glance = { yaw: 0, pitch: 0, idle: 0 };

  constructor(
    readonly controls: Controls,
    readonly seed: Seed,
    aspect: number,
    { x = 0, y = 250, z = 0, fov = 45 } = {},
    readonly walls: Solid | null = null,
  ) {
    this.body.position.set(x, y, z);
    this.fovTo = fov;
    this.camera = new PerspectiveCamera(fov, aspect, 1, 2800);
    this.camera.rotation.order = 'YXZ';
    this.place();
  }

  // puts the camera where the flight is, looking there at once
  place(): void {
    this.camera.position.copy(this.body.position);
    this.camera.rotation.set(this.pitch, Math.PI + this.yaw, 0);
  }

  // Joins the cruise from here: gliding over, or as a cut (always if a wall is
  // between).
  startCruise(cut = false): void {
    const p = this.body.position;
    this.route = new CruiseRoute(this.seed, p.x, p.y, p.z, this.yaw);
    this.travelled = this.route.startAt;
    const at = this.route.at(this.travelled);
    this.offset.copy(p).sub(_try.set(at.x, at.y, at.z));
    const distance = this.offset.length();
    if (cut) this.offset.set(0, 0, 0);
    else if (distance > 0.01 && this.walls) {
      const hit = this.walls.raycast(p, _step.copy(this.offset).multiplyScalar(-1 / distance))[0];
      if (hit && hit.distance < distance) this.offset.set(0, 0, 0);
    }
    this.joined = this.offset.lengthSq() > 0 ? 0 : 1;
    this.velocity.set(0, 0, 0);
    this.glance = { yaw: 0, pitch: 0, idle: 0 };
  }

  stopCruise(): void {
    this.route = null;
    _euler.setFromQuaternion(this.camera.quaternion);
    this.yaw = _euler.y - Math.PI;
    this.pitch = _euler.x;
  }

  // k: frame time in 60 Hz frames
  update(k: number): void {
    const { controls, camera } = this;
    if (controls.pressed.has('Space')) {
      if (this.route) this.stopCruise();
      else this.startCruise();
    } else if (this.route && MOVE.some((key) => controls.held.has(key))) this.stopCruise();

    if (controls.wheel) this.fovTo = clamp(this.fovTo + controls.wheel * 0.05, 30, 90);
    camera.fov += (this.fovTo - camera.fov) * ease(0.1, k);
    camera.updateProjectionMatrix();

    if (this.route) this.cruise(this.route, k);
    else this.fly(k);
    camera.position.copy(this.body.position);
  }

  private fly(k: number): void {
    const { controls } = this;
    this.yaw -= controls.lookX * MOUSE;
    this.pitch = clamp(this.pitch - controls.lookY * MOUSE, -MAX_PITCH, MAX_PITCH);

    const p = this.body.position;
    const fast = FAST.some((key) => controls.held.has(key));
    const ahead = controls.axis(BACK, FORWARD);
    const aside = controls.axis(LEFT, RIGHT);
    const reach = (fast ? this.fast : this.slow) * clamp(p.y, 15, FULL_SPEED) * 0.01;
    const speed = reach / Math.max(1, Math.hypot(ahead, aside));
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const climb = controls.axis(DOWN, UP) * CLIMB * (fast ? 2 : 1) * clamp(p.y, 4, FULL_SPEED);
    const a = ease(GLIDE, k);
    this.velocity.x += ((sin * ahead - cos * aside) * speed - this.velocity.x) * a;
    this.velocity.z += ((cos * ahead + sin * aside) * speed - this.velocity.z) * a;
    this.velocity.y += (climb - this.velocity.y) * a;
    if (this.velocity.lengthSq() < 1e-8) this.velocity.set(0, 0, 0);
    this.move(k);
    p.y = clamp(p.y, this.minHeight, this.maxHeight);
    this.turn(this.yaw, this.pitch, 0.15, k);
  }

  // Moves by the velocity in steps too short to pass through a wall, sliding
  // along those it meets.
  private move(k: number): void {
    const p = this.body.position;
    const walls = this.solid ? this.walls : null;
    const distance = this.velocity.length() * k;
    if (distance === 0) return;
    // started inside one: free to leave
    if (!walls || walls.intersectsSphere(p, this.radius)) {
      p.addScaledVector(this.velocity, k);
      return;
    }
    const steps = Math.ceil(distance / this.radius);
    for (let i = 0; i < steps; i++) {
      _step.copy(this.velocity).multiplyScalar(k / steps);
      if (!walls.intersectsSphere(_try.copy(p).add(_step), this.radius)) {
        p.copy(_try);
        continue;
      }
      for (const axis of ['x', 'z', 'y'] as const) {
        if (_step[axis] === 0) continue;
        _try.copy(p);
        _try[axis] += _step[axis];
        if (walls.intersectsSphere(_try, this.radius)) this.velocity[axis] = 0;
        else p.copy(_try);
      }
    }
  }

  private cruise(route: CruiseRoute, k: number): void {
    this.time += k / 60;
    const here = route.at(this.travelled);
    const open = clamp(here.toCorner / 110, 0, 1);
    // glide over to the route first, setting off along it on arrival: the way
    // there was checked for walls from a standstill
    this.joined = Math.min(1, this.joined + k / clamp(this.offset.length() * 0.6, 150, 600));
    const j = this.joined * this.joined * (3 - 2 * this.joined);
    const speed = CORNER_SPEED + (CRUISE_SPEED - CORNER_SPEED) * open * open * (3 - 2 * open);
    this.travelled += speed * j * j * k;
    const at = route.at(this.travelled);
    const to = route.at(this.travelled + LOOK_AHEAD);
    this.body.position.set(at.x, at.y, at.z).addScaledVector(this.offset, 1 - j);

    // looking down the street, gazing about a little where it is long, up at
    // the towers when low and down over the streets when high
    const t = this.time;
    const gaze = clamp((Math.min(at.toCorner, to.toCorner) - 40) / 120, 0, 1);
    const yaw = Math.atan2(to.x - at.x, to.z - at.z) + gaze * 0.3 * Math.sin(t * 0.13) * Math.sin(t * 0.047);
    const pitch =
      0.05 -
      (0.17 * (at.y - 80)) / 315 +
      0.4 * Math.atan2(to.y - at.y, LOOK_AHEAD) +
      0.05 * Math.sin(t * 0.09 + 1);

    const g = this.glance;
    const moved = this.controls.lookX !== 0 || this.controls.lookY !== 0;
    g.idle = moved ? 0 : g.idle + k;
    g.yaw = wrap(g.yaw - this.controls.lookX * MOUSE);
    g.pitch = clamp(g.pitch - this.controls.lookY * MOUSE, -1.3, 1.3);
    if (g.idle > LOOK_REST) {
      g.yaw *= decay(0.985, k);
      g.pitch *= decay(0.985, k);
    }
    this.yaw = yaw + g.yaw;
    this.pitch = clamp(pitch + g.pitch, -MAX_PITCH, MAX_PITCH);
    this.turn(this.yaw, this.pitch, 0.06, k);
  }

  // eases the camera towards a direction, leaning into the turn
  private turn(yaw: number, pitch: number, a: number, k: number): void {
    const { quaternion } = this.camera;
    _euler.setFromQuaternion(quaternion);
    const lean = clamp(wrap(yaw + Math.PI - _euler.y) * 0.1, -0.12, 0.12);
    quaternion.slerp(_target.setFromEuler(_euler.set(pitch, Math.PI + yaw, lean)), ease(a, k));
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
