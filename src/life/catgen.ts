// A cat asleep in a curl, sculpted as a distance field with separate ears and whiskers.
// Origin on the cushion under its middle, y up; the open side of the curl, with the face, looks along -z.
import { fbm3, lerp, noise3, Rng, sat, smin, smooth, smoothOpen } from '../world/math';
import { surfaceNets, type MeshData } from '../world/mesher';

type P = [number, number, number];
const cone = (x: number, y: number, z: number, a: P, b: P, ra: number, rb: number) => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = sat((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - lerp(ra, rb, t);
};
const ball = (x: number, y: number, z: number, c: P, r: P) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = Math.hypot(a, b, d), k1 = Math.hypot(a / r[0], b / r[1], d / r[2]); return (k0 * (k0 - 1)) / Math.max(k1, 1e-6); };
const rad = Math.PI / 180;

/** Spine from rump to neck: angle, distance from the middle, height, girth. */
const SPINE: P4[] = [[-12, 0.094, 0.056, 0.058], [14, 0.1, 0.068, 0.071], [50, 0.1, 0.073, 0.075], [92, 0.096, 0.07, 0.071], [132, 0.098, 0.069, 0.068], [168, 0.101, 0.071, 0.067], [198, 0.099, 0.069, 0.058], [221, 0.1, 0.066, 0.047]];
type P4 = [number, number, number, number];
const at = ([a, r, y]: readonly number[]): P => [Math.cos(a * rad) * r, y, Math.sin(a * rad) * r];
const norm = (v: P): P => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const HEAD: P = [-0.034, 0.066, -0.108], F = norm([0.86, -0.2, -0.5]), S = norm([0.5, 0, 0.86]), T: P = [S[1] * F[2] - S[2] * F[1], S[2] * F[0] - S[0] * F[2], S[0] * F[1] - S[1] * F[0]].map((v) => -v) as P;
const UPW: P = T[1] < 0 ? [-T[0], -T[1], -T[2]] : T;
/** Head frame: forward (to the nose), up, sideways. */
const hd = (f: number, u: number, s: number): P => [0, 1, 2].map((i) => HEAD[i] + F[i] * f + UPW[i] * u + S[i] * s) as P;
const TAIL: P4[] = [[-14, 0.118, 0.04, 0.023], [-30, 0.15, 0.022, 0.0185], [-56, 0.172, 0.018, 0.017], [-84, 0.18, 0.017, 0.0165], [-110, 0.177, 0.0165, 0.016], [-134, 0.168, 0.016, 0.0145], [-152, 0.162, 0.0155, 0.0105]];
const TAILS = smoothOpen(TAIL.map((t) => { const p = at(t); return [p[0], p[2], p[1], t[3]]; }), 0.012).map((p) => [p[0], p[2], p[1], p[3]]);

function headField(x: number, y: number, z: number): number {
  // Into the head's own frame: f forward, u up, s sideways.
  const dx = x - HEAD[0], dy = y - HEAD[1], dz = z - HEAD[2], f = dx * F[0] + dy * F[1] + dz * F[2], u = dx * UPW[0] + dy * UPW[1] + dz * UPW[2], s = Math.abs(dx * S[0] + dz * S[2]);
  let h = ball(f, u, s, [-0.004, 0.001, 0], [0.042, 0.0345, 0.0385]);
  h = smin(h, ball(f, u, s, [0.008, -0.011, 0.0215], [0.024, 0.019, 0.0175]), 0.011); // cheeks
  h = smin(h, ball(f, u, s, [0.0275, 0.0035, 0], [0.0175, 0.0135, 0.0095]), 0.009); // bridge of the nose
  h = smin(h, ball(f, u, s, [0.0365, -0.0105, 0.0078], [0.0118, 0.0088, 0.0096]), 0.005); // whisker pads
  h = smin(h, ball(f, u, s, [0.031, -0.0205, 0], [0.0105, 0.0065, 0.0085]), 0.005); // chin
  h = smin(h, ball(f, u, s, [0.0265, 0.0065, 0.0172], [0.0105, 0.0088, 0.0098]), 0.005); // closed eyes under full lids
  h = Math.max(h, -(ball(f, u, s, [0.0415, 0.0045, 0.0125], [0.0075, 0.005, 0.0035]) - 0.0002) * 0.6 - 0.003); // inner corner
  return h;
}

