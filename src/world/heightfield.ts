// Builds the island's heightfield and surface masks from the layout. Runs in a worker.
import { BASIN, BEACH_RANGE, COAST, FALL, FOREST, HRES, PATHS, POOL, STACKS, STREAM_DOWN, STREAM_UP, UPLAND, WORLD } from './layout';
import { clamp, fbm2, lerp, lineDist, noise2, polySdf, ridged2, Rng, sat, smooth, smoothClosed, smoothOpen, thinPlate } from './math';

export const MRES = 1024;

export interface StreamPoint { x: number; z: number; y: number; w: number; depth: number }

export interface HeightfieldData {
  /** HRES x HRES heights, row = z, column = x. */
  h: Float32Array;
  /** MRES x MRES RGBA: sand, forest floor, path, pebbles. */
  maskA: Uint8Array;
  /** MRES x MRES RGBA: grass density, dryness, moisture, bare rock. */
  maskB: Uint8Array;
  streamUp: StreamPoint[];
  streamDown: StreamPoint[];
}

/** Bilinear read of a square grid that spans the world. */
export function sampleGrid(g: Float32Array, res: number, x: number, z: number): number {
  const u = clamp(((x + WORLD / 2) / WORLD) * res - 0.5, 0, res - 1.001);
  const v = clamp(((z + WORLD / 2) / WORLD) * res - 0.5, 0, res - 1.001);
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, o = j * res + i;
  return lerp(lerp(g[o], g[o + 1], fu), lerp(g[o + res], g[o + res + 1], fu), fv);
}

const at = (i: number, res: number) => ((i + 0.5) / res) * WORLD - WORLD / 2;

/** Depth below sea level of the cove floor, by distance from the waterline. */
const coveDepth = (d: number) => 0.075 * Math.min(d, 14) + 0.052 * clamp(d - 14, 0, 46) + 0.075 * clamp(d - 60, 0, 70) + 0.03 * Math.max(d - 130, 0);

/** Beach height by distance inland: swash slope, berm, back beach, then up to the pool. */
const beachRise = (d: number) =>
  0.088 * Math.min(d, 13) + 0.045 * clamp(d - 13, 0, 12) + 0.018 * clamp(d - 25, 0, 12) + 0.062 * clamp(d - 37, 0, 24) + 0.02 * Math.max(d - 61, 0);

interface Fields { C: number; cd: Float32Array; cw: Float32Array; bd: Float32Array; bw: Float32Array; ld: Float32Array; up: Float32Array; fd: Float32Array }
let fields: Fields | null = null;

/** Distance fields and the upland spline on a coarser grid; sampled at warped positions by `shape`. */
function prepare(): Fields {
  if (fields) return fields;
  const coast = smoothClosed(COAST, 5), basin = smoothClosed(BASIN, 5), forest = smoothClosed(FOREST, 5);
  const beachLine = smoothOpen(COAST.slice(BEACH_RANGE[0], BEACH_RANGE[1]).map(([x, z]) => [x, z]), 4);
  const upland = thinPlate(UPLAND, 0.0004);
  const C = 384;
  const g = () => new Float32Array(C * C);
  const f: Fields = { C, cd: g(), cw: g(), bd: g(), bw: g(), ld: g(), up: g(), fd: g() };
  const o = { d: 0, w: 0 }, L = { d: 0, t: 0, v: [] as number[], side: 1 };
  const T = 96, tp = new Float32Array(T * T);
  for (let j = 0, k = 0; j < T; j++) for (let i = 0; i < T; i++, k++) tp[k] = upland(at(i, T), at(j, T));
  for (let j = 0, k = 0; j < C; j++) for (let i = 0; i < C; i++, k++) {
    const x = at(i, C), z = at(j, C);
    polySdf(x, z, coast, o); f.cd[k] = o.d; f.cw[k] = o.w;
    polySdf(x, z, basin, o); f.bd[k] = o.d; f.bw[k] = o.w;
    polySdf(x, z, forest, o); f.fd[k] = o.d;
    lineDist(x, z, beachLine, L); f.ld[k] = L.d;
    f.up[k] = cubicGrid(tp, T, x, z);
  }
  return (fields = f);
}

