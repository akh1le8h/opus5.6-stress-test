// Grows woody plants: hand-placed limbs, a crown filled by space colonisation (Runions 2007), branch
// thickness from the pipe model, and leaves set one by one with their share of sky baked in.
import { TREE } from './layout';
import { detailed } from './heightfield';
import { clamp, lerp, noise2, noise3, Rng, sat, smooth } from './math';

type V3 = [number, number, number];
export interface BarkData { pos: Float32Array; nor: Float32Array; uv: Float32Array; /** occlusion, flexibility, radius */ aux: Float32Array; idx: Uint32Array }
/** Per leaf: position + length, orientation quaternion, (occlusion, tint, phase, flexibility). */
export interface LeafData { a: Float32Array; q: Float32Array; b: Float32Array; count: number }
export interface TreeData { bark: BarkData; leaves: LeafData }

interface Node { p: V3; parent: number; r: number; kids: number[]; bend: number; hand: number }

const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A limb: control points x, y, z, radius; `from` names the limb it leaves and where along it. */
interface Limb { pts: [number, number, number, number][]; from?: [number, number] }
interface Blob { c: V3; r: V3; n: number }
interface Species {
  limbs: Limb[]; crown: Blob[]; step: number; reach: number; kill: number; tip: number; pipe: number;
  /** Leaves per twig end, leaf length, spread of the cluster. */
  leaves: [number, number]; leafLen: [number, number]; roots: number; ridged: number; seed: number;
}

/** Old coastal tree, pushed over the beach by a century of wind off the land. Origin at the foot of the trunk. */
const OLD_TREE: Species = {
  limbs: [
    { pts: [[0.05, -0.35, 0, 0.5], [0, 0.12, 0.02, 0.46], [-0.14, 0.62, 0.07, 0.41], [-0.5, 1.2, 0.1, 0.385], [-1.05, 1.72, 0.0, 0.365], [-1.7, 2.12, -0.13, 0.335], [-2.35, 2.55, -0.1, 0.3], [-2.95, 3.1, 0.02, 0.26], [-3.5, 3.55, 0.12, 0.215]] },
    { from: [0, 8], pts: [[-4.2, 3.78, 0.3, 0.17], [-4.95, 3.86, 0.66, 0.135], [-5.6, 4.12, 0.92, 0.1], [-6.2, 4.3, 1.35, 0.07]] },
    { from: [0, 6], pts: [[-2.75, 3.15, -0.75, 0.185], [-3.2, 3.75, -1.35, 0.155], [-3.95, 4.2, -1.75, 0.12], [-4.35, 4.85, -2.3, 0.085]] },
    { from: [0, 8], pts: [[-3.45, 4.25, 0.55, 0.15], [-3.15, 4.95, 0.95, 0.12], [-3.4, 5.6, 1.35, 0.085]] },
    { from: [0, 3], pts: [[-0.42, 1.85, 0.42, 0.25], [-0.12, 2.5, 0.85, 0.215], [0.05, 3.25, 1.02, 0.175], [-0.22, 3.95, 1.35, 0.135], [-0.12, 4.65, 1.75, 0.09]] },
    { from: [4, 1], pts: [[0.5, 3.0, 0.62, 0.13], [1.05, 3.55, 0.3, 0.105], [1.35, 4.2, 0.2, 0.075]] },
    { from: [0, 5], pts: [[-1.72, 2.85, -0.55, 0.185], [-1.45, 3.55, -0.95, 0.15], [-1.68, 4.3, -1.15, 0.115], [-1.5, 4.95, -1.5, 0.08]] },
    // A limb that broke off long ago.
    { from: [0, 4], pts: [[-1.25, 1.95, 0.42, 0.12], [-1.42, 2.2, 0.72, 0.095], [-1.7, 2.34, 0.93, 0.07]] },
  ],
  crown: [
    { c: [-5.5, 4.65, 0.95], r: [2.1, 1.15, 1.9], n: 5200 }, { c: [-4.2, 5.2, -2.1], r: [2.0, 1.3, 1.7], n: 5000 },
    { c: [-3.5, 6.0, 1.2], r: [1.9, 1.15, 1.8], n: 4700 }, { c: [-1.7, 5.2, -1.3], r: [1.8, 1.35, 1.7], n: 4400 },
    { c: [-0.2, 5.0, 1.7], r: [1.8, 1.3, 1.7], n: 4300 }, { c: [1.4, 4.6, 0.2], r: [1.45, 1.05, 1.4], n: 2600 },
    { c: [-6.9, 3.95, 1.8], r: [1.1, 0.7, 1.1], n: 1300 },
  ],
  step: 0.072, reach: 0.85, kill: 0.125, tip: 0.0026, pipe: 2.3, leaves: [24, 38], leafLen: [0.055, 0.094], roots: 9, ridged: 1, seed: 5,
};