export function catField(x: number, y: number, z: number): number {
  let d = 9;
  for (let i = 0; i < SPINE.length - 1; i++) d = smin(d, cone(x, y, z, at(SPINE[i]), at(SPINE[i + 1]), SPINE[i][3], SPINE[i + 1][3]), 0.02);
  // Belly fills the middle of the curl.
  d = smin(d, ball(x, y, z, [0.005, 0.045, -0.02], [0.07, 0.045, 0.07]), 0.02);
  // Haunch, knee and folded hind foot.
  d = smin(d, ball(x, y, z, [0.092, 0.058, -0.045], [0.052, 0.054, 0.058]), 0.012);
  d = smin(d, cone(x, y, z, [0.098, 0.022, -0.088], [0.032, 0.0155, -0.118], 0.019, 0.0145), 0.009);
  // Shoulder blade, forearms folded under the chin.
  d = smin(d, ball(x, y, z, at([186, 0.128, 0.072, 0]), [0.036, 0.042, 0.04]), 0.018);
  d = smin(d, cone(x, y, z, [-0.108, 0.026, -0.082], [-0.02, 0.0165, -0.138], 0.021, 0.0148), 0.012);
  d = smin(d, cone(x, y, z, [-0.075, 0.026, -0.07], [0.02, 0.02, -0.128], 0.019, 0.014), 0.008);
  d = smin(d, headField(x, y, z), 0.0125);
  // Ruff between cheek and shoulder.
  d = smin(d, cone(x, y, z, [-0.075, 0.07, -0.072], [-0.05, 0.05, -0.1], 0.038, 0.03), 0.018);
  if (y < 0.075) for (let i = 0; i < TAILS.length - 1; i++) d = smin(d, cone(x, y, z, TAILS[i] as unknown as P, TAILS[i + 1] as unknown as P, TAILS[i][3], TAILS[i + 1][3]), i < 3 ? 0.02 : 0.003);
  d += 0.0022 * noise3(x * 26, y * 26, z * 26, 3) + 0.0012 * noise3(x * 60, y * 60, z * 60, 5);
  return Math.max(d, -y - 0.012);
}

export interface CatData extends MeshData { /** albedo and fur length */ col: Float32Array; /** comb direction */ comb: Float32Array; /** breathing, ear left/right, tail tip */ rig: Float32Array }

const GINGER: P = [0.5, 0.262, 0.1], PALE: P = [0.63, 0.43, 0.235], DARK: P = [0.31, 0.122, 0.037], CREAM: P = [0.72, 0.675, 0.6];

