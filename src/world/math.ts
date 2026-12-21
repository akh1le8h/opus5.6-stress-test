// Small numeric toolkit for the CPU-side generators. No three.js here: workers import it.

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = sat((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Polynomial smooth minimum. */
export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** Deterministic random stream (mulberry32). */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(n: number) { return Math.floor(this.next() * n); }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  /** Normal distribution, mean 0, deviation 1. */
  gauss() {
    const u = Math.max(this.next(), 1e-9);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * this.next());
  }
  pick<T>(a: readonly T[]): T { return a[this.int(a.length)]; }
}

const ih = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return (h ^ (h >>> 16)) >>> 0;
};
/** Hash of an integer cell, 0..1. */
export const cellHash = (x: number, y: number, z: number) => ih(x, y, z) / 4294967296;

const G2 = new Float64Array(512);
for (let i = 0; i < 256; i++) { G2[i * 2] = Math.cos((i / 256) * 6.283185307); G2[i * 2 + 1] = Math.sin((i / 256) * 6.283185307); }

/** 2D gradient noise, about -1..1. */
export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = (ih(xi, yi, seed) & 255) << 1, b = (ih(xi + 1, yi, seed) & 255) << 1;
  const c = (ih(xi, yi + 1, seed) & 255) << 1, d = (ih(xi + 1, yi + 1, seed) & 255) << 1;
  const na = G2[a] * fx + G2[a + 1] * fy, nb = G2[b] * (fx - 1) + G2[b + 1] * fy;
  const nc = G2[c] * fx + G2[c + 1] * (fy - 1), nd = G2[d] * (fx - 1) + G2[d + 1] * (fy - 1);
  const p = na + (nb - na) * u, q = nc + (nd - nc) * u;
  return (p + (q - p) * v) * 1.5;
}

const G3 = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 1, 1, 0, 0, -1, 1, -1, 1, 0, 0, -1, -1];

/** 3D gradient noise, about -1..1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10), w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const hx0 = Math.imul(xi, 374761393), hx1 = Math.imul(xi + 1, 374761393), hy0 = Math.imul(yi, 668265263), hy1 = Math.imul(yi + 1, 668265263);
  const zs = zi + seed * 7919, hz0 = Math.imul(zs, 1274126177), hz1 = Math.imul(zs + 1, 1274126177);
  const gx = fx - 1, gy = fy - 1, gz = fz - 1;
  const a = lerp(lerp(corner(hx0 ^ hy0 ^ hz0, fx, fy, fz), corner(hx1 ^ hy0 ^ hz0, gx, fy, fz), u), lerp(corner(hx0 ^ hy1 ^ hz0, fx, gy, fz), corner(hx1 ^ hy1 ^ hz0, gx, gy, fz), u), v);
  const b = lerp(lerp(corner(hx0 ^ hy0 ^ hz1, fx, fy, gz), corner(hx1 ^ hy0 ^ hz1, gx, fy, gz), u), lerp(corner(hx0 ^ hy1 ^ hz1, fx, gy, gz), corner(hx1 ^ hy1 ^ hz1, gx, gy, gz), u), v);
  return lerp(a, b, w);
}
function corner(h: number, x: number, y: number, z: number): number {
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  const k = ((h ^ (h >>> 16)) & 15) * 3;
  return G3[k] * x + G3[k + 1] * y + G3[k + 2] * z;
}

export function fbm2(x: number, y: number, oct: number, seed = 0, gain = 0.5): number {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, seed + i * 17);
    n += a; a *= gain;
    // Rotate each octave so lattice directions never line up.
    const nx = 1.62 * x + 1.18 * y; y = -1.18 * x + 1.62 * y; x = nx;
  }
  return s / n;
}

export function ridged2(x: number, y: number, oct: number, seed = 0, gain = 0.5): number {
  let a = 1, s = 0, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(noise2(x, y, seed + i * 17));
    v *= v;
    s += a * v * w; n += a; a *= gain;
    w = sat(v * 1.6);
    const nx = 1.62 * x + 1.18 * y; y = -1.18 * x + 1.62 * y; x = nx;
  }
  return s / n;
}

export function fbm3(x: number, y: number, z: number, oct: number, seed = 0, gain = 0.5): number {
  let a = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise3(x, y, z, seed + i * 13);
    n += a; a *= gain; x = x * 2.03 + 11.7; y = y * 2.03 + 5.3; z = z * 2.03 - 7.1;
  }
  return s / n;
}

/** Signed distance to a closed polygon (positive inside) and the third component interpolated along the nearest edge. */
export function polySdf(px: number, pz: number, poly: readonly (readonly number[])[], out: { d: number; w: number }) {
  let best = 1e18, w = 0, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], az = poly[j][1], bx = poly[i][0], bz = poly[i][1];
    const ex = bx - ax, ez = bz - az, qx = px - ax, qz = pz - az;
    const t = sat((qx * ex + qz * ez) / (ex * ex + ez * ez));
    const dx = qx - ex * t, dz = qz - ez * t, d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; w = poly[j].length > 2 ? lerp(poly[j][2], poly[i][2], t) : 0; }
    if (az > pz !== bz > pz && px < (ex * (pz - az)) / ez + ax) inside = !inside;
  }
  out.d = inside ? Math.sqrt(best) : -Math.sqrt(best);
  out.w = w;
}