/** Ground height before erosion and carving. */
function shape(x: number, z: number): number {
  const { C, cd, cw, bd, bw, ld, up } = prepare();
    const n1 = fbm2(x / 41, z / 41, 3, 3), n2 = fbm2(x / 41 + 40, z / 41, 3, 5);
    const c0 = sampleGrid(cw, C, x, z), b0 = sampleGrid(bw, C, x, z);
    const ragC = 1 - 0.8 * smooth(9, 26, c0), ragB = 1 - 0.75 * smooth(8, 22, b0);
    const s1 = noise2(x / 9.5, z / 9.5, 21) + 0.5 * noise2(x / 4.2, z / 4.2, 23), s2 = noise2(x / 9.5, z / 9.5, 22) + 0.5 * noise2(x / 4.2, z / 4.2, 24);
    // The plateau edge is exact at the lip of the fall.
    const pin = smooth(5, 15, Math.hypot(x - FALL.x, z - FALL.z));
    const wx = n1 * 8.5 * pin, wz = n2 * 8.5 * pin;
    const cx = x + (wx + s1 * 1.5) * ragC, cz = z + (wz + s2 * 1.5) * ragC;
    const d = sampleGrid(cd, C, cx, cz), w = sampleGrid(cw, C, cx, cz);
    const bx = x + (wx * 0.45 + s1 * 1.1 * pin) * ragB, bz = z + (wz * 0.45 + s2 * 1.1 * pin) * ragB;
    const b = sampleGrid(bd, C, bx, bz), bwd = sampleGrid(bw, C, bx, bz);

    let U = sampleGrid(up, C, x, z) + fbm2(x / 46, z / 46, 2, 31) * 1.5 + noise2(x / 15, z / 15, 33) * 0.42;
    U += ridged2(x / 60, z / 60, 3, 35) * 1.8 - 1.1;
    U += noise2(x / 5.2, z / 5.2, 37) * 0.13 + noise2(x / 2.1, z / 2.1, 38) * 0.05;

    // Low ground: beach profile measured from the beach's own waterline.
    const seaward = d < 0 ? 1 : 0;
    const bl = sampleGrid(ld, C, x + wx * 0.3, z + wz * 0.3);
    const cusp = Math.sin((z * 0.95 + x * 0.3) * 0.31 + n1 * 3) * 0.075 * smooth(16, 2, bl);
    let B = seaward ? -coveDepth(bl) : beachRise(Math.min(bl, d + 40));
    B += cusp + noise2(x / 13, z / 13, 41) * 0.1 * smooth(0, 14, bl) + noise2(x / 1.7, z / 1.7, 43) * 0.014;
    if (seaward) B += (fbm2(x / 19, z / 19, 3, 44) * 0.55 + noise2(x / 3, z / 3, 45) * 0.06) * smooth(8, 40, bl);
    // Dune hummocks at the back of the beach.
    const dune = smooth(29, 37, bl) * smooth(56, 44, bl) * (1 - seaward);
    B += dune * (0.35 + 0.75 * sat(fbm2(x / 9, z / 9, 3, 47) + 0.35)) * smooth(20, 34, Math.hypot(x - POOL.x, z - POOL.z));

    const m = smooth(-bwd * 0.5, bwd * 0.5, b);
    // Open coast: the seabed falls away from the cliff foot.
    const out = Math.max(-d, 0);
    const floor = -(2.1 + 3.4 * smooth(0, 26, out) + 6.5 * smooth(20, 110, out)) + fbm2(x / 23, z / 23, 3, 51) * 1.1;
    const outer = lerp(floor, U, smooth(-0.6, w, d));
    return lerp(outer, B, m);
}

/** Rows `from`..`to` of the uneroded heightfield. */
export function shapeRows(from: number, to: number): Float32Array {
  const h = new Float32Array((to - from) * HRES);
  for (let j = from, k = 0; j < to; j++) for (let i = 0; i < HRES; i++, k++) h[k] = shape(at(i, HRES), at(j, HRES));
  return h;
}

