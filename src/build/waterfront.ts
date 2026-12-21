// The jetty and the rowing boat moored to it.
import * as THREE from 'three/webgpu';
import { JETTY } from '../world/layout';
import { noise2 } from '../world/math';
import { bucket, coil, oar } from './furnish';
import { tone } from './hut';
import { K, Kit, type Look, type P3 } from './kit';

const raw = (g = 0.4): Look => ({ kind: K.wood, grime: g });
const rope: Look = { kind: K.rope, col: [0.5, 0.42, 0.29] };
const iron: Look = { kind: K.iron, col: [1, 1, 1] };

const L = Math.hypot(JETTY.x1 - JETTY.x0, JETTY.z1 - JETTY.z0);
export const JETTY_YAW = Math.atan2(-(JETTY.z1 - JETTY.z0), JETTY.x1 - JETTY.x0);
export const JETTY_LENGTH = L;
/** Posts that stand above the deck: distance along the jetty, side. */
const TALL: [number, number][] = [[4.3, 1], [8.6, -1], [L - 0.35, -1], [L - 0.35, 1], [12.4, 1]];

/** Jetty frame: x along it from the shore, y up from mean water, z across: north is positive, the boat lies on the negative side. */
export function buildJetty(k: Kit, ground: (x: number, z: number) => number) {
  const r = k.r, H = JETTY.deck, w = JETTY.width / 2;
  const bed = (x: number, z: number) => { const p = k.point([x, 0, z]); return ground(p.x, p.z); };
  // Posts in pairs, driven into the sand, none quite upright.
  for (let x = 0.35; x < L; x += 2.02) for (const s of [-1, 1]) {
    const tall = TALL.some(([a, b]) => Math.abs(a - x) < 1.05 && b === s), z = s * (w - 0.1), y0 = bed(x, z) - 0.5, top = tall ? H + r.range(0.42, 0.62) : H - 0.07, lean = r.range(-0.045, 0.045);
    k.tube(Array.from({ length: 9 }, (_, i): P3 => { const t = i / 8; return [x + lean * (1 - t) * 1.4 + 0.012 * noise2(i, x, 3), y0 + (top - y0) * t, z + s * 0.05 * (1 - t) + 0.012 * noise2(i, x, 4)]; }), (t) => 0.082 - 0.012 * t, raw(0.6), 14, 0.11);
    if (tall) k.at([x, top - 0.012, z], 0, () => k.lathe([[0.066, 0], [0.05, 0.022], [0, 0.03]], raw(0.7), { seg: 14 }));
  }
  for (const s of [-1, 1]) for (let x = -0.4; x < L - 0.1;) { const e = Math.min(L + 0.05, x + 4.1); k.board([x, H - 0.115, s * (w - 0.2)], [e, H - 0.115, s * (w - 0.2)], [0, 1, 0], 0.075, 0.13, raw(0.6), { rough: 2 }); x = e; }
  for (let x = 0.35; x < L; x += 2.02) k.board([x + 0.09, H - 0.24, -w - 0.03], [x + 0.09, H - 0.24, w + 0.03], [0, 1, 0], 0.06, 0.12, raw(0.65), { rough: 2 });
  for (let x = 4.39; x < L - 2; x += 4.04) for (const s of [-1, 1]) k.board([x, H - 0.34, s * (w - 0.1)], [x + 0.02, Math.max(bed(x, 0) + 0.25, -0.35), -s * (w - 0.12)], [1, 0, 0], 0.085, 0.032, raw(0.75));
  // Deck: mismatched planks, some proud, one split short, one missing.
  for (let x = -0.45, i = 0; x < L; i++) {
    const p = r.range(0.115, 0.165), short = i === 37 ? 0.42 : 0;
    if (i !== 58) k.board([x + p / 2, H - 0.028 + r.range(-0.004, 0.005), -w - r.range(-0.01, 0.045)], [x + p / 2 + r.range(-0.008, 0.008), H - 0.028 + r.range(-0.004, 0.005), w + r.range(-0.01, 0.045) - short], [r.range(-0.012, 0.012), 1, 0], p - 0.011, 0.034, { kind: K.wood, col: tone(r, 0.8, 1.08, 0.03), grime: r.range(0.2, 0.7) }, { rough: 2.2 });
    x += p;
  }
  // Ladder, cleats, ropes, a crate of floats, creel.
  for (const x of [9.6, 9.98]) k.tube([[x, H + 0.32, -w - 0.06], [x, H - 0.1, -w - 0.075], [x, -0.75, -w - 0.12]], 0.026, raw(0.7), 9, 0.08);
  for (let y = 0.7; y > -0.7; y -= 0.27) k.tube([[9.58, y, -w - 0.07], [10.0, y + 0.01, -w - 0.07]], 0.018, raw(0.75), 8, 0.08);
  k.at([L - 0.75, H - 0.01, -0.35], 0.4, () => coil(k, 0.2, 7, 0.014, rope));
  k.at([L - 1.5, H - 0.01, -0.42], 0.8, () => bucket(k, 0.15, 0.26, true));
  k.at([11.9, H - 0.01, -0.45], 0, () => { for (const y of [0.05, 0.15]) { for (const z of [-0.16, 0.16]) k.board([-0.27, y, z], [0.27, y, z], [0, 0, 1], 0.085, 0.013, raw(0.5)); for (const x of [-0.27, 0.27]) k.board([x, y, -0.16], [x, y, 0.16], [1, 0, 0], 0.085, 0.013, raw(0.5)); } for (let i = 0; i < 9; i++) k.at([r.range(-0.18, 0.18), 0.09 + (i > 5 ? 0.08 : 0), r.range(-0.09, 0.09)], new THREE.Euler(r.range(0, 3), r.range(0, 3), 0), () => k.lathe([[0, -0.055], [0.03, -0.05], [0.045, -0.02], [0.045, 0.02], [0.03, 0.05], [0, 0.055]], { kind: K.paint, col: ([[0.5, 0.18, 0.1], [0.62, 0.56, 0.42], [0.18, 0.3, 0.34]] as P3[])[i % 3], grime: 0.9 }, { seg: 14 })); });
  // Turns of mooring rope round the post the boat lies to.
  k.tube(Array.from({ length: 60 }, (_, i): P3 => { const a = i * 0.36; return [8.43 + Math.cos(a) * 0.086, H + 0.2 + i * 0.0009 + 0.006 * Math.sin(a * 0.5), 0.1 - w + Math.sin(a) * 0.086]; }), 0.011, rope, 7);
}

