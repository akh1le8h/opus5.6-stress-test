// The cove's ground: beach profile, eroded bank, hut terrace, scour around rocks, surface masks,
// and a coarse version of the surrounding coast. Runs in the generator workers.
import { FAR, FRES, HRES, HUT, JETTY, PATHS, ROCKS, SHORE, TREE, WORLD } from './layout';
import { clamp, fbm2, lerp, lineDist, noise2, ridged2, sat, smooth, smoothOpen } from './math';

export const MRES = 1024;

export interface HeightfieldData {
  /** HRES x HRES heights, row = z, column = x. */
  h: Float32Array;
  /** MRES x MRES RGBA: sand, trodden path, shingle, strand line. */
  maskA: Uint8Array;
  /** MRES x MRES RGBA: grass density, dryness, bare earth bank, shelter (under tree and hut). */
  maskB: Uint8Array;
  /** FRES x FRES heights of the surroundings. */
  far: Float32Array;
}

/** Bilinear read of a square grid of side `size` centred on the origin. */
export function sampleGrid(g: Float32Array, res: number, x: number, z: number, size = WORLD): number {
  const u = clamp(((x + size / 2) / size) * res - 0.5, 0, res - 1.001);
  const v = clamp(((z + size / 2) / size) * res - 0.5, 0, res - 1.001);
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, o = j * res + i;
  return lerp(lerp(g[o], g[o + 1], fu), lerp(g[o + res], g[o + res + 1], fu), fv);
}

const shore = smoothOpen(SHORE, 2.5).filter((_, i, a) => i === 0 || i === a.length - 1 || Math.hypot(a[i][0], a[i][1]) < 90 || i % 6 === 0);
const shoreNear = shore.filter((p) => Math.hypot(p[0], p[1]) < 110);
const L = { d: 0, t: 0, v: [] as number[], side: 1 };

/** Signed distance to the waterline, positive inland. */
export function shoreDist(x: number, z: number, near: boolean): number {
  lineDist(x, z, near ? shoreNear : shore, L);
  // The line runs north to south with the land on its left-hand (east) side.
  return L.side > 0 ? -L.d : L.d;
}

/** Depth of the sea floor by distance offshore. */
const seaDepth = (d: number) =>
  0.115 * Math.min(d, 3.5) + 0.07 * clamp(d - 3.5, 0, 20) + 0.05 * clamp(d - 23.5, 0, 50) + 0.02 * clamp(d - 73, 0, 400);

/** Position of the bank's foot, by distance inland; it wanders and steps back at the hut. */
const bankFoot = (x: number, z: number) => 11.2 + 1.3 * noise2(z / 11, 3.3, 5) + 0.5 * noise2(x / 3.4, z / 3.4, 6) - 1.2 * smooth(6, 0, Math.abs(z - 17));

/** 0 = crisp eroded bank, 1 = worn down to a ramp (in front of the hut and at the path). */
const ramp = (z: number) => smooth(6.5, 3, Math.abs(z + 9.5));

function coveHeight(x: number, z: number, d: number): number {
  if (d < 0) {
    const o = -d;
    // Low sand bars running along the shore, and a gentle undulation.
    const bar = 0.1 * Math.sin(o * 0.62 + noise2(z / 9, 1.7, 9) * 2.4) * smooth(5, 10, o) * smooth(34, 18, o);
    return -seaDepth(o) + bar + (fbm2(x / 6.5, z / 6.5, 3, 11) * 0.13 + noise2(x / 1.6, z / 1.6, 12) * 0.02) * smooth(1.5, 8, o);
  }
  const cusp = Math.sin(z * 0.62 + noise2(z / 13, 0.4, 14) * 2) * 0.05 * smooth(7, 1, d) * smooth(0, 0.8, d);
  let h = 0.112 * Math.min(d, 3.8) + 0.066 * clamp(d - 3.8, 0, 5) + 0.016 * Math.max(d - 8.8, 0) + cusp;
  // Sand pushed around by feet and wind.
  h += (noise2(x / 1.9, z / 1.9, 15) * 0.03 + noise2(x / 0.62, z / 0.62, 16) * 0.012) * smooth(4.5, 7.5, d);
  const foot = bankFoot(x, z), rp = ramp(z);
  const wide = lerp(0.95 + 0.4 * noise2(x / 2.2, z / 2.2, 17), 6.5, rp);
  const top = 0.68 + 0.16 * noise2(z / 7, 8.1, 18);
  const up = smooth(foot, foot + wide, d);
  h += top * up;
  // The bank's face is broken: slumps, runnels and hanging lumps of turf.
  const face = 4 * up * (1 - up) * (1 - rp);
  if (face > 0.02) h += face * (0.16 * noise2(x / 0.55, z / 0.55, 24) + 0.1 * noise2(x / 0.23, z / 0.23, 25) + 0.12 * (ridged2(x / 0.8, z / 0.8, 2, 26) - 0.5));
  const in_ = Math.max(d - foot - 0.8, 0);
  h += 0.018 * in_ + up * (fbm2(x / 5.5, z / 5.5, 3, 19) * 0.17 + noise2(x / 1.3, z / 1.3, 20) * 0.028);
  // The land climbs behind the cove and hides whatever is beyond.
  h += 0.115 * Math.max(x - 19 + 2.5 * noise2(z / 14, 5.5, 21), 0) + 0.004 * Math.max(x - 24, 0) ** 2 * smooth(80, 30, x);
  h += 0.07 * Math.max(Math.abs(z) - 24, 0) * smooth(2, 14, d);
  return h;
}