/** Erodes and carves a complete heightfield and derives the surface masks. */
export function finishHeightfield(h: Float32Array): HeightfieldData {
  const { C, cd, bd, ld, fd } = prepare();
  const E = 1024;
  const e = new Float32Array(E * E);
  for (let j = 0, k = 0; j < E; j++) for (let i = 0; i < E; i++, k++) {
    const o = j * 2 * HRES + i * 2;
    e[k] = (h[o] + h[o + 1] + h[o + HRES] + h[o + HRES + 1]) * 0.25;
  }
  // 1 = erodes freely, 0 = protected. Cliffs get their shape from the rock mesh instead.
  const keep = new Float32Array(E * E);
  for (let j = 0, k = 0; j < E; j++) for (let i = 0; i < E; i++, k++) {
    if (e[k] < 1.5) continue;
    const x = at(i, E), z = at(j, E);
    keep[k] = smooth(1.5, 5, e[k]) * smooth(9, 38, sampleGrid(cd, C, x, z)) * smooth(2, -14, sampleGrid(bd, C, x, z)) * smooth(5, 16, Math.hypot(x + 88, z + 28));
  }
  const before = e.slice();
  erode(e, keep, E, 260000);
  thermal(e, keep, E, 6);
  for (let k = 0; k < e.length; k++) before[k] = e[k] - before[k];
  for (let j = 0, k = 0; j < HRES; j++) for (let i = 0; i < HRES; i++, k++) {
    // Only the eroded part of the island changes.
    if (keep[(j >> 1) * E + (i >> 1)] > 0) h[k] += cubicGrid(before, E, at(i, HRES), at(j, HRES));
  }

  // ---- sea stacks: low bases, the rock mesh supplies the shape ---------------------------
  for (const [sx, sz, r, top] of STACKS) {
    each(h, sx, sz, r * 2.6, (k, x, z) => {
      const q = Math.hypot(x - sx, z - sz) / r;
      h[k] = Math.max(h[k], lerp(h[k], Math.min(top * 0.6, h[k] + 5), smooth(1.9, 0.5, q + 0.25 * noise2(x / 3, z / 3, 61))));
    });
  }

  carvePool(h);
  const streamUp = carveStream(h, STREAM_UP, FALL.top, 1.5, 0.55);
  const streamDown = carveStream(h, STREAM_DOWN, POOL.level - 0.06, 1.7, 0.3);
  carvePaths(h);
  const { maskA, maskB } = buildMasks(h, { bd, ld, fd, cd, C }, streamUp, streamDown);
  return { h, maskA, maskB, streamUp, streamDown };
}

/** Catmull-Rom read of a square grid that spans the world. */
function cubicGrid(g: Float32Array, res: number, x: number, z: number): number {
  const u = clamp(((x + WORLD / 2) / WORLD) * res - 0.5, 1, res - 2.001), v = clamp(((z + WORLD / 2) / WORLD) * res - 0.5, 1, res - 2.001);
  const i = Math.floor(u), j = Math.floor(v), t = u - i, s = v - j;
  const cr = (a: number, b: number, c: number, d: number, f: number) => b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  const row = (q: number) => { const o = q * res + i; return cr(g[o - 1], g[o], g[o + 1], g[o + 2], t); };
  return cr(row(j - 1), row(j), row(j + 1), row(j + 2), s);
}

/** Visits the full-resolution texels within `r` of a point. */
function each(h: Float32Array, cx: number, cz: number, r: number, f: (k: number, x: number, z: number) => void) {
  const s = HRES / WORLD;
  const i0 = Math.max(0, Math.floor((cx - r + WORLD / 2) * s)), i1 = Math.min(HRES - 1, Math.ceil((cx + r + WORLD / 2) * s));
  const j0 = Math.max(0, Math.floor((cz - r + WORLD / 2) * s)), j1 = Math.min(HRES - 1, Math.ceil((cz + r + WORLD / 2) * s));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * HRES + i, at(i, HRES), at(j, HRES));
  void h;
}

