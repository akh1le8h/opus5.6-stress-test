// The old fisherman and his wife, and their day: who does what at which hour, and how it looks.
import * as THREE from 'three/webgpu';
import type { Quality } from '../app/quality';
import { broom as makeBroom, basket as makeBasket } from '../build/furnish';
import { hutToWorld, STOOL, type Homestead } from '../build/homestead';
import { K, Kit, type P3 } from '../build/kit';
import { Movable } from '../build/movable';
import type { Pipeline } from '../gfx/pipeline';
import { DECK, Floor, fromHut, fromJetty, PORCH } from '../world/floor';
import { HUT, JETTY } from '../world/layout';
import { noise2, sat, smooth } from '../world/math';
import type { Prints } from '../world/prints';
import type { Surfaces } from '../world/surfaces';
import { Walk, type XZ } from './gait';
import { BOTH, SIDE, type Goals, type Human } from './human';
import { PLACES, route, type Place } from './nav';
import { Person } from './people';
import type { FurMesh, PeopleMesh, Who } from './peoplegen';

export type PersonData = { body: PeopleMesh; fur: FurMesh };
export type Sound = 'step' | 'sweep' | 'stir' | 'haul' | 'peg' | 'light' | 'cloth';
type Task = 'sleep' | 'table' | 'boat' | 'mend' | 'bench' | 'cook' | 'hang' | 'take' | 'sweep' | 'light';

/** When each task begins. */
export const DAY: Record<Who, [number, Task][]> = {
  him: [[0, 'sleep'], [5.7, 'table'], [6.9, 'boat'], [8.1, 'mend'], [11.3, 'boat'], [12.2, 'table'], [13.2, 'mend'], [15.4, 'boat'], [16.4, 'mend'], [18.5, 'bench'], [19.85, 'table'], [22.3, 'sleep']],
  her: [[0, 'sleep'], [5.4, 'cook'], [6.9, 'table'], [7.4, 'hang'], [8.7, 'sweep'], [10, 'bench'], [11, 'cook'], [12.2, 'table'], [13.2, 'sweep'], [14.4, 'bench'], [15.8, 'cook'], [17.2, 'sweep'], [18.05, 'take'], [18.55, 'bench'], [19.8, 'light'], [20.05, 'cook'], [20.7, 'table'], [22.3, 'sleep']],
};
const taskAt = (who: Who, h: number): Task => { let t = DAY[who][0][1]; for (const [at, k] of DAY[who]) if (h >= at) t = k; return t; };

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const bearing = (dx: number, dz: number) => Math.atan2(-dz, dx);
/** Heading of a direction given in the hut's frame. */
const hutYaw = (dx: number, dz: number) => { const a = fromHut(0, 0), b = fromHut(dx, dz); return bearing(b[0] - a[0], b[1] - a[1]); };
const WEST = hutYaw(-1, 0), SEAT = 0.447;

interface Act {
  /** Where to walk; without it the act happens on the spot. */ go?: XZ[]; to?: Place;
  /** Sets the goals `t` seconds in. */ run?: (t: number, dt: number) => void;
  time?: number; blend?: number;
  /** How freely the head may turn to a visitor. */ head?: number;
  carry?: boolean; begin?: () => void; end?: () => void;
}

class Actor {
  readonly h: Human;
  place: Place;
  at: XZ;
  y = 0;
  task: Task | null = null;
  act: Act | null = null;
  readonly queue: Act[] = [];
  private t = 0;
  private from: Goals | null = null;
  private walk: Walk | null = null;
  private s = 0;
  private v = 0;
  private near = 0;
  private readonly eye = V();

  constructor(readonly who: Who, readonly person: Person, private readonly floor: Floor, start: Place) { this.h = person.human; this.place = start; this.at = PLACES[start]; this.y = floor.at(...this.at); }

  get pace() { return this.who === 'him' ? 0.86 : 0.8; }

