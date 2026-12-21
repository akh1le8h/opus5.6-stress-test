// A person as a set of goals: where the hips, hands and feet are and what the eyes rest on. The solver finds the
// joints, so feet stay planted and hands stay on what they hold.
import * as THREE from 'three/webgpu';
import { FIGURE, handBasis, joints, type Who } from './peoplegen';
import { Pose, Skeleton } from './rig';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
export const SIDE = { L: -1, R: 1 } as const;
export type S = 'L' | 'R';
export const BOTH: S[] = ['L', 'R'];

export interface HandGoal {
  /** Wrist, world. */ at: THREE.Vector3;
  /** Direction the elbow points to. */ elbow: THREE.Vector3;
  /** Fingers' direction and the way the palm faces; without them the hand continues the forearm. */ aim: THREE.Vector3 | null; palm: THREE.Vector3 | null;
  /** 0 open, 1 fist. */ grip: number;
}
export interface FootGoal { /** Ankle, world. */ at: THREE.Vector3; yaw: number; pitch: number; toe: number }

const _a = V(), _b = V(), _c = V(), _d = V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
/** Rotation whose x axis is `d` and whose y axis leans towards `pole`. */
function frame(d: THREE.Vector3, pole: THREE.Vector3, out: THREE.Quaternion) {
  const x = _a.copy(d).normalize(), y = _b.copy(pole).addScaledVector(x, -pole.dot(x));
  if (y.lengthSq() < 1e-8) y.set(0.3, 0.7, 0.2).addScaledVector(x, -(0.3 * x.x + 0.7 * x.y + 0.2 * x.z));
  y.normalize();
  return out.setFromRotationMatrix(_m.makeBasis(x, y, _c.crossVectors(x, y)));
}