/** Hydraulic erosion with water droplets. */
function erode(h: Float32Array, keep: Float32Array, n: number, drops: number) {
  const rng = new Rng(20261222), R = 3;
  const bo: number[] = [], bwgt: number[] = [];
  let sum = 0;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const d = Math.hypot(x, y);
    if (d < R) { bo.push(y * n + x); bwgt.push(R - d); sum += R - d; }
  }
  for (let i = 0; i < bwgt.length; i++) bwgt[i] /= sum;
  for (let k = 0; k < drops; k++) {
    let x = rng.range(R + 1, n - R - 2), y = rng.range(R + 1, n - R - 2);
    if (keep[Math.floor(y) * n + Math.floor(x)] < 0.02) continue;
    let dx = 0, dy = 0, vel = 1, water = 1, sed = 0;
    for (let s = 0; s < 64; s++) {
      const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, o = j * n + i;
      const a = h[o], b = h[o + 1], c = h[o + n], d = h[o + n + 1];
      const gx = (b - a) * (1 - fy) + (d - c) * fy, gy = (c - a) * (1 - fx) + (d - b) * fx;
      const h0 = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
      dx = dx * 0.12 - gx * 0.88; dy = dy * 0.12 - gy * 0.88;
      const l = Math.hypot(dx, dy);
      if (l < 1e-6) break;
      dx /= l; dy /= l; x += dx; y += dy;
      if (x < R + 1 || y < R + 1 || x > n - R - 2 || y > n - R - 2) break;
      const i1 = Math.floor(x), j1 = Math.floor(y), f1 = x - i1, g1 = y - j1, o1 = j1 * n + i1;
      const h1 = (h[o1] * (1 - f1) + h[o1 + 1] * f1) * (1 - g1) + (h[o1 + n] * (1 - f1) + h[o1 + n + 1] * f1) * g1;
      const dh = h1 - h0;
      const cap = Math.max(-dh, 0.012) * vel * water * 2.1;
      const kp = keep[o];
      if (sed > cap || dh > 0) {
        const q = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.28;
        sed -= q;
        h[o] += q * (1 - fx) * (1 - fy) * kp; h[o + 1] += q * fx * (1 - fy) * kp; h[o + n] += q * (1 - fx) * fy * kp; h[o + n + 1] += q * fx * fy * kp;
      } else {
        const q = Math.min((cap - sed) * 0.26, -dh);
        for (let b2 = 0; b2 < bo.length; b2++) h[o + bo[b2]] -= q * bwgt[b2] * kp;
        sed += q;
      }
      vel = Math.sqrt(Math.max(0, vel * vel - dh * 3.2));
      water *= 0.982;
      if (kp < 0.02) break;
    }
  }
}

/** Slumps slopes steeper than soil can hold (rock faces are protected by their steepness). */
function thermal(h: Float32Array, keep: Float32Array, n: number, iters: number) {
  const talus = 0.62 * (WORLD / n);
  for (let it = 0; it < iters; it++) for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const o = j * n + i;
    if (keep[o] < 0.1) continue;
    for (const d of [1, -1, n, -n]) {
      const s = h[o] - h[o + d];
      if (s > talus && s < talus * 2.2) { const q = (s - talus) * 0.18 * keep[o]; h[o] -= q; h[o + d] += q; }
    }
  }
}

function carvePool(h: Float32Array) {
  const { x: px, z: pz, r, level, depth } = POOL;
  each(h, px, pz, r + 9, (k, x, z) => {
    const dx = x - px, dz = z - pz, a = Math.atan2(dz, dx), d = Math.hypot(dx, dz);
    const rr = r * (1 + 0.1 * noise2(Math.cos(a) * 1.7 + 9, Math.sin(a) * 1.7, 71) + 0.05 * noise2(Math.cos(a) * 5, Math.sin(a) * 5, 72));
    const q = d / rr;
    // Rim: gravelly lip just above the water, except where the outflow leaves.
    const rim = level + 0.16 + 0.5 * smooth(1, 1.6, q) + 0.12 * noise2(x / 2.1, z / 2.1, 73);
    if (q > 0.9 && h[k] < rim) h[k] = lerp(h[k], rim, smooth(1.95, 1.25, q));
    // Bowl, deepest under the fall.
    const fx = x - (px - 3.6), fz = z - (pz - 2.8);
    const plunge = Math.exp(-(fx * fx + fz * fz) / 15);
    const bowl = level + 0.1 - (depth * 0.62 * Math.pow(smooth(1.02, 0.25, q), 0.85) + depth * 0.42 * plunge) + 0.09 * noise2(x / 1.4, z / 1.4, 74) * smooth(1.1, 0.8, q);
    if (q < 1.12) h[k] = lerp(h[k], bowl, smooth(1.12, 0.96, q));
  });
}