  /** Starts the next act. `warp` skips journeys, for jumps in time. */
  next(warp: boolean, step: (x: number, y: number, z: number, yaw: number, left: boolean) => void) {
    void step;
    this.act?.end?.();
    let a = this.queue.shift() ?? null;
    while (warp && a && (a.go || a.to)) { if (a.to) { this.place = a.to; this.at = PLACES[a.to]; } else this.at = a.go![a.go!.length - 1]; this.y = this.floor.at(...this.at, this.y > 1.6 || a.to ? 9 : this.y); a = this.queue.shift() ?? null; }
    this.from = this.act && !warp ? this.h.snapshot() : null;
    this.act = a; this.t = 0; this.walk = null;
    if (!a) return;
    if (a.go || a.to) {
      const path = a.to ? [this.at, ...route(this.place, a.to).map((p) => PLACES[p])] : [this.at, ...a.go!];
      // Starting next to the first waypoint: do not walk back to it.
      if (path.length > 2 && Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]) < 0.25) path.splice(1, 1);
      this.walk = new Walk(path, this.floor, this.y, this.h, this.who === 'him' ? 1.02 : 0.88, this.who === 'him' ? 0.088 : 0.072);
      this.s = 0; this.v = 0;
      if (a.to) this.place = a.to;
    }
    a.begin?.();
  }

  update(dt: number, player: THREE.Vector3, step: (x: number, y: number, z: number, yaw: number, left: boolean) => void): boolean {
    const a = this.act, h = this.h;
    if (!a) return true;
    this.t += dt;
    let done = false;
    if (this.walk) {
      const w = this.walk, old = this.s, left = w.len - this.s;
      this.v = Math.min(this.v + 0.9 * dt, this.pace, Math.sqrt(2 * 0.7 * Math.max(left, 0)) + 0.06);
      this.s = Math.min(w.len, this.s + this.v * dt);
      w.pose(this.s, old, step);
      const p = w.at(this.s); this.at = [p.x, p.z]; this.y = p.y;
      done = this.s >= w.len - 0.004;
    } else { a.run?.(this.t, dt); done = this.t >= (a.time ?? Infinity); }
    if (a.carry) this.carry();
    const blend = a.blend ?? 0.55, k = this.from ? smooth(0, blend, this.t) : 1;
    if (this.from && k < 1) h.ease(this.from, k); else this.from = null;
    this.notice(dt, player, (a.head ?? 1) * k);
    h.solve();
    return done;
  }

  /** Turns the head, and the eyes a little further, to someone who comes near. */
  private notice(dt: number, player: THREE.Vector3, free: number) {
    const h = this.h, head = h.joint('head'), d = this.eye.copy(player).sub(head), flat = Math.hypot(d.x, d.z), rel = Math.atan2(Math.sin(bearing(d.x, d.z) - h.yaw - h.twist), Math.cos(bearing(d.x, d.z) - h.yaw - h.twist));
    const want = flat < 5 && Math.abs(d.y) < 3 && Math.abs(rel) < 1.95 ? free * smooth(5, 3.6, flat) : 0;
    this.near += (want - this.near) * (1 - Math.exp(-dt * 2.6));
    if (this.near < 0.002) return;
    const turn = THREE.MathUtils.clamp(rel, -1.15, 1.15), down = -Math.atan2(d.y, flat), k = this.near;
    h.look += (turn - h.look) * k; h.nod += (THREE.MathUtils.clamp(down, -0.4, 0.5) - 0.35 * (h.lean + h.bend) - h.nod) * k; h.tilt *= 1 - k * 0.6; h.twist += turn * 0.14 * k;
    h.gaze.lerp(d.normalize(), k);
  }

  private carry() {
    const h = this.h, o = h.hips;
    for (const s of BOTH) { const g = h.hand[s]; h.rel(o, 0.24, 0.17, SIDE[s] * 0.2, g.at); g.elbow.copy(h.fwd(-1)).addScaledVector(h.right(), SIDE[s] * 0.5).add(V(0, -0.5, 0)); g.aim = h.fwd().addScaledVector(h.right(), -SIDE[s] * 0.35); g.palm = h.right(-SIDE[s]).add(V(0, 0.3, 0)); g.grip = 0.6; }
    h.bend += 0.03;
  }
}

export class Couple {
  readonly him: Person;
  readonly her: Person;
  private readonly a: Record<Who, Actor>;
  private readonly broom: Movable;
  private readonly ladle: Movable;
  private readonly needle: Movable;
  private readonly basket: Movable;
  private readonly quilt: Movable;
  private hour = -99;
  private lit = false;
  private bucket: { at: THREE.Vector3; yaw: number } | null = null;
  /** Sounds made by hands and feet. */
  onSound: ((s: Sound, at: THREE.Vector3, gain: number) => void) | null = null;

  constructor(floor: Floor, private readonly home: Homestead, private readonly prints: Prints, surfaces: Surfaces, pipe: Pipeline, him: PersonData, her: PersonData, q: Quality) {
    const { opaque, shadows } = pipe;
    this.him = new Person('him', him, opaque, shadows, q.furShells);
    this.her = new Person('her', her, opaque, shadows, q.furShells);
    this.floor = floor;
    this.a = { him: new Actor('him', this.him, floor, 'net'), her: new Actor('her', this.her, floor, 'porch') };
    const prop = (name: string, seed: number, f: (k: Kit) => void) => { const k = new Kit(seed); f(k); return new Movable(name, k, surfaces, opaque, shadows); };
    this.broom = prop('broom', 5, (k) => makeBroom(k, [[0, 0.2, 0], [0.012, 1.46, 0]]));
    this.ladle = prop('ladle', 6, (k) => { k.tube([[0, 0.02, 0], [0.002, 0.2, 0], [0, 0.36, 0]], (t) => 0.0075 - 0.0015 * t, { kind: K.oiled, col: [1.1, 0.95, 0.75], grime: 0.4 }, 9, 0.04); k.at([0, 0.012, 0.012], new THREE.Euler(0.5, 0, 0), () => k.lathe([[0, 0], [0.018, 0.003], [0.029, 0.014], [0.031, 0.02], [0.027, 0.018], [0, 0.007]], { kind: K.oiled, col: [1.0, 0.85, 0.66], grime: 0.5 }, { seg: 16 })); });
    this.needle = prop('needle', 7, (k) => { k.board([0, -0.09, 0], [0, 0.09, 0], [0, 0, 1], 0.019, 0.005, { kind: K.oiled, col: [1.3, 1.1, 0.8] }, { taper: 0.5, bevel: 0.0015 }); for (let i = 0; i < 9; i++) k.tube([[-0.011, -0.05 + i * 0.009, -0.004], [0.011, -0.048 + i * 0.009, -0.004], [0.011, -0.047 + i * 0.009, 0.004], [-0.011, -0.049 + i * 0.009, 0.004]], 0.0014, { kind: K.rope, col: [0.3, 0.32, 0.24] }, 5); });
    this.basket = prop('washing', 8, (k) => { makeBasket(k, 0.2, 0.2, 1.22); for (let i = 0; i < 4; i++) k.sheet(14, 14, (u, v): P3 => { const x = (u - 0.5) * 0.3, z = (v - 0.5) * 0.3; return [x + 0.02 * i - 0.03, 0.13 + i * 0.018 + 0.03 * noise2(x * 9 + i * 7, z * 9, 3) - 0.6 * (x * x + z * z), z + 0.015 * i]; }, { kind: K.cloth, col: ([[0.72, 0.7, 0.63], [0.3, 0.38, 0.44], [0.62, 0.5, 0.38], [0.74, 0.72, 0.66]] as P3[])[i] }, [0.3, 0.3], 0.008); });
    this.quilt = prop('sleepers', 9, (k) => {
      // The same patchwork, risen over two sleepers.
      const patch: P3[] = [[0.5, 0.2, 0.14], [0.2, 0.28, 0.34], [0.56, 0.44, 0.24], [0.34, 0.38, 0.28], [0.58, 0.53, 0.44], [0.44, 0.27, 0.22]], rise = (x: number, z: number) => { let y = 0; for (const s of [-1, 1]) { const d = Math.abs(x - s * 0.33); y = Math.max(y, (s > 0 ? 0.235 : 0.2) * Math.sqrt(Math.max(0, 1 - (d / 0.325) ** 2)) * smooth(-0.98, -0.8, z) * (0.72 + 0.28 * smooth(-0.5, 0.2, z)) + 0.05 * Math.exp(-(((z + 0.78) / 0.1) ** 2)) * smooth(0.2, 0.05, d)); } return y; };
      for (let i = 0; i < 11; i++) for (let j = 0; j < 9; j++) k.sheet(6, 6, (u, v): P3 => { const x0 = -0.96 + ((i + u) / 11) * 1.92, z = -0.99 + ((j + v) / 9) * 1.36, a = Math.abs(x0), side = Math.sign(x0), over = Math.max(0, a - 0.675), p = Math.sin(u * Math.PI) * Math.sin(v * Math.PI); return [side * (Math.min(a, 0.675) + Math.min(over, 0.03)), 0.556 + rise(x0, z) + 0.013 * Math.pow(p, 0.6) + 0.02 * noise2(x0 * 3, z * 2.4, 15) - Math.max(0, over - 0.02), z]; }, { kind: K.cloth, col: patch[(i * 5 + j * 3 + ((i * j) % 4)) % 6] }, [0.17, 0.16], 0.008);
    });
  }
  private readonly floor: Floor;

