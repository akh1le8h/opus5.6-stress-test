// Herring gulls: they circle and glide over the cove, come down on rocks, posts and sand, stand about, and leave
// when someone walks up to them.
import * as THREE from 'three/webgpu';
import { abs, float, fract, mix, normalize, smoothstep, step, vec2, vec3 } from '../gfx/tsl';
import type { Surface } from '../gfx/gbuffer';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import { lerp, Rng, sat, smin, smooth } from '../world/math';
import { surfaceNets } from '../world/mesher';
import { Flesh, Herd, Pose, Skeleton, type SkinInput } from './rig';

type RGB = [number, number, number, number?];
const WHITE: RGB = [0.72, 0.71, 0.68, 0], GREY: RGB = [0.27, 0.3, 0.335, 0], BLACK: RGB = [0.022, 0.022, 0.024, 0], BILL: RGB = [0.62, 0.36, 0.05, 1], LEG: RGB = [0.52, 0.3, 0.25, 1], EYE: RGB = [0.6, 0.52, 0.2, 2];

/** Smooth curve through table rows; the first column is the parameter. */
const interp = (t: [number, ...number[]][], x: number) => {
  let i = 0; while (i < t.length - 2 && t[i + 1][0] < x) i++;
  const a = t[i], b = t[i + 1], p = t[Math.max(0, i - 1)], q = t[Math.min(t.length - 1, i + 2)], h = b[0] - a[0], k = sat((x - a[0]) / h), k2 = k * k, k3 = k2 * k;
  return a.map((v, j) => { const m0 = ((b[j] - p[j]) / (b[0] - p[0])) * h, m1 = ((q[j] - v) / (q[0] - a[0])) * h; return v * (2 * k3 - 3 * k2 + 1) + m0 * (k3 - 2 * k2 + k) + b[j] * (3 * k2 - 2 * k3) + m1 * (k3 - k2); });
};

// ------------------------------------------------------------------ on the wing (+x forward, y up)
const FLY = new Skeleton([
  { name: 'body', parent: null, at: [0, 0, 0] }, { name: 'head', parent: 'body', at: [0.17, 0.015, 0] }, { name: 'tail', parent: 'body', at: [-0.16, 0, 0] },
  ...(['L', 'R'] as const).flatMap((s) => { const z = s === 'L' ? -1 : 1; return [
    { name: `arm${s}`, parent: 'body', at: [0.06, 0.03, z * 0.045] as [number, number, number] }, { name: `fore${s}`, parent: `arm${s}`, at: [0.035, 0.035, z * 0.22] as [number, number, number] }, { name: `hand${s}`, parent: `fore${s}`, at: [0.075, 0.035, z * 0.4] as [number, number, number] }]; }),
]);
/** x along the body, centre height, half height, half width. */
const BODY: [number, number, number, number][] = [[-0.205, 0.006, 0.006, 0.02], [-0.17, 0.002, 0.024, 0.04], [-0.1, -0.004, 0.052, 0.057], [-0.02, -0.012, 0.072, 0.072], [0.06, -0.01, 0.072, 0.07], [0.125, 0.002, 0.056, 0.054], [0.17, 0.016, 0.043, 0.04], [0.215, 0.028, 0.042, 0.037], [0.25, 0.03, 0.038, 0.033], [0.28, 0.026, 0.025, 0.021], [0.297, 0.022, 0.014, 0.0115]];

