// The old fisherman and his wife, sculpted garment by garment from distance fields and bound to a skeleton.
// Rest pose: facing +x, arms hanging about 37 degrees out, metres, soles on y = 0, right side at +z.
import { fbm3, lerp, noise2, noise3, sat, smax, smin, smooth } from '../world/math';
import { surfaceNets, type Field } from '../world/mesher';

export type V3 = [number, number, number];
export type Who = 'him' | 'her';
export interface JointSpec { name: string; parent: string | null; at: V3 }

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a); return l < 1e-12 ? [1, 0, 0] : [a[0] / l, a[1] / l, a[2] / l]; };

interface Figure {
  pelvis: V3; spine: V3; chest: V3; neck: V3; head: V3; arm: V3; upper: number; fore: number; thigh: V3; shin: V3; foot: V3; toe: V3; skull: V3; hand: number;
}
export const FIGURE: Record<Who, Figure> = {
  him: { pelvis: [0, 0.94, 0], spine: [0, 1.05, 0], chest: [-0.005, 1.2, 0], neck: [-0.02, 1.445, 0], head: [-0.006, 1.525, 0], arm: [-0.016, 1.38, 0.166], upper: 0.285, fore: 0.25, thigh: [0, 0.9, 0.088], shin: [0.006, 0.485, 0.095], foot: [-0.015, 0.085, 0.1], toe: [0.12, 0.028, 0.108], skull: [0.014, 1.6, 0], hand: 1 },
  her: { pelvis: [0, 0.865, 0], spine: [0, 0.965, 0], chest: [-0.005, 1.105, 0], neck: [-0.018, 1.33, 0], head: [-0.005, 1.405, 0], arm: [-0.014, 1.268, 0.146], upper: 0.258, fore: 0.228, thigh: [0, 0.825, 0.08], shin: [0.006, 0.445, 0.085], foot: [-0.012, 0.078, 0.088], toe: [0.108, 0.026, 0.095], skull: [0.012, 1.474, 0], hand: 0.87 },
};
const upperDir = (s: number): V3 => unit([0, -0.8, s * 0.6]);
const foreDir = (s: number): V3 => unit([0.13, -0.8, s * 0.57]);

/** Joints of one figure; the skirt has two of its own so it can hang when the knees bend. */
export function joints(who: Who): JointSpec[] {
  const f = FIGURE[who], side = (v: V3, s: number): V3 => [v[0], v[1], v[2] * s], J: JointSpec[] = [
    { name: 'pelvis', parent: null, at: f.pelvis }, { name: 'spine', parent: 'pelvis', at: f.spine }, { name: 'chest', parent: 'spine', at: f.chest }, { name: 'neck', parent: 'chest', at: f.neck }, { name: 'head', parent: 'neck', at: f.head },
    { name: 'eyeL', parent: 'head', at: add(f.skull, [0.0735, 0.004, -0.0315]) }, { name: 'eyeR', parent: 'head', at: add(f.skull, [0.0735, 0.004, 0.0315]) }];
  for (const [n, s] of [['L', -1], ['R', 1]] as const) {
    const a = side(f.arm, s), e = add(a, upperDir(s), f.upper), h = add(e, foreDir(s), f.fore), hb = handBasis(s);
    J.push({ name: `arm${n}`, parent: 'chest', at: a }, { name: `fore${n}`, parent: `arm${n}`, at: e }, { name: `hand${n}`, parent: `fore${n}`, at: h },
      { name: `fing${n}`, parent: `hand${n}`, at: add(h, hb.x, 0.092 * f.hand) }, { name: `tips${n}`, parent: `fing${n}`, at: add(add(h, hb.x, 0.13 * f.hand), hb.y, -0.012 * f.hand) }, { name: `thumb${n}`, parent: `hand${n}`, at: add(add(h, hb.x, 0.028 * f.hand), hb.z, 0.026 * f.hand) },
      { name: `thigh${n}`, parent: 'pelvis', at: side(f.thigh, s) }, { name: `shin${n}`, parent: `thigh${n}`, at: side(f.shin, s) }, { name: `foot${n}`, parent: `shin${n}`, at: side(f.foot, s) }, { name: `toe${n}`, parent: `foot${n}`, at: side(f.toe, s) },
      { name: `skirt${n}`, parent: `thigh${n}`, at: side(f.shin, s) });
  }
  return J;
}

/** Hand frame in the rest pose: x towards the fingertips, y out of the back of the hand, z towards the thumb. */
export function handBasis(s: number): { x: V3; y: V3; z: V3 } {
  const x = foreDir(s), z0: V3 = [1, 0, 0], z = unit(add(z0, x, -dot(z0, x))), y0 = cross(z, x);
  return { x, z, y: dot(y0, [0, 0, s]) > 0 ? y0 : [-y0[0], -y0[1], -y0[2]] };
}

// ------------------------------------------------------------------------------------------- primitives
const ell = (x: number, y: number, z: number, c: V3, r: V3) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = Math.hypot(a, b, d), k1 = Math.hypot(a / r[0], b / r[1], d / r[2]); return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1; };
const rod = (x: number, y: number, z: number, a: V3, b: V3, ra: number, rb: number) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = sat((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)); return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - lerp(ra, rb, t); };
/** Smooth table lookup; first column is the parameter. */
function curve(t: readonly (readonly number[])[], x: number): number[] {
  let i = 0; while (i < t.length - 2 && t[i + 1][0] < x) i++;
  const a = t[i], b = t[i + 1], p = t[Math.max(0, i - 1)], q = t[Math.min(t.length - 1, i + 2)], h = b[0] - a[0], k = sat((x - a[0]) / h), k2 = k * k, k3 = k2 * k;
  return a.map((v, j) => { const m0 = ((b[j] - p[j]) / (b[0] - p[0])) * h, m1 = ((q[j] - v) / (q[0] - a[0])) * h; return v * (2 * k3 - 3 * k2 + 1) + m0 * (k3 - 2 * k2 + k) + b[j] * (3 * k2 - 2 * k3) + m1 * (k3 - k2); });
}
/** Stack of soft-cornered ellipses along y: rows of (y, centre x, half depth, half width). */
function stack(t: readonly (readonly number[])[], x: number, y: number, z: number): number {
  const lo = t[0][0], hi = t[t.length - 1][0], [, cx, rx, rz] = curve(t, Math.max(lo, Math.min(hi, y))), n = 2.35;
  const q = Math.pow(Math.pow(Math.abs(x - cx) / rx, n) + Math.pow(Math.abs(z) / rz, n), 1 / n);
  return smax((q - 1) * Math.min(rx, rz) * 0.92, Math.max(lo - y, y - hi), 0.012);
}

// ------------------------------------------------------------------------------------------- mesh assembly
export type RGB = [number, number, number];
/** Surface kinds: see `look` in people.ts. */
export const T = { skin: 0, knit: 1, rib: 2, canvas: 3, rubber: 4, linen: 5, felt: 6, eye: 7, leather: 8, print: 9, face: 10 } as const;
export interface PeopleMesh { pos: Float32Array; nor: Float32Array; loc: Float32Array; col: Float32Array; ao: Float32Array; bone: Float32Array; wgt: Float32Array; idx: Uint32Array }
export interface FurMesh { pos: Float32Array; nor: Float32Array; ao: Float32Array; idx: Uint32Array; col: Float32Array; comb: Float32Array }
type Weights = [string, number][];

class Sculpt {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly loc: number[] = []; readonly col: number[] = []; readonly ao: number[] = []; readonly bone: number[] = []; readonly wgt: number[] = []; readonly idx: number[] = [];
  private readonly at = new Map<string, number>();
  constructor(j: JointSpec[]) { j.forEach((q, i) => this.at.set(q.name, i)); }

