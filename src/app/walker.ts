// Someone on foot with a camera, for film mode. Feet follow a path in time, eyes are drawn to things, and hands are never
// quite still. Everything is stepped with the world, so animals and people react to the walker as they do to a visitor.
import * as THREE from 'three/webgpu';
import type { Cove } from '../world/cove';
import { noise2, smooth } from '../world/math';

type V = THREE.Vector3;
/** Where the feet are at a time, and how high the camera is held above them. */
export interface Foot { t: number; x: number; z: number; eye: number }
/** What catches the eye from a time on. `hz`: how quickly the head gets there. */
export interface Glance { t: number; at: () => V; hz?: number }
export interface Lens { t: number; wide: number; tall: number; stop: number; /** Brighter or darker than the meter says, in stops. */ ev?: number }
export interface Cue { t: number; run: () => void }
export interface Take { name: string; secs: number; feet: Foot[]; looks: Glance[]; lens: Lens[]; hours: [number, number][]; cues: Cue[]; /** From when to when the time is dragged. */ slider: [number, number] }

/** Smooth, monotone interpolation: rests where neighbours are equal, never overshoots. */
export function monotone(t: number[], v: number[]) {
  const n = t.length, d = t.slice(1).map((x, i) => (v[i + 1] - v[i]) / (x - t[i])), m = v.map((_, i) => (i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (x: number) => {
    if (x <= t[0]) return v[0]; if (x >= t[n - 1]) return v[n - 1];
    let i = 0; while (x > t[i + 1]) i++;
    const h = t[i + 1] - t[i], u = (x - t[i]) / h, a = u * u * (3 - 2 * u);
    return v[i] * (1 - a) + v[i + 1] * a + h * (m[i] * u * (1 - u) * (1 - u) - m[i + 1] * u * u * (1 - u));
  };
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Walker {
  readonly feet = new THREE.Vector3(); readonly head = new THREE.Vector3();
  private yaw = 0; private pitch = 0; private vy = 0; private vp = 0; private fresh = true;
  private focus = 3; private stride = 0; private left = false; private pace = 0; private kick = 0; private jar = 0; private cue = 0;
  private readonly along: (t: number) => number; private readonly way: THREE.CatmullRomCurve3; private readonly eye: (t: number) => number;
  private readonly fov: (t: number) => number; private readonly stop: (t: number) => number; private readonly hour: (t: number) => number; private readonly ev: (t: number) => number;
  /** Largest push the solid world would have given, for checking a path. */ bumped: { t: number; by: number }[] = [];

  constructor(private readonly cove: Cove, readonly take: Take, tall: boolean) {
    const f = take.feet, own = f.filter((p, i) => !i || Math.hypot(p.x - f[i - 1].x, p.z - f[i - 1].z) > 1e-3);
    this.way = new THREE.CatmullRomCurve3(own.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'centripetal'); this.way.arcLengthDivisions = own.length * 60;
    const L = this.way.getLengths(own.length * 60), full = L[L.length - 1]; let k = 0;
    this.along = monotone(f.map((p) => p.t), f.map((p) => { if (k + 1 < own.length && p === own[k + 1]) k++; return L[Math.round((k / (own.length - 1)) * (L.length - 1))] / full; }));
    this.eye = monotone(f.map((p) => p.t), f.map((p) => p.eye));
    const l = take.lens; this.fov = monotone(l.map((q) => q.t), l.map((q) => (tall ? q.tall : q.wide))); this.stop = monotone(l.map((q) => q.t), l.map((q) => q.stop));
    this.ev = monotone(l.map((q) => q.t), l.map((q) => q.ev ?? 0));
    this.hour = monotone(take.hours.map((h) => h[0]), take.hours.map((h) => h[1]));
  }

  hourAt(t: number) { return this.hour(t); }
  /** Point on the way some seconds from now, at a height above the ground there. */
  ahead(t: number, secs: number, up: number) { const p = this.way.getPointAt(this.along(t + secs)); return new THREE.Vector3(p.x, this.cove.floor.at(p.x, p.z, this.feet.y, 1.2) + up, p.z); }

  /** Moves everything to time `t`, `dt` after the last call, and sets the camera. Returns focus, aperture and exposure. */
  step(t: number, dt: number, cam: THREE.PerspectiveCamera): { focus: number; stop: number; ev: number } {
    const { cove, take } = this;
    while (this.cue < take.cues.length && take.cues[this.cue].t <= t) take.cues[this.cue++].run();
    const p = this.way.getPointAt(this.along(t)), f = this.feet, ox = f.x, oz = f.z;
    if (this.fresh) f.set(p.x, cove.floor.at(p.x, p.z), p.z);
    f.x = p.x; f.z = p.z;
    const under = cove.floor.at(f.x, f.z, f.y, 0.45); f.y += (under - f.y) * (1 - Math.exp(-dt * 9)); if (this.fresh) f.y = under;
    const gone = this.fresh ? 0 : Math.hypot(f.x - ox, f.z - oz), kg = 1 - Math.exp(-dt * 7); this.pace += ((dt > 0 ? gone / dt : 0) - this.pace) * kg;
    const [sx, sz] = cove.solids.resolve(f.x, f.z, f.y, 0.2, []), by = Math.hypot(sx - f.x, sz - f.z); if (by > 0.03) this.bumped.push({ t, by });

    // Steps by distance, so prints, sound and the camera's dip agree.
    const eye = this.eye(t), low = smooth(1.3, 0.5, eye), len = (0.66 + 0.09 * this.pace) * (1 - 0.35 * low); this.stride += gone;
    if (this.stride > len) {
      this.stride -= len; this.left = !this.left; this.kick = Math.min(1.6, 0.35 + this.pace * 0.45) * (1 - 0.5 * low);
      const h = Math.atan2(f.x - ox, f.z - oz), side = this.left ? 1 : -1, g = cove.ground.at(f.x, f.z), wet = cove.tide(f.x, f.z) - g > 0.03, inland = cove.ground.mask('B', 0, f.x, f.z) > 0.35;
      const kind = f.y > g + 0.05 ? 'wood' : wet ? 'water' : 'sand';
      if (kind === 'sand' && !inland) cove.prints.step(f.x + Math.cos(h) * 0.09 * side, f.z - Math.sin(h) * 0.09 * side, h, this.left, 1);
      cove.sound.footstep(kind, Math.min(1.5, 0.55 + 0.4 * this.pace) * (inland ? 0.75 : 1));
    }
    // The body takes the edge off a footfall: a jolt within one frame would print as an echo.
    this.kick *= Math.exp(-dt * 8); this.jar += (this.kick - this.jar) * (1 - Math.exp(-dt * 20));
    const w = (this.stride / len + (this.left ? 1 : 0)) * Math.PI, go = Math.min(1.35, this.pace / 1.35), n = (hz: number, s: number) => noise2(t * hz, s * 3.7, 90 + s);
    const heading = this.yaw, sway = Math.sin(w) * 0.017 * go + 0.012 * n(0.55, 1), bob = -0.026 * go * Math.abs(Math.cos(w)) + 0.0045 * Math.sin(t * 1.55) - 0.012 * this.jar + 0.008 * n(0.7, 2);
    this.head.set(f.x + Math.cos(heading) * sway, f.y + eye + bob, f.z - Math.sin(heading) * sway);
    const water = cove.tide(this.head.x, this.head.z); this.head.y = Math.max(this.head.y, water + 0.09, cove.floor.at(this.head.x, this.head.z, f.y, 0.45) + 0.09);

    // Eyes first, then the head, with a little too much and a little back.
    let g = take.looks[0]; for (const q of take.looks) if (q.t <= t) g = q; else break;
    const goal = g.at(), d = goal.clone().sub(this.head), ty = Math.atan2(-d.x, -d.z), tp = Math.atan2(d.y, Math.hypot(d.x, d.z)), o = 6.2832 * (g.hz ?? 0.42), z = 0.82;
    if (this.fresh) { this.yaw = ty; this.pitch = tp; }
    this.vy += (o * o * wrap(ty - this.yaw) - 2 * z * o * this.vy) * dt; this.vp += (o * o * (tp - this.pitch) - 2 * z * o * this.vp) * dt;
    // Nobody turns faster than this with a camera in hand.
    this.vy = THREE.MathUtils.clamp(this.vy, -1.3, 1.3); this.vp = THREE.MathUtils.clamp(this.vp, -1.2, 1.2);
    this.yaw = wrap(this.yaw + this.vy * dt); this.pitch += this.vp * dt;

    const fov = this.fov(t), calm = Math.min(1, fov / 50), k = Math.PI / 180;
    const jy = (0.42 * n(0.42, 3) + 0.16 * n(1.35, 4) + 0.05 * n(4.1, 5) + 0.28 * go * Math.sin(w + 0.5)) * k * calm, jp = (0.36 * n(0.47, 6) + 0.15 * n(1.55, 7) + 0.05 * n(4.6, 8) - 0.34 * this.jar + 0.12 * Math.sin(t * 1.55)) * k * calm;
    const roll = (0.5 * n(0.31, 9) + 0.14 * n(1.2, 10) + 0.35 * go * Math.sin(w)) * k - this.vy * 0.014;
    cam.position.copy(this.head); cam.rotation.set(this.pitch + jp, this.yaw + jy, roll, 'YXZ'); cam.fov = fov;

    // The focus ring is turned by hand, and lags.
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), want = Math.max(0.22, d.dot(dir)); this.focus += (want - this.focus) * (this.fresh ? 1 : 1 - Math.exp(-dt * 4.5));
    this.fresh = false;
    return { focus: this.focus, stop: this.stop(t), ev: this.ev(t) };
  }

  /** How fast the view swings, radians a second. */
  get swing() { return Math.hypot(this.vy, this.vp); }
}