  // ------------------------------------------------------------------------------------------- postures
  private breathe(h: Human, t: number, k = 1) { const b = Math.sin(t * 1.45 + (h.who === 'him' ? 0 : 1.7)); h.bend += 0.011 * b * k; h.hips.y += 0.0012 * b; }
  /** Idle wandering of the eyes and head. */
  private muse(h: Human, t: number, wide = 0.3) { const q = h.who === 'him' ? 0 : 40; h.look = wide * noise2(t * 0.16 + q, 1, 3) * 1.6; h.nod = 0.07 + 0.08 * noise2(t * 0.13 + q, 5, 3); h.tilt = 0.06 * noise2(t * 0.11 + q, 9, 3); }

  private stand(h: Human, at: XZ, y: number, yaw: number, t: number, apart = 0.115) {
    const sway = 0.012 * noise2(t * 0.22, h.who === 'him' ? 2 : 6, 7);
    h.yaw = yaw; h.hips.set(at[0], y + h.standing - 0.006, at[1]).addScaledVector(h.right(), sway); h.lean = 0.03; h.roll = sway * 0.8; h.bend = 0.2; h.twist = 0; h.side = -sway; h.hang = 0.1;
    this.muse(h, t); this.breathe(h, t);
    const o = V(at[0], y, at[1]);
    for (const s of BOTH) { const f = h.foot[s]; h.rel(o, s === 'L' ? 0.035 : -0.02, 0, SIDE[s] * apart, f.at); f.at.y = this.floor.at(f.at.x, f.at.z, y + 0.03, 0.1) + h.fig.foot[1]; f.yaw = yaw - SIDE[s] * 0.2; f.pitch = 0; f.toe = 0; }
    h.solve(); h.relax(0.02 * Math.sin(t * 0.5), 0.15, 0.3); h.gaze.copy(h.fwd());
  }

  private sit(h: Human, at: XZ, seat: number, floorY: number, yaw: number, t: number, o: { back?: number; bend?: number; ahead?: number; apart?: number } = {}) {
    h.yaw = yaw; h.hips.set(at[0], seat + (h.who === 'him' ? 0.133 : 0.128), at[1]); h.lean = -(o.back ?? 0.1); h.roll = 0; h.bend = o.bend ?? 0.26; h.twist = 0; h.side = 0; h.hang = 1;
    this.muse(h, t); this.breathe(h, t);
    const p = V(at[0], floorY, at[1]);
    for (const s of BOTH) { const f = h.foot[s]; h.rel(p, (o.ahead ?? 0.42) + (s === 'L' ? 0.05 : 0), h.fig.foot[1], SIDE[s] * (o.apart ?? 0.13), f.at); f.yaw = yaw - SIDE[s] * 0.22; f.pitch = 0; f.toe = 0; }
    h.solve(); h.gaze.copy(h.fwd());
  }

  /** Puts a hand flat on the thigh. */
  private onThigh(h: Human, s: 'L' | 'R', ahead = 0.3, inward = 0.02) {
    const g = h.hand[s], th = h.joint(`thigh${s}`), kn = h.joint(`shin${s}`), d = kn.clone().sub(th), l = d.length(); d.normalize();
    g.at.copy(th).addScaledVector(d, Math.min(l * 0.95, ahead) - 0.09).addScaledVector(h.right(), -SIDE[s] * inward).add(V(0, h.who === 'him' ? 0.098 : 0.1, 0));
    g.elbow.copy(h.right(SIDE[s])).addScaledVector(h.fwd(), -0.8).add(V(0, -0.2, 0)); g.aim = d.clone().addScaledVector(h.right(), -SIDE[s] * 0.3); g.palm = V(0, -1, 0); g.grip = 0.32;
  }