function headParts(f: Flesh, bone: string, dx: number, dy: number, pitch: number, about: [number, number]) {
  const turn = (x: number, y: number, z: number): [number, number, number] => { const a = x - about[0], b = y - about[1], c = Math.cos(pitch), s = Math.sin(pitch); return [about[0] + a * c - b * s + dx, about[1] + a * s + b * c + dy, z]; };
  // Bill: hooked upper mandible over a shorter lower one.
  for (const [y, h, L, hook] of [[0.024, 0.0095, 0.062, 0.011], [0.0145, 0.0065, 0.05, -0.002]]) f.grid(10, 9, (u, v) => { const a = u * 6.2832, t = v, r = (1 - 0.82 * Math.pow(t, 1.5)) * h; return { p: turn(0.288 + t * L, y + Math.sin(a) * r - hook * Math.pow(t, 5), Math.cos(a) * r * 0.72), c: t > 0.72 && hook < 0 ? [0.55, 0.09, 0.05, 1] : BILL, b: [bone] }; }, { closed: true });
  for (const s of [-1, 1]) f.grid(14, 10, (u, v) => { const a = u * 6.2832, q = v * 1.57, r = 0.0062; return { p: turn(0.252 + Math.cos(a) * Math.cos(q) * r, 0.0385 + Math.sin(a) * Math.cos(q) * r, s * (0.0275 + Math.sin(q) * r * 0.8)), c: v > 0.74 ? [0.01, 0.01, 0.01, 2] : v < 0.3 ? [0.4, 0.14, 0.03, 1] : EYE, b: [bone] }; }, { closed: true });
}

function flyer(): Flesh {
  const f = new Flesh(FLY);
  f.grid(22, 40, (u, v) => {
    const x = lerp(-0.205, 0.297, v), [, y, h, w] = interp(BODY, x), a = u * 6.2832, up = Math.sin(a);
    const hb = smooth(0.12, 0.2, x), tb = smooth(-0.1, -0.18, x), grey = up > 0.1 && x < 0.09 && x > -0.14;
    return { p: [x, y + up * h, Math.cos(a) * w], c: grey ? GREY : WHITE, b: hb > 0 ? ['head', 'body', hb] : ['tail', 'body', tb] };
  }, { closed: true });
  headParts(f, 'head', 0, 0, 0, [0.17, 0.015]);
  // Tail fan.
  for (const side of [1, -1]) f.grid(12, 6, (u, v) => { const s = (u - 0.5) * 2, r = 0.145 * (1 - 0.1 * s * s) * (1 - 0.03 * Math.abs(Math.sin(u * 18.85))); return { p: [-0.155 - v * r * Math.cos(s * 0.42), 0.003 + side * 0.0012 - 0.004 * s * s * v, Math.sin(s * 0.42) * v * r + s * 0.022 * (1 - v)], c: WHITE, b: ['tail'] }; }, { flip: side > 0 });
  // Wings: cambered blades with fingered tips; separate top and underside.
  for (const [n, z] of [['L', -1], ['R', 1]] as const) for (const top of [true, false]) f.grid(46, 9, (u, v) => {
    const span = lerp(0.03, 0.74, u);
    const lead = interp([[0.03, 0.085], [0.12, 0.08], [0.22, 0.06], [0.33, 0.09], [0.41, 0.1], [0.55, 0.045], [0.67, -0.06], [0.74, -0.165]], span)[1];
    const trail = interp([[0.03, -0.085], [0.12, -0.1], [0.22, -0.11], [0.33, -0.085], [0.41, -0.075], [0.55, -0.09], [0.67, -0.13], [0.74, -0.172]], span)[1];
    const feather = Math.abs(((span * 31) % 1) - 0.5) * 2, notch = (span > 0.44 ? 0.02 + 0.055 * smooth(0.5, 0.72, span) : 0.012) * Math.pow(feather, 2) * smooth(0.55, 1, v);
    const x = lerp(lead, trail, v) + notch, thick = 0.011 * (1 - smooth(0.3, 0.6, span) * 0.8) * Math.pow(1 - v, 0.7) * Math.min(1, v * 9);
    const y = 0.034 + 0.028 * Math.sin(v * 2.6) * (1 - u * 0.75) + (top ? thick : -thick * 0.4) + (top ? 0.0008 : -0.0008);
    const tip = smooth(0.52, 0.6, span + v * 0.02), spot = span > 0.665 && span < 0.71 && v < 0.75 && v > 0.2, white = v > 0.86;
    const tone = top ? (spot ? WHITE : tip > 0.5 ? BLACK : white ? WHITE : GREY) : tip > 0.5 ? (span > 0.62 ? BLACK : [0.4, 0.41, 0.42, 0] as RGB) : WHITE, c: RGB = [tone[0], tone[1], tone[2], 0.25];
    const b: [string, string, number] = span < 0.27 ? [`fore${n}`, `arm${n}`, smooth(0.17, 0.27, span)] : [`hand${n}`, `fore${n}`, smooth(0.35, 0.46, span)];
    return { p: [x, y, z * span], c, b };
  }, { flip: (z > 0) === top });
  // Feet trail under the tail.
  for (const s of [-1, 1]) f.limb([{ p: [-0.09, -0.05, s * 0.02], r: 0.006, b: ['body'] }, { p: [-0.17, -0.035, s * 0.018], r: 0.004, b: ['body'] }, { p: [-0.215, -0.028, s * 0.018], r: 0.0045, b: ['body'] }], LEG, 8, 1, 3);
  return f;
}