function carveStream(h: Float32Array, line: [number, number, number, number][], endOrStart: number, bank: number, cut: number): StreamPoint[] {
  const pts = smoothOpen(line, 1.0);
  const down = line === (STREAM_DOWN as unknown);
  // Water level follows the ground but never runs uphill.
  const y = pts.map(([x, z]) => sampleGrid(h, HRES, x, z) - cut * 0.55);
  if (down) y[0] = endOrStart; else y[y.length - 1] = endOrStart;
  for (let i = 1; i < y.length; i++) y[i] = Math.min(y[i], y[i - 1] - 0.004);
  if (!down) for (let i = y.length - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] + 0.006);
  for (let it = 0; it < 6; it++) for (let i = 1; i < y.length - 1; i++) y[i] = y[i] * 0.5 + (y[i - 1] + y[i + 1]) * 0.25;
  if (down) for (let i = 1; i < y.length; i++) y[i] = Math.min(y[i], y[i - 1] - 0.003);
  const full = pts.map((p, i) => [p[0], p[1], y[i], p[2], p[3]]);
  const L = { d: 0, t: 0, v: [] as number[], side: 1 };
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of full) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = Math.max(x1 - x0, z1 - z0) / 2 + 9;
  each(h, cx, cz, R, (k, x, z) => {
    if (x < x0 - 8 || x > x1 + 8 || z < z0 - 8 || z > z1 + 8) return;
    lineDist(x, z, full, L);
    const [lv, hw, dep] = L.v, wob = 1 + 0.28 * noise2(x / 1.9, z / 1.9, 81);
    const q = L.d / (hw * wob);
    if (q > 1 + bank * 1.6) return;
    const bed = lv - dep * (1 - Math.min(q * q, 1)) * (1 + 0.5 * noise2(x / 0.9, z / 0.9, 82));
    const wall = lv + (q - 1) * hw * 0.42;
    const target = q < 1 ? bed : wall;
    const f = smooth(1 + bank * 1.6, 1, q);
    h[k] = q < 1 ? target : lerp(h[k], Math.min(h[k], target), f);
    // Where the ground would sit below the water, raise the bank so the stream has sides.
    if (q >= 1 && q < 1.7 && h[k] < lv + 0.05) h[k] = lerp(h[k], lv + 0.05, smooth(1.7, 1.05, q));
  });
  return full.map((p) => ({ x: p[0], z: p[1], y: p[2], w: p[3], depth: p[4] }));
}

function carvePaths(h: Float32Array) {
  const L = { d: 0, t: 0, v: [] as number[], side: 1 };
  for (const line of PATHS) {
    const pts = smoothOpen(line, 1.5);
    const y = pts.map(([x, z]) => sampleGrid(h, HRES, x, z));
    for (let it = 0; it < 14; it++) for (let i = 1; i < y.length - 1; i++) y[i] = y[i] * 0.5 + (y[i - 1] + y[i + 1]) * 0.25;
    const full = pts.map((p, i) => [p[0], p[1], y[i]]);
    // Process in short pieces so each only touches nearby texels.
    for (let s = 0; s < full.length - 1; s += 8) {
      const seg = full.slice(s, s + 9);
      const mx = seg.reduce((a, p) => a + p[0], 0) / seg.length, mz = seg.reduce((a, p) => a + p[1], 0) / seg.length;
      each(h, mx, mz, 10, (k, x, z) => {
        lineDist(x, z, seg, L);
        if (L.d > 2.6 || (L.t <= 0 && s > 0) || L.t >= 1) return;
        const dd = L.d + 0.3 * noise2(x / 1.6, z / 1.6, 91);
        h[k] = lerp(h[k], L.v[0] - 0.07 + 0.03 * noise2(x / 0.8, z / 0.8, 92), 0.85 * smooth(2.5, 0.5, dd));
      });
    }
  }
}