  // ------------------------------------------------------------------------------------------- tasks
  private plan(who: Who, task: Task): Act[] {
    const A = this.a[who], h = A.h, L = this.home.laundry;
    const settle = (place: Place, yaw: number, time = 0.7): Act => ({ time, blend: 0.6, run: (t) => this.stand(h, PLACES[place], A.y, yaw, t) });
    switch (task) {
      case 'bench': {
        const seat = fromHut(-3.42, who === 'him' ? -1.93 : -1.22), y = HUT.floor + SEAT;
        return [{ to: 'bench' }, settle('bench', WEST), { blend: 1.3, run: (t) => {
          this.sit(h, seat, y, PORCH, WEST, t, { back: who === 'him' ? 0.17 : 0.13, bend: 0.3, ahead: who === 'him' ? 0.44 : 0.37 });
          const together = this.a.him.task === 'bench' && this.a.her.task === 'bench';
          if (who === 'him') { this.onThigh(h, 'R', 0.34); if (!together) this.onThigh(h, 'L', 0.32); h.look = 0.16 * noise2(t * 0.09, 1, 5) - 0.02; h.nod = 0.02; } else { this.onThigh(h, 'L', 0.27, 0.05); if (!together) this.onThigh(h, 'R', 0.26, 0.05); h.look = 0.16 * noise2(t * 0.1, 7, 5) + 0.03; h.nod = 0.05; }
          if (together) {
            // Hands joined on the boards between them; she leans a little towards him.
            const g = h.hand[who === 'him' ? 'L' : 'R'], mid = hutToWorld([-3.5, SEAT + (who === 'him' ? 0.062 : 0.028), -1.575]), k = who === 'him' ? -1 : 1;
            g.at.copy(mid).addScaledVector(h.fwd(), -0.07).addScaledVector(h.right(), -k * 0.035); g.elbow.copy(h.right(k)).addScaledVector(h.fwd(), -0.9); g.aim = h.fwd().addScaledVector(h.right(), k * 0.45); g.palm = V(0, who === 'him' ? -1 : 1, 0); g.grip = 0.42;
            if (who === 'her') { h.side = 0.1; h.tilt = 0.17; } else { h.side = -0.03; h.tilt = -0.05; }
          }
        } }];
      }
      case 'table': {
        const him = who === 'him', seat = him ? fromHut(-1.34, -1.8) : fromHut(-2.0, -1.0), yaw = him ? hutYaw(-0.976, 0.219) : hutYaw(0.239, -0.971);
        return [{ to: him ? 'chairHim' : 'chairHer' }, settle(him ? 'chairHim' : 'chairHer', yaw), { blend: 1.3, run: (t) => {
          this.sit(h, seat, HUT.floor + 0.44, HUT.floor, yaw, t, { back: 0.02, bend: 0.36, ahead: 0.34, apart: 0.11 });
          const sip = him ? Math.pow(Math.max(0, Math.sin(t * 0.33 + 1)), 14) : 0;
          for (const s of BOTH) { const g = h.hand[s]; h.rel(h.hips, 0.37, HUT.floor + 0.8 - h.hips.y, SIDE[s] * (him ? 0.13 : 0.1), g.at); g.elbow.copy(h.right(SIDE[s])).addScaledVector(h.fwd(), -0.7).add(V(0, -0.35, 0)); g.aim = h.fwd().addScaledVector(h.right(), -SIDE[s] * 0.8); g.palm = V(0, -0.85, 0).addScaledVector(h.right(), -SIDE[s] * 0.5); g.grip = 0.35; }
          if (him && sip > 0.01) h.hand.R.at.lerp(h.joint('head').clone().addScaledVector(h.fwd(), 0.13).add(V(0, -0.03, 0)), sip * 0.9);
          if (!him) { const w = t * 2.2, g = h.hand.R; g.at.y += 0.05 * Math.max(0, Math.sin(w)); g.at.addScaledVector(h.right(), 0.05 * Math.max(0, Math.sin(w))); h.nod = 0.42; h.look = 0.06; }
        } }];
      }
      case 'mend': {
        const seat = STOOL, g0 = this.floor.at(...seat);
        return [{ to: 'net' }, { go: [fromHut(-6.3, -2.72)] }, { time: 0.6, run: (t) => this.stand(h, A.at, A.y, WEST - 0.1, t) }, { blend: 1.4, head: 0.9, run: (t) => {
          this.sit(h, seat, g0 + 0.44, g0, WEST, t, { back: -0.16, bend: 0.4, ahead: 0.4, apart: 0.17 });
          h.look = 0.05 + 0.04 * Math.sin(t * 0.7); h.nod = 0.4;
          // One knot after another: through the mesh, round, and pull tight out to the side.
          const c = (t / 2.7) % 1, out = smooth(0.42, 0.68, c) * smooth(1, 0.8, c), loop = c * 6.2832 * 2, row = 0.05 * noise2(Math.floor(t / 2.7) * 0.7, 3, 4), work = h.rel(h.hips, 0.33, 0.2, 0.02 + row);
          const R = h.hand.R, L2 = h.hand.L, tip = work.clone().addScaledVector(h.right(), 0.05 + 0.24 * out).add(V(0, 0.03 + 0.11 * out + 0.014 * Math.sin(loop) * (1 - out), 0)).addScaledVector(h.fwd(), 0.02 * Math.cos(loop) * (1 - out) + 0.05 * out);
          R.at.copy(tip).addScaledVector(h.right(), 0.1).addScaledVector(h.fwd(), -0.09).add(V(0, 0.02, 0)); R.elbow.copy(h.right(1)).add(V(0, -0.8, 0)); R.aim = tip.clone().sub(R.at).normalize(); R.palm = V(0, -0.6, 0).addScaledVector(h.right(), -0.8); R.grip = 0.62;
          L2.at.copy(work).addScaledVector(h.right(), -0.13).addScaledVector(h.fwd(), -0.09).add(V(0, 0.035 + 0.006 * Math.sin(t * 1.9), 0)); L2.elbow.copy(h.right(-1)).add(V(0, -0.8, 0)); L2.aim = h.fwd().addScaledVector(h.right(), 0.65); L2.palm = V(0, -0.35, 0).addScaledVector(h.right(), 0.9); L2.grip = 0.7;
          h.gaze.copy(work).sub(h.joint('head'));
          this.needle.put(tip, R.aim.clone().addScaledVector(h.right(), -0.4), UP);
        }, end: () => this.needle.hide() }];
      }
      case 'boat': {
        // The line runs from the post at the edge down to the boat's stern.
        const [px, pz] = fromJetty(8.43, 0.65), rope = V(px, JETTY.deck + 0.215, pz), pull = V(-10.52 - px, -0.66, -7.58 - pz).normalize(), grab = rope.clone().addScaledVector(pull, 0.34), yaw = bearing(grab.x - PLACES.boat[0], grab.z - PLACES.boat[1]);
        const haul: Act = { time: 11, blend: 1.1, head: 0.8, begin: () => this.onSound?.('haul', rope, 0.7), run: (t, dt) => {
          this.stand(h, PLACES.boat, A.y, yaw, t, 0.17);
          const low = smooth(0, 1.2, t) * smooth(11, 9.6, t), w = t * 2.1, k = Math.sin(w);
          h.lean = 0.03 + 0.42 * low + 0.04 * k * low; h.bend = 0.2 + 0.5 * low; h.hips.y -= 0.17 * low; h.hips.addScaledVector(h.fwd(), -0.1 * low); h.nod = 0.2 * low; h.look = 0; h.solve(); h.relax(0, 0.15, 0.3);
          for (const s of BOTH) { const a = 0.5 + 0.5 * Math.sin(w + (s === 'L' ? 0 : 3.1416)), p = rope.clone().addScaledVector(pull, (s === 'L' ? 0.4 : 0.2) + 0.13 * a); const g = this.keep(h, s, () => h.hold(s, p, pull, V(0, -1, 0).addScaledVector(h.right(), -SIDE[s] * 0.4), 0.85, SIDE[s])); g(low); h.hand[s].elbow.copy(h.right(SIDE[s])).add(V(0, 0.1, 0)).addScaledVector(h.fwd(), -0.6); }
          if (Math.floor((t - dt) * 0.67) !== Math.floor(t * 0.67) && low > 0.8) this.onSound?.('haul', rope, 0.5);
        } };
        const gaze: Act = { time: 15, blend: 0.9, run: (t) => {
          this.stand(h, PLACES.point, A.y, WEST + 0.1, t, 0.14);
          // Hands on the small of his back, reading the weather.
          for (const s of BOTH) { const g = h.hand[s]; h.rel(h.hips, -0.13, 0.1, SIDE[s] * 0.1, g.at); g.elbow.copy(h.right(SIDE[s])).addScaledVector(h.fwd(), -0.45); g.aim = h.right(-SIDE[s]).add(V(0, -0.35, 0)); g.palm = h.fwd(); g.grip = 0.3; }
          h.bend = 0.12; h.lean = -0.02; h.look = 0.5 * noise2(t * 0.12, 4, 6); h.nod = -0.05;
        } };
        return A.place === 'boat' || A.place === 'point' ? [{ to: 'boat' }, haul, { to: 'point' }, gaze] : [{ to: 'boat' }, haul, { to: 'point' }, gaze];
      }
      case 'cook': {
        const pot = hutToWorld([1.75, 0.935, -3.15]), yaw = hutYaw(0.02, -1);
        const work: Act = { time: 11, blend: 0.9, head: 0.85, run: (t, dt) => {
          this.stand(h, PLACES.stove, HUT.floor, yaw, t, 0.12);
          h.lean = 0.1; h.bend = 0.27; h.nod = 0.42; h.look = 0.04 + 0.05 * Math.sin(t * 0.6);
          const taste = smooth(8.4, 9.2, t) * smooth(10.9, 10.1, t), w = t * 2.4, bowl = pot.clone().add(V(Math.cos(w) * 0.062, -0.12, Math.sin(w) * 0.05)), top = pot.clone().addScaledVector(h.fwd(), -0.12).add(V(Math.cos(w) * 0.018, 0.2, Math.sin(w) * 0.014)).addScaledVector(h.right(), 0.05);
          const lips = h.joint('head').clone().addScaledVector(h.fwd(), 0.115).add(V(0, -0.0, 0)); bowl.lerp(lips, taste); top.lerp(lips.clone().addScaledVector(h.right(), 0.22).addScaledVector(h.fwd(), 0.12).add(V(0, -0.2, 0)), taste);
          const ax = top.clone().sub(bowl).normalize(), grip = bowl.clone().addScaledVector(ax, 0.3);
          h.hold('R', grip, ax, h.right(-1).addScaledVector(h.fwd(), 0.35), 0.8, 1); h.hand.R.elbow.copy(h.right(1)).add(V(0, -0.7, 0)).addScaledVector(h.fwd(), -0.3);
          this.ladle.put(bowl, ax, h.fwd());
          const g = h.hand.L; h.rel(h.hips, 0.09, 0.12, -0.21, g.at); g.elbow.copy(h.right(-1)).addScaledVector(h.fwd(), -0.5); g.aim = h.fwd(0.8).add(V(0, -0.4, 0)).addScaledVector(h.right(), 0.6); g.palm = h.right(1); g.grip = 0.3;
          h.gaze.copy(pot).sub(h.joint('head'));
          if (Math.floor((t - dt) * 0.38) !== Math.floor(t * 0.38) && taste < 0.1) this.onSound?.('stir', pot, 0.6);
        }, end: () => this.ladle.hide() };
        return [{ to: 'stove' }, work];
      }
      case 'light': {
        const at = hutToWorld([-1.93, 0.95, -2.1]), yaw = hutYaw(-0.6, 0.52);
        return [{ to: 'lamp' }, { time: 4.2, blend: 0.8, head: 0.3, run: (t) => {
          this.stand(h, PLACES.lamp, HUT.floor, yaw, t, 0.12);
          const k = smooth(0.3, 1.3, t) * smooth(4.1, 3.2, t); h.lean = 0.04 + 0.16 * k; h.bend = 0.22 + 0.22 * k; h.nod = 0.32; h.look = 0; h.solve(); h.relax(0, 0.15, 0.4);
          for (const s of BOTH) { const g = h.hand[s], p = at.clone().addScaledVector(h.right(), SIDE[s] * 0.055).addScaledVector(h.fwd(), -0.15).add(V(0, s === 'R' ? 0.05 : -0.09, 0)); g.at.lerp(p, k); g.elbow.copy(h.right(SIDE[s])).add(V(0, -0.8, 0)); g.aim = g.aim!.lerp(h.fwd().addScaledVector(h.right(), -SIDE[s] * 0.35), k); g.palm = g.palm!.lerp(h.right(-SIDE[s]), k); g.grip = 0.45; }
          h.gaze.copy(at).sub(h.joint('head'));
          if (t > 1.9 && !this.lit) { this.lit = true; this.onSound?.('light', at, 0.7); }
        } }, { time: 1e9, run: (t) => this.stand(h, PLACES.lamp, HUT.floor, yaw, t) }];
      }
      case 'sweep': {
        // Up and down the porch, a few strokes and a step.
        const k = this.lane, z = [-3.0, -2.35, -1.7, -1.05, -0.4, 0.25, 0.9, 1.55, 2.2][k < 9 ? k : 16 - k], x = -4.32, south = k < 8, yaw = hutYaw(south ? -0.25 : -0.3, south ? 1 : -1);
        this.lane = (k + 1) % 16;
        const at = fromHut(x, z), strokes = 3, T = 1.75;
        const go: Act = A.place === 'sweepN' || A.place === 'sweepS' ? { go: [at] } : { to: 'sweepN' };
        if (go.to) this.lane = 1;
        const here = go.to ? PLACES.sweepN : at;
        return [{ ...go, begin: () => this.shoulder(h), run: undefined }, { time: strokes * T, blend: 0.6, head: 0.8, run: (t, dt) => {
          this.stand(h, here, PORCH, yaw, t, 0.13);
          const c = (t / T) % 1, push = smooth(0.04, 0.55, c) * smooth(1, 0.72, c), lift = c > 0.55 ? Math.sin(((c - 0.55) / 0.45) * Math.PI) * 0.07 : 0, w = Math.sin(push * 1.4);
          h.lean = 0.06 + 0.08 * push; h.bend = 0.27 + 0.05 * push; h.twist = 0.24 - 0.42 * w; h.nod = 0.4; h.look = -h.twist * 0.6; h.hips.addScaledVector(h.fwd(), 0.03 * push);
          const o = V(here[0], PORCH, here[1]), head = h.rel(o, 0.36 + 0.4 * push, lift, 0.2 - 0.36 * push), top = h.rel(o, 0.16 + 0.1 * push, 1.24, 0.1 + 0.04 * push), ax = top.clone().sub(head).normalize();
          h.solve();
          h.hold('R', head.clone().addScaledVector(ax, 1.16), ax, h.right(-1).addScaledVector(h.fwd(), 0.3), 0.85, 1); h.hold('L', head.clone().addScaledVector(ax, 0.76), ax, h.right(1).addScaledVector(h.fwd(), 0.2), 0.85, 1);
          h.hand.R.elbow.copy(h.right(1)).add(V(0, -0.6, 0)); h.hand.L.elbow.copy(h.right(-1)).add(V(0, -0.5, 0));
          this.broom.put(head, ax, h.right(1)); this.sweeping = true;
          h.gaze.copy(head).sub(h.joint('head'));
          if (Math.floor((t - dt) / T - 0.05) !== Math.floor(t / T - 0.05)) this.onSound?.('sweep', head, 1);
        } }];
      }
      case 'hang': case 'take': {
        const hang = task === 'hang', order = [0, 1, 2, 3, 4, 5], i = hang ? order.find((q) => !L.hung[q]) : order.find((q) => L.hung[q]);
        if (i === undefined) return [{ time: 6, run: (t) => this.stand(h, A.at, A.y, hutYaw(-0.6, -0.4), t) }];
        const p = L.spot(i), at: XZ = [p.x, p.z], y = this.floor.at(...at), piece = L.on(L.where(i)), yaw = bearing(piece.x - p.x, piece.z - p.z), tub = V(p.x, 0, p.z).addScaledVector(V(Math.sin(yaw), 0, Math.cos(yaw)), 0.42), W = 0.26, T = hang ? 6.4 : 5.2;
        tub.y = this.floor.at(tub.x, tub.z);
        const travel: Act[] = A.place === 'line' ? [{ go: [at], carry: true }] : [{ to: 'line', carry: true }, { go: [at], carry: true }];
        let did = false;
        return [...travel, { time: T, blend: 0.6, head: 0.7, begin: () => { this.bucket = { at: tub, yaw }; }, end: () => { this.bucket = null; }, run: (t) => {
          this.stand(h, at, y, yaw, t, 0.13);
          // Down to the basket, up to the line; or the other way round.
          const low = hang ? smooth(0, 0.9, t) * smooth(2.2, 1.4, t) : smooth(2.6, 3.5, t) * smooth(5.1, 4.2, t), high = hang ? smooth(1.7, 2.7, t) * smooth(6.3, 5.4, t) : smooth(0.1, 1.0, t) * smooth(2.9, 2.2, t);
          h.twist = -0.55 * low; h.lean = 0.03 + 0.5 * low - 0.03 * high; h.bend = 0.2 + 0.62 * low - 0.1 * high; h.hips.y -= 0.2 * low; h.hips.addScaledVector(h.fwd(), -0.1 * low); h.nod = 0.3 * low - 0.5 * high; h.look = -0.1 * low;
          for (const s of BOTH) { const f = h.foot[s]; f.pitch = 0.3 * high; f.toe = 0.3 * high; f.at.y += 0.032 * high; } h.hips.y += 0.03 * high;
          h.solve(); h.relax(0, 0.16, 0.35);
          const peg = hang ? smooth(3.4, 3.8, t) * smooth(4.7, 4.3, t) : 0;
          for (const s of BOTH) {
            const g = h.hand[s], down = tub.clone().add(V(0, 0.26, 0)).addScaledVector(h.right(), SIDE[s] * 0.09), up = piece.clone().addScaledVector(h.right(), SIDE[s] * (W - 0.16 * peg)).addScaledVector(h.fwd(), -0.05).add(V(0, -0.15 + 0.02 * Math.sin(t * 5 + SIDE[s]), 0));
            g.at.lerp(down, low); g.at.lerp(up, high); g.elbow.copy(h.right(SIDE[s])).add(V(0, -0.7, 0)).addScaledVector(h.fwd(), 0.2); g.aim = g.aim!.lerp(V(0, 1, 0).addScaledVector(h.fwd(), 0.4), high).lerp(V(0, -1, 0).addScaledVector(h.fwd(), 0.3), low); g.palm = g.palm!.lerp(h.fwd(), high); g.grip = 0.3 + 0.35 * high;
          }
          h.gaze.copy(high > low ? piece : tub).sub(h.joint('head'));
          if (!did && (hang ? t > 2.5 : t > 1.9)) { did = true; if (hang) L.hang(i); else L.hung[i] = false; this.onSound?.(hang ? 'peg' : 'cloth', piece, 0.8); }
        } }];
      }
      case 'sleep': {
        const x = who === 'him' ? 2.2 - 0.33 : 2.2 + 0.33, o = hutToWorld([x, 0.455, who === 'him' ? 2.95 : 2.98]), yaw = hutYaw(0, -1);
        return [{ to: 'bed' }, { blend: 1.6, head: 0, run: (t) => {
          h.yaw = yaw; h.lean = -1.5708; h.hips.copy(o); h.bend = 0.24 + 0.014 * Math.sin(t * 1.1 + x); h.roll = 0; h.twist = 0; h.side = 0; h.look = who === 'him' ? 0.25 : -0.2; h.nod = 0.62; h.tilt = 0; h.hang = 0;
          for (const s of BOTH) { const f = h.foot[s]; f.at.copy(o).addScaledVector(h.fwd(), 0.82 * (who === 'him' ? 1 : 0.92)).addScaledVector(h.right(), SIDE[s] * 0.08); f.yaw = yaw; f.pitch = -1.2; f.toe = 0; }
          h.solve();
          for (const s of BOTH) { const g = h.hand[s]; g.at.copy(o).addScaledVector(h.right(), SIDE[s] * 0.2).addScaledVector(h.fwd(), 0.02).add(V(0, 0.02, 0)); g.elbow.copy(h.right(SIDE[s])); g.aim = h.fwd(); g.palm = V(0, -1, 0); g.grip = 0.2; }
          h.gaze.set(0, 1, 0);
        } }];
      }
    }
  }
  private lane = 0;
  private sweeping = false;
  private resting = V();