// ------------------------------------------------------------------ standing
const STAND = new Skeleton([
  { name: 'body', parent: null, at: [0, 0.17, 0] }, { name: 'neck', parent: 'body', at: [0.095, 0.235, 0] }, { name: 'head', parent: 'neck', at: [0.125, 0.32, 0] },
  { name: 'legL', parent: 'body', at: [0.0, 0.125, -0.028] }, { name: 'legR', parent: 'body', at: [0.0, 0.125, 0.028] },
]);
/** Trunk from tail to breast: x, middle height, half height, half width. */
const TRUNK: [number, number, number, number][] = [[-0.222, 0.1345, 0.006, 0.018], [-0.19, 0.138, 0.019, 0.034], [-0.14, 0.145, 0.039, 0.052], [-0.08, 0.158, 0.057, 0.064], [-0.01, 0.176, 0.068, 0.071], [0.045, 0.192, 0.066, 0.067], [0.085, 0.206, 0.0545, 0.0555], [0.108, 0.213, 0.041, 0.042], [0.124, 0.218, 0.025, 0.026], [0.133, 0.22, 0.006, 0.006]];
const orb = (x: number, y: number, z: number, c: number[], r: number[]) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = Math.hypot(a, b, d), k1 = Math.hypot(a / r[0], b / r[1], d / r[2]); return (k0 * (k0 - 1)) / Math.max(k1, 1e-6); };
const rod = (x: number, y: number, z: number, a: number[], b: number[], ra: number, rb: number) => { const bx = b[0] - a[0], by = b[1] - a[1], px = x - a[0], py = y - a[1], t = sat((px * bx + py * by) / (bx * bx + by * by)); return Math.hypot(px - bx * t, py - by * t, z) - lerp(ra, rb, t); };
function trunkField(x: number, y: number, z: number): number {
  const [, c, h0, w0] = interp(TRUNK, x), h = Math.max(h0, 0.004), w = Math.max(w0, 0.004);
  let d = (Math.hypot((y - c) / h, z / w) - 1) * Math.min(h, w) * 0.85;
  if (x > 0.133) d = Math.max(d, x - 0.133); if (x < -0.222) d = Math.max(d, -0.222 - x);
  d = smin(d, rod(x, y, z, [0.07, 0.215], [0.112, 0.292], 0.052, 0.0355), 0.03);
  d = smin(d, orb(x, y, z, [0.13, 0.324, 0], [0.046, 0.0365, 0.0345]), 0.022);
  d = smin(d, orb(x, y, z, [0.162, 0.3235, 0], [0.0265, 0.0205, 0.0195]), 0.014);
  // Feathered thighs.
  for (const s of [-1, 1]) d = smin(d, orb(x, y, z, [-0.002, 0.127, s * 0.028], [0.022, 0.024, 0.016]), 0.02);
  return d;
}