  vert(p: V3, n: V3, loc: V3, c: RGB, tag: number, ao: number, w: Weights) {
    this.pos.push(...p); this.nor.push(...n); this.loc.push(...loc); this.col.push(...c, tag); this.ao.push(ao);
    const top = w.filter((q) => q[1] > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, q) => s + q[1], 0);
    for (let i = 0; i < 4; i++) { this.bone.push(top[i] ? this.at.get(top[i][0])! : 0); this.wgt.push(top[i] ? top[i][1] / sum : 0); }
    return this.ao.length - 1;
  }

  /** Meshes a field; `put` says what each vertex is made of. `place` maps from the field's own frame to the rest pose. */
  part(f: Field, min: V3, max: V3, cell: number, put: (p: V3, n: V3) => { c: RGB; tag: number; loc: V3; w: Weights }, place?: { o: V3; x: V3; y: V3; z: V3 }) {
    const m = surfaceNets(f, min, max, cell, 1.8), base = this.ao.length, g = place, turn = g && dot(cross(g.x, g.y), g.z) < 0;
    for (let i = 0; i < m.ao.length; i++) {
      const p: V3 = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], n: V3 = [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]], v = put(p, n);
      const map = (q: V3, o: V3): V3 => (g ? [0, 1, 2].map((k) => o[k] + g.x[k] * q[0] + g.y[k] * q[1] + g.z[k] * q[2]) as V3 : q);
      this.vert(map(p, g?.o ?? p), map(n, [0, 0, 0]), v.loc, v.c, v.tag, m.ao[i], v.w);
    }
    for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]]; this.idx.push(base + a, base + (turn ? c : b), base + (turn ? b : c)); }
  }

  /** Open cloth from a function of (u, v), drawn on both sides. */
  sheet(nu: number, nv: number, f: (u: number, v: number) => V3, put: (p: V3, u: number, v: number) => { c: RGB; tag: number; loc: V3; w: Weights; ao?: number }, closed = false) {
    const base = this.ao.length, g = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => f(i / nu, j / nv)));
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const l = closed && i === 0 ? nu - 1 : Math.max(0, i - 1), r = closed && i === nu ? 1 : Math.min(nu, i + 1);
      const n = unit(cross(sub(g[Math.min(nv, j + 1)][i], g[Math.max(0, j - 1)][i]), sub(g[j][r], g[j][l]))), v = put(g[j][i], i / nu, j / nv);
      this.vert(g[j][i], n, v.loc, v.c, v.tag, v.ao ?? 1, v.w);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; this.idx.push(a, c, b, b, c, d); }
  }

  done(): PeopleMesh { const F = (a: number[]) => new Float32Array(a); return { pos: F(this.pos), nor: F(this.nor), loc: F(this.loc), col: F(this.col), ao: F(this.ao), bone: F(this.bone), wgt: F(this.wgt), idx: new Uint32Array(this.idx) }; }
}

const mix = (a: RGB, b: RGB, k: number): RGB => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

// ------------------------------------------------------------------------------------------- weights
function binder(who: Who) {
  const F = FIGURE[who], up = who === 'him' ? 1 : 0.92;
  const trunk = (y: number): Weights => {
    const a = smooth(F.pelvis[1] + 0.02 * up, F.spine[1] + 0.05 * up, y), b = smooth(F.spine[1] + 0.03 * up, F.chest[1] + 0.05 * up, y), c = smooth(F.neck[1] - 0.045 * up, F.neck[1] + 0.03 * up, y), d = smooth(F.head[1] - 0.025, F.head[1] + 0.025, y);
    return [['pelvis', 1 - a], ['spine', a * (1 - b)], ['chest', a * b * (1 - c)], ['neck', c * (1 - d)], ['head', c * d]];
  };
  const armAt = (s: number) => { const a: V3 = [F.arm[0], F.arm[1], F.arm[2] * s], e = add(a, upperDir(s), F.upper), h = add(e, foreDir(s), F.fore); return { a, e, h }; };
  const armField = (p: V3, s: number, r: number) => { const { a, e, h } = armAt(s); return Math.min(rod(...p, a, e, r, r * 0.85), rod(...p, e, h, r * 0.85, r * 0.7)); };
  const arm = (p: V3, s: number): Weights => {
    const { e, h } = armAt(s), n = s < 0 ? 'L' : 'R', mid = unit(add(upperDir(s), foreDir(s))), f = smooth(-0.045, 0.045, dot(sub(p, e), mid)), w = smooth(-0.022, 0.022, dot(sub(p, h), foreDir(s)));
    return [[`arm${n}`, 1 - f], [`fore${n}`, f * (1 - w)], [`hand${n}`, f * w]];
  };
  const leg = (p: V3, soft: number, low: 'shin' | 'skirt' = 'shin', reach = 0.09, knee = 0.055): Weights => {
    const r = smooth(-soft, soft, p[2]), y = p[1], t = smooth(F.thigh[1] + reach * 0.9, F.thigh[1] - reach, y - 0.25 * p[0]), k = smooth(F.shin[1] + knee, F.shin[1] - knee, y), f = low === 'shin' ? smooth(F.foot[1] + 0.03, F.foot[1] - 0.012, y - 0.35 * p[0]) : 0, o = f * smooth(F.toe[0] - 0.03, F.toe[0] + 0.02, p[0]);
    const out: Weights = [['pelvis', 1 - t]];
    for (const [n, w] of [['L', 1 - r], ['R', r]] as const) out.push([`thigh${n}`, t * (1 - k) * w], [`${low}${n}`, t * k * (1 - f) * w], [`foot${n}`, t * k * (f - o) * w], [`toe${n}`, t * k * o * w]);
    return out;
  };
  /** Torso garment with sleeves: how much a point belongs to the arm rather than the chest. */
  const top = (p: V3, trunkD: number): Weights => {
    const s = p[2] < 0 ? -1 : 1, d = armField(p, s, 0.055 * up), a = armAt(s).a, k = smooth(-0.022, 0.03, trunkD - d) * smooth(-0.075, 0.065, dot(sub(p, a), upperDir(s)) + 0.6 * (Math.abs(p[2]) - Math.abs(a[2])));
    return [...trunk(p[1]).map(([n, w]): [string, number] => [n, w * (1 - k)]), ...arm(p, s).map(([n, w]): [string, number] => [n, w * k])];
  };
  return { trunk, arm, armAt, leg, top };
}

/** Pattern coordinates for a sleeve or trunk: position across, along and across again, relative to its axis. */
const along = (p: V3, a: V3, d: V3): V3 => { const q = sub(p, a), t = dot(q, d), f = unit(add([1, 0, 0], d, -d[0])), g = cross(d, f); return [dot(q, f), t, dot(q, g)]; };

// ------------------------------------------------------------------------------------------- hands
const FINGERS: [number, number, number][] = [[0.031, 0.072, 0.0098], [0.0105, 0.08, 0.0101], [-0.0105, 0.074, 0.0096], [-0.0305, 0.058, 0.0086]];
function handField(x: number, y: number, z: number): number {
  let d = ell(x, y, z, [0.05, 0, 0.0], [0.053, 0.0165, 0.044]);
  d = smin(d, ell(x, y * 1.25, z, [-0.012, 0, 0], [0.05, 0.029, 0.0275]), 0.016);
  d = smin(d, ell(x, y, z, [0.032, -0.008, 0.027], [0.034, 0.0155, 0.02]), 0.012); // ball of the thumb
  let f = 9;
  for (const [z0, L, r] of FINGERS) {
    // Three bones in a relaxed curl.
    let p: V3 = [0.088 - 5 * z0 * z0, 0.0015, z0], a = 0.16;
    for (const [i, k] of [0.46, 0.31, 0.23].entries()) { const q: V3 = [p[0] + Math.cos(a) * L * k, p[1] - Math.sin(a) * L * k, z0 * (1 - 0.06 * (i + 1))]; f = Math.min(f, i ? smin(f, rod(x, y, z, p, q, r * (1 - 0.1 * i), r * (0.9 - 0.1 * i)), 0.002) : rod(x, y, z, p, q, r * 1.04, r * 0.94)); p = q; a += 0.36; }
  }
  d = smin(d, f, 0.006);
  let t = rod(x, y, z, [0.026, -0.007, 0.03], [0.058, -0.013, 0.056], 0.0145, 0.0112);
  t = smin(t, rod(x, y, z, [0.058, -0.013, 0.056], [0.086, -0.017, 0.061], 0.0112, 0.0088), 0.003);
  d = smin(d, t, 0.008);
  // Knuckles and tendons.
  for (const [z0] of FINGERS) d = smin(d, ell(x, y, z, [0.09 - 5 * z0 * z0, 0.0105, z0], [0.0095, 0.0055, 0.0075]), 0.005);
  return d;
}