const SHRUB = (seed: number): Species => {
  const r = new Rng(seed * 37 + 5), limbs: Limb[] = [], n = 5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + r.range(-0.4, 0.4), l = r.range(0.3, 0.55), h = r.range(0.45, 0.75);
    limbs.push({ pts: [[Math.cos(a) * 0.05, -0.1, Math.sin(a) * 0.05, 0.026], [Math.cos(a) * l * 0.4, h * 0.45, Math.sin(a) * l * 0.4, 0.02], [Math.cos(a) * l, h, Math.sin(a) * l, 0.012]] });
  }
  return {
    limbs, crown: [{ c: [0, 0.82, 0], r: [0.95, 0.62, 0.9], n: 1500 }, { c: [r.range(-0.5, 0.5), 0.6, r.range(-0.5, 0.5)], r: [0.7, 0.45, 0.7], n: 700 }],
    step: 0.06, reach: 0.6, kill: 0.11, tip: 0.0024, pipe: 2.2, leaves: [15, 24], leafLen: [0.045, 0.075], roots: 0, ridged: 0, seed,
  };
};

function grow(s: Species, rng: Rng): Node[] {
  const nodes: Node[] = [], ends: number[][] = [];
  const push = (p: V3, parent: number, hand: number) => { nodes.push({ p, parent, r: 0, kids: [], bend: 0, hand }); const id = nodes.length - 1; if (parent >= 0) nodes[parent].kids.push(id); return id; };
  s.limbs.forEach((l, li) => {
    const at: number[] = [];
    let prev = -1;
    const ctl = l.pts.map((p) => [...p] as number[]);
    if (l.from) { const q = nodes[ends[l.from[0]][l.from[1]]]; prev = ends[l.from[0]][l.from[1]]; ctl.unshift([...q.p, Math.min(q.hand, l.pts[0][3] * 1.12)]); }
    for (let i = 0; i < ctl.length - 1; i++) {
      const p0 = ctl[Math.max(0, i - 1)], p1 = ctl[i], p2 = ctl[i + 1], p3 = ctl[Math.min(ctl.length - 1, i + 2)];
      const k = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]) / s.step));
      if (i === 0 && !l.from) { prev = push([p1[0], p1[1], p1[2]], -1, p1[3]); at.push(prev); }
      for (let j = 1; j <= k; j++) {
        const t = j / k, c = [0, 1, 2, 3].map((q) => 0.5 * (2 * p1[q] + (p2[q] - p0[q]) * t + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * t * t + (3 * p1[q] - p0[q] - 3 * p2[q] + p3[q]) * t ** 3));
        // Crooks and wobbles of slow growth.
        const w = 0.35 * Math.min(1, 0.25 / Math.max(c[3], 0.05)) * 0.16, f = 2.1;
        prev = push([c[0] + w * noise3(c[0] * f, c[1] * f, c[2] * f, li + 3), c[1] + w * noise3(c[1] * f, c[2] * f, c[0] * f, li + 13), c[2] + w * noise3(c[2] * f, c[0] * f, c[1] * f, li + 23)], prev, c[3]);
      }
      at.push(prev);
    }
    ends.push(l.from ? at : at);
  });

  // Attractors fill the crown, denser towards the light.
  const att: V3[] = [];
  for (const b of s.crown) for (let i = 0; i < b.n; i++) {
    const u = rng.range(-1, 1), a = rng.range(0, 6.2832), q = Math.sqrt(1 - u * u), rad = Math.pow(rng.next(), 0.42);
    const d: V3 = [Math.cos(a) * q * rad, u * rad, Math.sin(a) * q * rad];
    if (d[1] < 0 && rng.next() < 0.45) continue;
    const p: V3 = [b.c[0] + d[0] * b.r[0], b.c[1] + d[1] * b.r[1], b.c[2] + d[2] * b.r[2]];
    // Gaps: foliage gathers in pads with sky between them.
    if (noise3(p[0] * 0.95, p[1] * 1.3, p[2] * 0.95, s.seed) < -0.16) continue;
    att.push(p);
  }
  const G = s.reach, key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
  const grid = new Map<number, number[]>();
  const put = (i: number) => { const p = nodes[i].p, k = key(Math.floor(p[0] / G), Math.floor(p[1] / G), Math.floor(p[2] / G)); const a = grid.get(k); if (a) a.push(i); else grid.set(k, [i]); };
  nodes.forEach((n, i) => { if (n.p[1] > 0.4 && (n.hand < 0.2)) put(i); });
  let live = att;
  const near = new Int32Array(att.length).fill(-1), nd = new Float32Array(att.length).fill(1e9);
  let fresh: number[] | null = null;
  const ids = att.map((_, i) => i);
  let alive = ids;
  for (let it = 0; it < 90 && alive.length; it++) {
    // Nearest node per attractor, updated only with the nodes added last round.
    if (!fresh) for (const a of alive) {
      const p = att[a], cx = Math.floor(p[0] / G), cy = Math.floor(p[1] / G), cz = Math.floor(p[2] / G);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const n of grid.get(key(cx + i, cy + j, cz + k)) ?? []) {
        const q = nodes[n].p, d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (d < nd[a]) { nd[a] = d; near[a] = n; }
      }
    } else for (const n of fresh) {
      const q = nodes[n].p;
      for (const a of alive) { const p = att[a], dx = q[0] - p[0]; if (dx > nd[a] || dx < -nd[a]) continue; const d = Math.hypot(dx, q[1] - p[1], q[2] - p[2]); if (d < nd[a]) { nd[a] = d; near[a] = n; } }
    }
    alive = alive.filter((a) => nd[a] > s.kill);
    const pull = new Map<number, V3>();
    for (const a of alive) {
      if (near[a] < 0 || nd[a] > s.reach) continue;
      const n = nodes[near[a]].p, d = sub(att[a], n), l = len(d), v = pull.get(near[a]) ?? [0, 0, 0];
      v[0] += d[0] / l; v[1] += d[1] / l; v[2] += d[2] / l;
      pull.set(near[a], v);
    }
    if (!pull.size) break;
    fresh = [];
    for (const [n, v] of pull) {
      const nn = nodes[n];
      if (nn.kids.length > 3) continue;
      const back = nn.parent >= 0 ? norm(sub(nn.p, nodes[nn.parent].p)) : ([0, 1, 0] as V3);
      const d = norm(v);
      // Momentum, a little reaching for light, a little chance.
      const g = norm([d[0] + back[0] * 0.42 + rng.range(-0.2, 0.2), d[1] + back[1] * 0.42 + 0.1 + rng.range(-0.16, 0.16), d[2] + back[2] * 0.42 + rng.range(-0.2, 0.2)]);
      fresh.push(push(add(nn.p, g, s.step * rng.range(0.85, 1.15)), n, 0));
    }
  }
  void live; live = [];

  // Pipe model: a branch is as thick as the twigs it feeds.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    let sum = 0;
    for (const k of n.kids) sum += Math.pow(nodes[k].r, s.pipe);
    n.r = n.kids.length ? Math.pow(sum, 1 / s.pipe) * 1.004 : s.tip;
    if (n.hand > 0) n.r = Math.max(n.hand, Math.min(n.r, n.hand * 1.15));
    n.r = Math.min(n.r, 0.6);
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.parent >= 0) n.r = Math.min(n.r, nodes[n.parent].r * 0.995);
    // Flexibility grows as branches thin out.
    n.bend = n.parent < 0 ? 0 : nodes[n.parent].bend + (0.013 * s.step) / Math.max(n.r, 0.004);
  }
  const top = nodes.reduce((a, n) => Math.max(a, n.bend), 1e-3);
  for (const n of nodes) n.bend = Math.min(1, n.bend / (top * 0.6));
  // Thin wood sags under its leaves.
  for (const n of nodes) if (n.hand === 0) n.p[1] -= 0.11 * n.bend * n.bend * (s.ridged ? 1 : 0.4);
  return nodes;
}