  /** Fades a hand goal in: call the returned function with the weight after setting the full goal inside `f`. */
  private keep(h: Human, s: 'L' | 'R', f: () => void) {
    const g = h.hand[s], a = g.at.clone(), aim = g.aim!.clone(), palm = g.palm!.clone(), grip = g.grip;
    f();
    return (k: number) => { g.at.lerpVectors(a, g.at, k); g.aim = aim.lerp(g.aim!, k); g.palm = palm.lerp(g.palm!, k); g.grip = grip + (g.grip - grip) * k; };
  }
  private shoulder(_h: Human) { this.sweeping = true; }

  // ------------------------------------------------------------------------------------------- the day
  /** Puts everyone and everything where they belong at this hour, without waiting for them to walk there. */
  private jump(hour: number) {
    const L = this.home.laundry, n = L.count, out = hour >= 18.05 ? n * (1 - sat((hour - 18.05) / 0.46)) : hour >= 7.4 ? n * sat((hour - 7.4) / 1.25) : 0;
    for (let i = 0; i < n; i++) { const on = hour >= 18.05 ? i >= n - Math.ceil(out - 1e-6) : i < Math.floor(out + 1e-6); if (on && !L.hung[i]) L.hang(i); else if (!on) L.hung[i] = false; }
    this.lit = hour > 19.86 && hour < 22.3; this.bucket = null; this.lane = 5;
    for (const m of [this.ladle, this.needle, this.basket, this.quilt]) m.hide();
    for (const w of ['him', 'her'] as const) {
      const A = this.a[w]; A.queue.length = 0; A.act = null; A.task = taskAt(w, hour);
      if (A.task === 'sweep') { A.place = 'sweepN'; A.at = PLACES.sweepN; A.y = PORCH; }
      A.queue.push(...this.plan(w, A.task)); A.next(true, () => {});
    }
    this.cut = true;
  }
  private cut = true;