function hands(S: Sculpt, who: Who, skin: RGB, b: ReturnType<typeof binder>) {
  const k = FIGURE[who].hand;
  for (const s of [-1, 1]) {
    const n = s < 0 ? 'L' : 'R', B = handBasis(s), o = b.armAt(s).h;
    S.part((x, y, z) => handField(x / k, y / k, z / k) * k, [-0.062 * k, -0.075 * k, -0.055 * k], [0.185 * k, 0.03 * k, 0.082 * k], 0.0028, (p) => {
      const x = p[0] / k, z = p[2] / k, th = smooth(0.034, 0.043, z - 0.12 * x) * smooth(0.02, 0.045, x) * smooth(0.1, 0.09, x), f = smooth(0.082, 0.1, x + 5 * z * z) * (1 - th), t = smooth(0.12, 0.138, x) * f, w = smooth(-0.045, -0.012, x);
      const red = smooth(0.1, 0.15, x) * 0.3 + smooth(0.004, 0.0, Math.abs(x - 0.09)) * 0.2, c = mix(skin, [skin[0] * 0.98, skin[1] * 0.72, skin[2] * 0.66], red + 0.2 * noise3(x * 60, p[1] * 60, z * 60, 3));
      return { c, tag: T.skin, loc: [x, p[1], z], w: [[`fore${n}`, 1 - w], [`hand${n}`, w * (1 - f) * (1 - th)], [`fing${n}`, w * (f - t)], [`tips${n}`, w * t], [`thumb${n}`, w * th]] };
    }, { o, ...B });
  }
}

// ------------------------------------------------------------------------------------------- heads
/** Skin of the head, in a frame centred between the ears. */
function faceField(x: number, y: number, z: number, m: boolean): number {
  const s = Math.abs(z), g = m ? 1 : 0;
  let d = ell(x, y, z, [-0.014, 0.03, 0], [0.097, 0.083, 0.0755]);
  d = smin(d, ell(x, y, z, [0.02, -0.03, 0], [m ? 0.067 : 0.064, m ? 0.076 : 0.072, m ? 0.0605 : 0.0625]), 0.024);
  d = smin(d, ell(x, y, s, [0.012, m ? -0.062 : -0.053, 0.036], m ? [0.044, 0.03, 0.021] : [0.04, 0.032, 0.0225]), 0.022); // corner of the jaw
  d = smin(d, ell(x, y, z, [m ? 0.066 : 0.0615, m ? -0.0925 : -0.088, 0], m ? [0.021, 0.018, 0.0255] : [0.0205, 0.0165, 0.0225]), 0.022);
  if (!m) d = smin(d, ell(x, y, z, [0.03, -0.098, 0], [0.036, 0.02, 0.032]), 0.026); // soft under the chin
  d = smin(d, ell(x, y, s, [m ? 0.0595 : 0.0575, m ? -0.012 : -0.0205, m ? 0.0405 : 0.0375], m ? [0.024, 0.019, 0.022] : [0.029, 0.025, 0.0265]), 0.02); // cheeks
  d = smin(d, ell(x, y, z, [0.062, 0.052, 0], [0.024, 0.032, 0.05]), 0.03);
  d = smin(d, ell(x, y, s, [m ? 0.0725 : 0.0705, m ? 0.0265 : 0.0285, 0.0265], [0.018 + 0.002 * g, 0.0085 + 0.0015 * g, 0.027]), 0.013 + 0.004 * (1 - g)); // brow
  d = smax(d, -ell(x, y, s, [0.0935, 0.003, 0.033], m ? [0.0185, 0.0125, 0.0175] : [0.0165, 0.0115, 0.0165]), 0.009); // eye sockets
  // Nose: his has been out in the weather.
  const nx = m ? 0.004 : -0.002;
  d = smin(d, rod(x, y, z, [0.081, 0.017, 0], [0.104 + nx, -0.022, 0], 0.0072, 0.0098 + 0.0012 * g), 0.011);
  d = smin(d, ell(x, y, z, [0.1085 + nx, -0.026, 0], [0.0112, 0.0102, 0.012 + 0.0016 * g]), 0.006);
  d = smin(d, ell(x, y, s, [0.0975 + nx * 0.5, -0.0295, 0.0118 + 0.001 * g], [0.0105, 0.0082, 0.0076]), 0.0045);
  d = smax(d, -ell(x, y, s, [0.1035 + nx, -0.0385, 0.0066], [0.0062, 0.005, 0.0036]), 0.002);
  // Mouth: thin old lips, closed, the corners a little up.
  const my = -0.0603 + (m ? 1.6 : 2.4) * z * z;
  d = smin(d, ell(x, y, z, [m ? 0.069 : 0.0635, -0.058, 0], m ? [0.0255, 0.022, 0.034] : [0.0255, 0.023, 0.029]), m ? 0.016 : 0.02);
  if (!m) d = smin(d, ell(x, y, s, [0.034, -0.072, 0.0375], [0.026, 0.021, 0.0175]), 0.022); // jowls
  d = smin(d, ell(x, y - (my + 0.0603), z, [(m ? 0.0895 : 0.0862) - 9 * z * z, -0.0557, 0], [0.0062, m ? 0.0038 : 0.0034, m ? 0.0215 : 0.0185]), 0.0045);
  d = smin(d, ell(x, y - (my + 0.0603), z, [(m ? 0.0882 : 0.0851) - 8 * z * z, -0.0648, 0], [0.0066, m ? 0.0045 : 0.0039, m ? 0.0195 : 0.0165]), 0.0055);
  d = smax(d, -(Math.max(Math.abs(y - my) - 0.0008, s - (m ? 0.0245 : 0.0205), 0.074 - x)), m ? 0.0022 : 0.0018);
  // Folds of age: from the nose past the corners of the mouth, bags under the eyes, a crease above the chin.
  d = m ? smax(d, -rod(x, y, s, [0.0915, -0.0285, 0.0215], [0.0785, -0.061, 0.036], 0.0026, 0.0016), 0.007) : smax(d, -rod(x, y, s, [0.0885, -0.03, 0.022], [0.0735, -0.052, 0.0385], 0.0016, 0.0006), 0.009);
  d = smin(d, ell(x, y, s, [0.082, -0.0125, 0.0315], [0.0052, 0.0042, 0.0125]), 0.005);
  d = smax(d, -ell(x, y, z, [m ? 0.0905 : 0.087, -0.0775, 0], [0.006, 0.0032, 0.017]), 0.006);
  // Heavy lids, narrowed against the light: the upper one hangs at its outer corner.
  const ex = x - 0.0735, ey = y - 0.004, ez = s - 0.0315, up = (m ? 0.0021 : 0.0016) - 55 * ez * ez - 0.18 * Math.max(0, ez), dn = (m ? -0.0036 : -0.0032) + 46 * ez * ez;
  const lid = Math.max(Math.hypot(ex, ey, ez) - 0.0143, -Math.max(ey - up, dn - ey), -0.004 - ex);
  d = smin(d, lid, 0.0024);
  d = smin(d, ell(x, y, s, [0.0815, 0.0135, 0.036], [0.0062, 0.0042, 0.0135]), 0.0045); // fold over the lid
  if (m) {
    const ax = x + 0.004 - 0.12 * y, ay = y + 0.004, az = s - 0.0765 - 0.24 * Math.max(0, -ax) - 0.03 * ay;
    let e = ell(ax, ay, az, [-0.006, 0, 0], [0.0195, 0.0335, 0.0058]);
    e = smax(e, -ell(ax, ay, az, [-0.001, 0.003, 0.006], [0.0115, 0.0215, 0.0058]), 0.003);
    d = smin(d, e, 0.004);
  }
  // Neck, with its cords.
  d = smin(d, rod(x, y, z, [-0.024, -0.055, 0], [-0.036, -0.2, 0], m ? 0.053 : 0.047, m ? 0.058 : 0.051), 0.022);
  d = smin(d, rod(x, y, s, [-0.03, -0.05, 0.056], [0.008, -0.17, 0.016], 0.0095, 0.0095), 0.016);
  return d;
}

