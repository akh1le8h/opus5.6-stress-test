// The fisherman's hut: foundation, floor, clad walls with openings, roof, porch, door and windows.
// Local frame: x east, z south, y up from the finished floor; the porch and the sea are on the -x side.
import { K, Kit, type Look, type P3 } from './kit';

export const W = 3, D = 4; // half width, half depth of the room
const EAVE = 2.45, RIDGE = 3.92, SLOPE = (RIDGE - EAVE) / W;
const PORCH = 2.1, PORCH_SLOPE = 0.215;
const OUT = 0.095; // outer face of the cladding, beyond the room's inner face

export interface Opening { wall: 'w' | 'e' | 'n' | 's'; at: number; w: number; y0: number; y1: number; door?: boolean }
export const OPENINGS: Opening[] = [
  { wall: 'w', at: 0.75, w: 0.98, y0: 0, y1: 2.02, door: true },
  { wall: 'w', at: -2.1, w: 1.22, y0: 0.92, y1: 1.92 },
  { wall: 's', at: -0.35, w: 1.1, y0: 0.98, y1: 1.92 },
  { wall: 'e', at: 0.35, w: 0.95, y0: 1.05, y1: 1.88 },
  { wall: 'n', at: 0.35, w: 0.66, y0: 1.18, y1: 1.86 },
];

const wood = (g = 0.3): Look => ({ kind: K.wood, grime: g });
const lime: Look = { kind: K.lime, col: [0.83, 0.79, 0.7] };
const dark: Look = { kind: K.oiled, col: [0.62, 0.5, 0.4] };
const blue: Look = { kind: K.paint, col: [0.2, 0.33, 0.38] };

/** Turns wall coordinates (along, up, outwards) into the hut frame. */
const place = (wall: Opening['wall']) => (a: number, y: number, o: number): P3 =>
  wall === 'w' ? [-W - o, y, a] : wall === 'e' ? [W + o, y, a] : wall === 'n' ? [a, y, -D - o] : [a, y, D + o];
const outward = (wall: Opening['wall']): P3 => (wall === 'w' ? [-1, 0, 0] : wall === 'e' ? [1, 0, 0] : wall === 'n' ? [0, 0, -1] : [0, 0, 1]);

export function roofY(x: number): number {
  return x < -W ? EAVE - (-W - x) * PORCH_SLOPE : RIDGE - Math.abs(x) * SLOPE;
}