  update(dt: number, time: number, hour: number, player: THREE.Vector3) {
    if (Math.abs(hour - this.hour) > 0.06 && !(this.hour > 23.9 && hour < 0.1)) this.jump(hour);
    this.hour = hour;
    this.sweeping = false;
    const steps = (who: Who) => (x: number, y: number, z: number, yaw: number, left: boolean) => {
      const sand = Math.abs(y - this.floor.ground.at(x, z)) < 0.012;
      if (sand) this.prints.step(x, z, Math.atan2(Math.cos(yaw), -Math.sin(yaw)), left, who === 'him' ? 1.12 : 0.92);
      this.onSound?.('step', V(x, y, z), sand ? 0.35 : 0.8);
    };
    for (const w of ['him', 'her'] as const) {
      const A = this.a[w], want = taskAt(w, hour);
      if (want !== A.task) {
        // Finish what is in hand first, unless it would go on for ever.
        const was = A.task; A.task = want; A.queue.length = 0;
        const seated = was === 'bench' || was === 'table' || was === 'mend' || was === 'sleep';
        if (seated) { const p = PLACES[A.place], y = was === 'mend' ? this.floor.at(...A.at) : A.y, yaw = A.h.yaw; A.queue.push({ time: 1.1, blend: 1.1, run: (t) => this.stand(A.h, was === 'mend' ? A.at : p, y, yaw, t) }); }
        A.queue.push(...this.plan(w, want));
        if (!A.act || (A.act.time ?? Infinity) > 60) A.next(false, steps(w));
      }
      if (A.update(dt, player, steps(w))) { if (!A.queue.length) A.queue.push(...this.plan(w, A.task!)); A.next(false, steps(w)); A.update(0, player, steps(w)); }
    }
    this.props();
    this.him.commit(this.cut); this.her.commit(this.cut);
    this.cut = false;
    this.fires(dt, hour);
    void time; void DECK;
  }