function headSkin(S: Sculpt, who: Who, base: RGB, b: ReturnType<typeof binder>) {
  const m = who === 'him', C = FIGURE[who].skull, k = m ? 1 : 0.955;
  S.part((x, y, z) => faceField((x - C[0]) / k, (y - C[1]) / k, (z - C[2]) / k, m) * k, [C[0] - 0.125, C[1] - 0.165, -0.105], [C[0] + 0.13, C[1] + 0.125, 0.105], 0.0024, (p) => {
    const x = (p[0] - C[0]) / k, y = (p[1] - C[1]) / k, s = Math.abs(p[2]) / k, w = b.trunk(p[1]);
    let c = mix(base, [base[0] * 1.02, base[1] * 0.66, base[2] * 0.58], 0.55 * smooth(0.034, 0.012, Math.hypot(x - 0.075, (y + 0.022) * 1.1, s - 0.04)) + 0.7 * smooth(0.022, 0.008, Math.hypot(x - 0.112, y + 0.027, s)) + 0.5 * smooth(0.07, 0.078, s) * smooth(0.045, 0.03, Math.abs(y)));
    c = mix(c, [base[0] * 0.62, base[1] * 0.5, base[2] * 0.47], 0.55 * smooth(0.021, 0.01, Math.hypot((y - 0.003) * 1.3, s - 0.032)) * smooth(0.06, 0.07, x));
    c = mix(c, [base[0] * 0.8, base[1] * 0.48, base[2] * 0.45], smooth(0.0065, 0.003, Math.abs(y + 0.0605)) * smooth(0.024, 0.02, s) * smooth(0.075, 0.084, x));
    c = mix(c, [base[0] * 0.42, base[1] * 0.3, base[2] * 0.26], 0.8 * smooth(0.0016, 0.0006, Math.abs(y + 0.0603 - 1.6 * s * s)) * smooth(0.026, 0.022, s) * smooth(0.078, 0.085, x));
    const ey = y - 0.004, ez = s - 0.0315, lash = smooth(0.0019, 0.0007, Math.abs(ey - ((m ? 0.0021 : 0.0016) - 55 * ez * ez - 0.18 * Math.max(0, ez)))) * smooth(0.0125, 0.0108, Math.abs(ez)) * smooth(0.072, 0.078, x);
    c = mix(c, [0.045, 0.028, 0.02], lash * 0.85);
    // Blotches and spots of a life outdoors.
    c = mix(c, [base[0] * 0.66, base[1] * 0.5, base[2] * 0.42], 0.4 * smooth(0.3, 0.6, fbm3(x * 42, y * 42, p[2] * 42, 2, 5)));
    return { c, tag: T.face, loc: [x, y, p[2] / k], w };
  });
  // Eyeballs on their own joints.
  for (const [n, q] of [['L', -1], ['R', 1]] as const) {
    const o = add(C, [0.0735 * k, 0.004 * k, q * 0.0315 * k]), R = 0.0124 * k;
    S.sheet(20, 14, (u, v) => { const a = u * 6.2832, t = v * 1.75; return [o[0] + Math.cos(t) * R + smooth(0.52, 0.3, t) * 0.0006, o[1] + Math.sin(t) * Math.sin(a) * R, o[2] - Math.sin(t) * Math.cos(a) * R]; },
      (_p, _u, v) => { const t = v * 1.75, iris = t < 0.47, pupil = t < 0.2, rim = smooth(0.4, 0.47, t); return { c: pupil ? [0.008, 0.008, 0.009] : iris ? mix(m ? [0.13, 0.2, 0.25] : [0.13, 0.09, 0.045], [0.03, 0.035, 0.04], rim) : mix([0.6, 0.55, 0.5], [0.55, 0.36, 0.3], smooth(0.7, 1.3, t)), tag: T.eye, loc: [0, 0, 0], w: [[`eye${n}`, 1]], ao: 0.75 }; }, true);
  }
}

// ------------------------------------------------------------------------------------------- hair, for the fur pass
interface FurPart { f: Field; min: V3; max: V3; cell: number; put: (p: V3, n: V3) => { c: RGB; len: number; comb: V3 } }
function furMesh(parts: FurPart[]): FurMesh {
  const pos: number[] = [], nor: number[] = [], ao: number[] = [], idx: number[] = [], col: number[] = [], comb: number[] = [];
  for (const q of parts) {
    const m = surfaceNets(q.f, q.min, q.max, q.cell, 1.8), base = ao.length;
    for (let i = 0; i < m.ao.length; i++) { const p: V3 = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], n: V3 = [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]], v = q.put(p, n); pos.push(...p); nor.push(...n); ao.push(m.ao[i]); col.push(...v.c, v.len); comb.push(...v.comb); }
    for (const i of m.idx) idx.push(base + i);
  }
  const F = (a: number[]) => new Float32Array(a);
  return { pos: F(pos), nor: F(nor), ao: F(ao), idx: new Uint32Array(idx), col: F(col), comb: F(comb) };
}