export function buildHut(k: Kit) {
  const r = k.r;
  // ---- foundation: field stones under the sills, posts inside
  const stones = (x0: number, z0: number, x1: number, z1: number) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    for (let row = 0; row < 3; row++) for (let t = r.range(0, 0.2); t < L;) {
      const w = r.range(0.22, 0.42), h = r.range(0.15, 0.2), q = (t + w / 2) / L;
      if (q < 1) boulder(k, [x0 + (x1 - x0) * q + r.range(-0.03, 0.03), -0.2 - row * 0.165, z0 + (z1 - z0) * q + r.range(-0.03, 0.03)], [Math.abs(x1 - x0) > 0.1 ? w * 0.54 : 0.15, h * 0.56, Math.abs(z1 - z0) > 0.1 ? w * 0.54 : 0.15], r.range(-0.15, 0.15));
      t += w * 0.96;
    }
  };
  stones(-W, -D, W, -D); stones(-W, D, W, D); stones(W, -D, W, D); stones(-W - PORCH + 0.12, -D, -W - PORCH + 0.12, -0.35); stones(-W - PORCH + 0.12, 1.65, -W - PORCH + 0.12, D);
  stones(-W - PORCH, -D, -W, -D); stones(-W - PORCH, D, -W, D);

  // ---- floor
  for (let x = -W + 0.02; x < W;) {
    // The last board is ripped to fit the wall.
    let w = r.range(0.135, 0.185);
    if (x > W - 0.01) break;
    if (W + 0.03 - x < w + 0.06) w = W + 0.03 - x;
    for (let z = -D; z < D;) {
      const L = Math.min(r.range(2.2, 4.4), D - z);
      k.board([x + w / 2, -0.016 + r.range(-0.0015, 0.0015), z + 0.0015], [x + w / 2, -0.016 + r.range(-0.0015, 0.0015), z + L - 0.0015], [0, 1, 0], w - 0.004, 0.032, { kind: K.oiled, col: [0.78, 0.68, 0.56], grime: 0.5 }, { bevel: 0.0025 });
      z += L;
    }
    x += w;
  }
  // Porch deck, running the other way, more worn and with wider gaps.
  for (let z = -D; z < D;) {
    const w = r.range(0.13, 0.17);
    if (z + w > D + 0.05) break;
    k.board([-W - PORCH - r.range(0.02, 0.05), -0.05 + r.range(-0.003, 0.003), z + w / 2], [-W - 0.02, -0.05 + r.range(-0.003, 0.003), z + w / 2], [0, 1, 0], w - 0.009, 0.034, wood(0.45), { rough: 1.6 });
    z += w;
  }
  k.board([-W - PORCH + 0.03, -0.16, -D], [-W - PORCH + 0.03, -0.16, D], [0, 1, 0], 0.09, 0.16, wood(0.5));
  // Steps down to the sand.
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) k.board([-W - PORCH - 0.2 - i * 0.3 - j * 0.135, -0.2 - i * 0.165, 0.02], [-W - PORCH - 0.2 - i * 0.3 - j * 0.135, -0.2 - i * 0.165, 1.5], [0, 1, 0], 0.128, 0.036, wood(0.55), { rough: 2 });
  for (const z of [0.12, 1.4]) k.board([-W - PORCH, -0.1, z], [-W - PORCH - 0.74, -0.5, z], [0.5, 0.86, 0], 0.045, 0.2, wood(0.6));

  // ---- walls
  for (const wall of ['w', 'e', 'n', 's'] as const) {
    const P = place(wall), n = outward(wall), half = wall === 'w' || wall === 'e' ? D : W, gable = wall === 'n' || wall === 's';
    const holes = OPENINGS.filter((o) => o.wall === wall);
    const spans = (y0: number, y1: number, reach: number): [number, number][] => {
      let s: [number, number][] = [[-reach, reach]];
      for (const h of holes) if (h.y1 > y0 + 0.012 && h.y0 < y1 - 0.012) s = s.flatMap(([a, b]): [number, number][] => { const l = h.at - h.w / 2, q = h.at + h.w / 2; return l >= b || q <= a ? [[a, b]] : ([[a, l], [q, b]] as [number, number][]).filter(([c, d]) => d - c > 0.02); });
      return s;
    };
    const lay = (y: number, h: number, off: number, tilt: number, look: Look, thick: number, corner: number) => {
      const line = (RIDGE - 0.045 - y - h * 0.5) / SLOPE, raked = gable && line < half + corner, reach = raked ? line : half + corner;
      if (reach < 0.08) return;
      for (const [a, b] of spans(y, y + h, reach)) for (let p = a; p < b - 0.01;) {
        const L = b - p < 2.6 ? b - p : r.range(1.5, 3.4), e = Math.min(p + L, b), A = P(p + 0.001, y + h / 2, off), B = P(e - 0.001, y + h / 2, off);
        k.board(A, B, [n[0], tilt, n[2]], h + 0.012, thick, look, raked ? { cut: [p <= -reach + 0.001 ? 1 / SLOPE : 0, e >= reach - 0.001 ? -1 / SLOPE : 0] } : {});
        p = e;
      }
    };
    const topY = gable ? RIDGE : EAVE - 0.02;
    // Outside: lapped weatherboards. Inside: limewashed lining.
    for (let y = -0.1; y < topY - 0.06;) { const h = r.range(0.148, 0.172); lay(y, h, OUT - 0.012, 0.075, wood(0.35 + 0.5 * Math.max(0, 0.35 - y)), 0.02, OUT); y += h; }
    for (let y = 0; y < topY - 0.05;) { const h = r.range(0.15, 0.2); lay(y, h, 0.012, 0, lime, 0.018, 0); y += h; }
    // Skirting and corner posts.
    for (const [a, b] of spans(0, 0.1, half)) k.board(P(a, 0.055, -0.012), P(b, 0.055, -0.012), n, 0.11, 0.02, dark);
    for (const h of holes) {
      const y0 = h.door ? 0 : h.y0, l = h.at - h.w / 2, q = h.at + h.w / 2, f = h.door ? dark : { ...lime, kind: K.paint, col: [0.55, 0.6, 0.58] as P3 };
      // Lining of the opening, then trim on both faces.
      for (const x of [l, q]) k.board(P(x, y0, 0.045), P(x, h.y1, 0.045), wall === 'w' || wall === 'e' ? [0, 0, 1] : [1, 0, 0], 0.125, 0.026, f);
      k.board(P(l - 0.012, h.y1, 0.045), P(q + 0.012, h.y1, 0.045), [0, 1, 0], 0.125, 0.026, f);
      for (const [o, t] of [[OUT + 0.008, 0.095], [-0.014, 0.08]] as const) {
        for (const s of [-1, 1]) { const x = h.at + s * (h.w / 2 + t / 2 - 0.006); k.board(P(x, y0 - (h.door ? 0.05 : 0.02), o), P(x, h.y1 + 0.02, o), n, t, 0.022, o > 0 ? blue : dark); }
        k.board(P(l - t, h.y1 + t / 2 - 0.004, o), P(q + t, h.y1 + t / 2 - 0.004, o), n, t, 0.026, o > 0 ? blue : dark);
      }
      if (!h.door) {
        k.board(P(l - 0.1, h.y0 - 0.014, 0.05), P(q + 0.1, h.y0 - 0.014, 0.05), [0, 1, 0], 0.25, 0.03, { ...lime, kind: K.paint, col: [0.6, 0.63, 0.6] });
        windowSash(k, P, n, h);
      }
    }
  }
  // Exposed frame inside: corner posts, studs, plates.
  for (const [x, z] of [[-W, -D], [W, -D], [-W, D], [W, D]]) k.board([x - Math.sign(x) * 0.045, 0, z - Math.sign(z) * 0.045], [x - Math.sign(x) * 0.045, EAVE, z - Math.sign(z) * 0.045], [1, 0, 0], 0.09, 0.09, dark, { bevel: 0.008 });
  for (const x of [-W + 0.04, W - 0.04]) k.board([x, EAVE - 0.05, -D], [x, EAVE - 0.05, D], [0, 1, 0], 0.09, 0.1, dark, { bevel: 0.008 });
  for (const z of [-D + 0.95, 1.95]) for (const x of [-W + 0.035, W - 0.035]) k.board([x, 0.1, z], [x, EAVE - 0.1, z], [1, 0, 0], 0.075, 0.07, dark, { bevel: 0.006 });
  // Tie beams, king posts, ridge.
  for (const z of [-2.0, 0.1, 2.15]) {
    k.board([-W, EAVE - 0.0, z], [W, EAVE + r.range(-0.01, 0.01), z], [0, 1, 0], 0.115, 0.14, dark, { rough: 3, bevel: 0.012 });
    k.board([0, EAVE + 0.06, z], [0, RIDGE - 0.1, z], [1, 0, 0], 0.09, 0.09, dark, { bevel: 0.008 });
  }
  k.board([0, RIDGE - 0.09, -D - 0.4], [0, RIDGE - 0.09, D + 0.4], [0, 1, 0], 0.07, 0.16, dark, { rough: 2 });

  roof(k);
  porch(k);
  door(k);
}