function stander(): Flesh {
  const f = new Flesh(STAND), m = surfaceNets(trunkField, [-0.24, 0.085, -0.085], [0.205, 0.375, 0.085], 0.0062, 1.7), base = f.pos.length / 3;
  for (let i = 0; i < m.ao.length; i++) {
    const p = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], rise = (p[0] - 0.045) * 0.5 + (p[1] - 0.235) * 0.9;
    // Only what lies ahead of and above the shoulders follows the neck.
    const nb = smooth(0, 0.05, rise), hb = smooth(0.235, 0.262, p[1] - 0.25 * p[0]) * smooth(0.285, 0.31, p[1]);
    f.vert(p, [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]], [0, 0], WHITE as number[], hb > 0 ? 'head' : 'neck', hb > 0 ? 'neck' : 'body', hb > 0 ? hb : nb);
  }
  for (const i of m.idx) f.idx.push(base + i);
  headParts(f, 'head', -0.109, 0.3015, 0, [0, 0]);
  // Folded wings: a shell over each flank that meets its partner on the back; long black tips cross above the tail.
  for (const s of [-1, 1]) f.grid(28, 40, (u, v) => {
    const x = lerp(0.088, -0.292, v), back = smooth(0.5, 0.84, v), out = u < 0.5, k = out ? u * 2 : 2 - u * 2, sx = Math.max(x, -0.165), c = interp(TRUNK, sx)[1];
    // Lower edge drops from the shoulder to the flank and rises again towards the tail; the upper edge lies on the spine.
    const lo = lerp(lerp(0.75, -0.42, smooth(0, 0.26, v)), 0.05, back), hi = lerp(lerp(0.95, 1.53, smooth(0, 0.2, v)), 1.5, back), phi = lerp(lo, hi, k);
    const thick = (out ? 0.0085 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + k * 0.95)), 0.5) + 0.001 : -0.004) * smooth(-0.02, 0.08, v) * (1 - 0.5 * back);
    // Lie on the body: walk outwards until its surface is `thick` below.
    let r = 0.02;
    for (let i = 0; i < 24; i++) r += (thick - trunkField(sx, c + Math.sin(phi) * r, Math.cos(phi) * r)) * 0.9;
    // Past the rump the blade narrows and runs out straight, above the tail.
    const run = Math.max(0, -0.165 - x), q = 1 - smooth(-0.01, 0.13, run) * 0.84, cy = c + 0.016 * smooth(0, 0.1, run);
    const col: RGB = v > 0.79 ? (v > 0.925 && v < 0.945 ? WHITE : BLACK) : k < 0.12 && v > 0.45 ? WHITE : GREY;
    return { p: [x - 0.014 * (1 - k) * smooth(0.3, 0.6, v), cy + Math.sin(phi) * r * q + (out && k < 0.12 ? 0.002 * Math.sin(v * 60) : 0), s * Math.max(0.0012 + (s > 0 ? 0.002 * back : 0), Math.cos(phi) * r * q)], c: col, b: ['body'] };
  }, { closed: true, flip: s < 0 });
  for (const top of [true, false]) f.grid(10, 6, (u, v) => { const q = (u - 0.5) * 2; return { p: [-0.185 - v * 0.078, 0.1375 - v * 0.021 + (top ? 0.001 : -0.001), q * (0.027 + 0.015 * v)], c: WHITE, b: ['body'] }; }, { flip: top });
  for (const [n, s] of [['L', -1], ['R', 1]] as const) {
    const b: [string] = [`leg${n}`], z = s * 0.028;
    f.limb([{ p: [-0.004, 0.118, z], r: 0.0095, b }, { p: [0.0, 0.096, z], r: 0.0058, b }, { p: [-0.007, 0.06, z], r: 0.0056, b }, { p: [-0.003, 0.03, z], r: 0.0042, b }, { p: [0.0, 0.01, z], r: 0.0045, b }, { p: [0.004, 0.0045, z], r: 0.005, b }], LEG, 12, 1, 5);
    // Webbed foot with three toes and a small claw on each.
    for (const top of [true, false]) f.grid(12, 6, (u, v) => { const a = (u - 0.5) * 1.3, toe = 1 - 0.2 * Math.abs(Math.sin(u * 6.2832)); return { p: [0.002 + Math.cos(a) * v * 0.055 * toe, (top ? 0.0042 : 0.0028) + 0.0025 * Math.pow(Math.abs(Math.cos(u * 6.2832)), 3) * (1 - v * 0.6), z + Math.sin(a) * v * 0.055 * toe], c: [LEG[0] * 0.88, LEG[1] * 0.85, LEG[2] * 0.85, 1], b }; }, { flip: !top });
    for (const a of [-0.62, 0, 0.62]) f.limb([{ p: [0.0, 0.0055, z], r: 0.0042, b }, { p: [Math.cos(a) * 0.02, 0.0062, z + Math.sin(a) * 0.02], r: 0.0034, b }, { p: [Math.cos(a) * 0.04, 0.0045, z + Math.sin(a) * 0.04], r: 0.0031, b }, { p: [Math.cos(a) * 0.055, 0.0028, z + Math.sin(a) * 0.055], r: 0.0016, b }], LEG, 8, 0.8, 3);
  }
  return f;
}