// ------------------------------------------------------------------------------------------- him
const WHITE: RGB = [0.6, 0.575, 0.52], ASH: RGB = [0.33, 0.32, 0.3];
function buildHim() {
  const F = FIGURE.him, S = new Sculpt(joints('him')), b = binder('him'), C = F.skull, skin: RGB = [0.4, 0.228, 0.15];
  // ---- gansey: heavy knit, ribbed at hem, cuffs and rolled neck
  const TR = [[0.835, 0.004, 0.127, 0.171], [0.88, 0.006, 0.134, 0.178], [0.93, 0.012, 0.146, 0.184], [1.0, 0.022, 0.15, 0.178], [1.08, 0.028, 0.15, 0.175], [1.17, 0.016, 0.142, 0.178], [1.27, -0.002, 0.131, 0.178], [1.34, -0.014, 0.115, 0.158], [1.4, -0.022, 0.096, 0.112], [1.445, -0.022, 0.076, 0.08], [1.49, -0.017, 0.068, 0.072], [1.505, -0.016, 0.062, 0.066]];
  const trunk: Field = (x, y, z) => stack(TR, x, y, z);
  const wool: RGB = [0.052, 0.072, 0.105];
  const sweater: Field = (x, y, z) => {
    const s = z < 0 ? -1 : 1, { a, e, h } = b.armAt(s);
    let d = trunk(x, y, z);
    d = smin(d, rod(x, y, z, [-0.022, 1.43, s * 0.045], [a[0], a[1] - 0.006, s * 0.156], 0.055, 0.061), 0.035);
    const t = dot(sub([x, y, z], e), foreDir(s)), k = dot(sub([x, y, z], a), upperDir(s));
    // Wool gathers at the elbow and rucks up above the cuff.
    const ruck = 0.0052 * Math.sin(t * 78 + 4 * noise3(x * 9, y * 9, z * 9, 11)) * smooth(-0.1, 0.0, t) * smooth(0.215, 0.15, t) + 0.004 * noise3(x * 16, y * 16, z * 16, 12) * smooth(0.05, 0.2, k);
    const cuff = smooth(F.fore - 0.062, F.fore - 0.05, t);
    let q = smin(rod(x, y, z, a, e, 0.066, 0.056), rod(x, y, z, e, add(h, foreDir(s), 0.004), 0.056, 0.047), 0.02) - ruck + 0.006 * cuff;
    q = Math.max(q, t - F.fore - 0.006);
    d = smin(d, q, 0.032);
    // Rolled collar.
    const r = Math.hypot((x + 0.018) / 1.02, z) - 0.0685;
    d = smin(d, Math.hypot(r, (y - 1.487) * 0.8) - 0.0145, 0.006);
    // Slack over the belt, long soft folds from the armpits.
    return d + 0.007 * smooth(0.905, 0.885, y) - 0.0045 * noise3(x * 7, y * 5, z * 7, 13) - 0.004 * noise2(Math.atan2(z, x) * 3 + y * 6, y * 9, 14) * smooth(1.35, 1.1, y);
  };
  S.part(sweater, [-0.2, 0.825, -0.6], [0.21, 1.52, 0.6], 0.0066, (p) => {
    const s = p[2] < 0 ? -1 : 1, { a, e } = b.armAt(s), td = trunk(...p), t = dot(sub(p, e), foreDir(s)), sleeve = Math.abs(p[2]) > 0.16 && td > 0.018;
    const rib = p[1] < 0.89 || p[1] > 1.462 || (sleeve && t > F.fore - 0.056);
    return { c: mix(wool, [wool[0] * 1.5, wool[1] * 1.45, wool[2] * 1.35], 0.5 + 0.5 * noise3(p[0] * 5, p[1] * 5, p[2] * 5, 8)), tag: rib ? T.rib : T.knit, loc: sleeve ? (t > 0 ? along(p, e, foreDir(s)) : along(p, a, upperDir(s))) : [p[0], p[1], p[2]], w: b.top(p, td) };
  });
  // ---- canvas trousers, bloused into the boots
  const seat = [[0.79, -0.002, 0.108, 0.158], [0.84, -0.004, 0.118, 0.166], [0.9, 0.0, 0.121, 0.166], [0.97, 0.006, 0.122, 0.16]];
  const trousers: Field = (x, y, z) => {
    const q = Math.abs(z), h: V3 = [0, 0.885, 0.084], kn: V3 = [0.006, 0.485, 0.095], an: V3 = [-0.006, 0.31, 0.098];
    let d = smin(rod(x, y, q, h, kn, 0.1, 0.0665), rod(x, y, q, kn, an, 0.0665, 0.0655), 0.02);
    d = smin(d, stack(seat, x, y, z), 0.03);
    d = smin(d, ell(x, y, q, [-0.006, 0.352, 0.098], [0.078, 0.036, 0.077]), 0.018);
    const s = z < 0 ? 31 : 37;
    d -= 0.0062 * Math.sin(y * 62 + 5 * noise3(x * 8, y * 5, z * 8, s)) * smooth(0.5, 0.38, y) + 0.0045 * Math.sin((y + 0.5 * Math.abs(x)) * 55 + 4 * noise3(x * 7, y * 4, z * 7, s)) * smooth(0.42, 0.5, y) * smooth(0.62, 0.52, y) + 0.005 * noise3(x * 11, y * 5, z * 11, s) + 0.005 * Math.sin((q * 1.4 - y) * 46 + 2 * noise3(x * 9, y * 9, z * 9, 3)) * smooth(0.2, 0.05, Math.hypot(q - 0.02, y - 0.84)) * smooth(-0.02, 0.06, x);
    return Math.max(d, y - 0.96, 0.3 - y);
  };
  const canvas: RGB = [0.205, 0.158, 0.1];
  S.part(trousers, [-0.16, 0.29, -0.22], [0.16, 0.98, 0.22], 0.0072, (p) => ({ c: mix(canvas, [0.29, 0.235, 0.16], smooth(0.09, 0.02, Math.abs(p[1] - 0.49)) * smooth(0.02, 0.06, p[0]) * 0.75 + 0.25 * (0.5 + 0.5 * noise3(p[0] * 9, p[1] * 7, p[2] * 9, 41))), tag: T.canvas, loc: [p[0], p[1], p[2] - Math.sign(p[2]) * 0.095], w: b.leg(p, 0.022) }));
  // ---- rubber boots
  const boot: Field = (x, y, q) => {
    let d = rod(x, y, q, [-0.012, 0.35, 0.098], [-0.02, 0.13, 0.1], 0.0745, 0.0555);
    d = smin(d, ell(x, y, q, [-0.042, 0.058, 0.1], [0.05, 0.058, 0.041]), 0.02);
    d = smin(d, rod(x, y, q, [-0.01, 0.105, 0.1], [0.095, 0.052, 0.104], 0.05, 0.043), 0.03);
    d = smin(d, ell(x, y, q, [0.122, 0.036, 0.107], [0.073, 0.04, 0.0495]), 0.02);
    // Sole with a heel, and a moulded rim round the top.
    const o = Math.max(ell(x, 0, q, [0.05, 0, 0.104], [0.152, 1, 0.051]), Math.abs(y - 0.012) - 0.012);
    d = smin(d, o, 0.004);
    d = Math.max(d, -Math.max(Math.abs(x - 0.012) - 0.032, y - 0.009));
    d = Math.min(d, Math.max(Math.abs(rod(x, y, q, [-0.012, 0.35, 0.098], [-0.02, 0.13, 0.1], 0.077, 0.0555)) - 0.0028, Math.abs(y - 0.33) - 0.008));
    d -= 0.0032 * Math.sin(y * 105 + 40 * Math.max(0, x) + 2 * noise2(x * 20, y * 20, 5)) * smooth(0.05, 0.1, y) * smooth(0.2, 0.14, y);
    return Math.max(d, -y, y - 0.34);
  };
  for (const s of [-1, 1]) S.part((x, y, z) => boot(x, y, z * s), [-0.11, -0.006, s < 0 ? -0.19 : 0.015], [0.21, 0.35, s < 0 ? -0.015 : 0.19], 0.0052, (p) => ({ c: mix([0.03, 0.036, 0.026], [0.21, 0.17, 0.115], 0.75 * smooth(0.07, 0.0, p[1] + 0.03 * noise3(p[0] * 30, p[1] * 30, p[2] * 30, 6)) + 0.12 * (0.5 + 0.5 * noise3(p[0] * 12, p[1] * 12, p[2] * 12, 7))), tag: T.rubber, loc: p, w: b.leg([p[0], p[1], s * 0.1], 0.02) }));
  hands(S, 'him', skin, b);
  headSkin(S, 'him', skin, b);
  // ---- fisherman's cap: band, soft crown leaning forward, short peak
  const cap: Field = (x0, y0, z0) => {
    const x1 = x0 - C[0] + 0.008, y1 = y0 - C[1] - 0.068, c = Math.cos(0.08), s = Math.sin(0.08), x = x1 * c - y1 * s, y = x1 * s + y1 * c, z = z0, q = Math.hypot(x / 1.34, z);
    let d = Math.max(Math.abs(q - 0.0808) - 0.0042, Math.abs(y + 0.002) - 0.0225);
    let crown = ell(x, y, z, [0.004, 0.032, 0], [0.124, 0.028, 0.0995]);
    crown = smax(crown, -ell(x, y, z, [0.0, -0.004, 0], [0.106, 0.032, 0.079]), 0.008);
    // Soft top: sags between the band and the piping, puckered where it is sewn in.
    crown += 0.006 * smooth(0.06, 0.0, q) - 0.0036 * noise3(x * 22, y * 22, z * 22, 21) - 0.0022 * Math.sin(Math.atan2(z, x) * 17 + 2 * noise3(x * 9, 0, z * 9, 23)) * smooth(0.045, 0.02, y);
    d = smin(d, crown, 0.007);
    // Peak: a stiff curved plate from the lower edge of the band, shading the eyes.
    const py = y + 0.0115 + 0.2 * Math.max(0, q - 0.08) + 1.9 * z * z;
    d = smin(d, Math.max(Math.abs(py) - 0.0024, Math.hypot((x - 0.037) / 1.16, z * 0.96) - 0.0885, 0.0785 - q, 0.045 - x), 0.0028);
    return d;
  };
  S.part(cap, [C[0] - 0.16, C[1] + 0.01, -0.125], [C[0] + 0.165, C[1] + 0.165, 0.125], 0.0032, (p) => { const y = p[1] - C[1], x = p[0] - C[0], peak = x > 0.04 && y + 0.1 * x < 0.0635 && Math.hypot((x + 0.008) / 1.34, p[2]) > 0.0856; return { c: peak ? [0.02, 0.02, 0.022] : mix([0.03, 0.036, 0.05], [0.06, 0.066, 0.08], 0.5 + 0.5 * noise3(p[0] * 20, p[1] * 20, p[2] * 20, 22)), tag: peak ? T.leather : T.felt, loc: p, w: [['head', 1]] }; });
  // ---- beard, moustache, brows, and what is left of his hair
  const L = (p: V3): V3 => sub(p, C), grey = (p: V3, k: number): RGB => mix(WHITE, ASH, sat(k + 0.5 * noise3(p[0] * 40, p[1] * 40, p[2] * 40, 9)));
  const skinAt = (x: number, y: number, z: number) => faceField(x - C[0], y - C[1], z, true);
  const fur = furMesh([
    { // Full beard: hugs the jaw, thickest at the chin.
      f: (x, y, z) => {
        const [a, h, s] = [x - C[0], y - C[1], Math.abs(z)], face = skinAt(x, y, z);
        const thick = 0.0065 + 0.026 * smooth(-0.05, -0.108, h) * smooth(-0.03, 0.045, a) + 0.004 * noise3(a * 26, h * 14, z * 26, 24);
        let d = face - thick;
        const upper = h - lerp(-0.047, 0.004, smooth(0.028, 0.066, s)); // cheek line rises to the ears
        d = smax(d, upper, 0.008);
        d = smax(d, -(a + 0.006), 0.01); d = smax(d, -h - 0.135, 0.02);
        const lips = Math.max(Math.abs(h + 0.0635) - 0.005, s - 0.016, 0.07 - a);
        return smax(d, -lips, 0.004);
      },
      min: [C[0] - 0.03, C[1] - 0.155, -0.1], max: [C[0] + 0.14, C[1] + 0.02, 0.1], cell: 0.0036,
      put: (p, n) => { const [x, y, z] = L(p), edge = smooth(0.0, 0.012, lerp(-0.047, 0.004, smooth(0.028, 0.066, Math.abs(z))) - y); return { c: grey(p, 0.1 + 0.25 * smooth(-0.06, -0.02, y)), len: lerp(0.004, 0.019, edge), comb: unit([0.35 * n[0] + 0.12, -1, n[2] * 0.3 + 0.2 * noise3(x * 30, y * 30, z * 30, 4)]) }; },
    },
    { // Moustache, brushed out to the sides.
      f: (x, y, z) => { const s = Math.abs(z); return smax(smin(rod(x - C[0], y - C[1], s, [0.0975, -0.0475, 0.004], [0.088, -0.0575, 0.028], 0.0098, 0.0074), rod(x - C[0], y - C[1], s, [0.088, -0.0575, 0.028], [0.0735, -0.074, 0.043], 0.0074, 0.0034), 0.004), -s - 0.001, 0.002); },
      min: [C[0] + 0.05, C[1] - 0.085, -0.06], max: [C[0] + 0.12, C[1] - 0.028, 0.06], cell: 0.0028,
      put: (p) => { const [, , z] = L(p); return { c: grey(p, 0.12), len: 0.0125, comb: unit([-0.1, -0.95, Math.sign(z) * smooth(0, 0.012, Math.abs(z)) * 0.9]) }; },
    },
    { // Eyebrows like thatch.
      f: (x, y, z) => { const s = Math.abs(z); return smin(rod(x - C[0], y - C[1], s, [0.0895, 0.0235, 0.0125], [0.087, 0.0285, 0.03], 0.0036, 0.004), rod(x - C[0], y - C[1], s, [0.087, 0.0285, 0.03], [0.0735, 0.0225, 0.0475], 0.004, 0.0022), 0.003); },
      min: [C[0] + 0.06, C[1] + 0.012, -0.056], max: [C[0] + 0.105, C[1] + 0.04, 0.056], cell: 0.0026,
      put: (p) => { const [, , z] = L(p); return { c: grey(p, 0.35), len: 0.0075, comb: unit([0.35, 0.05, Math.sign(z) * 0.9]) }; },
    },
    { // Hair under the cap, over the ears and nape.
      f: (x, y, z) => { const [a, h] = [x - C[0], y - C[1]]; let d = skinAt(x, y, z) - 0.0075; d = smax(d, h - 0.072, 0.006); d = smax(d, a - 0.034 - 0.35 * h, 0.006); d = smax(d, -h - 0.078 + 0.5 * Math.max(0, a + 0.02), 0.01); const ear = ell(a, h, Math.abs(z), [-0.004, -0.006, 0.082], [0.026, 0.04, 0.03]); return smax(d, -ear, 0.006); },
      min: [C[0] - 0.13, C[1] - 0.1, -0.1], max: [C[0] + 0.07, C[1] + 0.08, 0.1], cell: 0.0042,
      put: (p, n) => ({ c: grey(p, 0.3), len: 0.011, comb: unit([-0.5 + n[0] * 0.2, -0.9, n[2] * 0.25]) }),
    },
  ]);
  return { body: S.done(), fur };
}