/** Everything an action decides, so one action can melt into the next. */
export interface Goals { hips: THREE.Vector3; gaze: THREE.Vector3; n: number[]; hand: Record<S, { at: THREE.Vector3; elbow: THREE.Vector3; aim: THREE.Vector3; palm: THREE.Vector3; grip: number }>; foot: Record<S, { at: THREE.Vector3; yaw: number; pitch: number; toe: number }> }
const turnTo = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export class Human {
  readonly sk: Skeleton;
  readonly pose: Pose;
  readonly fig;
  /** Hips, world, and which way they face; angles in radians, forward lean positive. */
  readonly hips = V(); yaw = 0; lean = 0; roll = 0;
  /** Bend forward, turn left, tilt sideways of the back; split over spine and chest. */
  bend = 0; twist = 0; side = 0;
  /** Head relative to the chest: turn left, nod down, tilt. */
  look = 0; nod = 0; tilt = 0;
  gaze = V(1, 0, 0);
  readonly hand: Record<S, HandGoal> = { L: { at: V(), elbow: V(), aim: null, palm: null, grip: 0.25 }, R: { at: V(), elbow: V(), aim: null, palm: null, grip: 0.25 } };
  readonly foot: Record<S, FootGoal> = { L: { at: V(), yaw: 0, pitch: 0, toe: 0 }, R: { at: V(), yaw: 0, pitch: 0, toe: 0 } };
  /** 0 skirt follows the shins a little (standing), 1 hangs straight from the knees (sitting). */
  hang = 0;
  /** World rotation per joint. */
  readonly rot: THREE.Quaternion[];
  readonly pos: THREE.Vector3[];
  private readonly rest = new Map<string, THREE.Quaternion>();

  constructor(readonly who: Who) {
    this.fig = FIGURE[who];
    this.sk = new Skeleton(joints(who));
    this.pose = new Pose(this.sk);
    this.pose.direct = true;
    this.rot = this.sk.joints.map(() => new THREE.Quaternion());
    this.pos = this.sk.joints.map(() => V());
    const R = (n: string) => this.sk.rest[this.sk.index.get(n)!];
    for (const s of BOTH) {
      const put = (n: string, d: THREE.Vector3, pole: THREE.Vector3) => this.rest.set(n, frame(d, pole, new THREE.Quaternion()).invert());
      put(`thigh${s}`, R(`shin${s}`).clone().sub(R(`thigh${s}`)), V(1, 0, 0)); put(`shin${s}`, R(`foot${s}`).clone().sub(R(`shin${s}`)), V(1, 0, 0));
      put(`arm${s}`, R(`fore${s}`).clone().sub(R(`arm${s}`)), V(-1, 0, 0)); put(`fore${s}`, R(`hand${s}`).clone().sub(R(`fore${s}`)), V(-1, 0, 0));
      const h = handBasis(SIDE[s]); put(`hand${s}`, V(...h.x), V(...h.y));
    }
  }
  /** Unit forward and right of the hips on the ground plane. */
  fwd(k = 1, out = V()) { return out.set(Math.cos(this.yaw) * k, 0, -Math.sin(this.yaw) * k); }
  right(k = 1, out = V()) { return out.set(Math.sin(this.yaw) * k, 0, Math.cos(this.yaw) * k); }
  /** Point given ahead, up and to the right of a spot, along the hips' heading. */
  rel(o: THREE.Vector3, ahead: number, up: number, side: number, out = V()) { return out.copy(o).addScaledVector(this.fwd(1, _d), ahead).addScaledVector(this.right(1, _d), side).setY(o.y + up); }
  joint(n: string) { return this.pos[this.sk.index.get(n)!]; }
  /** Hip height standing at ease, above the ankles' ground. */
  get standing() { return this.fig.pelvis[1] - 0.012; }
  get reach() { return this.fig.upper + this.fig.fore; }

  /** Places hands at the sides with a relaxed bend; `swing` is forward for the right arm in radians, opposite for the left. */
  relax(swing = 0, wide = 0.12, flex = 0.3) {
    for (const s of BOTH) {
      const k = SIDE[s], h = this.hand[s], a = (s === 'R' ? swing : -swing) + 0.04, S0 = this.joint(`arm${s}`), f = this.fwd(), r = this.right(), tw = this.twist * 0.6;
      const dir = (ang: number, out: number) => V().addScaledVector(f, Math.sin(ang) + tw * 0).addScaledVector(UP, -Math.cos(ang)).addScaledVector(r, k * out).normalize();
      const e = S0.clone().addScaledVector(dir(a, wide), this.fig.upper), bend = flex + Math.max(0, a) * 0.55;
      h.at.copy(e).addScaledVector(dir(a + bend, wide * 0.45), this.fig.fore);
      h.elbow.copy(f).multiplyScalar(-1).addScaledVector(r, k * 0.25); h.aim = dir(a + bend + 0.1, wide * 0.2); h.palm = r.clone().multiplyScalar(-k).addScaledVector(f, -0.25); h.grip = 0.3;
    }
  }

  /** Remembers the current goals. */
  snapshot(): Goals {
    const hand = (s: S) => { const h = this.hand[s], q = this.rot[this.sk.index.get(`hand${s}`)!], b = handBasis(SIDE[s]); return { at: h.at.clone(), elbow: h.elbow.clone(), aim: h.aim?.clone() ?? V(...b.x).applyQuaternion(q), palm: h.palm?.clone() ?? V(...b.y).negate().applyQuaternion(q), grip: h.grip }; };
    const foot = (s: S) => { const f = this.foot[s]; return { at: f.at.clone(), yaw: f.yaw, pitch: f.pitch, toe: f.toe }; };
    return { hips: this.hips.clone(), gaze: this.gaze.clone(), n: [this.yaw, this.lean, this.roll, this.bend, this.twist, this.side, this.look, this.nod, this.tilt, this.hang], hand: { L: hand('L'), R: hand('R') }, foot: { L: foot('L'), R: foot('R') } };
  }

  /** Moves the goals back towards an earlier set; `k` 1 leaves them as they are. Feet that travel are lifted. */
  ease(o: Goals, k: number) {
    if (k >= 1) return;
    const L = (a: number, b: number) => a + (b - a) * k, [yaw, ...r] = o.n;
    this.hips.lerpVectors(o.hips, this.hips, k); this.gaze.lerpVectors(o.gaze, this.gaze, k); this.yaw = turnTo(yaw, this.yaw, k);
    this.lean = L(r[0], this.lean); this.roll = L(r[1], this.roll); this.bend = L(r[2], this.bend); this.twist = L(r[3], this.twist); this.side = L(r[4], this.side); this.look = L(r[5], this.look); this.nod = L(r[6], this.nod); this.tilt = L(r[7], this.tilt); this.hang = L(r[8], this.hang);
    for (const s of BOTH) {
      const h = this.hand[s], a = o.hand[s], f = this.foot[s], g = o.foot[s], far = g.at.distanceTo(f.at);
      h.at.lerpVectors(a.at, h.at, k); h.elbow.lerpVectors(a.elbow, h.elbow, k); h.grip = L(a.grip, h.grip);
      h.aim = h.aim ? a.aim.clone().lerp(h.aim, k) : k < 0.6 ? a.aim.clone() : null; h.palm = h.palm ? a.palm.clone().lerp(h.palm, k) : k < 0.6 ? a.palm.clone() : null;
      f.at.lerpVectors(g.at, f.at, k); f.at.y += Math.sin(k * Math.PI) * Math.min(0.07, far * 0.35); f.yaw = turnTo(g.yaw, f.yaw, k); f.pitch = L(g.pitch, f.pitch); f.toe = L(g.toe, f.toe);
    }
  }

  /** Wraps a hand round a rod: `p` on the rod, `axis` along it, `press` the way the palm pushes. */
  hold(s: S, p: THREE.Vector3, axis: THREE.Vector3, press: THREE.Vector3, grip = 0.82, flip = 1) {
    const h = this.hand[s], ax = axis.clone().normalize(), palm = press.clone().addScaledVector(ax, -press.dot(ax)).normalize(), aim = ax.clone().cross(palm).multiplyScalar(flip), k = this.fig.hand;
    h.at.copy(p).addScaledVector(palm, -0.028 * k).addScaledVector(aim, -0.078 * k);
    h.aim = aim; h.palm = palm; h.grip = grip;
  }

  private child(n: string, q: THREE.Quaternion) {
    const i = this.sk.index.get(n)!, p = this.sk.parent[i];
    this.rot[i].copy(q);
    if (p >= 0) this.pos[i].copy(this.sk.rest[i]).sub(this.sk.rest[p]).applyQuaternion(this.rot[p]).add(this.pos[p]);
    return this.pos[i];
  }

  /** Two-bone reach from `a` to `goal`; returns the middle joint. */
  private bendTo(a: THREE.Vector3, goal: THREE.Vector3, la: number, lb: number, pole: THREE.Vector3) {
    const d = goal.clone().sub(a), l = THREE.MathUtils.clamp(d.length(), Math.abs(la - lb) + 0.01, la + lb - 0.002);
    d.normalize();
    const x = (la * la - lb * lb + l * l) / (2 * l), h = Math.sqrt(Math.max(0, la * la - x * x)), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return { mid: a.clone().addScaledVector(d, x).addScaledVector(p, h), end: a.clone().addScaledVector(d, l) };
  }

  /** Turns goals into joints. Call once the goals for this frame are set. */
  solve() {
    const { rot, sk } = this, ix = (n: string) => sk.index.get(n)!, q = new THREE.Quaternion(), e = new THREE.Euler();
    // Local axes: x forward, y up, z right. Leaning forward turns about -z, tilting to the right about +x.
    const local = (lean: number, turn: number, tilt: number) => new THREE.Quaternion().setFromEuler(e.set(tilt, turn, -lean, 'YZX'));
    const Q0 = q.setFromAxisAngle(UP, this.yaw).multiply(local(this.lean, 0, this.roll)).clone();
    rot[0].copy(Q0); this.pos[0].copy(this.hips); this.pose.root.compose(this.hips, _q.setFromAxisAngle(UP, this.yaw), ONE);
    const Q1 = Q0.clone().multiply(local(this.bend * 0.5, this.twist * 0.4, this.side * 0.5)); this.child('spine', Q1);
    const Q2 = Q1.clone().multiply(local(this.bend * 0.5, this.twist * 0.6, this.side * 0.5)); this.child('chest', Q2);
    const total = this.lean + this.bend;
    // The neck takes part of each turn and keeps the face level against the bent back.
    const Q3 = Q2.clone().multiply(local(this.nod * 0.4 - total * 0.25, this.look * 0.4, this.tilt * 0.4)); this.child('neck', Q3);
    const Q4 = Q3.clone().multiply(local(this.nod * 0.6 - total * 0.4, this.look * 0.6, this.tilt * 0.6)); this.child('head', Q4);
    const g = V().copy(this.gaze).applyQuaternion(Q4.clone().invert()), ey = THREE.MathUtils.clamp(Math.atan2(-g.z, g.x), -0.5, 0.5), ep = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(g.y / Math.max(g.length(), 1e-6), -1, 1)), -0.3, 0.25);
    const Qe = Q4.clone().multiply(local(-ep, ey, 0)); this.child('eyeL', Qe); this.child('eyeR', Qe);

    for (const s of BOTH) {
      const f = this.foot[s], hip = this.child(`thigh${s}`, Q0), A = sk.rest[ix(`thigh${s}`)], B = sk.rest[ix(`shin${s}`)], C = sk.rest[ix(`foot${s}`)];
      const toe = V(Math.cos(f.yaw), 0, -Math.sin(f.yaw)), leg = this.bendTo(hip, f.at, A.distanceTo(B), B.distanceTo(C), _d.copy(toe).addScaledVector(this.fwd(), 0.6).add(V(0, 0.35, 0)));
      const pole = toe.clone().add(V(0, 0.35, 0)), bone = (n: string, d: THREE.Vector3) => { frame(d, pole, q).multiply(this.rest.get(n)!); return this.child(n, q); };
      bone(`thigh${s}`, leg.mid.clone().sub(hip)); const kn = bone(`shin${s}`, leg.end.clone().sub(leg.mid));
      const Qs = rot[ix(`shin${s}`)], Qt = rot[ix(`thigh${s}`)];
      // Skirt below the knee: mostly hangs, trails the shin a little.
      const plumb = _q.setFromAxisAngle(UP, this.yaw).clone(); plumb.slerp(Qt, (1 - this.hang) * 0.45).slerp(Qs, (1 - this.hang) * 0.12);
      this.child(`skirt${s}`, plumb); void kn;
      const Qf = new THREE.Quaternion().setFromAxisAngle(UP, f.yaw).multiply(local(f.pitch, 0, 0)); this.child(`foot${s}`, Qf);
      this.child(`toe${s}`, Qf.clone().multiply(local(-f.toe, 0, 0)));

      const h = this.hand[s], sh = this.child(`arm${s}`, Q2), arm = this.bendTo(sh, h.at, this.fig.upper, this.fig.fore, h.elbow);
      const limb = (n: string, d: THREE.Vector3) => { frame(d, h.elbow, q).multiply(this.rest.get(n)!); return this.child(n, q); };
      limb(`arm${s}`, arm.mid.clone().sub(sh)); limb(`fore${s}`, arm.end.clone().sub(arm.mid));
      const Qr = rot[ix(`fore${s}`)].clone();
      if (h.aim && h.palm) { frame(h.aim, _d.copy(h.palm).negate(), q).multiply(this.rest.get(`hand${s}`)!); this.untwist(s, q); this.child(`hand${s}`, q); }
      else this.child(`hand${s}`, Qr);
      // Fingers curl about the axis across the palm.
      const Qh = rot[ix(`hand${s}`)], hb = handBasis(SIDE[s]), ax = V(...hb.z), k = SIDE[s], curl = (a: number) => new THREE.Quaternion().setFromAxisAngle(ax, -a * this.curlSign(s));
      void k;
      const Q5 = Qh.clone().multiply(curl(h.grip * 1.25)); this.child(`fing${s}`, Q5); this.child(`tips${s}`, Q5.clone().multiply(curl(h.grip * 1.35)));
      this.child(`thumb${s}`, Qh.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(...hb.x), h.grip * 0.55 * this.curlSign(s))));
    }
    sk.joints.forEach((_, i) => this.pose.world[i].compose(this.pos[i], rot[i], ONE));
  }

  /** The forearm bones turn with the hand: share the twist so the wrist does not wring. */
  private untwist(s: S, hand: THREE.Quaternion) {
    const i = this.sk.index.get(`fore${s}`)!, F = this.rot[i], d = V(...handBasis(SIDE[s]).x), rel = F.clone().invert().multiply(hand);
    const p = rel.x * d.x + rel.y * d.y + rel.z * d.z, tw = new THREE.Quaternion(d.x * p, d.y * p, d.z * p, rel.w).normalize();
    if (!Number.isFinite(tw.w)) return;
    F.multiply(new THREE.Quaternion().slerp(tw, 0.45));
  }

  /** Which way a positive turn about the hand's thumb axis bends the fingers: towards the palm. */
  private curlSign(s: S) { const h = handBasis(SIDE[s]), c = V(...h.z).cross(V(...h.x)); return c.dot(V(...h.y)) > 0 ? 1 : -1; }
}
const ONE = V(1, 1, 1);