function plumage(i: SkinInput, wing: boolean): Surface {
  const tag = i.col.w, hard = step(0.5, tag), eye = step(1.5, tag);
  // Head, breast and belly are fine down; mantle and wings show long overlapping feathers with pale fringes.
  const grey = smoothstep(0.62, 0.4, i.col.x).mul(hard.oneMinus()).toVar(), big = wing ? step(0.1, tag).mul(hard.oneMinus()) : grey;
  // Wings: three rows of short coverts, then one row of long flight feathers.
  const v = i.uv.y, long = step(0.42, v);
  const q = (wing ? vec2(i.uv.x.mul(22), mix(v.mul(7.14), v.sub(0.42).div(0.58).mul(0.86).add(3), long)) : vec2(i.uv.x.mul(17), i.uv.y.mul(15))).toVar(), row = q.y.floor();
  const f = vec2(fract(q.x.add(row.mod(2).mul(0.5))).sub(0.5), fract(q.y)).toVar(), wob = noiseTex(i.uv.mul(vec2(7, 5))).x.sub(0.5).mul(0.1);
  const rim = smoothstep(0.36, 0.5, f.sub(vec2(0, 0.3)).mul(vec2(1, 0.72)).length().add(wob)).toVar(), shaft = smoothstep(0.035, 0.0, abs(f.x)).mul(0.1);
  const n1 = noiseTex(i.l.xy.mul(11).add(i.l.z.mul(6))), n2 = noiseTex(vec2(i.l.x.mul(26), i.l.y.sub(i.l.z).mul(70)));
  const down = n1.x.mul(0.16).add(n2.x.mul(0.14)).add(0.85);
  const under = wing ? smoothstep(0.55, 0.7, i.col.x).mul(0.55) : float(0);
  const tone = mix(down, float(1).sub(rim.mul(wing ? 0.17 : 0.11).mul(under.oneMinus())).sub(shaft).mul(n2.x.mul(0.16).add(0.92)), big);
  const fringe = mix(i.col.xyz, vec3(0.62, 0.62, 0.61), smoothstep(0.3, 0.44, rim).mul(smoothstep(0.75, 0.55, rim)).mul(grey).mul(0.22));
  return { albedo: fringe.mul(mix(tone, n1.x.mul(0.35).add(0.82), hard)), normal: normalize(i.n.add(n2.xyz.sub(0.5).mul(hard.oneMinus()).mul(0.16))), rough: mix(mix(float(0.82), float(0.45), hard), float(0.06), eye), ao: float(1).sub(rim.mul(big).mul(0.08)), trans: wing ? mix(float(1.35), float(0), hard) : float(0), f0: float(0.038) };
}

interface Bird { at: THREE.Vector3; vel: THREE.Vector3; mode: 'soar' | 'land' | 'stand' | 'leave'; t: number; until: number; ring: number; phase: number; high: number; perch: number; beat: number; power: number; yaw: number; look: number; lookTo: number; size: number; bank: number }

export class Gulls {
  private readonly fly: Herd;
  private readonly stand: Herd;
  private readonly birds: Bird[];
  private readonly r = new Rng(1207);
  /** Called when a bird cries, with its position. */
  onCry: ((at: THREE.Vector3) => void) | null = null;