/** Fills the walls and roof with sample points, for the light tracer. */
export function solid(put: (x: number, y: number, z: number, c: P3) => void) {
  const col: P3 = [0.5, 0.46, 0.4], g = 0.05;
  for (const wall of ['w', 'e', 'n', 's'] as const) {
    const P = place(wall), half = wall === 'w' || wall === 'e' ? D : W, gable = wall === 'n' || wall === 's';
    for (let a = -half; a <= half; a += g) for (let y = 0; y < (gable ? RIDGE - 0.05 - Math.abs(a) * SLOPE : EAVE); y += g) {
      if (OPENINGS.some((o) => o.wall === wall && Math.abs(a - o.at) < o.w / 2 && y > o.y0 && y < o.y1)) continue;
      for (const o of [0.02, 0.05, 0.08]) put(...P(a, y, o), col);
    }
  }
  for (let x = -W - PORCH - 0.4; x < W + 0.45; x += g) for (let z = -D - 0.4; z < D + 0.4; z += g) for (const o of [0, 0.03]) put(x, roofY(x) + o, z, [0.25, 0.21, 0.17]);
}

/** Brightness varies freely, hue only a little between warm and cool. */
export const tone = (r: { range(a: number, b: number): number }, a: number, b: number, hue: number): P3 => { const v = r.range(a, b), w = r.range(-hue, hue); return [v * (1 + w), v, v * (1 - w * 1.2)]; };