function buildMasks(
  h: Float32Array,
  g: { bd: Float32Array; ld: Float32Array; fd: Float32Array; cd: Float32Array; C: number },
  su: StreamPoint[], sd: StreamPoint[],
) {
  const A = new Uint8Array(MRES * MRES * 4), B = new Uint8Array(MRES * MRES * 4);
  const L = { d: 0, t: 0, v: [] as number[], side: 1 };
  const lineMask = (lines: number[][][], reach: number, f: (d: number, v: number[]) => number) => {
    const m = new Float32Array(MRES * MRES), s = MRES / WORLD;
    for (const pts of lines) for (let i = 0; i < pts.length - 1; i += 6) {
      const seg = pts.slice(i, i + 7);
      const xs = seg.map((p) => p[0]), zs = seg.map((p) => p[1]);
      const i0 = Math.max(0, Math.floor((Math.min(...xs) - reach + WORLD / 2) * s)), i1 = Math.min(MRES - 1, Math.ceil((Math.max(...xs) + reach + WORLD / 2) * s));
      const j0 = Math.max(0, Math.floor((Math.min(...zs) - reach + WORLD / 2) * s)), j1 = Math.min(MRES - 1, Math.ceil((Math.max(...zs) + reach + WORLD / 2) * s));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        lineDist(at(k, MRES), at(j, MRES), seg, L);
        if (L.d < reach) { const o = j * MRES + k; m[o] = Math.max(m[o], f(L.d, L.v)); }
      }
    }
    return m;
  };
  const paths = lineMask(PATHS.map((p) => smoothOpen(p, 1.5)), 3, (d) => smooth(1.5, 0.35, d));
  const streams = [su, sd].map((s) => s.map((p) => [p.x, p.z, p.w]));
  const bed = lineMask(streams, 8, (d, v) => smooth(v[0] * 1.9, v[0] * 0.8, d));
  const damp = lineMask(streams, 12, (d, v) => smooth(v[0] + 9, v[0], d));

  const px = WORLD / HRES, step = HRES / MRES;
  for (let j = 0, k = 0; j < MRES; j++) for (let i = 0; i < MRES; i++, k++) {
    const x = at(i, MRES), z = at(j, MRES);
    const c = clamp(Math.floor((j + 0.5) * step), 2, HRES - 3) * HRES + clamp(Math.floor((i + 0.5) * step), 2, HRES - 3);
    const y = h[c];
    const slope = Math.hypot(h[c + 2] - h[c - 2], h[c + 2 * HRES] - h[c - 2 * HRES]) / (4 * px);
    const inBasin = smooth(-3, 5, sampleGrid(g.bd, g.C, x, z));
    const bl = sampleGrid(g.ld, g.C, x, z);
    const inland = sampleGrid(g.cd, g.C, x, z);
    const n = fbm2(x / 11, z / 11, 3, 101), n2 = noise2(x / 3.1, z / 3.1, 103);
    const pd = Math.hypot(x - POOL.x, z - POOL.z) / POOL.r;

    // Sand: the beach and everything under water in the cove.
    let sand = inBasin * (y < 0.4 ? 1 : smooth(48, 37, bl + n * 9 + n2 * 2)) * smooth(0.75, 0.45, slope);
    if (y < -0.5) sand = Math.max(sand, smooth(0.8, 0.5, slope) * 0.9);
    let peb = Math.max(bed[k], smooth(1.45, 1.05, pd + n2 * 0.08));
    peb *= 1 - 0.9 * smooth(30, 18, bl);
    sand *= 1 - peb;
    const woods = smooth(-7, 6, sampleGrid(g.fd, g.C, x, z) + n * 9);
    const rock = smooth(0.85, 1.25, slope + n * 0.12);
    const wet = Math.max(damp[k], smooth(2.3, 1.1, pd));
    let grass = 1 - Math.max(sand, peb, paths[k], rock);
    grass *= 1 - 0.82 * woods;
    grass *= smooth(0.2, 1.6, y) * smooth(0, 3, inland);
    // Marram grass reaches down over the dunes.
    grass = Math.max(grass, 0.6 * inBasin * smooth(33, 41, bl + n * 6) * smooth(-0.1, 0.35, n2 + n) * (1 - peb) * (1 - paths[k]));
    const dry = sat(0.45 + n * 0.55 + 0.22 * smooth(26, 46, y) - 0.5 * wet);

    A[k * 4] = sat(sand) * 255; A[k * 4 + 1] = woods * 255; A[k * 4 + 2] = paths[k] * 255; A[k * 4 + 3] = peb * 255;
    B[k * 4] = sat(grass) * 255; B[k * 4 + 1] = dry * 255; B[k * 4 + 2] = sat(wet) * 255; B[k * 4 + 3] = rock * 255;
  }
  return { maskA: A, maskB: B };
}