export function buildCat(): CatData {
  const m = surfaceNets(catField, [-0.215, -0.014, -0.215], [0.205, 0.165, 0.195], 0.0036, 1.4), n = m.ao.length;
  const pos = Array.from(m.pos), nor = Array.from(m.nor), ao = Array.from(m.ao), idx = Array.from(m.idx), col: number[] = [], comb: number[] = [], rig: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], a = Math.atan2(z, x) / rad, r = Math.hypot(x, z);
    const dx = x - HEAD[0], dy = y - HEAD[1], dz = z - HEAD[2], f = dx * F[0] + dy * F[1] + dz * F[2], u = dx * UPW[0] + dy * UPW[1] + dz * UPW[2], s = dx * S[0] + dz * S[2];
    const onHead = smooth(0.006, -0.002, headField(x, y, z)), as = Math.abs(s);
    const tail = r > 0.137 && y < 0.046 && a < -24 && a > -166 ? smooth(0.137, 0.146, r) : 0;
    const w = noise3(x * 17, y * 17, z * 17, 7), fine = fbm3(x * 45, y * 45, z * 45, 2, 9);
    let c: P = [...GINGER];
    const mix = (q: P, k: number) => { c = [lerp(c[0], q[0], k), lerp(c[1], q[1], k), lerp(c[2], q[2], k)]; };
    mix(PALE, smooth(0.075, 0.022, y) * 0.75 * (1 - tail));
    // Mackerel tabby: thin wavering bars, broken into dashes low on the flank, off a darker line down the back.
    const across = Math.hypot(r - 0.1, y - 0.07), bars = Math.sin(a * 0.2 + w * 1.9 + across * 6), broken = smooth(-0.55, 0.15, Math.sin(across * 74 + w * 4 + a * 0.05) + smooth(0.05, 0.12, y) * 1.1);
    const tailBars = smooth(-0.1, 0.5, Math.sin(a * 0.36 + 1));
    mix(DARK, (1 - onHead) * (tail ? tailBars * 0.62 : Math.max(smooth(0.28, 0.85, bars + 0.45 * fine) * broken * smooth(0.012, 0.05, y) * 0.72, smooth(0.128, 0.143, y) * 0.5)));
    if (onHead > 0) {
      // The M on the brow, lines from the corner of the eye, white muzzle and chin.
      mix(PALE, onHead * 0.25);
      mix(DARK, onHead * 0.62 * smooth(0.25, 0.8, Math.cos(as * 560) + 0.3 * fine) * smooth(0.012, 0.022, u) * smooth(-0.045, -0.02, f) * smooth(0.031, 0.022, f));
      mix(DARK, onHead * 0.55 * smooth(0.003, 0.0012, Math.abs(u - 0.002 + (as - 0.026) * 0.35 - 0.004 * w)) * smooth(0.0245, 0.029, as) * smooth(-0.02, 0.0, f));
      mix(CREAM, onHead * Math.max(smooth(0.0245, 0.032, f) * smooth(-0.0015, -0.007, u), smooth(-0.0135, -0.019, u) * smooth(0.0, 0.012, f)));
    }
    const paw = Math.max(smooth(0.042, 0.03, Math.hypot(x - 0.012, z + 0.134)), smooth(0.03, 0.02, Math.hypot(x - 0.036, z + 0.118))) * smooth(0.04, 0.03, y) * (1 - onHead) * (1 - tail);
    mix(CREAM, paw); mix(CREAM, tail * smooth(-138, -149, a));
    const nose = smooth(0.0062, 0.0038, Math.hypot(f - 0.0472, (u + 0.0032) * 1.25, s)), lid = smooth(0.0021, 0.0009, Math.abs(u - 0.0034 - 26 * (as - 0.0185) ** 2)) * smooth(0.0092, 0.0074, Math.abs(as - 0.0178)) * smooth(0.021, 0.027, f) * onHead;
    const mouth = Math.max(smooth(0.0011, 0.0004, as) * smooth(-0.007, -0.009, u) * smooth(-0.0175, -0.0155, u), smooth(0.0012, 0.0005, Math.abs(u + 0.0155 + 22 * (as - 0.006) ** 2)) * smooth(0.0125, 0.011, as)) * smooth(0.03, 0.036, f) * onHead;
    mix([0.46, 0.2, 0.165], nose); mix([0.045, 0.024, 0.015], Math.max(lid, mouth * 0.8));
    const bare = Math.max(nose, lid * 0.8, mouth * 0.6);
    const len = (lerp(0.0115, 0.0036, Math.max(onHead * lerp(1, 0.55, smooth(0.005, -0.03, f)), paw * 0.9, smooth(0.024, 0.012, y) * 0.5)) + tail * 0.0035) * (1 - 0.97 * bare);
    col.push(c[0], c[1], c[2], len);
    // Hair lies from head to tail, a little down the flanks, and back from the nose.
    let q: P = norm([Math.sin(a * rad), -0.55, -Math.cos(a * rad)]);
    if (tail) q = norm([Math.sin(a * rad), 0.05, -Math.cos(a * rad)]);
    q = norm([lerp(q[0], -F[0] + S[0] * s * 14, onHead), lerp(q[1], 0.12, onHead), lerp(q[2], -F[2] + S[2] * s * 14, onHead)]);
    comb.push(...q);
    rig.push((1 - onHead) * (1 - tail) * smooth(-40, 60, a) * smooth(215, 130, a) * smooth(0.01, 0.06, y), 0, 0, tail * smooth(-118, -152, a));
  }
  // Ears: cupped, thin, turned a little outward, furred outside and bare pink within.
  const put = (p: P, q: P, c: P, len: number, cb: P, rg: P4, o: number) => { pos.push(...p); nor.push(...q); ao.push(o); col.push(...c, len); comb.push(...cb); rig.push(...rg); return pos.length / 3 - 1; };
  for (const side of [-1, 1]) for (const back of [true, false]) {
    const U = 12, V = 12, turn = 0.55 * side, X: P = [0, 1, 2].map((i) => S[i] * side * Math.cos(0.55) - F[i] * Math.sin(0.55)) as P, Z: P = [0, 1, 2].map((i) => F[i] * Math.cos(0.55) + S[i] * side * Math.sin(0.55)) as P;
    void turn;
    const pt = (u: number, v: number, off: number): P => {
      const e = u * 2 - 1, wide = 0.0178 * Math.pow(Math.max(1 - v, 0), 0.72) * (1 + 0.16 * Math.sin(v * 3.1)), cup = 0.0092 * (1 - e * e) * (1 - v * 0.75), lean = 0.0105 * v + 0.0035 * e * (1 - v);
      const b = hd(-0.01, 0.0215 + v * 0.041, side * (0.0232 + lean * 0.75));
      return [0, 1, 2].map((i) => b[i] + X[i] * e * wide - Z[i] * (cup + off + v * 0.004)) as P;
    };
    const base = pos.length / 3, tk = back ? 0.0013 : 0;
    for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) {
      const u = i / U, v = j / V, p = pt(u, v, tk), du = pt(Math.min(1, u + 0.02), v, tk).map((k, q) => k - pt(Math.max(0, u - 0.02), v, tk)[q]), dv = pt(u, Math.min(0.98, v + 0.02), tk).map((k, q) => k - pt(u, Math.max(0, Math.min(0.98, v + 0.02) - 0.04), tk)[q]);
      let nn = norm([du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]]);
      const facing = nn[0] * Z[0] + nn[1] * Z[1] + nn[2] * Z[2];
      if ((facing > 0) === back) nn = [-nn[0], -nn[1], -nn[2]];
      const rim = smooth(0.7, 1, Math.abs(u * 2 - 1)), tone: P = back ? [lerp(GINGER[0], DARK[0], 0.35 + v * 0.3), lerp(GINGER[1], DARK[1], 0.35 + v * 0.3), lerp(GINGER[2], DARK[2], 0.35 + v * 0.3)] : [lerp(0.5, PALE[0], rim), lerp(0.27, PALE[1], rim), lerp(0.205, PALE[2], rim)];
      put(p, nn, tone, back ? 0.0022 : 0.0003 + 0.0035 * rim * (1 - v) + 0.003 * smooth(0.35, 0, v), back ? [UPW[0], UPW[1], UPW[2]] : norm([X[0] * (0.5 - u) + UPW[0], UPW[1], X[2] * (0.5 - u) + UPW[2]]), [0, side < 0 ? v : 0, side > 0 ? v : 0, 0], back ? 0.55 + 0.45 * v : 0.3 + 0.7 * Math.max(v, rim * 0.6));
    }
    for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
      const a = base + j * (U + 1) + i, b = a + 1, c = a + U + 1, d = c + 1, A = pos.slice(a * 3, a * 3 + 3), B = pos.slice(b * 3, b * 3 + 3), C = pos.slice(c * 3, c * 3 + 3), N = nor.slice(a * 3, a * 3 + 3);
      const g = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])];
      if (g[0] * N[0] + g[1] * N[1] + g[2] * N[2] > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  // Whiskers, and a few longer hairs over the eyes: slim tapering three-sided stalks that sag.
  const r = new Rng(5);
  for (const side of [-1, 1]) for (let k = 0; k < 10; k++) {
    const brow = k > 7, root = brow ? hd(0.022, 0.014, side * (0.014 + 0.004 * (k - 8))) : hd(0.034 - 0.0022 * (k % 4), -0.0075 - 0.0032 * Math.floor(k / 4), side * 0.0165), L = brow ? 0.022 : r.range(0.034, 0.048), out = brow ? 0.5 : 1, fw = brow ? 0.5 : r.range(-0.15, 0.35), up = brow ? 0.9 : r.range(-0.12, 0.25);
    const d = norm([0, 1, 2].map((i) => S[i] * side * out + F[i] * fw + UPW[i] * up) as P);
    const ring: number[][] = [];
    for (let j = 0; j <= 5; j++) {
      const t = j / 5, w = 0.00022 * (1 - t * 0.8), c: P = [root[0] + d[0] * L * t, root[1] + d[1] * L * t - 0.006 * t * t, root[2] + d[2] * L * t];
      ring.push([0, 1, 2].map((q) => { const an = q * 2.0944, o: P = [Math.cos(an) * d[2], Math.sin(an), -Math.cos(an) * d[0]]; return put([c[0] + o[0] * w, c[1] + o[1] * w, c[2] + o[2] * w], norm(o), [0.75, 0.72, 0.66], 0, d, [0, 0, 0, 0], 1); }));
    }
    for (let j = 0; j < 5; j++) for (let q = 0; q < 3; q++) { const a = ring[j][q], b = ring[j][(q + 1) % 3], c = ring[j + 1][q], e = ring[j + 1][(q + 1) % 3]; idx.push(a, b, c, b, e, c, a, c, b, b, c, e); }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), ao: new Float32Array(ao), idx: new Uint32Array(idx), col: new Float32Array(col), comb: new Float32Array(comb), rig: new Float32Array(rig) };
}