// ------------------------------------------------------------------------------------------- her
function buildHer() {
  const F = FIGURE.her, S = new Sculpt(joints('her')), b = binder('her'), C = F.skull, skin: RGB = [0.49, 0.298, 0.21];
  const TR = [[0.79, 0.0, 0.138, 0.176], [0.84, 0.002, 0.146, 0.181], [0.9, 0.012, 0.151, 0.174], [0.97, 0.024, 0.153, 0.166], [1.04, 0.032, 0.153, 0.163], [1.11, 0.03, 0.15, 0.166], [1.18, 0.016, 0.138, 0.162], [1.24, -0.004, 0.115, 0.145], [1.29, -0.015, 0.089, 0.1], [1.335, -0.018, 0.063, 0.07], [1.36, -0.016, 0.054, 0.057]];
  const trunk: Field = (x, y, z) => smin(stack(TR, x, y, z), ell(x, y, Math.abs(z), [0.098, 1.128, 0.062], [0.066, 0.068, 0.07]), 0.045);
  const wool: RGB = [0.19, 0.082, 0.07];
  // ---- cardigan, buttoned, sleeves pushed up a little
  const cardigan: Field = (x, y, z) => {
    const s = z < 0 ? -1 : 1, { a, e } = b.armAt(s), end = add(e, foreDir(s), F.fore * 0.82);
    let d = trunk(x, y, z);
    d = smin(d, rod(x, y, z, [-0.02, 1.312, s * 0.042], [a[0], a[1] - 0.006, s * 0.137], 0.049, 0.055), 0.032);
    const t = dot(sub([x, y, z], e), foreDir(s)), k = dot(sub([x, y, z], a), upperDir(s));
    const ruck = 0.0058 * Math.sin(t * 84 + 4 * noise3(x * 9, y * 9, z * 9, 51)) * smooth(-0.09, 0.0, t) * smooth(F.fore * 0.8, F.fore * 0.66, t) + 0.0035 * noise3(x * 16, y * 16, z * 16, 52) * smooth(0.05, 0.2, k);
    let q = smin(rod(x, y, z, a, e, 0.0595, 0.0515), rod(x, y, z, e, end, 0.0515, 0.0455), 0.02) - ruck;
    q = Math.max(q, t - F.fore * 0.8);
    d = smin(d, q, 0.03);
    // Open neck: a V down to the bust, with a folded front edge.
    const v = Math.max(Math.abs(z) - 0.052 * smooth(1.16, 1.36, y), 0.0 - x);
    d = smax(d, -Math.max(v, 1.16 - y), 0.006);
    d = smin(d, Math.max(Math.abs(Math.abs(z) - 0.004) - 0.0105, 0.05 - x, y - 1.17, trunk(x, y, z) - 0.0045), 0.003);
    return d - 0.004 * noise3(x * 7, y * 5, z * 7, 53) - 0.0045 * noise2(Math.atan2(z, x) * 3 + y * 6, y * 9, 54) * smooth(1.2, 0.95, y);
  };
  S.part(cardigan, [-0.2, 0.78, -0.5], [0.22, 1.39, 0.5], 0.0064, (p) => {
    const s = p[2] < 0 ? -1 : 1, { a, e } = b.armAt(s), td = trunk(...p), t = dot(sub(p, e), foreDir(s)), sleeve = Math.abs(p[2]) > 0.145 && td > 0.017, rib = p[1] < 0.825 || (sleeve && t > F.fore * 0.66) || (Math.abs(p[2]) < 0.02 && p[0] > 0.05 && p[1] < 1.17);
    return { c: mix(wool, [wool[0] * 1.35, wool[1] * 1.4, wool[2] * 1.4], 0.5 + 0.5 * noise3(p[0] * 6, p[1] * 6, p[2] * 6, 55)), tag: rib ? T.rib : T.knit, loc: sleeve ? (t > 0 ? along(p, e, foreDir(s)) : along(p, a, upperDir(s))) : [p[0], p[1], p[2]], w: b.top(p, td) };
  });
  // Buttons.
  for (let i = 0; i < 6; i++) { const y = 0.83 + i * 0.062, x = (() => { let q = 0.25; while (q > 0 && cardigan(q, y, 0.002) > 0) q -= 0.001; return q; })(); S.part((a, h, c) => ell(a, h, c, [x + 0.001, y, 0.002], [0.004, 0.0075, 0.0075]), [x - 0.008, y - 0.012, -0.012], [x + 0.01, y + 0.012, 0.014], 0.0022, (p) => ({ c: [0.12, 0.085, 0.05], tag: T.leather, loc: p, w: b.trunk(p[1]) })); }
  // ---- linen blouse showing at the neck and forearms
  const blouse: Field = (x, y, z) => {
    let d = stack(TR.map(([y0, c, rx, rz]) => [y0, c - 0.002, rx - 0.009, rz - 0.009]), x, y, z);
    d = Math.max(d, 1.1 - y);
    const r = Math.hypot(x + 0.017, z) - 0.0535; // small collar
    d = smin(d, Math.max(Math.abs(r - 0.004 + 0.5 * Math.max(0, 1.365 - y)) - 0.0028, Math.abs(y - 1.353) - 0.017, smooth(0.03, 0.05, x) * 0.02 - Math.abs(z) * 0.4 - 0.003), 0.003);
    return d;
  };
  S.part(blouse, [-0.12, 1.09, -0.16], [0.19, 1.385, 0.16], 0.005, (p) => ({ c: [0.66, 0.62, 0.53], tag: T.linen, loc: p, w: b.trunk(p[1]) }));
  // ---- long skirt: pleats deepen towards the hem
  const pleat = (a: number, v: number) => (0.011 * Math.sin(a * 13 + 1.2 * Math.sin(a * 3)) + 0.007 * Math.sin(a * 23 + 2)) * Math.pow(v, 0.8) + 0.008 * noise2(a * 2.2, v * 3, 61) * v;
  const skirtAt = (a: number, v: number, off = 0): V3 => {
    const y = lerp(0.955, 0.235, v), k = Math.pow(v, 0.85), rx = lerp(0.143, 0.232, k) + pleat(a, v) + off, rz = lerp(0.163, 0.246, k) + pleat(a, v) + off, hip = 0.02 * Math.exp(-(((v - 0.2) / 0.16) ** 2));
    return [Math.cos(a) * (rx + hip * (Math.cos(a) < 0 ? 1.4 : 0.4)) + lerp(0.014, 0.004, k), y + 0.006 * Math.sin(a * 5) * v, Math.sin(a) * (rz + hip)];
  };
  const drape = (p: V3): Weights => b.leg(p, 0.13, 'skirt', 0.12, 0.09);
  const plum: RGB = [0.062, 0.066, 0.098];
  S.sheet(132, 46, (u, v) => skirtAt(-u * 6.2832, v), (p, u, v) => ({ c: mix(plum, [0.1, 0.1, 0.13], 0.5 + 0.5 * noise2(u * 40, v * 6, 62)), tag: T.canvas, loc: [u * 1.45, p[1], 0], w: drape(p), ao: 0.72 + 0.28 * sat(0.5 + 30 * pleat(-u * 6.2832, v)) }), true);
  // Inside of the skirt, so its hem has depth.
  S.sheet(66, 12, (u, v) => skirtAt(u * 6.2832, 1 - v * 0.6, -0.006), (p, u) => ({ c: [0.03, 0.032, 0.045], tag: T.canvas, loc: [u * 1.45, p[1], 0], w: drape(p), ao: 0.35 }), true);
  // ---- white apron over it, tied behind
  const apronAt = (u: number, v: number, off: number): V3 => { const w = (u - 0.5) * 2, a = w * lerp(1.12, 0.98, v), q = skirtAt(a, v * 0.86 + 0.005, 0.0085 + off + 0.005 * Math.sin(w * 11 + 1) * v + 0.003 * Math.abs(w)); return q; };
  const apron: RGB = [0.7, 0.67, 0.6];
  S.sheet(56, 40, (u, v) => apronAt(1 - u, v, 0), (p, u, v) => { const pocket = Math.abs(u - 0.72) < 0.1 && v > 0.3 && v < 0.5 ? 1 : 0; return { c: mix(apron, [0.5, 0.45, 0.37], 0.28 * smooth(0.1, 0.7, noise2(u * 5 + 3, v * 6, 63)) + 0.12 * pocket), tag: T.linen, loc: [u * 0.52, p[1], 0], w: drape(p), ao: 0.9 }; });
  S.sheet(56, 14, (u, v) => apronAt(u, 1 - v * 0.5, -0.003), (p, u) => ({ c: [0.52, 0.49, 0.43], tag: T.linen, loc: [u * 0.52, p[1], 0], w: drape(p), ao: 0.6 }));
  S.sheet(64, 3, (u, v) => { const a = -u * 6.2832, q = skirtAt(a, 0.012 + v * 0.045, 0.0125 - 0.003 * Math.abs(v - 0.5)); return q; }, (p, u) => ({ c: apron, tag: T.linen, loc: [u, p[1], 0], w: b.trunk(p[1]), ao: 0.95 }), true);
  for (const s of [-1, 1]) { // bow and tails
    S.sheet(12, 6, (u, v) => { const a = u * Math.PI, r = 0.05 * Math.sin(a); return [-0.166 - 0.012 * Math.sin(a * 2) - 0.012 * (v - 0.5) * s, 0.935 + (v - 0.5) * 0.034 * (0.5 + Math.sin(a)) - 0.02 * Math.sin(a), s * (0.004 + r * 1.3)]; }, (p) => ({ c: apron, tag: T.linen, loc: p, w: b.trunk(p[1]) }));
    S.sheet(3, 12, (u, v) => [-0.166 - 0.055 * v - 0.008 * Math.sin(v * 6 + s), 0.93 - v * 0.27, s * (0.008 + 0.03 * v) + (u - 0.5) * 0.03], (p) => ({ c: apron, tag: T.linen, loc: p, w: [['pelvis', 1]] }));
  }
  // ---- stockings and sturdy shoes
  for (const s of [-1, 1]) {
    S.part((x, y, z) => { const q = z * s; return Math.max(smin(rod(x, y, q, [0.0, 0.42, 0.085], [-0.012, 0.25, 0.086], 0.052, 0.05), rod(x, y, q, [-0.012, 0.25, 0.086], [-0.012, 0.085, 0.088], 0.05, 0.034), 0.02) - 0.002 * noise3(x * 20, y * 14, z * 20, 71), y - 0.4, 0.06 - y); }, [-0.08, 0.05, s < 0 ? -0.15 : 0.02], [0.07, 0.41, s < 0 ? -0.02 : 0.15], 0.006, (p) => ({ c: [0.085, 0.07, 0.06], tag: T.rib, loc: [p[0], p[1], p[2] - s * 0.086], w: b.leg([p[0], p[1], s * 0.09], 0.02) }));
    S.part((x, y, z) => {
      const q = z * s;
      let d = smin(ell(x, y, q, [-0.034, 0.05, 0.088], [0.042, 0.05, 0.034]), rod(x, y, q, [0.0, 0.066, 0.088], [0.08, 0.04, 0.091], 0.036, 0.032), 0.025);
      d = smin(d, ell(x, y, q, [0.1, 0.031, 0.094], [0.062, 0.031, 0.041]), 0.018);
      d = smin(d, Math.hypot(Math.hypot(x + 0.014, q - 0.088) - 0.04, (y - 0.106) * 0.8) - 0.0065, 0.006); // collar
      d = smin(d, Math.max(ell(x, 0, q, [0.045, 0, 0.0915], [0.128, 1, 0.043]), Math.abs(y - 0.009) - 0.009), 0.003);
      return Math.max(d, -y, y - 0.113, -Math.max(Math.abs(x - 0.008) - 0.024, y - 0.008));
    }, [-0.09, -0.005, s < 0 ? -0.15 : 0.03], [0.18, 0.12, s < 0 ? -0.03 : 0.15], 0.0046, (p) => ({ c: mix([0.05, 0.028, 0.018], [0.2, 0.16, 0.11], 0.6 * smooth(0.05, 0.0, p[1] + 0.02 * noise3(p[0] * 30, p[1] * 30, p[2] * 30, 72))), tag: T.leather, loc: p, w: b.leg([p[0], p[1], s * 0.09], 0.02) }));
  }
  // ---- bare lower forearms, hands, head
  for (const s of [-1, 1]) { const { e, h } = b.armAt(s); S.part((x, y, z) => smin(rod(x, y, z, add(e, foreDir(s), F.fore * 0.6), add(e, foreDir(s), F.fore * 0.8), 0.036, 0.031), rod(x, y, z, add(e, foreDir(s), F.fore * 0.8), add(h, foreDir(s), -0.02), 0.031, 0.0245), 0.01), [-0.05, h[1] - 0.03, s < 0 ? -0.52 : 0.28], [0.12, h[1] + 0.15, s < 0 ? -0.28 : 0.52], 0.005, (p) => ({ c: skin, tag: T.skin, loc: p, w: b.arm(p, s) })); }
  hands(S, 'her', skin, b);
  headSkin(S, 'her', skin, b);
  // ---- headscarf: drawn tight over the hair, knotted at the nape
  const k = 0.955, face: Field = (x, y, z) => faceField((x - C[0]) / k, (y - C[1]) / k, z / k, false) * k;
  const scarf: Field = (x, y, z) => {
    const [a, h, s] = [(x - C[0]) / k, (y - C[1]) / k, Math.abs(z) / k];
    let d = Math.min(face(x, y, z), ell(a, h, s, [-0.014, 0.032, 0], [0.1, 0.087, 0.0785]), ell(a, h, s, [-0.082, 0.004, 0], [0.036, 0.034, 0.042])) - 0.0105; // bulges over the bun
    d = smin(d, ell(a, h, s, [-0.086, 0.0, 0], [0.046, 0.044, 0.05]), 0.025);
    // Front edge runs from the hairline behind the ears to the nape.
    const edge = a - 0.0745 + 0.5 * Math.max(0, 0.064 - h) + 0.35 * Math.max(0, h - 0.064) + 1.7 * s * s;
    d = smin(d, Math.max(Math.abs(edge) - 0.003, d - 0.0022), 0.003); // folded hem
    d = smax(d, edge, 0.005); d = smax(d, -h - 0.056 - 0.12 * Math.max(0, -a - 0.02), 0.008);
    d -= 0.0028 * Math.sin((h * 1.2 - a) * 95 + 5 * noise3(x * 10, y * 10, z * 10, 81)) * smooth(0.03, -0.05, a) * smooth(0.07, 0.03, h) + 0.0025 * noise3(x * 18, y * 18, z * 18, 82);
    d = smin(d, ell(a, h, s, [-0.101, -0.046, 0.0], [0.017, 0.0145, 0.021]), 0.008); // knot
    return d;
  };
  const kerchief = (p: V3): RGB => mix([0.105, 0.145, 0.205], [0.075, 0.105, 0.155], 0.5 + 0.5 * noise3(p[0] * 14, p[1] * 14, p[2] * 14, 83));
  S.part(scarf, [C[0] - 0.165, C[1] - 0.085, -0.115], [C[0] + 0.09, C[1] + 0.14, 0.115], 0.0038, (p) => ({ c: kerchief(p), tag: T.print, loc: [p[0] - C[0], p[1] - C[1], p[2]], w: [['head', 1]] }));
  S.sheet(12, 12, (u, v) => { const w = (u - 0.5) * 2 * (1 - v) ** 0.9; return [C[0] - 0.105 - 0.028 * Math.sin(v * 1.7) - 0.01 * Math.cos(w * 5) * v, C[1] - 0.045 - v * 0.115 - 0.01 * w * w, w * 0.082]; }, (p) => ({ c: kerchief(p), tag: T.print, loc: [p[0] - C[0], p[1] - C[1], p[2]], w: [['neck', 0.35], ['head', 0.65]] }));
  const L = (p: V3): V3 => sub(p, C), grey = (p: V3, q: number): RGB => mix([0.52, 0.5, 0.47], [0.24, 0.23, 0.22], sat(q + 0.55 * noise3(p[0] * 60, p[1] * 30, p[2] * 60, 9)));
  const fur = furMesh([
    { // Hair at the forehead, parted in the middle and swept back under the scarf.
      f: (x, y, z) => { const [a, h, s] = [(x - C[0]) / k, (y - C[1]) / k, Math.abs(z) / k], edge = a - 0.0745 + 0.5 * Math.max(0, 0.064 - h) + 0.35 * Math.max(0, h - 0.064) + 1.7 * s * s; let d = face(x, y, z) - 0.0068 - 0.0016 * Math.sin(s * 520 + h * 150); d = smax(d, -edge - 0.012, 0.004); d = smax(d, edge - 0.0125 - 0.006 * smooth(0.02, 0.055, s), 0.005); d = smax(d, -0.004 - h, 0.01); return smax(d, 0.0006 - s, 0.0015); },
      min: [C[0] - 0.01, C[1] - 0.02, -0.09], max: [C[0] + 0.11, C[1] + 0.12, 0.09], cell: 0.0028,
      put: (p) => { const [, , z] = L(p); return { c: grey(p, 0.35), len: 0.0042, comb: unit([-0.45, -0.35, Math.sign(z) * 0.9]) }; },
    },
    { f: (x, y, z) => { const s = Math.abs(z) / k, a = (x - C[0]) / k, h = (y - C[1]) / k; return smin(rod(a, h, s, [0.0895, 0.0292, 0.0145], [0.0872, 0.032, 0.029], 0.0026, 0.0032), rod(a, h, s, [0.0872, 0.032, 0.029], [0.0742, 0.0238, 0.0475], 0.0032, 0.0016), 0.002); }, min: [C[0] + 0.06, C[1] + 0.014, -0.054], max: [C[0] + 0.1, C[1] + 0.042, 0.054], cell: 0.0021, put: (p) => ({ c: mix([0.2, 0.175, 0.15], [0.3, 0.28, 0.25], 0.5 + 0.5 * noise3(p[0] * 90, p[1] * 90, p[2] * 90, 5)), len: 0.0042, comb: unit([0.2, 0.05, Math.sign(p[2])]) }) },
  ]);
  return { body: S.done(), fur };
}

export const buildPerson = (who: Who): { body: PeopleMesh; fur: FurMesh } => (who === 'him' ? buildHim() : buildHer());