// ------------------------------------------------------------------------------------- boat
export const HULL = { L: 4.3, B: 0.78 };
const beam = (t: number) => HULL.B * Math.pow(Math.sin(Math.PI * Math.min(1, 0.27 + 0.75 * t)), 0.62) * (t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.142) ** 2)) * 0.985 + 0.015 : 1);
const keel = (t: number) => -0.17 + 0.05 * Math.pow(1 - t, 3) + 0.42 * Math.pow(Math.max(0, (t - 0.74) / 0.26), 2.4);
const sheer = (t: number) => 0.36 + 0.09 * Math.pow(1 - t, 2) + 0.26 * Math.pow(t, 2.6);
/** Half width of the hull at the waterline, for keeping the sea out of it. x runs from -L/2 (stern) to L/2. */
export const waterlineHalf = (x: number) => { const t = x / HULL.L + 0.5; return t < 0 || t > 1 ? 0 : hullPoint(t, uAt(t, 0.0))[2]; };
const uAt = (t: number, y: number) => { let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (hullPoint(t, m)[1] < y) a = m; else b = m; } return a; };

function hullPoint(t: number, u: number): P3 {
  const b = beam(t), k0 = keel(t), s = sheer(t), a = u * 1.5708;
  return [(t - 0.5) * HULL.L + 0.1 * u * Math.max(0, (t - 0.8) / 0.2), k0 + (s - k0) * Math.pow(1 - Math.cos(a), 0.92), b * Math.pow(Math.sin(a), 0.78) * (0.92 + 0.08 * u)];
}