/** Wild coast beyond the cove: steep, broken shores and rolling heath. */
function coastHeight(x: number, z: number, d: number): number {
  if (d < 0) return -seaDepth(-d) - 2.5 * smooth(0, 30, -d) + fbm2(x / 40, z / 40, 2, 31) * 1.2 * smooth(4, 30, -d);
  const cliff = 9 + 15 * sat(ridged2(x / 130, z / 130, 3, 33) * 1.1 - 0.1);
  const hill = 26 * smooth(30, 330, d) * (0.6 + 0.6 * sat(fbm2(x / 210, z / 210, 3, 35) + 0.4));
  return cliff * smooth(1.5, 24 + 10 * noise2(x / 60, z / 60, 36), d + 3 * noise2(x / 14, z / 14, 37)) + hill + fbm2(x / 33, z / 33, 4, 38) * 2.6 * smooth(4, 40, d);
}

/** Ground height anywhere, before local shaping. */
export function baseHeight(x: number, z: number, near: boolean): number {
  const d = shoreDist(x, z, near);
  const w = near ? smooth(50, 84, Math.hypot(x * 0.7, z)) : smooth(50, 84, Math.hypot(x * 0.7, z));
  if (w <= 0) return coveHeight(x, z, d);
  if (w >= 1) return coastHeight(x, z, d);
  return lerp(coveHeight(x, z, d), coastHeight(x, z, d), w);
}

const paths = PATHS.map((p) => smoothOpen(p, 0.6));
const P = { d: 0, t: 0, v: [] as number[], side: 1 };
function pathDist(x: number, z: number): number {
  let best = 1e9;
  for (const p of paths) { lineDist(x, z, p, P); best = Math.min(best, P.d); }
  return best;
}