/** Closed Catmull-Rom resampling, so hand-placed outlines have no corners. */
export function smoothClosed(poly: readonly (readonly number[])[], per: number): number[][] {
  const n = poly.length, dim = poly[0].length, out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i + n - 1) % n], p1 = poly[i], p2 = poly[(i + 1) % n], p3 = poly[(i + 2) % n];
    for (let k = 0; k < per; k++) out.push(crPoint(p0, p1, p2, p3, k / per, dim));
  }
  return out;
}

/** Open Catmull-Rom resampling with a maximum step length. */
export function smoothOpen(pts: readonly (readonly number[])[], step: number): number[][] {
  const n = pts.length, dim = pts[0].length, out: number[][] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, n - 1)];
    const k = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < k; j++) out.push(crPoint(p0, p1, p2, p3, j / k, dim));
  }
  out.push([...pts[n - 1]]);
  return out;
}

function crPoint(p0: readonly number[], p1: readonly number[], p2: readonly number[], p3: readonly number[], t: number, dim: number) {
  const r: number[] = [];
  for (let c = 0; c < dim; c++) {
    r.push(0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t * t * t));
  }
  return r;
}

/** Distance to an open polyline; also returns the arc parameter (0..1) and components 2.. at the nearest point. */
export function lineDist(px: number, pz: number, pts: readonly (readonly number[])[], out: { d: number; t: number; v: number[]; side: number }) {
  let best = 1e18, bi = 0, bt = 0, side = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], ex = pts[i + 1][0] - ax, ez = pts[i + 1][1] - az, qx = px - ax, qz = pz - az;
    const t = sat((qx * ex + qz * ez) / (ex * ex + ez * ez + 1e-9));
    const dx = qx - ex * t, dz = qz - ez * t, d2 = dx * dx + dz * dz;
    if (d2 < best) { best = d2; bi = i; bt = t; side = ex * qz - ez * qx > 0 ? 1 : -1; }
  }
  out.d = Math.sqrt(best);
  out.t = (bi + bt) / (pts.length - 1);
  out.side = side;
  const a = pts[bi], b = pts[bi + 1];
  out.v = [];
  for (let c = 2; c < a.length; c++) out.v.push(lerp(a[c], b[c], bt));
}

/** Thin-plate spline through scattered (x, z, h) points. */
export function thinPlate(pts: readonly (readonly number[])[], stiffness = 0): (x: number, z: number) => number {
  const n = pts.length, m = n + 3, S = 0.01;
  const A = Array.from({ length: m }, () => new Float64Array(m + 1));
  const phi = (r2: number) => (r2 < 1e-12 ? 0 : 0.5 * r2 * Math.log(r2));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = phi(((pts[i][0] - pts[j][0]) * S) ** 2 + ((pts[i][1] - pts[j][1]) * S) ** 2);
    A[i][i] += stiffness;
    A[i][n] = A[n][i] = 1; A[i][n + 1] = A[n + 1][i] = pts[i][0] * S; A[i][n + 2] = A[n + 2][i] = pts[i][1] * S;
    A[i][m] = pts[i][2];
  }
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      if (f) for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k];
    }
  }
  const w = A.map((row, i) => row[m] / row[i]);
  return (x, z) => {
    let s = w[n] + w[n + 1] * x * S + w[n + 2] * z * S;
    for (let i = 0; i < n; i++) s += w[i] * phi(((x - pts[i][0]) * S) ** 2 + ((z - pts[i][1]) * S) ** 2);
    return s;
  };
}