export function boulder(k: Kit, c: P3, s: P3, yaw: number) {
  const sd = k.r.next() * 99, n = 9, m = 12, rings: P3[][] = [];
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (let i = 0; i <= n; i++) {
    const v = (i / n) * Math.PI, ring: P3[] = [];
    for (let j = 0; j < m; j++) {
      const a = (-j / m) * 6.2832, pw = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), 0.55);
      // Superellipsoid: a squared-off field stone, dented.
      const dx = pw(Math.cos(a)) * pw(Math.sin(v) + 1e-4), dy = -pw(Math.cos(v)), dz = pw(Math.sin(a)) * pw(Math.sin(v) + 1e-4);
      const q = 1 + 0.14 * Math.sin(dx * 3.1 + sd) * Math.sin(dy * 2.7 + sd * 2) + 0.09 * Math.sin(dz * 5.3 + sd * 3);
      const x = dx * s[0] * q, z = dz * s[2] * q;
      ring.push([c[0] + cy * x + sy * z, c[1] + dy * s[1] * q, c[2] - sy * x + cy * z]);
    }
    rings.push(ring);
  }
  k.loft(rings, { kind: K.stone, col: tone(k.r, 0.7, 1.08, 0.07) }, { uv: (i, j) => [(j / m) * (s[0] + s[2]) * 3 + sd, (i / n) * s[1] * 3], caps: false });
}

function windowSash(k: Kit, P: ReturnType<typeof place>, n: P3, h: Opening) {
  const l = h.at - h.w / 2 + 0.013, q = h.at + h.w / 2 - 0.013, y0 = h.y0 + 0.012, y1 = h.y1 - 0.013, o = 0.05;
  const paint: Look = { kind: K.paint, col: [0.6, 0.63, 0.6] };
  const across: P3 = n[0] ? [0, 0, 1] : [1, 0, 0];
  for (const x of [l + 0.022, h.at, q - 0.022]) k.board(P(x, y0, o), P(x, y1, o), across, 0.036, x === h.at ? 0.05 : 0.044, paint, { bevel: 0.005 });
  for (const y of [y0 + 0.022, y1 - 0.022]) k.board(P(l, y, o), P(q, y, o), [0, 1, 0], 0.036, 0.044, paint, { bevel: 0.005 });
  for (const s of [0, 1]) { const a = s ? h.at : l, b = s ? q : h.at; k.board(P(a, (y0 + y1) / 2, o), P(b, (y0 + y1) / 2, o), [0, 1, 0], 0.022, 0.022, paint, { bevel: 0.003 }); }
}