/** Sweeps tubes along the branches. */
function skin(nodes: Node[], s: Species, rng: Rng): BarkData {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], aux: number[] = [], idx: number[] = [];
  const TILE = 1.4;
  const tube = (path: { p: V3; r: number; bend: number }[], trunk: boolean, root: boolean) => {
    if (path.length < 2) return;
    const rMax = Math.max(...path.map((q) => q.r));
    const seg = clamp(Math.round((6.2832 * rMax) / (rMax > 0.12 ? 0.03 : 0.022)), rMax < 0.006 ? 3 : 4, 92);
    const rep = Math.max(1, Math.round((6.2832 * rMax) / TILE)), ph = rng.range(0, 6.28), sd = rng.int(1000);
    let t0 = norm(sub(path[1].p, path[0].p)), nrm = norm(cross(t0, Math.abs(t0[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    let v = rng.next(), along = 0;
    const first = pos.length / 3;
    for (let i = 0; i < path.length; i++) {
      const q = path[i], t = norm(sub(path[Math.min(i + 1, path.length - 1)].p, path[Math.max(i - 1, 0)].p));
      // Parallel transport keeps the frame from spinning.
      nrm = norm(sub(nrm, [t[0] * dot(nrm, t), t[1] * dot(nrm, t), t[2] * dot(nrm, t)]));
      const bin = cross(t, nrm);
      if (i) { const d = len(sub(q.p, path[i - 1].p)); along += d; v += (d * rep) / (6.2832 * Math.max(q.r, rMax * 0.35)); }
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * 6.2832, c = Math.cos(a), n = Math.sin(a);
        let r = q.r;
        if (s.ridged && q.r > 0.05) {
          // Old wood is fluted: strands of growth twist up the trunk, with swellings and hollows.
          const w = Math.min(1, (q.r - 0.05) / 0.2), tw = a + along * 0.55;
          r *= 1 + w * (0.075 * Math.sin(tw * 3 + ph) + 0.055 * Math.sin(tw * 5 + ph * 2.1) + 0.12 * noise3(c * 1.1 + 5, n * 1.1, along * 0.9, sd)) + 0.05 * noise3(c * 3.2, n * 3.2, along * 3.4, sd + 1);
        }
        if (trunk) {
          // Buttressed foot.
          const y = Math.max(q.p[1], 0);
          r *= 1 + Math.exp(-y / 0.24) * (0.5 + 0.42 * Math.sin(a * 5 + ph) + 0.25 * Math.sin(a * 3 + 1.2));
        }
        const dx = nrm[0] * c + bin[0] * n, dy = nrm[1] * c + bin[1] * n, dz = nrm[2] * c + bin[2] * n;
        pos.push(q.p[0] + dx * r, q.p[1] + dy * r, q.p[2] + dz * r); nor.push(dx, dy, dz);
        uv.push((k / seg) * rep, v); aux.push(1, q.bend, q.r);
      }
    }
    for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < seg; k++) {
      const a = first + i * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    // Close the end.
    const e = path[path.length - 1], cap = pos.length / 3, last = first + (path.length - 1) * (seg + 1), dir = norm(sub(e.p, path[path.length - 2].p));
    pos.push(e.p[0] + dir[0] * e.r * 0.6, e.p[1] + dir[1] * e.r * 0.6, e.p[2] + dir[2] * e.r * 0.6); nor.push(...dir); uv.push(0.5, v + 0.05); aux.push(root ? 1 : 1, e.bend, e.r);
    for (let k = 0; k < seg; k++) idx.push(last + k, last + k + 1, cap);
  };

  // Follow the thickest child; every other child starts its own tube inside its parent.
  const starts: { from: number; first: number }[] = [{ from: -1, first: 0 }];
  nodes.forEach((n, i) => { if (n.parent < 0 && i > 0) starts.push({ from: -1, first: i }); });
  while (starts.length) {
    const st = starts.pop()!, path: { p: V3; r: number; bend: number }[] = [];
    let i = st.first;
    if (st.from >= 0) {
      const q = nodes[st.from], r0 = Math.min(q.r * 0.82, nodes[i].r * 1.7);
      path.push({ p: q.p, r: r0, bend: q.bend });
    }
    let steps = 0;
    for (;;) {
      const n = nodes[i];
      // Branch collar: wood swells where a limb joins.
      const flare = st.from >= 0 ? 1 + 0.5 * Math.exp(-steps / 1.5) : 1;
      path.push({ p: n.p, r: n.r * flare, bend: n.bend });
      steps++;
      if (!n.kids.length) break;
      let best = n.kids[0];
      for (const k of n.kids) if (nodes[k].r > nodes[best].r) best = k;
      for (const k of n.kids) if (k !== best) starts.push({ from: i, first: k });
      i = best;
    }
    // Twigs need fewer rings than limbs.
    const thin = path[Math.min(1, path.length - 1)].r < 0.03;
    const p2 = thin ? path.filter((_, k) => k === 0 || k === path.length - 1 || k % 2 === 1) : refine(path);
    tube(p2, st.first === 0 && s.ridged > 0, false);
  }

  if (s.roots) {
    const gy = detailed(TREE.x, TREE.z);
    for (let i = 0; i < s.roots; i++) {
      // More roots, and longer ones, on the side it is falling towards and the side holding it back.
      const a = (i / s.roots) * 6.2832 + rng.range(-0.25, 0.25), L = rng.range(1.3, 2.4) * (1 + 0.55 * Math.abs(Math.cos(a))), r0 = rng.range(0.085, 0.17);
      const path: { p: V3; r: number; bend: number }[] = [];
      let x = Math.cos(a) * 0.22, z = Math.sin(a) * 0.22, h = a;
      const n = Math.round(L / 0.07);
      for (let k = 0; k <= n; k++) {
        const t = k / n, r = r0 * Math.pow(1 - t, 0.75) + 0.008;
        h += rng.range(-0.16, 0.16) + 0.05 * Math.sin(k * 0.5 + i);
        const g = detailed(TREE.x + x, TREE.z + z) - gy;
        const y = lerp(0.34 * Math.exp(-t * 7) + g, g, 1) + r * (0.45 - 1.5 * smooth(0.45, 1, t)) - 0.02 + 0.05 * noise2(k * 0.35, i * 7.7, 3) * (1 - t);
        path.push({ p: [x, y, z], r, bend: 0 });
        x += Math.cos(h) * 0.07; z += Math.sin(h) * 0.07;
      }
      tube(path, false, true);
    }
  }
  smoothNormals(pos, nor, idx);
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), aux: new Float32Array(aux), idx: new Uint32Array(idx) };
}