/** Distance outside the hut and porch footprint (negative inside). */
export function hutDist(x: number, z: number): number {
  const c = Math.cos(HUT.yaw), s = Math.sin(HUT.yaw), dx = x - HUT.x, dz = z - HUT.z;
  const lx = c * dx - s * dz + HUT.porch / 2, lz = s * dx + c * dz;
  const qx = Math.abs(lx) - (HUT.w + HUT.porch) / 2, qz = Math.abs(lz) - HUT.d / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

export function detailed(x: number, z: number): number {
  let h = baseHeight(x, z, true);
  if (Math.abs(x) > 40 || Math.abs(z) > 40) return h;
  // Level ground for the hut.
  const hd = hutDist(x, z);
  if (hd < 4) h = lerp(h, HUT.floor - 0.42 + 0.03 * noise2(x / 1.7, z / 1.7, 41), smooth(3.6, 0.2, hd));
  // Trodden paths, slightly sunk, with softened footprints.
  const pd = pathDist(x, z);
  if (pd < 1.6) h -= smooth(1.1, 0.2, pd) * (0.045 + 0.022 * noise2(x / 0.33, z / 0.33, 43));
  // The tree's roots have held the bank together: it juts out a little here.
  const td = Math.hypot((x - TREE.x + 0.5) * 0.85, z - TREE.z);
  if (td < 3) h = Math.max(h, lerp(h, 1.62, smooth(2.5, 0.6, td + 0.18 * noise2(x / 0.8, z / 0.8, 45))));
  // Swash digs a moat on the seaward side of every rock and drops sand behind it.
  for (const r of ROCKS) {
    const dx = x - r.x, dz = z - r.z, q = Math.hypot(dx, dz);
    if (q > r.r + 1.6) continue;
    const ring = (q - r.r * 0.92) / 0.42;
    h -= Math.exp(-ring * ring) * 0.085 * smooth(1.6, 0.2, Math.abs(h)) * (0.7 - (0.6 * dx) / Math.max(q, 0.1));
  }
  // Jetty posts scour too, but only a little.
  if (z > -13 && z < -7.5 && x < 0 && x > -17) {
    const t = sat((JETTY.x0 - x) / (JETTY.x0 - JETTY.x1)), cz = lerp(JETTY.z0, JETTY.z1, t);
    h -= 0.03 * smooth(1.1, 0.4, Math.abs(z - cz)) * smooth(-0.1, -0.5, h);
  }
  return h;
}

const at = (i: number, res: number, size: number) => ((i + 0.5) / res) * size - size / 2;

/** Rows `from`..`to` of the detailed heightfield. */
export function shapeRows(from: number, to: number): Float32Array {
  const h = new Float32Array((to - from) * HRES);
  for (let j = from, k = 0; j < to; j++) for (let i = 0; i < HRES; i++, k++) h[k] = detailed(at(i, HRES, WORLD), at(j, HRES, WORLD));
  return h;
}

/** Rows of the coarse surroundings. */
export function farRows(from: number, to: number): Float32Array {
  const h = new Float32Array((to - from) * FRES);
  for (let j = from, k = 0; j < to; j++) for (let i = 0; i < FRES; i++, k++) h[k] = baseHeight(at(i, FRES, FAR), at(j, FRES, FAR), false);
  return h;
}

/** Rows of both mask textures, interleaved: 4 channels of A, then 4 of B. */
export function maskRows(from: number, to: number): { a: Uint8Array; b: Uint8Array } {
  const A = new Uint8Array((to - from) * MRES * 4), B = new Uint8Array((to - from) * MRES * 4);
  for (let j = from, k = 0; j < to; j++) for (let i = 0; i < MRES; i++, k += 4) {
    const x = at(i, MRES, WORLD), z = at(j, MRES, WORLD);
    const d = shoreDist(x, z, true);
    const n = fbm2(x / 2.6, z / 2.6, 3, 61), n2 = noise2(x / 0.7, z / 0.7, 63), big = fbm2(x / 9, z / 9, 2, 65);
    const foot = bankFoot(x, z), rp = ramp(z), hd = hutDist(x, z), pd = pathDist(x, z);
    // Vegetation starts on the bank and thins out into the sand in front of the hut.
    const edge = d - foot - lerp(0.75, 4.6, rp) + n * 0.9 + n2 * 0.35;
    let grass = smooth(-0.35, 0.9, edge);
    const track = smooth(1.05, 0.3, pd + n2 * 0.22);
    grass *= 1 - track;
    grass *= smooth(0.05, 1.3, hd + n * 0.5 + n2 * 0.3);
    // Bare, trampled patches.
    grass *= 1 - 0.55 * smooth(0.25, 0.6, n + big * 0.6);
    const td = Math.hypot(x - TREE.x, z - TREE.z);
    grass *= 0.25 + 0.75 * smooth(0.7, 3.2, td + n * 0.8);
    const pioneers = 0.5 * smooth(foot - 3.2, foot - 0.6, d + n * 1.6) * smooth(0.12, 0.5, n2 * 0.6 + n);
    grass = Math.max(grass, pioneers * (1 - track));
    grass *= smooth(-0.05, 0.4, hd); // nothing grows up through the porch
    for (const r of ROCKS) if (r.x > 2) grass *= smooth(-0.22, 0.12, Math.hypot(x - r.x, z - r.z) - r.r * 0.8 + n2 * 0.1);
    const sand = sat(1 - smooth(-0.1, 1.5, edge) * 0.93);
    // Bare earth where the bank has slumped.
    const scarp = smooth(-0.35, 0.1, d - foot) * smooth(1.55, 0.7, d - foot) * (1 - rp) * smooth(-2, 0, 40 - Math.abs(z));
    // Shingle gathers around the rocks and in drifts at the top of the swash.
    let peb = 0;
    for (const r of ROCKS) { if (r.x > 2.5) continue; const q = Math.hypot(x - r.x, z - r.z) - r.r; if (q < 2.6) peb = Math.max(peb, smooth(1.7 + n * 1.4, 0.15, q) * 0.95); }
    peb = Math.max(peb, smooth(0.55, 1.15, Math.abs(z) / 24 + n * 0.45) * smooth(-9, -3, d) * smooth(9, 4, d) * 0.9);
    peb *= smooth(foot + 0.6, foot - 0.8, d);
    // Strand lines: last night's high tide and an older one above it.
    const s1 = Math.abs(d - (5.0 + 0.55 * noise2(z / 2.3, 1.1, 71) + 0.8 * noise2(z / 7, 2.2, 72))), s2 = Math.abs(d - (8.2 + 0.7 * noise2(z / 3.1, 4.1, 73)));
    const strand = Math.max(smooth(0.42, 0.05, s1 + n2 * 0.12) * smooth(-0.35, 0.3, n + 0.15), 0.7 * smooth(0.4, 0.05, s2 + n2 * 0.12) * smooth(-0.1, 0.4, n));
    const shelter = Math.max(smooth(0.6, -0.2, hd), 0.6 * smooth(6.5, 1.5, Math.hypot(x - TREE.x + 3.4, z - TREE.z)));
    A[k] = sand * 255; A[k + 1] = track * 255; A[k + 2] = sat(peb) * 255; A[k + 3] = sat(strand) * 255;
    B[k] = sat(grass) * 255; B[k + 1] = sat(0.5 + big * 0.6 + n * 0.25) * 255; B[k + 2] = sat(scarp) * 255; B[k + 3] = shelter * 255;
  }
  return { a: A, b: B };
}