/** Panes, for the glass pass: centre, half size along the wall and up, wall normal. */
export function panes(): { c: P3; along: P3; hw: number; hh: number; n: P3 }[] {
  return OPENINGS.filter((o) => !o.door).map((o) => ({
    c: place(o.wall)(o.at, (o.y0 + o.y1) / 2, 0.05), along: o.wall === 'w' || o.wall === 'e' ? [0, 0, 1] : [1, 0, 0], hw: o.w / 2 - 0.02, hh: (o.y1 - o.y0) / 2 - 0.02, n: outward(o.wall),
  }));
}

function roof(k: Kit) {
  const r = k.r, z0 = -D - 0.42, z1 = D + 0.42;
  const sides: { x0: number; x1: number; y: (x: number) => number }[] = [
    { x0: 0, x1: W + 0.48, y: roofY }, { x0: 0, x1: -W, y: roofY }, { x0: -W, x1: -W - PORCH - 0.42, y: roofY },
  ];
  for (const s of sides) {
    const dx = s.x1 - s.x0, dy = s.y(s.x1 - Math.sign(dx) * 1e-4) - s.y(s.x0 + Math.sign(dx) * 1e-4), L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy * Math.sign(ux), ny = Math.abs(ux);
    const at = (t: number, o: number, z: number): P3 => [s.x0 + ux * t + nx * o, s.y(s.x0 + Math.sign(dx) * 1e-4) + uy * t + ny * o, z];
    const isPorch = s.x0 === -W;
    // Rafters under, sheathing over them, shingles on top.
    for (let z = z0 + 0.12; z <= z1; z += (z1 - z0 - 0.24) / 11) k.board(at(isPorch ? -0.1 : 0.03, -0.07, z), at(L - 0.06, -0.07, z), [nx, ny, 0], 0.055, 0.1, isPorch ? wood(0.4) : dark, { rough: 1.6 });
    for (let t = 0.0; t < L - 0.05;) { const w = r.range(0.15, 0.2), e = Math.min(w, L - t); for (let z = z0; z < z1;) { const q = Math.min(z1, z + r.range(2.4, 4)); k.board(at(t + e / 2, -0.008, z), at(t + e / 2, -0.008, q), [nx, ny, 0], e - 0.004, 0.018, isPorch ? wood(0.5) : { kind: K.wood, col: [0.8, 0.7, 0.6], grime: 0.5 }); z = q; } t += w; }
    const rows = Math.ceil(L / 0.165);
    for (let i = rows; i >= 0; i--) for (let z = z0 - 0.02 - r.range(0, 0.1); z < z1;) {
      const w = r.range(0.085, 0.17), t = i * 0.165 + r.range(-0.012, 0.012), len = 0.3;
      if (z + w > z0 - 0.03 && r.next() > 0.004) {
        const a = Math.max(0, t - len + 0.165), lift = r.range(0.004, 0.012), z2 = Math.min(z + w / 2, z1 + 0.02);
        k.board(at(a, 0.012, z2), at(Math.min(t + 0.165, L + 0.05), 0.026 + lift, z2 + r.range(-0.004, 0.004)), [nx, ny, 0], w - 0.006, 0.011, { kind: K.shingle, col: tone(r, 0.66, 1.1, 0.045), grime: r.range(0.2, 0.9) }, { rough: 1, bevel: 0.002 });
      }
      z += w;
    }
  }
  // Ridge cap and barge boards.
  for (const s of [-1, 1]) k.board([s * 0.075, RIDGE + 0.028 - 0.075 * SLOPE, z0 - 0.03], [s * 0.075, RIDGE + 0.028 - 0.075 * SLOPE, z1 + 0.03], [s * SLOPE, 1, 0], 0.17, 0.022, wood(0.6), { rough: 2 });
  for (const z of [z0 - 0.012, z1 + 0.012]) for (const [a, b] of [[0, W + 0.5], [0, -W], [-W, -W - PORCH - 0.44]]) k.board([a, roofY(a + (b > a ? 1e-4 : -1e-4)) - 0.05, z], [b, roofY(b) - 0.05, z], [0, 0, Math.sign(z)], 0.15, 0.022, { kind: K.paint, col: [0.2, 0.33, 0.38] });
}