/** Subdivides thick limbs so the fluting has vertices to work with. */
function refine(path: { p: V3; r: number; bend: number }[]) {
  const out: typeof path = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[Math.max(0, i - 1)], b = path[i], c = path[i + 1], d = path[Math.min(path.length - 1, i + 2)];
    const k = b.r > 0.15 ? 3 : b.r > 0.06 ? 2 : 1;
    for (let j = 0; j < k; j++) {
      const t = j / k, f = (q: 0 | 1 | 2) => 0.5 * (2 * b.p[q] + (c.p[q] - a.p[q]) * t + (2 * a.p[q] - 5 * b.p[q] + 4 * c.p[q] - d.p[q]) * t * t + (3 * b.p[q] - a.p[q] - 3 * c.p[q] + d.p[q]) * t ** 3);
      out.push({ p: [f(0), f(1), f(2)], r: lerp(b.r, c.r, t), bend: lerp(b.bend, c.bend, t) });
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

function smoothNormals(pos: number[], nor: number[], idx: number[]) {
  const acc = new Float32Array(nor.length);
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [a, b, c]) { acc[q] += nx; acc[q + 1] += ny; acc[q + 2] += nz; }
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(acc[i], acc[i + 1], acc[i + 2]);
    if (l < 1e-9) continue;
    const s = acc[i] * nor[i] + acc[i + 1] * nor[i + 1] + acc[i + 2] * nor[i + 2] < 0 ? -1 : 1;
    nor[i] = (s * acc[i]) / l; nor[i + 1] = (s * acc[i + 1]) / l; nor[i + 2] = (s * acc[i + 2]) / l;
  }
}