  constructor(scene: THREE.Scene, shadows: Shadows, private readonly perches: THREE.Vector3[], count: number) {
    const r = this.r;
    this.birds = Array.from({ length: count }, (_, i): Bird => {
      const standing = i < Math.min(3, count - 2);
      return { at: standing ? perches[i].clone() : new THREE.Vector3(r.range(-24, 0), r.range(6, 13), r.range(-18, 16)), vel: new THREE.Vector3(7, 0, 0), mode: standing ? 'stand' : 'soar', t: 0, until: i === 1 ? 110 : r.range(12, 45), ring: r.range(9, 19), phase: r.range(0, 6.28), high: r.range(6, 13), perch: standing ? i : -1, beat: r.range(0, 6), power: 0, yaw: i === 1 ? 4.05 : r.range(2.2, 4.2), look: 0, lookTo: 0, size: r.range(0.94, 1.08), bank: 0 };
    });
    this.fly = new Herd('gullfly', flyer(), this.birds.map(() => new Pose(FLY)), (i) => plumage(i, true), scene, shadows, { cascades: [1, 2, 3] });
    this.stand = new Herd('gull', stander(), this.birds.map(() => new Pose(STAND)), (i) => plumage(i, false), scene, shadows, { cascades: [0, 1, 2] });
  }

  get herds() { return { flying: this.fly, gull: this.stand }; }

  /** Film mode: a bird stands facing `yaw` until it is let go or frightened. */
  wait(i: number, yaw: number) { const b = this.birds[i]; Object.assign(b, { mode: 'stand', yaw, until: Infinity, t: 0, perch: i }); b.at.copy(this.perches[i]); b.vel.set(0, 0, 0); }
  free(i: number) { this.birds[i].until = 0; }
  at(i: number) { return this.birds[i].at.clone(); }
  standing(i: number) { return this.birds[i].mode === 'stand'; }

  private vacant(): number { for (let k = 0; k < 12; k++) { const i = this.r.int(this.perches.length); if (!this.birds.some((b) => b.perch === i)) return i; } return -1; }