  private props() {
    const { a } = this, her = a.her;
    if (!this.sweeping) {
      if (her.task === 'sweep' && her.act && (her.act.go || her.act.to)) {
        // Carried upright at her side between strokes.
        const h = her.h, foot = h.rel(h.hips, 0.2, -h.standing + 0.12, 0.26), ax = V(0, 1, 0).addScaledVector(h.right(), -0.05).addScaledVector(h.fwd(), 0.06).normalize();
        h.hold('R', foot.clone().addScaledVector(ax, 0.92), ax, h.right(1), 0.85, -1); h.hand.R.elbow.copy(h.fwd(-1)).add(V(0, -0.5, 0)); h.solve(); this.broom.put(foot, ax, h.right(1));
      } else {
        const p = hutToWorld([-3.38, -0.033, -2.62]), lean = hutToWorld([-3.14, 1.42, -2.58]).sub(p); this.broom.put(p, lean, V(0, 0, 1));
      }
    }
    const laundering = her.task === 'hang' || her.task === 'take';
    if (laundering && this.bucket) this.basket.put(this.bucket.at, UP, V(Math.cos(this.bucket.yaw), 0, -Math.sin(this.bucket.yaw)));
    else if (laundering && her.act?.carry) this.basket.put(her.h.rel(her.h.hips, 0.33, 0.02, 0), UP, her.h.fwd());
    else if (her.task === 'sleep') this.basket.hide(); else this.basket.put(this.resting.copy(hutToWorld([-3.42, -0.033, 1.08])), UP, V(1, 0, 0));
    if (a.him.task === 'sleep' && a.her.task === 'sleep' && !a.him.queue.length && !a.her.queue.length) this.quilt.put(hutToWorld([2.2, 0, 2.86]), UP, V(Math.cos(HUT.yaw), 0, -Math.sin(HUT.yaw))); else this.quilt.hide();
    for (const m of [this.broom, this.ladle, this.needle, this.basket, this.quilt]) m.tick();
  }

  private fires(dt: number, hour: number) {
    const { home } = this, cooking = this.a.her.task === 'cook' && this.a.her.place === 'stove' && !this.a.her.act?.to, ease = (v: number, to: number, r: number) => (this.first ? to : v + (to - v) * (1 - Math.exp(-dt * r)));
    if (hour > 22.3 || (hour > 6.4 && hour < 19.7)) this.lit = false;
    if (hour > 5.4 && hour < 6.4) this.lit = true;
    home.lamp.power = ease(home.lamp.power, this.lit ? 1.1 : 0, 1.6);
    home.lantern.power = ease(home.lantern.power, hour > 18.8 && hour < 22.3 ? 0.75 : 0, 1.2);
    home.fire.power = ease(home.fire.power, cooking ? 0.95 : 0.22, 0.6);
    home.smoke.strength.value = ease(home.smoke.strength.value, cooking ? 1 : hour > 22.6 || hour < 5.2 ? 0.16 : 0.34, 0.25);
    this.first = false;
  }
  private first = true;
}
