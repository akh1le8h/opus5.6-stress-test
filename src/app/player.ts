// The visitor: walks, wades and swims with real footing, or flies as a camera in photo mode.
import * as THREE from 'three/webgpu';
import { toJetty, type Floor } from '../world/floor';
import { BOUNDS } from '../world/layout';
import { smooth } from '../world/math';
import type { Solids } from '../world/solids';
import type { Wishes } from './input';

const EYE = 1.65, RADIUS = 0.23, STEP = 0.42, WALK = 1.5, RUN = 3.3;
/** Feet hang this far under the surface when swimming. */
const FLOAT = 1.36;

export interface Around {
  floor: Floor; solids: Solids;
  /** Height of the sea at a point, now. */ sea: (x: number, z: number) => number;
  people: { x: number; z: number; y: number }[];
  /** A foot comes down. */ onStep: (x: number, z: number, heading: number, left: boolean, on: 'sand' | 'wood' | 'stone' | 'water', gain: number) => void;
}

export class Player {
  readonly feet = new THREE.Vector3();
  readonly head = new THREE.Vector3();
  yaw = 0; pitch = 0;
  /** Extra downward tilt while the arrival page covers part of the view; fades once inside. */
  dip = 0;
  /** Vertical field of view, degrees, while walking. */
  fov = 58;
  private readonly v = new THREE.Vector2();
  private vy = 0;
  private stride = 0; private left = false; private bob = 0; private pace = 0;
  private t = 0;
  // free camera
  readonly eye = new THREE.Vector3(); private readonly ev = new THREE.Vector3(); zoom = 50;

  constructor(private readonly w: Around) {}

  /** Stands at a point, on the highest surface there. */
  put(x: number, z: number, yaw: number, pitch = 0, y?: number) { this.feet.set(x, y ?? this.w.floor.at(x, z, 99), z); this.yaw = yaw; this.pitch = pitch; this.v.set(0, 0); this.vy = 0; this.place(); }
  lookAt(x: number, y: number, z: number) { const dx = x - this.feet.x, dz = z - this.feet.z, dy = y - this.feet.y - EYE; this.yaw = Math.atan2(-dx, -dz); this.pitch = Math.atan2(dy, Math.hypot(dx, dz)); }

  private turn(i: Wishes, k = 1) { this.yaw += i.yaw * k; this.pitch = THREE.MathUtils.clamp(this.pitch + i.pitch * k, -1.45, 1.45); }

  walk(dt: number, i: Wishes, cam: THREE.PerspectiveCamera) {
    const { floor, solids, sea, people } = this.w, f = this.feet;
    this.t += dt; this.turn(i);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), wx = c * i.x - s * i.y, wz = -s * i.x - c * i.y;
    const bed = floor.at(f.x, f.z, f.y, STEP), top = sea(f.x, f.z), depth = Math.max(0, top - bed), swim = smooth(1.0, 1.3, top - f.y);
    let speed = (i.run ? RUN : WALK) * (1 - 0.58 * smooth(0.25, 1.1, top - f.y));
    // Uphill is slower; the slumped bank can be scrambled up.
    const ahead = floor.at(f.x + wx * 0.3, f.z + wz * 0.3, f.y, STEP), rise = (ahead - bed) / 0.3; speed /= 1 + 1.5 * Math.max(0, rise) * (Math.abs(ahead - floor.ground.at(f.x + wx * 0.3, f.z + wz * 0.3)) < 0.02 ? 1 : 0);
    const grip = 1 - Math.exp(-dt * (swim > 0.5 ? 2.2 : 9)); this.v.x += (wx * speed - this.v.x) * grip; this.v.y += (wz * speed - this.v.y) * grip;

    // Short steps, so nothing thin is ever jumped over.
    const dist = this.v.length() * dt, n = Math.max(1, Math.ceil(dist / 0.07)), ox = f.x, oz = f.z, [ja, jb] = toJetty(f.x, f.z), ladder = ja > 9.2 && ja < 10.4 && jb > 0.3 && jb < 1.7;
    // On the ladder you go up before you go on.
    if (ladder && jb < 0.77 && f.y < floor.at(f.x, f.z, f.y, 2.4) - 0.3) this.v.multiplyScalar(0.2);
    for (let k = 0; k < n; k++) {
      let x = f.x + (this.v.x * dt) / n, z = f.z + (this.v.y * dt) / n;
      [x, z] = solids.resolve(x, z, ladder ? f.y + 2 : f.y, RADIUS, people);
      x = THREE.MathUtils.clamp(x, BOUNDS.x0, BOUNDS.x1); z = THREE.MathUtils.clamp(z, BOUNDS.z0, BOUNDS.z1);
      f.x = x; f.z = z;
    }
    const gone = Math.hypot(f.x - ox, f.z - oz); this.pace += ((dt > 0 ? gone / dt : 0) - this.pace) * (1 - Math.exp(-dt * 8));