/** Boat frame: bow +x, up +y from the waterline, starboard +z. */
export function buildBoat(k: Kit) {
  const r = k.r, n = 26, S = 8;
  const white: Look = { kind: K.paint, col: [0.72, 0.7, 0.63], grime: 0.7 }, blue: Look = { kind: K.paint, col: [0.12, 0.27, 0.34], grime: 0.8 }, red: Look = { kind: K.paint, col: [0.36, 0.1, 0.07], grime: 1.0 };
  for (const side of [-1, 1]) for (let i = 0; i < S; i++) {
    // Clinker planking: each strake overlaps the one below.
    k.sheet(n, 3, (a, v): P3 => {
      const t = side > 0 ? a : 1 - a, u = Math.min(1, (i + v * 1.14) / S), p = hullPoint(t, u), q = hullPoint(t, Math.min(1, u + 0.02)), o = 0.013 * (1 - v);
      const ny = -(q[2] - p[2]), nz = q[1] - p[1], l = Math.hypot(ny, nz) || 1;
      return [p[0], p[1] + (ny / l) * o, side * (p[2] + (nz / l) * o)];
    }, i === S - 1 ? white : i < 3 ? red : blue, [HULL.L, 0.16], 0.013);
  }
  const rail = (side: number, dy: number, dz: number) => Array.from({ length: n + 1 }, (_, i): P3 => { const p = hullPoint(i / n, 1); return [p[0], p[1] + dy, side * (p[2] + dz)]; });
  for (const s of [-1, 1]) { k.tube(rail(s, 0.004, 0.012), 0.021, { kind: K.wood, grime: 0.3 }, 9, 0.03); k.tube(rail(s, -0.05, -0.022), 0.014, { kind: K.wood, grime: 0.4 }, 7, 0.03); }
  // Keel, stem and transom.
  k.tube(Array.from({ length: 22 }, (_, i): P3 => { const t = i / 21; return [(t - 0.5) * HULL.L, keel(t) - 0.018, 0]; }).concat([[HULL.L / 2 + 0.05, 0.42, 0], [HULL.L / 2 + 0.1, 0.71, 0]]), 0.024, red, 8);
  k.loft([0, 1].map((e): P3[] => { const o: P3[] = []; for (let i = 0; i <= 12; i++) { const p = hullPoint(0.004, i / 12); o.push([p[0] - 0.02 * e + 0.012, p[1], p[2]]); } for (let i = 12; i >= 0; i--) { const p = hullPoint(0.004, i / 12); o.push([p[0] - 0.02 * e + 0.012, p[1], -p[2] - 0.0005]); } return o; }), blue, { uv: (i, j) => [j * 0.05, i * 0.1] });
  // Ribs, floor, thwarts.
  for (let t = 0.1; t < 0.9; t += 0.092) for (const s of [-1, 1]) k.tube(Array.from({ length: 9 }, (_, i): P3 => { const p = hullPoint(t, 0.05 + (i / 8) * 0.9); return [p[0], p[1] + 0.012, s * (p[2] - 0.016)]; }), 0.011, { kind: K.wood, grime: 0.5 }, 6);
  for (let i = -2; i <= 2; i++) k.board([-1.55, -0.085 + Math.abs(i) * 0.008, i * 0.125], [1.25 - Math.abs(i) * 0.14, -0.085 + Math.abs(i) * 0.008, i * 0.125 * 0.92], [0, 1, 0], 0.112, 0.016, raw(0.6));
  for (const [x, w] of [[-1.62, 0.3], [-0.42, 0.24], [0.72, 0.22]] as const) { const t = x / HULL.L + 0.5, b = hullPoint(t, 0.78)[2] - 0.02; k.board([x, 0.19, -b], [x, 0.19, b], [0, 1, 0], w, 0.03, { kind: K.wood, col: [1.05, 0.98, 0.9], grime: 0.3 }, { rough: 1.5 }); }
  for (const s of [-1, 1]) { const p = hullPoint(0.46, 1); k.board([p[0] - 0.12, p[1] + 0.035, s * p[2]], [p[0] + 0.12, p[1] + 0.035, s * p[2]], [0, 1, 0], 0.05, 0.035, raw(0.3)); for (const d of [-0.035, 0.035]) k.tube([[p[0] + d, p[1] + 0.03, s * p[2]], [p[0] + d, p[1] + 0.12, s * p[2]]], 0.009, iron, 7); }
  oar(k, [1.35, 0.25, 0.24], [-1.3, 0.245, 0.4]);
  oar(k, [1.3, 0.255, -0.16], [-1.35, 0.25, -0.36]);
  k.at([1.18, -0.02, 0.0], 0.3, () => coil(k, 0.13, 6, 0.011, rope));
  k.at([-1.05, -0.07, 0.24], 0, () => bucket(k, 0.115, 0.2, true));
  // A heap of net in the stern, with its corks.
  k.sheet(30, 24, (u, v): P3 => { const a = u * 6.2832, q = 0.34 * Math.pow(v, 0.7); return [-1.18 + Math.cos(a) * q * 0.95, -0.06 + 0.19 * Math.pow(1 - v, 0.8) + 0.05 * noise2(Math.cos(a) * v * 6, Math.sin(a) * v * 6, 41) + 0.02 * noise2(Math.cos(a) * v * 17, Math.sin(a) * v * 17, 42), -0.12 + Math.sin(a) * q]; }, { kind: K.rope, col: [0.2, 0.24, 0.2] }, [1.6, 0.8], 0.012);
  for (let i = 0; i < 10; i++) { const a = r.range(0, 6.28), q = r.range(0.08, 0.28); k.at([-1.18 + Math.cos(a) * q, 0.07 - q * 0.25 + 0.03, -0.12 + Math.sin(a) * q], new THREE.Euler(r.range(0, 3), r.range(0, 3), 0), () => k.lathe([[0, -0.03], [0.024, -0.026], [0.026, 0.026], [0, 0.03]], { kind: K.plain, col: [0.42, 0.29, 0.16] }, { seg: 10 })); }
  // Her name, painted on both bows.
  for (const s of [-1, 1]) name(k, s);
}