  update(dt: number, time: number, player: THREE.Vector3, night: number) {
    const r = this.r, want = new THREE.Vector3();
    this.birds.forEach((b, i) => {
      b.t += dt;
      const near = b.at.distanceTo(player);
      if (b.mode === 'stand') {
        if ((near < 3.2 && b.until !== Infinity) || (b.t > b.until && night < 0.4)) { b.mode = 'leave'; b.t = 0; b.vel.set(Math.cos(b.yaw) * 2.5, 2.4, -Math.sin(b.yaw) * 2.5); b.perch = -1; if (near < 3.2 && r.next() < 0.6) this.onCry?.(b.at); }
        if (r.next() < dt * 0.55) b.lookTo = r.range(-1.3, 1.3);
        if (r.next() < dt * 0.02 && night < 0.3) this.onCry?.(b.at);
        b.look = lerp(b.look, near < 7 ? THREE.MathUtils.clamp(wrap(Math.atan2(-(player.z - b.at.z), player.x - b.at.x) - b.yaw), -1.5, 1.5) : b.lookTo, 1 - Math.exp(-dt * 7));
      } else {
        const a = time * (6.8 / b.ring) * 0.55 + b.phase, cx = -9 + 5 * Math.sin(time * 0.05 + b.phase), cz = -2 + 7 * Math.cos(time * 0.037 + b.phase);
        if (b.mode === 'soar') {
          want.set(cx + Math.cos(a) * b.ring, b.high + 1.6 * Math.sin(time * 0.21 + b.phase), cz + Math.sin(a) * b.ring).sub(b.at).multiplyScalar(0.9).clampLength(5.5, 9.5);
          if (night > 0.45) b.until = Math.min(b.until, b.t + 4);
          if (b.t > b.until) { const p = this.vacant(); b.t = 0; b.until = r.range(14, 40); if (p >= 0 && this.perches[p].distanceTo(player) > 6) { b.mode = 'land'; b.perch = p; } }
          if (r.next() < dt * 0.035 && night < 0.3) this.onCry?.(b.at);
        } else if (b.mode === 'leave') {
          want.set(b.vel.x * 1.4, 2.6, b.vel.z * 1.4).clampLength(5, 8.5);
          if (b.t > 2.6) { b.mode = 'soar'; b.t = 0; b.until = r.range(18, 60); }
        } else {
          const p = this.perches[b.perch], d = want.copy(p).sub(b.at), flat = Math.hypot(d.x, d.z);
          // Glide in from above, slow down, flare, and drop the last hand's breadth.
          want.y = p.y + Math.min(4.5, flat * 0.24) - b.at.y;
          want.clampLength(0, THREE.MathUtils.clamp(flat * 0.95 + 0.7, 0.9, 8));
          if (p.distanceTo(player) < 4) { b.mode = 'leave'; b.t = 0; b.perch = -1; }
          else if (flat < 0.14 && Math.abs(b.at.y - p.y) < 0.35) { b.mode = 'stand'; b.t = 0; b.until = r.range(16, 70); b.at.copy(p); b.yaw = Math.atan2(-b.vel.z, b.vel.x); b.look = b.lookTo = 0; b.vel.set(0, 0, 0); }
        }
        const old = Math.atan2(-b.vel.z, b.vel.x);
        b.vel.lerp(want, 1 - Math.exp(-dt * (b.mode === 'land' ? 2.4 : 1.1)));
        b.at.addScaledVector(b.vel, dt);
        const yaw = Math.atan2(-b.vel.z, b.vel.x);
        b.bank = lerp(b.bank, THREE.MathUtils.clamp((wrap(yaw - old) / Math.max(dt, 1e-3)) * 0.75, -0.8, 0.8), 1 - Math.exp(-dt * 3));
        b.yaw = yaw;
      }
      const flying = b.mode !== 'stand', f = this.fly.poses[i], s = this.stand.poses[i];
      f.visible = flying; s.visible = !flying;
      if (flying) {
        const speed = b.vel.length(), slow = smooth(5, 1.6, speed), climb = b.vel.y;
        // Flap in bursts; always when climbing or braking.
        const burst = Math.max(0, Math.sin(time * 0.42 + b.phase * 3)) > 0.55 ? 1 : 0;
        b.power = lerp(b.power, Math.max(burst, sat(climb * 0.8 - 0.2), slow), 1 - Math.exp(-dt * 4));
        b.beat += dt * (3.1 + 1.7 * slow) * 6.2832 * (0.25 + 0.75 * b.power);
        const w = Math.sin(b.beat), v = Math.sin(b.beat - 0.9), amp = 0.62 * b.power;
        const pitch = Math.atan2(climb, Math.hypot(b.vel.x, b.vel.z)) * 0.55 + slow * 0.75;
        f.place(b.at.clone().add(new THREE.Vector3(0, (flying && b.mode === 'land' ? 0.17 : 0) - w * amp * 0.035, 0)), b.yaw, b.size);
        f.set('body', b.bank, 0, pitch, 'YZX').set('head', -b.bank * 0.6, 0, -pitch * 0.8, 'YZX').set('tail', 0, 0, slow * 0.55 + 0.04 * Math.sin(time * 1.3 + i));
        for (const [n, z] of [['L', 1], ['R', -1]] as const) { f.set(`arm${n}`, z * (0.1 + w * amp - 0.12), z * 0.05 * w * amp, 0.08 * v * amp); f.set(`fore${n}`, z * (-0.2 + v * amp * 0.55 - 0.1 * (1 - b.power)), 0, 0); f.set(`hand${n}`, z * (0.04 + Math.sin(b.beat - 1.5) * amp * 0.6), z * -0.12 * Math.max(0, w) * amp, 0); }
      } else {
        const br = Math.sin(time * 1.7 + b.phase), preen = Math.max(0, Math.sin(time * 0.13 + b.phase * 2) - 0.86) * 7;
        s.place(b.at, b.yaw, b.size);
        s.set('body', 0.02 * Math.sin(time * 0.6 + i), 0, 0.015 * br).set('neck', 0, b.look * 0.35, 0.03 * br - 0.25 * night - preen * 0.4).set('head', 0, b.look * 0.75 + preen * 1.6, 0.05 * Math.sin(time * 0.9 + i) - 0.2 * preen);
        s.set('legL', 0, 0, -0.015 * br).set('legR', 0, 0, -0.015 * br);
      }
    });
    this.fly.commit(); this.stand.commit();
  }
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