/** Sets leaves in opposite pairs along the last stretch of every twig. */
function leaf(nodes: Node[], s: Species, rng: Rng): LeafData {
  const a: number[] = [], q: number[] = [], b: number[] = [];
  const quat = (x: V3, y: V3, z: V3) => {
    // Rotation whose axes are x (across), y (along the leaf), z (its upper face).
    const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2], t = m00 + m11 + m22;
    if (t > 0) { const k = 0.5 / Math.sqrt(t + 1); return [(m21 - m12) * k, (m02 - m20) * k, (m10 - m01) * k, 0.25 / k]; }
    if (m00 > m11 && m00 > m22) { const k = 2 * Math.sqrt(1 + m00 - m11 - m22); return [0.25 * k, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k]; }
    if (m11 > m22) { const k = 2 * Math.sqrt(1 + m11 - m00 - m22); return [(m01 + m10) / k, 0.25 * k, (m12 + m21) / k, (m02 - m20) / k]; }
    const k = 2 * Math.sqrt(1 + m22 - m00 - m11); return [(m02 + m20) / k, (m12 + m21) / k, 0.25 * k, (m10 - m01) / k];
  };
  nodes.forEach((n) => {
    if (n.kids.length || n.hand > 0 || n.parent < 0) return;
    const count = Math.round(rng.range(s.leaves[0], s.leaves[1]));
    let c = n, d = norm(sub(n.p, nodes[n.parent].p));
    let spin = rng.range(0, 6.28), back = 0;
    for (let i = 0; i < count; i++) {
      if (i % 2 === 0) { spin += 1.5708 + rng.range(-0.3, 0.3); back += rng.range(0.006, 0.016); }
      const stepLen = c.parent >= 0 ? len(sub(c.p, nodes[c.parent].p)) : 1;
      if (back > stepLen && c.parent >= 0 && nodes[c.parent].hand === 0) { back -= stepLen; c = nodes[c.parent]; if (c.parent >= 0) d = norm(sub(c.p, nodes[c.parent].p)); }
      const side = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, d), an = spin + (i % 2) * 3.1416;
      const rad: V3 = [side[0] * Math.cos(an) + up[0] * Math.sin(an), side[1] * Math.cos(an) + up[1] * Math.sin(an), side[2] * Math.cos(an) + up[2] * Math.sin(an)];
      const open = 0.35 + 0.9 * sat(i / count) + rng.range(-0.2, 0.2);
      // Point outwards, droop with weight, turn the face to the light.
      const y = norm([d[0] * (1 - open * 0.6) + rad[0] * open, d[1] * (1 - open * 0.6) + rad[1] * open - 0.2 + rng.range(-0.16, 0.1), d[2] * (1 - open * 0.6) + rad[2] * open]);
      let z: V3 = [rng.range(-0.55, 0.55) - 0.12, 1, rng.range(-0.55, 0.55)];
      z = norm(sub(z, [y[0] * dot(z, y), y[1] * dot(z, y), y[2] * dot(z, y)]));
      const x = cross(y, z), base = add(add(c.p, d, -back), rad, c.r + 0.004);
      a.push(base[0], base[1], base[2], rng.range(s.leafLen[0], s.leafLen[1]) * (1 - 0.25 * (i < 3 ? 1 : 0)));
      q.push(...quat(x, y, z));
      b.push(1, rng.next(), rng.next(), n.bend);
    }
  });
  return { a: new Float32Array(a), q: new Float32Array(q), b: new Float32Array(b), count: a.length / 4 };
}