function name(k: Kit, side: number) {
  const strokes: Record<string, number[][]> = { D: [[0, 0, 0, 1], [0, 1, 0.45, 0.85], [0.45, 0.85, 0.6, 0.5], [0.6, 0.5, 0.45, 0.15], [0.45, 0.15, 0, 0]], R: [[0, 0, 0, 1], [0, 1, 0.5, 0.92], [0.5, 0.92, 0.5, 0.58], [0.5, 0.58, 0, 0.48], [0.2, 0.5, 0.58, 0]], I: [[0.1, 0, 0.1, 1]], F: [[0, 0, 0, 1], [0, 1, 0.55, 1], [0, 0.54, 0.42, 0.54]], T: [[0.3, 0, 0.3, 1], [0, 1, 0.62, 1]] };
  let x = 0;
  for (const c of 'DRIFT') {
    for (const [x0, y0, x1, y1] of strokes[c]) {
      const at = (a: number, b: number): P3 => { const q = side > 0 ? 0.66 + a * 0.0165 : 0.66 + (4.0 - a) * 0.0165, p = hullPoint(q, 0.915 + b * 0.052); return [p[0], p[1], side * (p[2] + 0.017)]; };
      k.board(at(x + x0, y0), at(x + x1, y1), [0, 0, side], 0.0085, 0.003, { kind: K.plain, col: [0.1, 0.13, 0.15] }, { rough: 0, bevel: 0.0006 });
    }
    x += c === 'I' ? 0.5 : 0.92;
  }
}