    // Height: follow the footing, fall off edges, float where it is deep.
    const under = floor.at(f.x, f.z, f.y, ladder && this.vy === 0 ? 2.4 : STEP), water = sea(f.x, f.z), want = water - under > FLOAT - 0.02 ? water - FLOAT : under;
    if (f.y > want + 0.5 || this.vy < 0) {
      this.vy -= 9.81 * dt; if (f.y < water - 0.5) this.vy *= Math.exp(-dt * 5);
      f.y += this.vy * dt; if (f.y <= want) { f.y = want; if (this.vy < -2) this.w.onStep(f.x, f.z, this.yaw, true, water - under > 0.1 ? 'water' : this.surface(), 1.5); this.vy = 0; }
    } else { const climb = ladder && want > f.y + 0.3; f.y += (want - f.y) * (1 - Math.exp(-dt * (climb ? 2.4 : 11))); if (!climb) f.y = Math.max(f.y, want - 0.09); this.vy = 0; }

    // Steps are counted by distance, so sound, prints and bobbing agree.
    this.stride += gone; const len = 0.7 + 0.075 * this.pace;
    if (this.stride > len) { this.stride -= len; this.left = !this.left; if (this.vy === 0 && swim < 0.5) { const h = Math.atan2(this.v.x, this.v.y), side = this.left ? 1 : -1; this.w.onStep(f.x + Math.cos(h) * 0.09 * side, f.z - Math.sin(h) * 0.09 * side, h, this.left, depth > 0.05 ? 'water' : this.surface(), 0.7 + 0.25 * this.pace); } }
    const go = Math.min(1, this.pace / 1.2) * (1 - swim); this.bob += (go - this.bob) * (1 - Math.exp(-dt * 6));
    this.place(); this.aim(cam, this.fov);
  }

  private surface(): 'sand' | 'wood' | 'stone' { const f = this.feet, g = this.w.floor.ground.at(f.x, f.z); return f.y < g + 0.05 ? 'sand' : Math.abs(this.w.floor.rock(f.x, f.z) - f.y) < 0.09 ? 'stone' : 'wood'; }

  private place() {
    const p = ((this.stride / (0.7 + 0.075 * this.pace)) + (this.left ? 1 : 0)) * Math.PI, b = this.bob, side = Math.sin(p) * 0.013 * b;
    this.head.set(this.feet.x + Math.cos(this.yaw) * side, this.feet.y + EYE - 0.02 * b * Math.abs(Math.cos(p)) + 0.0028 * Math.sin(this.t * 1.4), this.feet.z - Math.sin(this.yaw) * side);
  }

  private aim(cam: THREE.PerspectiveCamera, fov: number) { cam.position.copy(this.head); cam.rotation.set(this.pitch + this.dip, this.yaw, 0, 'YXZ'); cam.fov = fov; }

  /** Leaves the body where it is and starts flying from the eyes. */
  takeOff() { this.eye.copy(this.head); this.ev.set(0, 0, 0); this.zoom = this.fov; }

  fly(dt: number, i: Wishes, cam: THREE.PerspectiveCamera) {
    const slow = this.zoom / 58; this.turn(i, slow);
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(i.zoom * 0.07), 12, 88);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')), d = new THREE.Vector3(i.x, 0, -i.y).applyQuaternion(q).add(new THREE.Vector3(0, i.up, 0)).multiplyScalar(i.run ? 6 : 1.7);
    this.ev.lerp(d, 1 - Math.exp(-dt * 5)); this.eye.addScaledVector(this.ev, dt);
    const flat = Math.hypot(this.eye.x, this.eye.z); if (flat > 60) { this.eye.x *= 60 / flat; this.eye.z *= 60 / flat; }
    const g = this.w.floor.ground.at(this.eye.x, this.eye.z); this.eye.y = THREE.MathUtils.clamp(this.eye.y, Math.max(g, this.w.sea(this.eye.x, this.eye.z) + 0.02) + 0.13, 40);
    cam.position.copy(this.eye); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); cam.fov = this.zoom;
  }
}
