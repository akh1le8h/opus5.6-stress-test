// Walking: feet are planted on the ground and stay there until the body has passed over them.
import * as THREE from 'three/webgpu';
import type { Floor } from '../world/floor';
import { smooth, smoothOpen } from '../world/math';
import { BOTH, SIDE, type Human, type S } from './human';

export type XZ = [number, number];
const STANCE = 0.62;
export type OnStep = (x: number, y: number, z: number, yaw: number, left: boolean) => void;

export class Walk {
  readonly len: number;
  private readonly d: number[] = [0];
  private readonly y: number[];
  private readonly pts: number[][];
  private readonly landed: Record<S, number> = { L: -1e9, R: -1e9 };

  constructor(path: XZ[], floor: Floor, y0: number, private readonly h: Human, private readonly stride: number, private readonly width: number, private readonly floorAt = floor) {
    // Drop doubled points, then round the corners a little.
    const p = path.filter((q, i) => i === 0 || Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]) > 0.05);
    this.pts = p.length > 1 ? smoothOpen(cutCorners(p), 0.12) : [p[0], p[0]];
    for (let i = 1; i < this.pts.length; i++) this.d.push(this.d[i - 1] + Math.hypot(this.pts[i][0] - this.pts[i - 1][0], this.pts[i][1] - this.pts[i - 1][1]));
    this.len = this.d[this.d.length - 1];
    let y = y0;
    this.y = this.pts.map(([x, z]) => (y = floor.at(x, z, y)));
  }

  at(s: number): { x: number; z: number; y: number; dx: number; dz: number } {
    const { d, pts } = this, t = Math.max(0, Math.min(this.len, s));
    let i = 0, j = d.length - 1;
    while (j - i > 1) { const m = (i + j) >> 1; if (d[m] <= t) i = m; else j = m; }
    const k = d[j] > d[i] ? (t - d[i]) / (d[j] - d[i]) : 0, a = pts[i], b = pts[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, y: this.y[i] + (this.y[j] - this.y[i]) * k, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l };
  }

  yaw(s: number): number { const a = this.at(s - 0.18), b = this.at(s + 0.18); return Math.atan2(-(b.z - a.z), b.x - a.x); }

  private plant(s: number, side: number) {
    const q = this.at(s), yaw = this.yaw(s), x = q.x + Math.sin(yaw) * side * this.width, z = q.z + Math.cos(yaw) * side * this.width;
    return { x, z, y: this.floorAt.at(x, z, q.y + 0.03, 0.12), yaw: yaw - side * 0.13 };
  }

  /** Sets the goals for having walked `s` metres. */
  pose(s: number, old: number, onStep?: OnStep) {
    const { h, stride } = this, phi = s / stride, here = this.at(s), going = smooth(0, 0.25, s) * smooth(0, 0.22, this.len - s);
    let low = 0;
    for (const n of BOTH) {
      const off = n === 'L' ? 0 : 0.5, ph = phi + off, c = Math.floor(ph), p = ph - c, side = SIDE[n], f = h.foot[n], where = (k: number) => this.plant((k - off + 0.31) * stride, side);
      const a = where(c), u = Math.max(0, (p - STANCE) / (1 - STANCE)), e = smooth(0, 1, u);
      let y = a.y, pitch = 0, toe = 0;
      f.at.set(a.x, a.y + h.fig.foot[1], a.z); f.yaw = a.yaw;
      if (u > 0) {
        const b = where(c + 1), move = Math.min(1, Math.hypot(b.x - a.x, b.z - a.z) / 0.3), rise = Math.abs(b.y - a.y);
        y = a.y + (b.y - a.y) * smooth(0, 0.8, u);
        f.at.set(a.x + (b.x - a.x) * e, y + h.fig.foot[1] + Math.sin(u * Math.PI) * (0.055 + rise * 0.6) * move, a.z + (b.z - a.z) * e); f.yaw = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * e;
        pitch = (0.62 * Math.sin(Math.min(1, u * 1.7) * Math.PI) * (u < 0.6 ? 1 : 0) - 0.24 * smooth(0.55, 1, u)) * move;
      } else {
        // Heel first, then flat, then up on the toes.
        pitch = (-0.24 * smooth(0.12, 0, p) + 0.5 * smooth(0.42, STANCE, p)) * going; toe = 0.5 * smooth(0.42, STANCE, p) * going;
        f.at.y += (0.045 * smooth(0.42, STANCE, p)) * going;
        if (this.landed[n] < c) { if (this.landed[n] > -1e8 && old < s && going > 0.05) onStep?.(a.x, a.y, a.z, a.yaw, n === 'L'); this.landed[n] = c; }
      }
      f.pitch = pitch; f.toe = toe; low += y * 0.5;
    }
    const w = 6.2832 * phi, yaw = this.yaw(s);
    h.yaw = yaw + 0.05 * Math.sin(w) * going;
    // Vaulting over each leg; weight shifts to the one that carries it.
    h.hips.set(here.x, low + h.standing - 0.02 - 0.011 * Math.cos(2 * w - 0.7) * going, here.z).addScaledVector(h.right(), (0.022 * Math.sin(w + 1.1) * -1) * going);
    h.roll = 0.025 * Math.sin(w + 1.1) * going; h.lean = 0.045 + 0.03 * going; h.bend = 0.2; h.twist = -0.09 * Math.sin(w) * going; h.side = -h.roll; h.look = 0; h.nod = 0.1; h.tilt = 0; h.hang = 0.12;
    h.solve(); h.relax(0.27 * Math.cos(w) * going - 0.05, 0.12, 0.2 + 0.06 * going); h.gaze.copy(h.fwd());
  }
}

/** Replaces each inner corner by two points a little way along its arms. */
function cutCorners(p: XZ[]): number[][] {
  const o: number[][] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]], la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(0.32, la * 0.4, lc * 0.4);
    o.push([b[0] + ((a[0] - b[0]) / la) * k, b[1] + ((a[1] - b[1]) / la) * k], [b[0] + ((c[0] - b[0]) / lc) * k, b[1] + ((c[1] - b[1]) / lc) * k]);
  }
  o.push(p[p.length - 1]);
  return o;
}
void THREE;