function porch(k: Kit) {
  const x = -W - PORCH + 0.09, posts = [-D + 0.07, -1.35, 1.78, D - 0.07];
  for (const z of posts) {
    k.tube([[x, -0.05, z], [x + 0.006, 0.7, z - 0.004], [x - 0.004, 1.4, z + 0.006], [x, roofY(x) - 0.13, z]], (t) => 0.058 - 0.008 * t, wood(0.45), 12, 0.09);
    for (const s of [-1, 1]) if (Math.abs(z + s * 0.4) < D) k.board([x, roofY(x) - 0.52, z], [x, roofY(x) - 0.16, z + s * 0.36], [1, 0, 0], 0.05, 0.045, wood(0.4));
  }
  k.board([x, roofY(x) - 0.12, -D - 0.1], [x, roofY(x) - 0.12, D + 0.1], [0, 1, 0], 0.08, 0.11, wood(0.45), { rough: 2 });
  // Railing on both sides of the steps.
  for (const [a, b] of [[posts[0], posts[1]], [posts[2], posts[3]]]) {
    k.board([x, 0.82, a], [x, 0.82, b], [0, 1, 0], 0.085, 0.04, wood(0.5), { rough: 2 });
    k.board([x, 0.18, a], [x, 0.18, b], [0, 1, 0], 0.05, 0.045, wood(0.5));
    for (let z = a + 0.24; z < b - 0.1; z += 0.235) k.tube([[x, 0.18, z], [x, 0.82, z]], 0.014, wood(0.5), 7, 0.1);
  }
  for (const z of [-D + 0.07, D - 0.07]) { k.board([-W, 0.82, z], [x, 0.82, z], [0, 1, 0], 0.085, 0.04, wood(0.5)); k.board([-W, 0.18, z], [x, 0.18, z], [0, 1, 0], 0.05, 0.045, wood(0.5)); for (let q = x + 0.24; q < -W - 0.1; q += 0.235) k.tube([[q, 0.18, z], [q, 0.82, z]], 0.014, wood(0.5), 7, 0.1); }
}

function door(k: Kit) {
  // Ledged and braced plank door, standing open against the inside wall.
  const o = OPENINGS[0], w = o.w - 0.03, h = o.y1 - 0.02;
  k.at([-W + 0.03, 0.012, o.at + o.w / 2 - 0.012], -2.72, () => {
    for (let i = 0; i < 6; i++) k.board([0, 0, -(i + 0.5) * (w / 6)], [0, h, -(i + 0.5) * (w / 6)], [1, 0, 0], w / 6 - 0.003, 0.026, { kind: K.paint, col: [0.2, 0.33, 0.38], grime: 0.4 });
    for (const y of [0.22, 1.0, 1.76]) k.board([0.024, y, -0.04], [0.024, y, -w + 0.04], [1, 0, 0], 0.12, 0.022, { kind: K.paint, col: [0.2, 0.33, 0.38], grime: 0.4 });
    for (const [a, b] of [[0.28, 0.94], [1.06, 1.7]]) k.board([0.024, a, -0.09], [0.024, b, -w + 0.1], [1, 0, 0], 0.1, 0.02, { kind: K.paint, col: [0.2, 0.33, 0.38], grime: 0.4 });
    const iron: Look = { kind: K.iron, col: [1, 1, 1] };
    for (const y of [0.22, 1.76]) k.board([-0.02, y, 0.01], [-0.02, y, -0.4], [1, 0, 0], 0.034, 0.005, iron);
    k.tube([[-0.02, 0.98, -w + 0.07], [-0.06, 0.99, -w + 0.07], [-0.065, 1.05, -w + 0.07], [-0.06, 1.11, -w + 0.07], [-0.02, 1.12, -w + 0.07]], 0.007, iron, 8);
  });
}