/** Share of the sky each leaf and stretch of bark can see through the rest of the crown. */
function shade(t: TreeData) {
  const { a, b, count } = t.leaves, C = 0.22;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let i = 0; i < count; i++) { x0 = Math.min(x0, a[i * 4]); x1 = Math.max(x1, a[i * 4]); y0 = Math.min(y0, a[i * 4 + 1]); y1 = Math.max(y1, a[i * 4 + 1]); z0 = Math.min(z0, a[i * 4 + 2]); z1 = Math.max(z1, a[i * 4 + 2]); }
  const nx = Math.ceil((x1 - x0) / C) + 1, ny = Math.ceil((y1 - y0) / C) + 1, nz = Math.ceil((z1 - z0) / C) + 1, g = new Float32Array(nx * ny * nz);
  for (let i = 0; i < count; i++) g[(Math.floor((a[i * 4 + 2] - z0) / C) * ny + Math.floor((a[i * 4 + 1] - y0) / C)) * nx + Math.floor((a[i * 4] - x0) / C)] += (a[i * 4 + 3] ** 2 * 0.34) / (C * C * C);
  const dirs: [number, number, number, number][] = [];
  for (let k = 0; k < 14; k++) { const u = (k + 0.5) / 14, y = 0.12 + 0.88 * u, r = Math.sqrt(1 - y * y), p = k * 2.399963; dirs.push([Math.cos(p) * r, y, Math.sin(p) * r, 0.35 + y]); }
  const memo = new Map<number, number>();
  const sky = (x: number, y: number, z: number) => {
    const kx = Math.floor((x - x0) / (C / 2)), ky = Math.floor((y - y0) / (C / 2)), kz = Math.floor((z - z0) / (C / 2)), key = (kz + 200) * 160000 + (ky + 200) * 400 + kx + 200;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let s = 0, w = 0;
    for (const [dx, dy, dz, k] of dirs) {
      let tau = 0;
      for (let l = 0.16; l < 4.2; l += C) {
        const i = Math.floor((x + dx * l - x0) / C), j = Math.floor((y + dy * l - y0) / C), m = Math.floor((z + dz * l - z0) / C);
        if (i < 0 || j < 0 || m < 0 || i >= nx || j >= ny || m >= nz) continue;
        tau += g[(m * ny + j) * nx + i] * C * 0.5;
      }
      s += Math.exp(-tau) * k; w += k;
    }
    memo.set(key, s / w);
    return s / w;
  };
  for (let i = 0; i < count; i++) b[i * 4] = sky(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]);
  const { pos, aux, nor } = t.bark;
  for (let i = 0; i < aux.length / 3; i++) aux[i * 3] = sky(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) * (0.72 + 0.28 * nor[i * 3 + 1]) * (0.35 + 0.65 * smooth(-0.1, 0.5, pos[i * 3 + 1]));
}

function build(s: Species): TreeData {
  const rng = new Rng(s.seed * 104729 + 7);
  const nodes = grow(s, rng), t = { bark: skin(nodes, s, rng), leaves: leaf(nodes, s, rng) };
  shade(t);
  return t;
}

export const buildOldTree = () => build(OLD_TREE);
export const buildShrub = (a: { seed: number }) => build(SHRUB(a.seed));
